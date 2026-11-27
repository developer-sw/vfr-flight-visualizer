import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCesiumScene } from '../src/rendering/CesiumViewer'
import { testHeights, testSites } from '../src/rendering/testViews'

const mocks = vi.hoisted(() => {
  const listenerRemoved = vi.fn()
  const event = { addEventListener: vi.fn(() => listenerRemoved) }
  const camera = { cancelFlight: vi.fn(), flyTo: vi.fn(), setView: vi.fn() }
  const viewer = {
    camera,
    destroy: vi.fn(),
    entities: { add: vi.fn(() => ({})) },
    imageryLayers: { add: vi.fn(), addImageryProvider: vi.fn() },
    scene: {
      globe: { tileLoadProgressEvent: event },
      postRender: event,
      primitives: { add: vi.fn() },
      renderError: event,
      screenSpaceCameraController: {},
    },
  }
  return {
    camera,
    createWorldImageryAsync: vi.fn(),
    createWorldTerrainAsync: vi.fn(),
    createOsmBuildingsAsync: vi.fn(),
    event,
    getGroundHeight: vi.fn(),
    listenerRemoved,
    viewer,
  }
})

vi.mock('cesium', () => ({
  Cartesian3: { fromDegrees: (longitude: number, latitude: number, height?: number) => ({ longitude, latitude, height }) },
  Color: { fromCssColorString: vi.fn(), TRANSPARENT: {} },
  ConstantPositionProperty: class {},
  createOsmBuildingsAsync: mocks.createOsmBuildingsAsync,
  createWorldImageryAsync: mocks.createWorldImageryAsync,
  createWorldTerrainAsync: mocks.createWorldTerrainAsync,
  GridImageryProvider: class {},
  HeightReference: { CLAMP_TO_GROUND: 1 },
  ImageryLayer: class {},
  Ion: {},
  IonWorldImageryStyle: { AERIAL: 2 },
  Viewer: class {
    constructor() { return mocks.viewer }
  },
}))

vi.mock('../src/rendering/TerrainService', () => ({ getGroundHeight: mocks.getGroundHeight }))

const ground = 33
const provider = { errorEvent: mocks.event }
const [groundView, lowView] = testHeights
const [taean, geumsan] = testSites
const orientation = { heading: 0, pitch: 0, roll: 0 }

function makeUpdates() {
  return { layer: vi.fn(), view: vi.fn(), metrics: vi.fn() }
}

describe('createCesiumScene', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createWorldImageryAsync.mockResolvedValue(provider)
    mocks.createWorldTerrainAsync.mockResolvedValue(provider)
    mocks.createOsmBuildingsAsync.mockResolvedValue({ loadProgress: mocks.event, tileFailed: mocks.event })
    mocks.getGroundHeight.mockResolvedValue(ground)
  })

  it.each([taean, geumsan])('uses sampled terrain and a level north-facing camera at $id', async (site) => {
    const updates = makeUpdates()
    const controller = createCesiumScene({} as HTMLElement, 'test-token', site, groundView, updates)
    const { longitude, latitude } = site

    await vi.waitFor(() => expect(updates.view).toHaveBeenLastCalledWith('ready'))
    expect(mocks.getGroundHeight).toHaveBeenCalledWith(provider, latitude, longitude)
    expect(mocks.camera.setView).toHaveBeenLastCalledWith({
      destination: { longitude, latitude, height: ground + 2.5 },
      orientation,
    })

    controller.setTestView(site, lowView)
    await vi.waitFor(() => expect(updates.view).toHaveBeenLastCalledWith('moving'))
    expect(mocks.camera.flyTo).toHaveBeenLastCalledWith(expect.objectContaining({
      destination: { longitude, latitude, height: ground + 152.4 },
      orientation,
    }))
    mocks.camera.flyTo.mock.lastCall?.[0].complete()
    expect(updates.view).toHaveBeenLastCalledWith('ready')
    controller.destroy()
  })

  it('reports a failed terrain provider while imagery and buildings can still initialize', async () => {
    mocks.createWorldTerrainAsync.mockRejectedValueOnce(new Error('Unauthorized'))
    const updates = makeUpdates()
    const controller = createCesiumScene({} as HTMLElement, 'test-token', taean, groundView, updates)

    await vi.waitFor(() => expect(updates.layer).toHaveBeenCalledWith('terrain', 'error'))
    expect(updates.layer).toHaveBeenCalledWith('imagery', 'ready')
    expect(updates.layer).toHaveBeenCalledWith('buildings', 'ready')
    expect(mocks.getGroundHeight).not.toHaveBeenCalled()
    expect(mocks.camera.setView).toHaveBeenCalledTimes(1)
    expect(mocks.camera.flyTo).not.toHaveBeenCalled()
    controller.destroy()
  })

  it('allocates a diagnostic imagery layer only for the token-free overview', async () => {
    const withToken = createCesiumScene({} as HTMLElement, 'test-token', taean, groundView, makeUpdates())
    await vi.waitFor(() => expect(mocks.viewer.imageryLayers.add).toHaveBeenCalledOnce())
    expect(mocks.viewer.imageryLayers.addImageryProvider).not.toHaveBeenCalled()
    withToken.destroy()
    const withoutToken = createCesiumScene({} as HTMLElement, '', taean, groundView, makeUpdates())
    expect(mocks.viewer.imageryLayers.addImageryProvider).toHaveBeenCalledOnce()
    withoutToken.destroy()
  })

  it('falls back to an overview when terrain sampling rejects', async () => {
    mocks.getGroundHeight.mockRejectedValueOnce(new Error('Terrain tile failed'))
    const updates = makeUpdates()
    const controller = createCesiumScene({} as HTMLElement, 'test-token', taean, groundView, updates)

    await vi.waitFor(() => expect(updates.view).toHaveBeenLastCalledWith('error'))
    expect(mocks.camera.setView).toHaveBeenLastCalledWith({
      destination: { longitude: taean.longitude, latitude: taean.latitude, height: 65_000 },
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
    })
    expect(mocks.camera.flyTo).not.toHaveBeenCalled()
    controller.destroy()
  })

  it('ignores a terrain sample that resolves after the selected site changes', async () => {
    let finishSample!: (height: number) => void
    const staleSample = new Promise<number>((resolve) => { finishSample = resolve })
    mocks.getGroundHeight.mockReturnValueOnce(staleSample)
    const updates = makeUpdates()
    const controller = createCesiumScene({} as HTMLElement, 'test-token', taean, groundView, updates)

    await vi.waitFor(() => expect(mocks.getGroundHeight).toHaveBeenCalledTimes(1))
    controller.setTestView(geumsan, lowView)
    await vi.waitFor(() => expect(updates.view).toHaveBeenLastCalledWith('ready'))
    const cameraCalls = mocks.camera.setView.mock.calls.length
    finishSample(1000)
    await staleSample

    expect(mocks.camera.setView).toHaveBeenCalledTimes(cameraCalls)
    expect(mocks.camera.flyTo).not.toHaveBeenCalled()
    expect(mocks.camera.setView).toHaveBeenLastCalledWith({
      destination: { longitude: geumsan.longitude, latitude: geumsan.latitude, height: ground + 152.4 },
      orientation,
    })
    controller.destroy()
    expect(mocks.listenerRemoved).toHaveBeenCalledTimes(mocks.event.addEventListener.mock.calls.length)
    expect(mocks.viewer.destroy).toHaveBeenCalledOnce()
  })
})
