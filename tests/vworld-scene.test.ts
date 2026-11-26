import { describe, expect, it, vi } from 'vitest'
import type { Viewer } from 'cesium'
import { testHeights, testSites } from '../src/rendering/testViews'
import type { SceneSnapshot } from '../src/vworld/frame'
import { createVWorldScene } from '../src/vworld/scene'

const toRadians = (degrees: number) => degrees * Math.PI / 180
const toDegrees = (radians: number) => radians * 180 / Math.PI

function mockViewer() {
  class EllipsoidTerrainProvider {
    requestTileGeometry() {}
  }

  const remove = vi.fn()
  const event = { addEventListener: vi.fn(() => remove) }
  const terrain = { requestTileGeometry: vi.fn(), availability: {} as object | undefined }
  const camera = {
    frustum: { fov: 0.5, fovy: 0.5, aspectRatio: 16 / 9 },
    positionCartographic: { latitude: 0, longitude: 0, height: 2500 },
    positionWC: { x: 0, y: 0, z: 0 },
    heading: 0, pitch: 0, roll: 0,
    cancelFlight: vi.fn(),
    flyTo: vi.fn(),
    setView: vi.fn(({ destination, orientation }) => {
      camera.positionCartographic = {
        latitude: toRadians(destination.latitude),
        longitude: toRadians(destination.longitude),
        height: destination.height,
      }
      Object.assign(camera, orientation)
    }),
  }
  const viewer = {
    camera,
    scene: {
      globe: {
        terrainProvider: terrain as typeof terrain | EllipsoidTerrainProvider,
        getHeight: vi.fn<() => number | undefined>(),
        tilesLoaded: true,
        tileLoadProgressEvent: event,
      },
      postRender: event,
      renderError: event,
      requestRenderMode: true,
      requestRender: vi.fn(),
    },
    imageryLayers: { length: 1 },
    destroy: vi.fn(),
    isDestroyed: vi.fn(() => false),
  }
  const cesium = {
    EllipsoidTerrainProvider,
    Cartographic: {
      fromDegrees: (longitude: number, latitude: number) => ({ longitude, latitude, height: 0 }),
    },
    Cartesian3: {
      fromDegrees: (longitude: number, latitude: number, height: number) => ({ longitude, latitude, height }),
    },
    Math: { toDegrees },
    sampleTerrainMostDetailed: vi.fn<() => Promise<Array<{ height: number }>>>(),
  }
  const publish = vi.fn<(snapshot: SceneSnapshot) => void>()
  const frame = createVWorldScene(
    viewer as unknown as Viewer,
    cesium as unknown as typeof import('cesium'),
    { getLayerElement: () => undefined },
    publish,
    vi.fn(),
  )
  return { viewer, terrain, cesium, frame, publish, remove }
}

describe('VWorld scene camera', () => {
  it('adds AGL to a genuine terrain sample and reads the actual camera', async () => {
    const { viewer, cesium, frame, publish } = mockViewer()
    cesium.sampleTerrainMostDetailed.mockResolvedValue([{ height: 183.45 }])
    try {
      frame.setView(testSites[1], testHeights[1])
      await vi.waitFor(() => expect(publish.mock.lastCall?.[0].view).toBe('ready'))
      expect(publish.mock.lastCall?.[0].camera).toMatchObject({
        aglMeters: expect.closeTo(152.4),
        ellipsoidMeters: expect.closeTo(335.85),
        pitch: 0, roll: 0, heading: 0,
      })

      frame.setView(testSites[1], testHeights[0])
      await vi.waitFor(() => expect(viewer.camera.flyTo).toHaveBeenCalledOnce())
      expect(viewer.camera.flyTo).toHaveBeenCalledWith(expect.objectContaining({
        destination: { longitude: testSites[1].longitude, latitude: testSites[1].latitude, height: 185.95 },
        duration: 1.8,
      }))
      expect(cesium.sampleTerrainMostDetailed).toHaveBeenCalledOnce()
    } finally {
      frame.dispose()
    }
  })

  it('falls back to rendered terrain when highest-detail availability is absent', async () => {
    const { viewer, terrain, cesium, frame, publish } = mockViewer()
    terrain.availability = undefined
    viewer.scene.globe.getHeight.mockReturnValue(20)
    try {
      frame.setView(testSites[0], testHeights[0])
      await vi.waitFor(() => expect(publish.mock.lastCall?.[0].view).toBe('ready'))
      expect(cesium.sampleTerrainMostDetailed).not.toHaveBeenCalled()
      expect(viewer.camera.setView.mock.calls[0][0].destination.height).toBe(2500)
      expect(publish.mock.lastCall?.[0].camera?.ellipsoidMeters).toBe(22.5)
      expect(publish.mock.lastCall?.[0].camera?.aglMeters).toBe(2.5)
    } finally {
      frame.dispose()
    }
  })

  it('rejects ellipsoid-only terrain and releases outstanding requests on disposal', async () => {
    const { viewer, cesium, frame, publish, remove } = mockViewer()
    viewer.scene.globe.terrainProvider = new cesium.EllipsoidTerrainProvider()
    viewer.scene.globe.getHeight.mockReturnValue(0)
    frame.setView(testSites[0], testHeights[0])
    frame.dispose()
    frame.dispose()
    await Promise.resolve()
    expect(viewer.scene.globe.getHeight).not.toHaveBeenCalled()
    expect(publish.mock.lastCall?.[0].view).toBe('sampling')
    expect(publish.mock.lastCall?.[0].camera?.aglMeters).toBeNull()
    expect(viewer.destroy).toHaveBeenCalledOnce()
    expect(remove).toHaveBeenCalledTimes(3)
  })
})
