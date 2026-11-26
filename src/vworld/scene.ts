import type { Entity, TerrainProvider, Viewer } from 'cesium'
import type { TestHeight, TestSite } from '../rendering/testViews'
import type { CameraReading, Checkpoint, MapFrame, SceneSnapshot } from './frame'
import { createVWorldLayers } from './layers'
import type { VWorldLayerMap } from './layers'

interface GroundReading {
  site: TestSite
  provider: TerrainProvider
  meters: number
}

interface RenderedFrames {
  count: number
  first: number
  last: number
}

const forward = { heading: 0, pitch: 0, roll: 0 }
const terrainTimeoutMs = 25_000

function recordFrame(sample: RenderedFrames, now: number) {
  if (sample.count === 0) sample.first = now
  sample.last = now
  sample.count += 1
}

function frameRate(sample: RenderedFrames) {
  const elapsed = sample.last - sample.first
  return elapsed > 0 ? Math.round((sample.count - 1) * 10_000 / elapsed) / 10 : null
}

function waitFor<T>(probe: () => T | undefined, signal: AbortSignal) {
  return new Promise<T | undefined>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const started = performance.now()

    function finish(value?: T) {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      resolve(value)
    }

    function onAbort() { finish() }

    function check() {
      try {
        if (signal.aborted) return finish()
        const value = probe()
        if (value !== undefined || performance.now() - started >= terrainTimeoutMs) return finish(value)
        timer = setTimeout(check, 100)
      } catch (error) {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      }
    }

    signal.addEventListener('abort', onAbort, { once: true })
    check()
  })
}

export function createVWorldScene(
  viewer: Viewer,
  cesium: typeof import('cesium'),
  map: VWorldLayerMap,
  publish: (snapshot: SceneSnapshot) => void,
  onRenderError: () => void,
): MapFrame & { dispose(): void } {
  const { camera, scene } = viewer
  const globe = scene.globe
  const layers = createVWorldLayers(map)
  const removeListeners: Array<() => void> = []
  const groundReadings = new Map<TestSite['id'], GroundReading>()
  let checkpointEntity: Entity | undefined
  let request: AbortController | undefined
  let disposed = false
  let renderFailed = false
  let cameraSite: TestSite | undefined
  let measuredGround: GroundReading | undefined
  let target: SceneSnapshot['target'] = null
  let view: SceneSnapshot['view'] = 'overview'
  let globeTiles: number | null = null
  let fps: number | null = null
  let lastMoveFps: number | null = null
  let frames: RenderedFrames = { count: 0, first: 0, last: 0 }
  let movement: (RenderedFrames & { previous: [number, number, number]; finished: boolean }) | undefined

  if (scene.screenSpaceCameraController) scene.screenSpaceCameraController.enableInputs = false
  if (typeof scene.requestRenderMode === 'boolean') scene.requestRenderMode = false
  if (globe) globe.maximumScreenSpaceError = 1
  if (typeof viewer.resolutionScale === 'number') viewer.resolutionScale = 1
  const sdkSettings = (viewer as Viewer & { setting?: { renderingQuality?: number } }).setting
  if (typeof sdkSettings?.renderingQuality === 'number') sdkSettings.renderingQuality = 2
  if ('fov' in camera.frustum) camera.frustum.fov = Math.PI / 3

  function getTerrainProvider() {
    const provider = globe?.terrainProvider ?? viewer.terrainProvider
    if (!provider || typeof provider.requestTileGeometry !== 'function') return undefined
    if (typeof cesium.EllipsoidTerrainProvider === 'function' && provider instanceof cesium.EllipsoidTerrainProvider) {
      return undefined
    }
    return provider
  }

  function readCamera(): CameraReading | null {
    const position = camera.positionCartographic
    if (!position || ![position.latitude, position.longitude, position.height].every(Number.isFinite)) return null
    const latitude = cesium.Math.toDegrees(position.latitude)
    const longitude = cesium.Math.toDegrees(position.longitude)
    const ground = measuredGround &&
      Math.abs(latitude - measuredGround.site.latitude) < 0.00005 &&
      Math.abs(longitude - measuredGround.site.longitude) < 0.00005
      ? measuredGround.meters
      : undefined
    const frustum = camera.frustum
    const vertical = 'fovy' in frustum ? frustum.fovy : undefined
    const aspect = 'aspectRatio' in frustum ? frustum.aspectRatio : undefined
    const horizontal = typeof aspect === 'number' && typeof vertical === 'number'
      ? 2 * Math.atan(Math.tan(vertical / 2) * aspect)
      : undefined
    const direction = (radians: number) => {
      const degrees = cesium.Math.toDegrees(radians)
      return Math.abs(degrees - 360) < 0.0001 ? 0 : degrees
    }

    return {
      latitude, longitude, ellipsoidMeters: position.height,
      aglMeters: ground === undefined ? null : position.height - ground,
      heading: direction(camera.heading), pitch: direction(camera.pitch), roll: direction(camera.roll),
      horizontalFov: typeof horizontal === 'number' && Number.isFinite(horizontal) ? cesium.Math.toDegrees(horizontal) : null,
      verticalFov: typeof vertical === 'number' && Number.isFinite(vertical) ? cesium.Math.toDegrees(vertical) : null,
    }
  }

  function publishSnapshot() {
    if (disposed) return
    const imageryLayers = viewer.imageryLayers ?? globe?.imageryLayers
    const hasImagery = !!imageryLayers && imageryLayers.length > 0
    const hasTerrain = !!getTerrainProvider()
    const layerStates = layers.getLayers()
    for (const layer of layerStates) {
      if ((layer.id === 'imagery' && hasImagery) || (layer.id === 'terrain' && hasTerrain)) {
        layer.status = 'configured'
      }
    }
    publish({
      target, view, camera: readCamera(), fps, lastMoveFps, globeTiles,
      globeSettled: typeof globe?.tilesLoaded === 'boolean' ? globe.tilesLoaded : null,
      layers: layerStates,
    })
  }

  function showOverview(site: TestSite) {
    camera.setView({
      destination: cesium.Cartesian3.fromDegrees(site.longitude, site.latitude, 2500),
      orientation: { ...forward, pitch: -Math.PI / 2 },
    })
    cameraSite = undefined
    scene.requestRender?.()
  }

  async function groundAt(site: TestSite, signal: AbortSignal): Promise<GroundReading | undefined> {
    const provider = getTerrainProvider()
    const cached = groundReadings.get(site.id)
    if (cached && cached.provider === provider) return cached

    if (typeof cesium.sampleTerrainMostDetailed === 'function' && provider?.availability) {
      const position = cesium.Cartographic.fromDegrees(site.longitude, site.latitude)
      position.height = Number.NaN
      let sample: { meters: number } | null | undefined
      try {
        const pending = cesium.sampleTerrainMostDetailed(provider, [position], true)
        void Promise.resolve(pending).then(([result]) => {
          sample = result && Number.isFinite(result.height) ? { meters: result.height } : null
        }, () => { sample = null })
        const resolved = await waitFor(() => sample, signal)
        if (resolved && provider === getTerrainProvider()) return { site, provider, meters: resolved.meters }
      } catch {
        // SDK-specific providers can omit Cesium's most-detailed sampling capability.
      }
    }

    if (signal.aborted || !globe || typeof globe.getHeight !== 'function') return undefined
    const position = cesium.Cartographic.fromDegrees(site.longitude, site.latitude)
    showOverview(site)
    return waitFor(() => {
      const renderedProvider = getTerrainProvider()
      if (!renderedProvider || globe.tilesLoaded === false) return undefined
      const meters = globe.getHeight(position)
      return meters !== undefined && Number.isFinite(meters)
        ? { site, provider: renderedProvider, meters }
        : undefined
    }, signal)
  }

  async function setView(site: TestSite, height: TestHeight) {
    if (disposed || renderFailed) return
    request?.abort()
    const current = new AbortController()
    request = current
    target = { siteId: site.id, heightId: height.id }
    movement = undefined
    lastMoveFps = null
    measuredGround = undefined
    view = 'sampling'
    try {
      camera.cancelFlight?.()
      publishSnapshot()
      const ground = await groundAt(site, current.signal)
      if (disposed || current.signal.aborted) return
      if (!ground) {
        view = 'error'
        publishSnapshot()
        return
      }
      groundReadings.set(site.id, ground)
      measuredGround = ground
      const destination = cesium.Cartesian3.fromDegrees(site.longitude, site.latitude, ground.meters + height.meters)
      if (cameraSite?.id === site.id && typeof camera.flyTo === 'function') {
        const { x, y, z } = camera.positionWC
        const flight = { count: 0, first: 0, last: 0, previous: [x, y, z] as [number, number, number], finished: false }
        movement = flight
        view = 'moving'
        camera.flyTo({
          destination, orientation: forward, duration: 1.8,
          complete() {
            if (disposed || current.signal.aborted) return
            flight.finished = true
            scene.requestRender?.()
          },
        })
      } else {
        camera.setView({ destination, orientation: forward })
        cameraSite = site
        view = 'ready'
      }
      scene.requestRender?.()
      publishSnapshot()
    } catch {
      if (disposed || current.signal.aborted) return
      movement = undefined
      view = 'error'
      publishSnapshot()
    }
  }

  if (globe?.tileLoadProgressEvent) {
    removeListeners.push(globe.tileLoadProgressEvent.addEventListener((queued: number) => { globeTiles = queued }))
  }
  removeListeners.push(scene.postRender.addEventListener(() => {
    if (document.hidden || disposed || renderFailed) return
    const now = performance.now()
    if (frames.count > 0 && now - frames.last >= 3000) frames = { count: 0, first: 0, last: 0 }
    recordFrame(frames, now)
    let changed = false
    if (movement) {
      const { x, y, z } = camera.positionWC
      const [previousX, previousY, previousZ] = movement.previous
      if (Math.hypot(x - previousX, y - previousY, z - previousZ) > 0.001) recordFrame(movement, now)
      movement.previous = [x, y, z]
      if (movement.finished) {
        lastMoveFps = frameRate(movement)
        movement = undefined
        view = 'ready'
        changed = true
      }
    }
    if (frames.last - frames.first >= 1000) {
      fps = frameRate(frames)
      frames = { count: 0, first: 0, last: 0 }
      changed = true
    }
    if (changed) publishSnapshot()
  }))
  if (scene.renderError) {
    removeListeners.push(scene.renderError.addEventListener(() => {
      if (disposed || renderFailed) return
      renderFailed = true
      request?.abort()
      view = 'error'
      fps = null
      publishSnapshot()
      onRenderError()
    }))
  }
  publishSnapshot()

  return {
    setView(site, height) { void setView(site, height) },
    setLayer(id, visible) {
      if (disposed || renderFailed) return
      layers.setVisible(id, visible)
      scene.requestRender?.()
      publishSnapshot()
    },
    setCheckpoint(checkpoint: Checkpoint | null) {
      if (disposed || renderFailed) return
      if (checkpointEntity) viewer.entities.remove(checkpointEntity)
      checkpointEntity = undefined
      if (checkpoint) {
        const heightReference = cesium.HeightReference.CLAMP_TO_GROUND
        checkpointEntity = viewer.entities.add({
          name: checkpoint.name,
          position: cesium.Cartesian3.fromDegrees(checkpoint.longitude, checkpoint.latitude),
          point: { pixelSize: 10, color: cesium.Color.YELLOW, heightReference },
          label: {
            text: checkpoint.name,
            font: '14px sans-serif',
            showBackground: true,
            pixelOffset: new cesium.Cartesian2(0, -18),
            heightReference,
          },
        })
      }
      scene.requestRender?.()
    },
    dispose() {
      if (disposed) return
      disposed = true
      request?.abort()
      for (const remove of removeListeners) remove()
      if (viewer.isDestroyed?.()) return
      camera.cancelFlight?.()
      viewer.destroy?.()
    },
  }
}
