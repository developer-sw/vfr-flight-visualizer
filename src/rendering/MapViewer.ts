import { Color, createOsmBuildingsAsync, createWorldTerrainAsync, GridImageryProvider, ImageryLayer, Ion, Viewer } from 'cesium'
import type { TerrainProvider } from 'cesium'
import { createAerialImagery } from './ImageryProvider'

import type { MapEvents } from './mapStatus'

export interface MapUpdates extends MapEvents {
  terrainReady?: (provider: TerrainProvider) => void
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
  viewer.imageryLayers.addImageryProvider(new GridImageryProvider({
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

  removeListeners.push(
    globe.tileLoadProgressEvent.addEventListener((queued: number) => { globeTiles = queued }),
    scene.postRender.addEventListener(() => {
      if (document.hidden) return
      frames += 1
      const now = performance.now()
      const interval = now - lastFrame
      lastFrame = now
      worst = Math.max(worst, interval)
      if (interval >= 100) over100ms += 1
      const elapsed = now - fpsStart
      if (elapsed < 1000) return
      updates.metrics({
        fps: elapsed < 3000 ? Math.round(frames * 1000 / elapsed) : null,
        globeTiles,
        buildingTiles,
        worstFrameMs: Math.round(worst),
        over100ms,
      })
      fpsStart = now
      frames = 0
      worst = over100ms = 0
    }),
    scene.renderError.addEventListener(() => updates.renderError()),
  )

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
      removeListeners.push(provider.errorEvent.addEventListener(() => updates.layer('terrain', 'tile-error')))
      viewer.terrainProvider = provider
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
        tileset.tileFailed.addEventListener(() => updates.layer('buildings', 'tile-error')),
      )
      if (updates.buildingVisible) {
        const remove = tileset.tileVisible.addEventListener(() => {
          updates.buildingVisible?.()
          remove()
        })
        removeListeners.push(remove)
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
    destroy() {
      disposed = true
      removeListeners.forEach((remove) => remove())
      viewer.destroy()
    },
  }
}
