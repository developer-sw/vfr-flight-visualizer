import { useEffect, useRef, useState } from 'react'
import { FlightPlaybackEngine, playbackRates } from '../playback/FlightPlaybackEngine'
import { PilotCamera, type PilotReading, type PilotRenderer } from './camera'
import { createPilotRenderer } from './cesiumCamera'
import { readEgm96 } from './height'
import { defaultPresentation, type PresentationPhase, type PresentationSettings } from './presentation'
import type { LayerId, LayerStatus, SceneMetrics } from '../rendering/mapStatus'
import type { RouteGuide } from '../playback/timeline'
import type { CheckpointMode } from './checkpoints'
import { CheckpointControls } from './CheckpointControls'
import { customPlanId, readAppliedPlan, samples } from '../editor/planFiles'

const token = import.meta.env.VITE_CESIUM_ION_TOKEN?.trim() ?? ''
const initial = token ? 'loading' : 'missing-token'
const layerLabels = { imagery: '항공영상', terrain: '지형', buildings: '건물' }
const labels = { ready: '연결됨', loading: '연결 중', 'missing-token': '토큰 필요', error: '연결 실패', 'tile-error': '타일 오류' }
const states = { idle: '준비 중', ready: '준비', playing: '재생 중', paused: '일시정지', completed: '완료', error: '계획 오류' }
const phases: Record<PresentationPhase, string> = {
  'ground-start': '출발 지상', 'departure-animation': '이륙 연출', 'route-playback': '계획 경로',
  'arrival-animation': '착륙 연출', 'ground-end': '도착 지상',
}

function appliedPlan() {
  try { return readAppliedPlan(sessionStorage) }
  catch { return { plan: null, error: '이 탭의 적용 계획을 읽을 수 없습니다.' } }
}

export function PilotApp() {
  const [engine] = useState(() => new FlightPlaybackEngine())
  const host = useRef<HTMLDivElement>(null)
  const session = useRef<PilotCamera | null>(null)
  const rendererRef = useRef<PilotRenderer | null>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const [applied] = useState(appliedPlan)
  const requested = new URLSearchParams(location.search).get('plan')
  const [plan, setPlan] = useState<string>(requested === customPlanId && applied.plan ? customPlanId : samples[0].id)
  const [loaded, setLoaded] = useState('')
  const [planError, setPlanError] = useState('')
  const [fatal, setFatal] = useState('')
  const [geoidError, setGeoidError] = useState(false)
  const [explore, setExplore] = useState(false)
  const [reading, setReading] = useState<PilotReading | null>(null)
  const [layers, setLayers] = useState<Record<LayerId, LayerStatus>>({ imagery: initial, terrain: initial, buildings: initial })
  const [metrics, setMetrics] = useState<SceneMetrics>({ fps: null, globeTiles: null, buildingTiles: null })
  const [buildingsSeen, setBuildingsSeen] = useState(false)
  const [presentation, setPresentation] = useState(defaultPresentation)
  const [leg, setLeg] = useState('')
  const [legIds, setLegIds] = useState<string[]>([])
  const [guide, setGuide] = useState<RouteGuide | null>(null)
  const [checkpointMode, setCheckpointMode] = useState<CheckpointMode>('major')

  useEffect(() => {
    const abort = new AbortController()
    let renderer: PilotRenderer | undefined
    let pilot: PilotCamera | undefined
    queueMicrotask(() => {
      if (abort.signal.aborted || !host.current) return
      try {
        renderer = createPilotRenderer(host.current, token, {
          layer: (id, status) => setLayers((prev) => prev[id] === status ? prev : { ...prev, [id]: status }),
          metrics: setMetrics, buildingVisible: () => setBuildingsSeen(true),
          renderError: () => setFatal('지도 렌더링이 중단되었습니다. 새로고침해 다시 시도하세요.'),
        })
        rendererRef.current = renderer
        pilot = new PilotCamera(engine, renderer, setReading)
        pilot.planChanged()
        session.current = pilot
        pilot.connect()
        void fetch('./egm96_15.gtx', { signal: abort.signal }).then(async (response) => {
          if (!response.ok) throw new Error()
          const grid = readEgm96(await response.arrayBuffer())
          if (!abort.signal.aborted && pilot) pilot.geoid = grid
        }).catch(() => { if (!abort.signal.aborted) setGeoidError(true) })
      } catch {
        setFatal('3D 장면 초기화 실패. Chrome의 WebGL 2와 그래픽 가속을 확인하세요.')
      }
    })
    function visibility() { if (document.hidden) session.current?.pause() }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      abort.abort()
      document.removeEventListener('visibilitychange', visibility)
      pilot?.destroy()
      renderer?.destroy()
      rendererRef.current = null
      session.current = null
    }
  }, [engine])

  useEffect(() => {
    const abort = new AbortController()
    async function readPlan(): Promise<unknown> {
      if (plan === customPlanId) return applied.plan
      const response = await fetch('./samples/' + plan + '.json', { signal: abort.signal })
      if (!response.ok) throw new Error()
      return response.json()
    }
    void readPlan().then(data => {
      if (abort.signal.aborted) return
      const result = engine.load(data)
      session.current?.planChanged()
      session.current?.refresh()
      const routeGuide = engine.getRouteGuide()
      setGuide(routeGuide)
      setCheckpointMode(routeGuide?.showLabels ? 'major' : 'hidden')
      const ids = engine.getLegIds()
      setLegIds(ids)
      setLeg(ids[0] ?? '')
      setLoaded(plan)
      setPlanError(result.issues.filter((i) => i.severity === 'error').map((i) => i.message).join(' '))
    }).catch(() => { if (!abort.signal.aborted) setPlanError('가상 계획을 불러올 수 없습니다.') })
    return () => abort.abort()
  }, [plan, engine, applied])

  const snap = reading?.snapshot
  const camera = reading?.camera
  const altitude = snap?.plannedAltitude
  const state = reading?.state ?? 'idle'
  const currentLeg = snap?.leg?.id
  const currentLegIndex = currentLeg ? legIds.indexOf(currentLeg) : -1
  const ready = !!token && !fatal && !planError && loaded === plan && !explore && !!reading?.applied &&
    [layers.imagery, layers.terrain].every((s) => s === 'ready' || s === 'tile-error')
  const message = fatal || planError || (!token && '실제 지도 재생에는 Cesium ion 토큰이 필요합니다.') ||
    (altitude?.reference === 'AMSL' && geoidError && 'EGM96 격자 오류 · AMSL 카메라 적용 보류') || reading?.message
  const data = (name: string, value: string) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>
  function updatePresentation(change: Partial<PresentationSettings>) {
    const settings = { ...presentation, ...change }
    setPresentation(settings)
    session.current?.configure(settings)
  }
  return <main className="pilot-screen">
    <div className="cesium-host" ref={host} aria-label="3D 재생 지도"
      onPointerDown={(e) => {
        if (explore || e.button !== 0 || !(e.target instanceof HTMLCanvasElement)) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
      }}
      onPointerMove={(e) => {
        const p = drag.current
        if (!p || p.id !== e.pointerId) return
        session.current?.look(e.clientX - p.x, e.clientY - p.y)
        p.x = e.clientX
        p.y = e.clientY
      }}
      onLostPointerCapture={() => { drag.current = null }}
    />
    <aside className="panel pilot-panel">
      <nav className="renderer-nav"><a href="./?mode=editor">계획 편집</a><a href="./">Cesium 테스트</a><a href="./vworld.html">VWorld 테스트</a></nav>
      <h1>1인칭 자동 재생</h1>
      <label>가상 계획 <select value={plan} onChange={(e) => {
        session.current?.pause()
        if (explore) {
          session.current?.explore(false)
          setExplore(false)
        }
        setGuide(null)
        setPlanError('')
        setLoaded('')
        setPlan(e.target.value)
      }}>
        {samples.map(sample => <option key={sample.id} value={sample.id}>{sample.label}</option>)}
        {applied.plan && <option value={customPlanId}>{applied.plan.name} · 사용자 계획</option>}
      </select></label>
      <p className="metadata">교육 발표용 시각화 · 실제 항법에 사용할 수 없습니다.</p>
      {message && <p className="pilot-error" role="alert">{message}</p>}
      {requested === customPlanId && !applied.plan && <p className="metadata" role="status">
        {applied.error || '이 탭에 적용된 사용자 계획이 없어 가상 샘플을 표시합니다.'}
      </p>}
      <div className="pilot-buttons">
        <button disabled={!ready || state === 'playing'} onClick={() => session.current?.play()}>
          {state === 'paused' ? '재개' : '재생'}</button>
        <button disabled={state !== 'playing'} onClick={() => session.current?.pause()}>일시정지</button>
        <button disabled={loaded !== plan} onClick={() => session.current?.reset()}>초기화</button>
      </div>
      <div className="pilot-buttons">
        <select aria-label="재생 구간" value={leg} onChange={(e) => setLeg(e.target.value)}>
          {legIds.map((id, index) => {
            const range = guide?.legs.get(id)
            return <option key={id} value={id}>{guide && range && plan === customPlanId
              ? (index + 1) + '. ' + guide.visits[range.first].waypoint.name + ' → ' + guide.visits[range.last].waypoint.name
              : id}</option>
          })}
        </select>
        <button disabled={!leg || !token || !!fatal || !!planError || loaded !== plan || explore}
          onClick={() => session.current?.playLeg(leg)}>구간 재생</button>
      </div>
      <label htmlFor="pilot-time">재생 위치 <output>{(snap?.elapsedSeconds ?? 0).toFixed(1)} / {snap?.totalSeconds ?? 0} s</output>
        <input id="pilot-time" type="range" min="0" max={snap?.totalSeconds || 1} step="any" value={snap?.elapsedSeconds ?? 0}
          disabled={loaded !== plan || explore} onChange={(e) => session.current?.seekFromSlider(e.currentTarget.valueAsNumber)} />
      </label>
      <label>배속 <select value={snap?.speedMultiplier ?? 1}
        onChange={(e) => session.current?.setSpeed(Number(e.target.value))}>
        {playbackRates.map((rate) => <option key={rate} value={rate}>{rate}×</option>)}
      </select></label>
      <CheckpointControls guide={guide} snapshot={snap} renderer={rendererRef} mode={checkpointMode}
        onMode={setCheckpointMode} canSeek={!explore && loaded === plan}
        onSeek={seconds => session.current?.seekFromSlider(seconds)} />
      <fieldset className="pilot-cues" disabled={state === 'playing' || state === 'paused'}>
        <legend>발표용 지상 연출</legend>
        <label><input type="checkbox" checked={presentation.departure}
          onChange={(e) => updatePresentation({ departure: e.target.checked })} /> 이륙 연출</label>
        <label><input type="checkbox" checked={presentation.arrival}
          onChange={(e) => updatePresentation({ arrival: e.target.checked })} /> 착륙 연출</label>
        <label>지상 카메라 <select value={presentation.groundAglMeters}
          onChange={(e) => updatePresentation({ groundAglMeters: Number(e.target.value) })}>
          {[1, 2.5, 5, 10].map(m => <option key={m} value={m}>{m} m AGL</option>)}
        </select></label>
        <label>이륙 길이 <select value={presentation.departureSeconds}
          onChange={(e) => updatePresentation({ departureSeconds: Number(e.target.value) })}>
          {[2, 3, 5, 8, 10].map(s => <option key={s} value={s}>{s}초</option>)}
        </select></label>
        <label>착륙 길이 <select value={presentation.arrivalSeconds}
          onChange={(e) => updatePresentation({ arrivalSeconds: Number(e.target.value) })}>
          {[2, 3, 5, 8, 10].map(s => <option key={s} value={s}>{s}초</option>)}
        </select></label>
      </fieldset>
      <dl className="camera-reading">
        {data('상태', explore ? '지도 탐색' : states[state])}
        {data('현재 구간', plan === customPlanId && currentLegIndex >= 0 ? '구간 ' + (currentLegIndex + 1) : currentLeg ?? '—')}
        {data('계획 고도', altitude ? altitude.value.toFixed(1) + ' m ' + altitude.reference : '—')}
        {data('카메라 위도·경도', camera ? camera.latitude.toFixed(6) + ', ' + camera.longitude.toFixed(6) : '—')}
        {data('카메라 타원체 높이', camera ? camera.ellipsoidMeters.toFixed(1) + ' m' : '—')}
        {data('지형 타원체 높이', reading?.ground === undefined ? '—' : reading.ground.toFixed(1) + ' m')}
        {data('방위 / 피치', camera ? camera.heading.toFixed(1) + '° / ' + camera.pitch.toFixed(1) + '°' : '—')}
      </dl>
      <dl className="camera-reading">
        {data('시각적 단계', reading ? phases[reading.phase] : '—')}
        {data('연출 시간', reading?.animation ?
          reading.animation.seconds.toFixed(1) + ' / ' + reading.animation.totalSeconds + ' s' : '—')}
      </dl>
      {altitude?.reference === 'AMSL' && <p className="metadata">AMSL의 타원체 높이 변환에는 EGM96 근사값을 사용합니다.</p>}
      <div className="pilot-buttons">
        <button disabled={explore} onClick={() => session.current?.center()}>정면 복귀</button>
        <button aria-pressed={explore} onClick={() => {
          session.current?.explore(!explore)
          setExplore(!explore)
        }}>{explore ? '조종사 시점' : '지도 탐색'}</button>
        <button onClick={() => { void (document.fullscreenElement ? document.exitFullscreen() :
          document.documentElement.requestFullscreen()).catch(() => {}) }}>전체화면</button>
      </div>
      <p className="metadata">지도에서 드래그하면 시선을 돌릴 수 있습니다.</p>
      <dl className="camera-reading">
        {(Object.keys(layers) as LayerId[]).map((id) => data(layerLabels[id], labels[layers[id]]))}
        {data('건물 타일 관측', buildingsSeen ? '렌더링 확인' : '대기')}
        {data('FPS', String(metrics.fps ?? '—'))}
        {data('최장 프레임 / 100 ms 이상', (metrics.worstFrameMs ?? '—') + ' ms / ' + (metrics.over100ms ?? '—'))}
        {data('지형·영상 / 건물 대기', (metrics.globeTiles ?? '—') + ' / ' + (metrics.buildingTiles ?? '—'))}
      </dl>
    </aside>
  </main>
}
