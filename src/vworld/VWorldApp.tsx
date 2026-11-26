import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { TestViewControls } from '../TestViewControls'
import { testHeights, testSites } from '../rendering/testViews'
import type { TestHeight, TestSite } from '../rendering/testViews'
import { readCheckpoint } from './frame'
import type { FrameEvent, SceneSnapshot } from './frame'

const keyConfigured = __VWORLD_KEY_CONFIGURED__
const layerNames = {
  imagery: 'VWorld 항공영상',
  terrain: 'VWorld 3D 지형',
  buildings: '전체 입체모형 · LoD1~4',
  realistic: '실감영상',
  trees: '가로수',
} as const
const layerStatus = {
  configured: '구성됨',
  hidden: '숨김',
  unavailable: '목록에 없음',
  unverified: '확인되지 않음',
  error: '구성 오류',
} as const
const viewLabels: Record<SceneSnapshot['view'], string> = {
  overview: '상공 진단 시점',
  sampling: 'VWorld 지표면 높이 조회 중',
  moving: '카메라 이동 중',
  ready: 'AGL 시점 적용',
  error: 'AGL 시점 적용 실패',
}
const errorMessages = {
  configuration: 'VWorld API 키를 확인해 주세요.',
  sdk: 'VWorld SDK를 열 수 없습니다. API 키, 등록 주소, 네트워크를 확인하세요.',
  initialization: 'VWorld 3D 장면 초기화에 실패했습니다. 등록 주소와 WebGL 상태를 확인하세요.',
  rendering: 'VWorld 3D 렌더링이 중단됐습니다.',
  timeout: 'VWorld SDK의 응답 시간이 초과됐습니다.',
} as const

export default function VWorldApp() {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [site, setSite] = useState<TestSite>(testSites[0])
  const [height, setHeight] = useState<TestHeight>(testHeights[1])
  const selection = useRef<{ site: TestSite; height: TestHeight }>({ site: testSites[0], height: testHeights[1] })
  const [attempt, setAttempt] = useState(0)
  const [connection, setConnection] = useState<'loading' | 'ready' | keyof typeof errorMessages>('loading')
  const [scene, setScene] = useState<SceneSnapshot | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const [checkpointMessage, setCheckpointMessage] = useState('')

  useEffect(() => {
    function readFullscreen() {
      setFullscreen(document.fullscreenElement !== null)
    }
    document.addEventListener('fullscreenchange', readFullscreen)
    return () => document.removeEventListener('fullscreenchange', readFullscreen)
  }, [])

  useEffect(() => {
    if (!keyConfigured) return
    const timeout = window.setTimeout(() => setConnection('timeout'), 35000)

    function receive(event: MessageEvent<FrameEvent>) {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return
      const received = event.data
      if (received?.kind === 'vworld-ready') {
        window.clearTimeout(timeout)
        setConnection('ready')
        const next = selection.current
        frameRef.current.contentWindow?.vfrVWorldFrame?.setView(next.site, next.height)
      } else if (received?.kind === 'vworld-status') {
        const { target } = received.scene
        const next = selection.current
        if (target && (target.siteId !== next.site.id || target.heightId !== next.height.id)) return
        setScene(received.scene)
      } else if (received?.kind === 'vworld-error') {
        window.clearTimeout(timeout)
        setConnection(received.code)
      }
    }

    window.addEventListener('message', receive)
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('message', receive)
    }
  }, [attempt])

  const ready = keyConfigured && connection === 'ready'
  const failure = keyConfigured && connection !== 'loading' && connection !== 'ready'

  function selectView(nextSite: TestSite, nextHeight: TestHeight) {
    if (site === nextSite && height === nextHeight && scene?.view !== 'error') return
    selection.current = { site: nextSite, height: nextHeight }
    setSite(nextSite)
    setHeight(nextHeight)
    setScene((previous) => previous && { ...previous, view: 'sampling', lastMoveFps: null })
    frameRef.current?.contentWindow?.vfrVWorldFrame?.setView(nextSite, nextHeight)
  }

  function retry() {
    setConnection('loading')
    setScene(null)
    setCheckpointMessage('')
    setAttempt((previous) => previous + 1)
  }

  async function toggleFullscreen() {
    setFullscreenError(false)
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setFullscreenError(true)
    }
  }

  function addCheckpoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const point = readCheckpoint(
      String(fields.get('name') ?? ''),
      String(fields.get('lat') ?? ''),
      String(fields.get('lon') ?? ''),
    )
    if (!point) {
      setCheckpointMessage('이름과 유효한 위도·경도를 입력하세요.')
      return
    }
    try {
      const frame = frameRef.current?.contentWindow?.vfrVWorldFrame
      if (!frame) {
        setCheckpointMessage('지도 연결을 확인하세요.')
        return
      }
      frame.setCheckpoint(point)
      setCheckpointMessage('체크포인트를 지도에 추가했습니다.')
    } catch {
      setCheckpointMessage('체크포인트를 표시하지 못했습니다.')
    }
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><i /></span>
          <h1>VFR Flight Visualizer</h1>
        </div>
        <nav className="renderer-nav" aria-label="렌더러">
          <a href="./index.html">Cesium ion</a>
          <span className="header-label" aria-current="page">VWorld 테스트</span>
          <button type="button" aria-pressed={fullscreen} onClick={() => { void toggleFullscreen() }}>
            {fullscreen ? '전체화면 종료' : '전체화면'}
          </button>
        </nav>
      </header>

      <main className="workspace">
        <section className="viewport" aria-label="VWorld 3D 지도">
          {keyConfigured && !failure && (
            <iframe key={attempt} ref={frameRef} className="vworld-frame" src="./vworld-map.html" title="VWorld WebGL 3D API 지도" />
          )}
          <div className="viewport-heading">
            <h2>{site.name}</h2>
            <p>{site.latitude.toFixed(6)}° N / {site.longitude.toFixed(6)}° E</p>
          </div>
          {!keyConfigured && (
            <div className="viewport-message vworld-notice" role="status">
              <strong>VWorld API 키가 필요합니다.</strong>
              <p><code>.env.local</code>에 <code>VITE_VWORLD_API_KEY</code>를 설정하고 서버를 다시 시작하세요.</p>
              <a href="https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s001.do" target="_blank" rel="noreferrer">공식 인증키 발급 안내</a>
            </div>
          )}
          {keyConfigured && connection === 'loading' && (
            <p className="viewport-message" role="status">VWorld 3D 장면을 여는 중</p>
          )}
          {failure && (
            <div className="viewport-message vworld-notice">
              <p role="alert">{errorMessages[connection]}</p>
              <button type="button" onClick={retry}>다시 연결</button>
            </div>
          )}
          {ready && (
            <p className="view-label" role="status">
              {scene ? viewLabels[scene.view] : '카메라 초기화 중'}
              {scene?.view === 'ready' && ` · 목표 ${height.meters} m AGL`}
            </p>
          )}
        </section>

        <aside className="sidebar" aria-label="VWorld 렌더링 설정">
          <TestViewControls
            site={site}
            height={height}
            siteDisabled={!ready}
            heightDisabled={!ready}
            onSite={(next) => selectView(next, height)}
            onHeight={(next) => selectView(site, next)}
          />

          <section className="panel">
            <h2>VWorld 지도 데이터</h2>
            <dl className="layer-list">
              {(Object.keys(layerNames) as Array<keyof typeof layerNames>).map((id) => {
                const status = scene?.layers.find((layer) => layer.id === id)?.status
                const toggle = (id === 'buildings' || id === 'realistic' || id === 'trees') &&
                  (status === 'configured' || status === 'hidden')
                return (
                  <div key={id}>
                    <dt>{layerNames[id]}</dt>
                    <dd data-status={status === 'configured' ? 'ready' : status}>
                      {ready && toggle ? (
                        <button
                          type="button"
                          aria-label={`${layerNames[id]} 표시`}
                          aria-pressed={status === 'configured'}
                          onClick={() => frameRef.current?.contentWindow?.vfrVWorldFrame?.setLayer(id, status === 'hidden')}
                        >
                          {layerStatus[status]}
                        </button>
                      ) : status && ready ? layerStatus[status] : '검증 대기'}
                    </dd>
                  </div>
                )
              })}
            </dl>
            <p className="metadata">지도 출처 · 공간정보 오픈플랫폼(브이월드)</p>
          </section>

          <section className="panel">
            <h2>실제 카메라</h2>
            {scene?.camera && ready ? (
              <dl className="camera-reading">
                <div><dt>위도 / 경도</dt><dd>{scene.camera.latitude.toFixed(6)} / {scene.camera.longitude.toFixed(6)}</dd></div>
                <div><dt>타원체 높이 / AGL</dt><dd>{scene.camera.ellipsoidMeters.toFixed(2)} m / {scene.camera.aglMeters?.toFixed(2) ?? '—'} m</dd></div>
                <div><dt>방위 / 피치 / 롤</dt><dd>{scene.camera.heading.toFixed(1)}° / {scene.camera.pitch.toFixed(1)}° / {scene.camera.roll.toFixed(1)}°</dd></div>
                <div><dt>수평 / 수직 시야각</dt><dd>{scene.camera.horizontalFov?.toFixed(1) ?? '—'}° / {scene.camera.verticalFov?.toFixed(1) ?? '—'}°</dd></div>
              </dl>
            ) : <p className="metadata">카메라 데이터 대기</p>}
            {scene?.view === 'error' && ready && (
              <p className="configuration-note">지형 높이를 확인하지 못했습니다. 현재 지점이나 높이를 다시 선택하세요.</p>
            )}
          </section>

          <section className="panel">
            <h2>렌더링 성능</h2>
            <dl className="performance-list">
              <div><dt>현재 FPS</dt><dd>{ready ? scene?.fps ?? '—' : '—'}</dd></div>
              <div><dt>직전 이동 FPS</dt><dd>{ready ? scene?.lastMoveFps ?? '—' : '—'}</dd></div>
              <div><dt>지형·영상 대기</dt><dd>{ready ? scene?.globeTiles ?? '—' : '—'}</dd></div>
            </dl>
            {ready && scene?.globeSettled !== null && scene?.globeSettled !== undefined && (
              <p className="metadata">{scene.globeSettled ? '현재 시야의 지형·영상 대기열 정리됨' : '현재 시야의 지형·영상 로딩 중'}</p>
            )}
            {fullscreenError && <p className="configuration-note" role="alert">이 브라우저에서 전체화면을 열 수 없습니다.</p>}
          </section>

          <details className="panel checkpoint-test">
            <summary>체크포인트 표시 테스트</summary>
            <form onSubmit={addCheckpoint}>
              <label>이름<input name="name" required maxLength={80} defaultValue="테스트 체크포인트" /></label>
              <label>위도<input name="lat" type="number" required min="-90" max="90" step="any" /></label>
              <label>경도<input name="lon" type="number" required min="-180" max="180" step="any" /></label>
              <button type="submit" disabled={!ready}>표시</button>
              <button type="button" disabled={!ready} onClick={() => {
                frameRef.current?.contentWindow?.vfrVWorldFrame?.setCheckpoint(null)
                setCheckpointMessage('')
              }}>지우기</button>
              {checkpointMessage && <p className="metadata" role="status">{checkpointMessage}</p>}
            </form>
          </details>
        </aside>
      </main>
    </div>
  )
}
