import {
  Cartesian3,
  Color,
  ConstantPositionProperty,
  createOsmBuildingsAsync,
  createWorldTerrainAsync,
  GridImageryProvider,
  HeightReference,
  ImageryLayer,
  Ion,
  Viewer,
} from 'cesium'
import type { TerrainProvider } from 'cesium'
import { createAerialImagery } from './ImageryProvider'
import { getGroundHeight } from './TerrainService'
import type { TestHeight, TestSite } from './testViews'

export type LayerId = 'imagery' | 'terrain' | 'buildings'
export type LayerStatus = 'loading' | 'ready' | 'missing-token' | 'error' | 'tile-error'
export type ViewStatus = 'overview' | 'sampling' | 'moving' | 'ready' | 'error'

export interface SceneMetrics {
  fps: number | null
  globeTiles: number | null
  buildingTiles: number | null
}

interface SceneUpdates {
  layer: (layer: LayerId, status: LayerStatus) => void
  view: (status: ViewStatus) => void
  metrics: (metrics: SceneMetrics) => void
}

export function createCesiumScene(
  container: HTMLElement,
  token: string,
  initialSite: TestSite,
  initialHeight: TestHeight,
  updates: SceneUpdates,
) {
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
  const { camera, scene } = viewer
  const globe = scene.globe

  globe.baseColor = Color.fromCssColorString('#203c4b')
  globe.depthTestAgainstTerrain = true
  globe.maximumScreenSpaceError = 1
  scene.screenSpaceCameraController.enableInputs = false
  viewer.resolutionScale = 1
  viewer.imageryLayers.addImageryProvider(new GridImageryProvider({
    color: Color.fromCssColorString('#497585'),
    glowColor: Color.TRANSPARENT,
    backgroundColor: Color.fromCssColorString('#203c4b'),
  }))

  const marker = viewer.entities.add({
    point: {
      color: Color.fromCssColorString('#8febd2'),
      outlineColor: Color.fromCssColorString('#153239'),
      outlineWidth: 3,
      pixelSize: 12,
      heightReference: HeightReference.CLAMP_TO_GROUND,
    },
  })

  const removeListeners: Array<() => void> = []
  let disposed = false
  let terrain: TerrainProvider | undefined
  let site = initialSite
  let height = initialHeight
  let viewRevision = 0
  let cameraSite: TestSite | undefined
  let globeTiles: number | null = null
  let buildingTiles: number | null = null
  let fpsStart = performance.now()
  let frames = 0

  function showOverview() {
    marker.position = new ConstantPositionProperty(Cartesian3.fromDegrees(site.longitude, site.latitude))
    marker.show = true
    camera.setView({
      destination: Cartesian3.fromDegrees(site.longitude, site.latitude, 65_000),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
    })
    cameraSite = undefined
  }

  async function applyView() {
    const revision = ++viewRevision
    camera.cancelFlight()
    if (cameraSite !== site) showOverview()
    if (!terrain) {
      updates.view('overview')
      return
    }
    updates.view('sampling')
    try {
      const ground = await getGroundHeight(terrain, site.latitude, site.longitude)
      if (disposed || revision !== viewRevision) return

      const orientation = { heading: 0, pitch: 0, roll: 0 }
      const destination = Cartesian3.fromDegrees(site.longitude, site.latitude, ground + height.meters)
      marker.show = false

      if (cameraSite === site) {
        updates.view('moving')
        camera.flyTo({
          destination,
          orientation,
          duration: 1.8,
          complete: () => {
            if (!disposed && revision === viewRevision) updates.view('ready')
          },
        })
        return
      }
      camera.setView({ destination, orientation })
      cameraSite = site
      updates.view('ready')
    } catch {
      if (disposed || revision !== viewRevision) return
      showOverview()
      updates.view('error')
    }
  }

  removeListeners.push(
    globe.tileLoadProgressEvent.addEventListener((queued: number) => { globeTiles = queued }),
    scene.postRender.addEventListener(() => {
      if (document.hidden) return
      frames += 1
      const now = performance.now()
      const elapsed = now - fpsStart
      if (elapsed < 1000) return
      updates.metrics({
        fps: elapsed < 3000 ? Math.round(frames * 1000 / elapsed) : null,
        globeTiles,
        buildingTiles,
      })
      fpsStart = now
      frames = 0
    }),
    scene.renderError.addEventListener(() => updates.view('error')),
  )

  showOverview()
  if (token) {
    void createAerialImagery().then((provider) => {
      if (disposed) return
      removeListeners.push(provider.errorEvent.addEventListener(() => updates.layer('imagery', 'tile-error')))
      viewer.imageryLayers.add(new ImageryLayer(provider))
      updates.layer('imagery', 'ready')
    }).catch(() => {
      if (!disposed) updates.layer('imagery', 'error')
    })

    void createWorldTerrainAsync().then((provider) => {
      if (disposed) return
      terrain = provider
      removeListeners.push(provider.errorEvent.addEventListener(() => updates.layer('terrain', 'tile-error')))
      viewer.terrainProvider = provider
      updates.layer('terrain', 'ready')
      void applyView()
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
        tileset.tileFailed.addEventListener(() => updates.layer('buildings', 'tile-error')),
      )
      buildingTiles = 0
      scene.primitives.add(tileset)
      updates.layer('buildings', 'ready')
    }).catch(() => {
      if (!disposed) updates.layer('buildings', 'error')
    })
  }

  return {
    setTestView(nextSite: TestSite, nextHeight: TestHeight) {
      site = nextSite
      height = nextHeight
      void applyView()
    },
    destroy() {
      disposed = true
      removeListeners.forEach((remove) => remove())
      viewer.destroy()
    },
  }
}
