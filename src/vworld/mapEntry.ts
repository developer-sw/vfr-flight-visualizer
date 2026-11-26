import type { Viewer } from 'cesium'
import { testHeights, testSites } from '../rendering/testViews'
import type { FrameEvent } from './frame'
import type { VWorldLayerMap } from './layers'
import { createVWorldScene } from './scene'

interface SDKMap extends VWorldLayerMap {
  setOption(options: {
    mapId: string
    initPosition: object
    logo: boolean
    navigation: boolean
  }): void
  start(): void
}

interface SDKGlobals extends Window {
  vw?: {
    Map: new () => SDKMap
    CameraPosition: new (position: object, direction: object) => object
    CoordZ: new (longitude: number, latitude: number, height: number) => object
    Direction: new (heading: number, pitch: number, roll: number) => object
    ws3dInitCallBack?: () => void
  }
  ws3d?: { viewer?: Viewer }
  Cesium?: typeof import('cesium')
}

function report(event: FrameEvent) {
  if (window.parent !== window) {
    window.parent.postMessage(event, window.location.origin)
  } else if (event.kind === 'vworld-error') {
    const notice = document.createElement('p')
    notice.style.cssText = 'color: #eaf2f4; padding: 1rem; font-family: sans-serif;'
    notice.textContent = event.code === 'configuration'
      ? 'VWorld API 키가 필요합니다.'
      : 'VWorld 3D 지도를 열 수 없습니다. 테스트 화면에서 연결 상태를 확인하세요.'
    document.getElementById('vworld-map')?.append(notice)
  }
}

function start() {
  if (!__VWORLD_KEY_CONFIGURED__) {
    report({ kind: 'vworld-error', code: 'configuration' })
    return
  }

  const globals = window as SDKGlobals
  const sdk = globals.vw
  if (!sdk?.Map || !sdk.CameraPosition || !sdk.CoordZ || !sdk.Direction) {
    report({ kind: 'vworld-error', code: 'sdk' })
    return
  }

  let scene: ReturnType<typeof createVWorldScene> | undefined
  let stopped = false
  const previousCallback = sdk.ws3dInitCallBack

  function dispose() {
    if (stopped) return
    stopped = true
    clearTimeout(timeout)
    window.removeEventListener('pagehide', dispose)
    if (sdk?.ws3dInitCallBack === onReady) sdk.ws3dInitCallBack = previousCallback
    delete window.vfrVWorldFrame
    if (scene) {
      scene.dispose()
    } else {
      const viewer = globals.ws3d?.viewer
      if (viewer && !viewer.isDestroyed?.()) viewer.destroy?.()
    }
  }

  function fail(code: 'initialization' | 'rendering') {
    if (stopped) return
    report({ kind: 'vworld-error', code })
    dispose()
  }

  function onReady() {
    if (stopped || scene) return
    const viewer = globals.ws3d?.viewer
    const cesium = globals.Cesium
    if (!viewer || !cesium) return
    try {
      scene = createVWorldScene(
        viewer,
        cesium,
        map,
        (snapshot) => report({ kind: 'vworld-status', scene: snapshot }),
        () => queueMicrotask(() => fail('rendering')),
      )
      window.vfrVWorldFrame = scene
      clearTimeout(timeout)
      report({ kind: 'vworld-ready' })
      if (window.parent === window) scene.setView(testSites[0], testHeights[1])
    } catch {
      fail('initialization')
    }
  }

  const timeout = window.setTimeout(() => fail('initialization'), 25000)
  window.addEventListener('pagehide', dispose, { once: true })
  let map: SDKMap
  try {
    map = new sdk.Map()
    sdk.ws3dInitCallBack = onReady
    const site = testSites[0]
    map.setOption({
      mapId: 'vworld-map',
      initPosition: new sdk.CameraPosition(
        new sdk.CoordZ(site.longitude, site.latitude, 1600),
        new sdk.Direction(0, -90, 0),
      ),
      logo: true,
      navigation: false,
    })
    map.start()
  } catch {
    fail('initialization')
  }
}

start()
