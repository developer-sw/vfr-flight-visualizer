import { Cartesian2, Color, createOsmBuildingsAsync, createWorldTerrainAsync, GridImageryProvider, ImageryLayer, Ion, Viewer } from 'cesium'
import type { Cesium3DTileset, TerrainProvider } from 'cesium'
import { createAerialImagery } from './ImageryProvider'
import { applyGraphicsQuality, type GraphicsQuality } from './graphicsQuality'

import { watchTileRecovery } from './tileRecovery'
import type { MapEvents } from './mapStatus'

export interface MapUpdates extends MapEvents {
  terrainReady?: (provider: TerrainProvider) => void
  quality?: GraphicsQuality
}

export function createMapViewer(container: HTMLElement, token: string, updates: MapUpdates) {
  if (token) Ion.defaultAccessToken = token

  const viewer = new Viewer(container, {
    animation: false,
    baseLayer: false,
    baseLayerPicker: false,
    fullscreenButton: false,
    geocoder: false,
    homeButton: false,
    infoBox: false,
    navigationHelpButton: false,
    sceneModePicker: false,
    selectionIndicator: false,
    timeline: false,
    scene3DOnly: true,
  })
  const { scene } = viewer
  const globe = scene.globe

  globe.baseColor = Color.fromCssColorString('#203c4b')
  globe.depthTestAgainstTerrain = true
  globe.maximumScreenSpaceError = 1
  scene.screenSpaceCameraController.enableInputs = false
  viewer.resolutionScale = 1
  if (!token) viewer.imageryLayers.addImageryProvider(new GridImageryProvider({
    color: Color.fromCssColorString('#497585'),
    glowColor: Color.TRANSPARENT,
    backgroundColor: Color.fromCssColorString('#203c4b'),
  }))

  const removeListeners: Array<() => void> = []
  let disposed = false
  let globeTiles: number | null = null
  let buildingTiles: number | null = null
  let fpsStart = performance.now()
  let frames = 0
  let lastFrame = fpsStart
  let worst = 0
  let over100ms = 0
  let aerialObserved = false
  let terrainConnected = false
  let buildings: Cesium3DTileset | undefined
  let visibleBuildingFrame = false
  let quality = updates.quality
  let aerial: ImageryLayer | undefined
  let imageryDetail: string | undefined
  const recovery = watchTileRecovery(updates.layer)
  const intervals: number[] = []
  const screenPoint = updates.observeTiles ? new Cartesian2() : undefined
  // Providers may connect in parallel. Wait for the first plan pose before traversing a global view.
  let showMap = !updates.observeTiles || !token
  if (!showMap) globe.show = false
  if (quality) applyGraphicsQuality(viewer, undefined, quality)

  function imageryInView() {
    if (!aerial || !screenPoint || !showMap) return false
    const canvas = scene.canvas
    screenPoint.x = canvas.clientWidth / 2
    screenPoint.y = canvas.clientHeight * 0.8
    const ray = viewer.camera.getPickRay(screenPoint)
    return !!ray && !!viewer.imageryLayers.pickImageryLayers(ray, scene)?.includes(aerial)
  }

  removeListeners.push(
    globe.tileLoadProgressEvent.addEventListener((queued: number) => { globeTiles = queued }),
    scene.postRender.addEventListener(() => {
      if (document.hidden) return
      frames += 1
      const now = performance.now()
      const interval = now - lastFrame
      intervals.push(interval)
      lastFrame = now
      worst = Math.max(worst, interval)
      if (interval >= 100) over100ms += 1
      const elapsed = now - fpsStart
      if (elapsed < 1000) return
      intervals.sort((a, b) => a - b)
      const percentile = (p: number) => intervals[Math.ceil(intervals.length * p) - 1].toFixed(1)
      const evidence = updates.observeTiles ? {
        observedAt: now,
        aerialObserved,
        aerialInView: imageryInView(),
        terrainAtCamera: terrainConnected && Number.isFinite(globe.getHeight(viewer.camera.positionCartographic)),
        globeSettled: showMap && globe.tilesLoaded && !globeTiles,
        buildingsSettled: showMap && !!buildings?.tilesLoaded && buildingTiles === 0,
        buildingsVisible: visibleBuildingFrame,
      } : undefined
      if (evidence) {
        recovery.confirmView('imagery', evidence.aerialInView && evidence.globeSettled)
        recovery.confirmView('terrain', evidence.terrainAtCamera && evidence.globeSettled)
        recovery.confirmView('buildings', evidence.buildingsVisible && evidence.buildingsSettled)
      }
      updates.metrics({
        fps: elapsed < 3000 ? Math.round(frames * 1000 / elapsed) : null,
        globeTiles,
        buildingTiles,
        worstFrameMs: Math.round(worst),
        over100ms,
        framePercentiles: percentile(0.95) + ' / ' + percentile(0.99) + ' ms',
        canvasSize: scene.canvas.clientWidth + '×' + scene.canvas.clientHeight + ' → ' +
          scene.drawingBufferWidth + '×' + scene.drawingBufferHeight,
        buildingMiB: buildings && Math.round(buildings.totalMemoryUsageInBytes / 1048576),
        imageryDetail,
        tileEvidence: evidence,
      })
      fpsStart = now
      intervals.length = 0
      frames = 0
      worst = over100ms = 0
    }),
    scene.renderError.addEventListener(() => updates.renderError()),
  )
  if (updates.observeTiles) {
    removeListeners.push(scene.preUpdate.addEventListener(() => { visibleBuildingFrame = false }))
  }

  if (token) {
    void createAerialImagery().then((provider) => {
      if (disposed) return
      if (updates.observeTiles) {
        const requestImage = provider.requestImage.bind(provider)
        provider.requestImage = (...args) => {
          const request = recovery.observeRequest('imagery', requestImage(...args))
          if (aerialObserved) return request
          return request?.then(image => {
            if (image) aerialObserved = true
            return image
          })
        }
      }
      removeListeners.push(provider.errorEvent.addEventListener(() => recovery.failed('imagery')))
      imageryDetail = provider.tileWidth + '×' + provider.tileHeight + ' · L' + (provider.maximumLevel ?? '?')
      aerial = new ImageryLayer(provider)
      viewer.imageryLayers.add(aerial)
      updates.layer('imagery', 'ready')
    }).catch(() => {
      if (!disposed) updates.layer('imagery', 'error')
    })

    void createWorldTerrainAsync().then((provider) => {
      if (disposed) return
      if (updates.observeTiles) {
        const requestTerrain = provider.requestTileGeometry.bind(provider)
        provider.requestTileGeometry = (...args) => recovery.observeRequest('terrain', requestTerrain(...args))
      }
      removeListeners.push(provider.errorEvent.addEventListener(() => recovery.failed('terrain')))
      viewer.terrainProvider = provider
      terrainConnected = true
      updates.layer('terrain', 'ready')
      updates.terrainReady?.(provider)
    }).catch(() => {
      if (!disposed) updates.layer('terrain', 'error')
    })

    void createOsmBuildingsAsync().then((tileset) => {
      if (disposed) {
        tileset.destroy()
        return
      }
      removeListeners.push(
        tileset.loadProgress.addEventListener((pending: number, processing: number) => {
          buildingTiles = pending + processing
        }),
        tileset.tileFailed.addEventListener(() => recovery.failed('buildings')),
      )
      if (updates.buildingVisible) {
        const remove = tileset.tileVisible.addEventListener(() => {
          updates.buildingVisible?.()
          remove()
        })
        removeListeners.push(remove)
      }
      if (updates.observeTiles) {
        removeListeners.push(tileset.tileLoad.addEventListener(recovery.buildingLoaded))
        buildings = tileset
        tileset.show = showMap
        if (quality) applyGraphicsQuality(viewer, tileset, quality)
        removeListeners.push(tileset.tileVisible.addEventListener(() => { visibleBuildingFrame = true }))
      }
      buildingTiles = 0
      scene.primitives.add(tileset)
      updates.layer('buildings', 'ready')
    }).catch(() => {
      if (!disposed) updates.layer('buildings', 'error')
    })
  }

  return {
    viewer,
    revealAtCamera() {
      if (showMap) return
      showMap = true
      globe.show = true
      if (buildings) buildings.show = true
    },
    setQuality(next: GraphicsQuality) {
      quality = next
      applyGraphicsQuality(viewer, buildings, quality)
    },
    destroy() {
      disposed = true
      removeListeners.forEach((remove) => remove())
      viewer.destroy()
    },
  }
}
