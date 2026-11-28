import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { FlightPlaybackEngine, playbackRates } from '../playback/FlightPlaybackEngine'
import { PilotCamera, type PilotReading } from './camera'
import { parseQuality, profiles, qualityKey, readQuality, type GraphicsQuality } from '../rendering/graphicsQuality'
import { createPilotRenderer } from './cesiumCamera'
import { readEgm96 } from './height'
import { defaultPresentation, type PresentationPhase, type PresentationSettings } from './presentation'
import type { LayerId, LayerStatus, SceneMetrics } from '../rendering/mapStatus'
import type { RouteGuide } from '../playback/timeline'
import { checkpointProgress, type CheckpointMode } from './checkpoints'
import { CheckpointControls, useCheckpointMarkers } from './CheckpointControls'
import { customPlanId, readAppliedPlan, samples, storeAppliedPlan } from '../editor/planFiles'
import { CockpitFrame } from './CockpitFrame'
import { presentationAltitude, presentationShortcut, timelineLayout } from './presentationUi'
import { RouteMiniMap } from './RouteMiniMap'
import { MapPreparationNotice } from './MapPreparationNotice'
import { PresentationControls } from '../PresentationControls'
import type { PlaybackSettings } from '../domain/flightPlan'
import { useMapPreparation } from './useMapPreparation'
import { editorUrl, mapDiagnosticsUrl } from '../navigation'

const token = import.meta.env.VITE_CESIUM_ION_TOKEN?.trim() ?? ''
const initial = token ? 'loading' : 'missing-token'
const initialLayers: Record<LayerId, LayerStatus> = { imagery: initial, terrain: initial, buildings: initial }
const initialMetrics: SceneMetrics = { fps: null, globeTiles: null, buildingTiles: null }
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

interface MapRetry {
  plan: string
  presentation: PresentationSettings
}

export function PilotApp() {
  const [engine] = useState(() => new FlightPlaybackEngine())
  const host = useRef<HTMLDivElement>(null)
  const session = useRef<PilotCamera | null>(null)
  const [activeRenderer, setActiveRenderer] = useState<ReturnType<typeof createPilotRenderer> | null>(null)
  const [quality, setQuality] = useState(readQuality)
  const currentQuality = useEffectEvent(() => quality)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const [applied] = useState(appliedPlan)
  const [retryContext] = useState(() => history.state?.pilotMapRetry as MapRetry | undefined)
  const customPlan = useRef(applied.plan)
  const requested = new URLSearchParams(location.search).get('plan')
  const [plan, setPlan] = useState<string>(() => {
    const preferred = retryContext?.plan ?? requested
    if (preferred === customPlanId && applied.plan) return customPlanId
    return samples.find(item => item.id === preferred)?.id ?? samples[0].id
  })
  const [loaded, setLoaded] = useState('')
  const [settingsNotice, setSettingsNotice] = useState('')
  const [planError, setPlanError] = useState('')
  const [fatal, setFatal] = useState('')
  const [geoidError, setGeoidError] = useState(false)
  const [explore, setExplore] = useState(false)
  const [reading, setReading] = useState<PilotReading | null>(null)
  const [layers, setLayers] = useState(initialLayers)
  const [metrics, setMetrics] = useState(initialMetrics)
  const [buildingsSeen, setBuildingsSeen] = useState(false)
  const [presentation, setPresentation] = useState(retryContext?.presentation ??
    (plan === customPlanId ? applied.plan?.playbackSettings.presentation : undefined) ?? defaultPresentation)
  const [leg, setLeg] = useState('')
  const [legIds, setLegIds] = useState<string[]>([])
  const [guide, setGuide] = useState<RouteGuide | null>(null)
  const [checkpointMode, setCheckpointMode] = useState<CheckpointMode>('major')
  const [planTitle, setPlanTitle] = useState('')
  const [presenting, setPresenting] = useState(false)
  const [panel, setPanel] = useState<'settings' | 'diagnostics' | null>(null)
  const [cockpit, setCockpit] = useState(true)
  const [showHud, setShowHud] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const [showMinimap, setShowMinimap] = useState(true)
  const [mapAttempt, setMapAttempt] = useState(0)
  const [viewRevision, setViewRevision] = useState(0)
  const [acceptedMap, setAcceptedMap] = useState('')
  const [arrivalRevision, setArrivalRevision] = useState(0)
  const lastPlaybackState = useRef<PilotReading['state']>('idle')
  const configurePilot = useEffectEvent((pilot: PilotCamera) => pilot.configure(presentation))
  useEffect(() => {
    if (history.state?.pilotMapRetry) history.replaceState({ ...history.state, pilotMapRetry: undefined }, '')
  }, [])

  useEffect(() => {
    const abort = new AbortController()
    let renderer: ReturnType<typeof createPilotRenderer> | undefined
    let pilot: PilotCamera | undefined
    queueMicrotask(() => {
      if (abort.signal.aborted || !host.current) return
      try {
        renderer = createPilotRenderer(host.current, token, {
          observeTiles: true,
          layer: (id, status) => setLayers((prev) => prev[id] === status ? prev : { ...prev, [id]: status }),
          metrics: setMetrics, buildingVisible: () => setBuildingsSeen(true),
          renderError: () => setFatal('지도 렌더링이 중단되었습니다. 새로고침해 다시 시도하세요.'),
        }, currentQuality())
        setActiveRenderer(renderer)
        pilot = new PilotCamera(engine, renderer, value => {
          if (value.state === 'completed' && lastPlaybackState.current !== 'completed') {
            setArrivalRevision(revision => revision + 1)
          }
          lastPlaybackState.current = value.state
          setReading(value)
        })
        pilot.planChanged()
        configurePilot(pilot)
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
    function visibility() { if (document.hidden) session.current?.pause('hidden') }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      abort.abort()
      document.removeEventListener('visibilitychange', visibility)
      pilot?.destroy()
      renderer?.destroy()
      session.current = null
    }
  }, [engine, mapAttempt])

  useEffect(() => {
    const abort = new AbortController()
    async function readPlan(): Promise<unknown> {
      if (plan === customPlanId) return customPlan.current
      const response = await fetch('./samples/' + plan + '.json', { signal: abort.signal })
      if (!response.ok) throw new Error()
      return response.json()
    }
    void readPlan().then(data => {
      if (abort.signal.aborted) return
      const result = engine.load(data)
      setPlanTitle(result.state !== 'error' && data !== null && typeof data === 'object' &&
        'name' in data && typeof data.name === 'string' ? data.name : '')
      session.current?.planChanged()
      session.current?.refresh()
      const routeGuide = engine.getRouteGuide()
      setGuide(routeGuide)
      setCheckpointMode((plan === customPlanId ? customPlan.current?.playbackSettings.checkpointMode : undefined) ??
        (routeGuide?.showLabels ? 'major' : 'hidden'))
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
  const progress = guide && snap ? checkpointProgress(guide, snap) : null
  useCheckpointMarkers(guide, progress, currentLeg, activeRenderer, checkpointMode)
  const current = progress && progress.current >= progress.first ? guide?.visits[progress.current].waypoint : undefined
  const next = progress && progress.next !== null ? guide?.visits[progress.next].waypoint : undefined
  const segment = currentLeg && guide?.legs.get(currentLeg)
  const segmentTitle = segment && guide
    ? guide.visits[segment.first].waypoint.name + ' → ' + guide.visits[segment.last].waypoint.name : '—'
  const total = snap?.totalSeconds ?? 0
  const elapsed = snap?.elapsedSeconds ?? 0
  const percent = (snap?.progress ?? 0) * 100
  const remaining = Math.max(0, total - elapsed)
  const speed = snap?.leg?.plannedGroundSpeed
  const viewKey = loaded === plan && !!guide ? `${plan}/${mapAttempt}/${viewRevision}` : ''
  const atDeparture = state === 'ready' && elapsed === 0
  const initialMap = useMapPreparation(viewKey, layers, metrics.tileEvidence, !!reading?.applied && !explore, atDeparture)
  const atArrival = state === 'completed' && !snap?.selectedLegId && !explore
  const arrivalMap = useMapPreparation(atArrival && viewKey ? viewKey + '/arrival/' + arrivalRevision : '',
    layers, metrics.tileEvidence, !!reading?.applied, atArrival)
  const mapReady = initialMap?.state === 'ready' || (!!viewKey && acceptedMap === viewKey)
  const ticks = useMemo(() => timelineLayout(guide, total), [guide, total])
  const ready = mapReady && !!token && !fatal && !planError && loaded === plan && !explore && !!reading?.applied &&
    [layers.imagery, layers.terrain].every((s) => s === 'ready' || s === 'tile-error')
  const message = fatal || planError || (!token && '실제 지도 재생에는 Cesium ion 토큰이 필요합니다.') ||
    (altitude?.reference === 'AMSL' && geoidError && 'EGM96 격자 오류 · AMSL 카메라 적용 보류') || reading?.message
  const data = (name: string, value: string) => <div key={name}><dt>{name}</dt><dd title={value}>{value}</dd></div>
  const canSeek = !explore && loaded === plan
  function jump(direction: 'previous' | 'next') {
    const index = progress?.[direction]
    if (canSeek && guide && index != null) session.current?.seekFromSlider(guide.visits[index].seconds)
  }
  function toggleFullscreen() {
    void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})
  }
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target
    const editing = target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
    const activatable = target instanceof Element && !!target.closest('button, a, summary')
    const action = presentationShortcut(event, editing, activatable)
    if (!action) return
    event.preventDefault()
    switch (action) {
      case 'toggle-play':
        if (state === 'playing') session.current?.pause()
        else if (ready) session.current?.play()
        break
      case 'reset': if (loaded === plan) session.current?.reset(); break
      case 'fullscreen': toggleFullscreen(); break
      case 'previous': jump('previous'); break
      case 'next': jump('next'); break
      case 'visibility': {
        const visible = !cockpit && !showHud
        setCockpit(visible)
        setShowHud(visible)
        break
      }
    }
  })
  useEffect(() => {
    function key(event: KeyboardEvent) { handleShortcut(event) }
    function resize() { setFullscreen(!!document.fullscreenElement) }
    document.addEventListener('keydown', key)
    document.addEventListener('fullscreenchange', resize)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('fullscreenchange', resize)
    }
  }, [])
  function saveCustomSettings(change: Partial<PlaybackSettings>) {
    if (plan !== customPlanId || !customPlan.current) return
    const updated = { ...customPlan.current, playbackSettings: { ...customPlan.current.playbackSettings, ...change } }
    try {
      if (!storeAppliedPlan(sessionStorage, updated)) throw new Error()
      customPlan.current = updated
      setSettingsNotice('')
    } catch { setSettingsNotice('이 탭에 설정을 저장하지 못했습니다. 편집기에서 설정을 확인하고 JSON을 저장하세요.') }
  }
  function updatePresentation(change: Partial<PresentationSettings>) {
    const settings = { ...presentation, ...change }
    saveCustomSettings({ presentation: settings })
    setPresentation(settings)
    session.current?.configure(settings)
    if (state === 'ready' && elapsed === 0 && (change.departure !== undefined || change.groundAglMeters !== undefined)) {
      setViewRevision(value => value + 1)
    }
  }
  function retryMap() {
    if (layers.imagery === 'error') {
      // Cesium caches the rejected ion imagery endpoint promise for this page.
      history.replaceState({ ...history.state, pilotMapRetry: { plan, presentation } satisfies MapRetry }, '')
      location.reload()
      return
    }
    engine.reset()
    setExplore(false)
    setFatal('')
    setGeoidError(false)
    setReading(null)
    setLayers(initialLayers)
    setMetrics(initialMetrics)
    setBuildingsSeen(false)
    setActiveRenderer(null)
    setMapAttempt(value => value + 1)
  }
  return <main className="pilot-screen" data-mode={presenting ? 'presentation' : 'playback'}>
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
    {cockpit && <CockpitFrame />}
    <header className="pilot-header">
      <div className="pilot-brand">
        <span className="pilot-logo" aria-hidden="true">VFR</span>
        <div><h1>VFR Flight Visualizer</h1><p>교육 발표용 · 실제 항법에 사용할 수 없음</p></div>
      </div>
      <nav aria-label="보기 모드" className="pilot-mode-buttons">
        {!presenting && <>
          <a href={editorUrl}>계획 편집</a>
          <button aria-pressed={panel === 'settings'} onClick={() => setPanel(panel === 'settings' ? null : 'settings')}>설정</button>
          <button aria-pressed={panel === 'diagnostics'} onClick={() => setPanel(panel === 'diagnostics' ? null : 'diagnostics')}>진단</button>
        </>}
        <button aria-pressed={cockpit} onClick={() => setCockpit(value => !value)}>조종석 창틀</button>
        <button aria-pressed={showMinimap && showHud} onClick={() => {
          if (!showHud) { setShowHud(true); setShowMinimap(true) }
          else setShowMinimap(value => !value)
        }}>미니맵</button>
        <button className="pilot-mode-primary" aria-pressed={presenting} onClick={() => {
          setPresenting(!presenting)
          setPanel(null)
          if (!presenting) {
            setShowHud(true)
            if (explore) {
              session.current?.explore(false)
              setExplore(false)
            }
          }
        }}>{presenting ? '일반 재생' : '발표 모드'}</button>
      </nav>
    </header>
    <div className="pilot-workspace">
      {showHud && <section className="pilot-hud" aria-label="비행 정보">
        <div className="pilot-hud-main"><div className="pilot-summary">
          <h2 title={planTitle}>{planTitle || '비행계획 준비 중'}</h2>
          <dl className="pilot-plan-facts">
            {data('계획 고도', presentationAltitude(altitude))}
            {data('현재 지점', current?.name ?? '—')}
            {data('구간 명칭', segmentTitle)}
            {data('계획 속도', speed ? `${speed.value} ${speed.unit}` : '미제공')}
          </dl>
        </div>{showMinimap && guide && snap && <RouteMiniMap guide={guide}
          position={snap.position} cameraPosition={explore ? camera : undefined}
          heading={reading?.applied || explore ? camera?.heading : undefined}
          elapsed={elapsed} current={progress?.current ?? -1} next={progress?.next ?? null} />}</div>
        <dl className="pilot-next">
          {data('다음 체크포인트', next?.name ?? '—')}
          {data('도달·통과 / 전체', progress ? progress.passedCount + ' / ' + (progress.last - progress.first + 1) : '—')}
        </dl>
      </section>}
      {initialMap && !arrivalMap && (!mapReady || (showHud && !presenting && state === 'ready')) &&
        <MapPreparationNotice preparation={initialMap} arrival={false}
          retry={token && !mapReady && initialMap.state !== 'loading' ? retryMap : undefined}
          proceed={initialMap.state === 'partial' && !mapReady ? () => setAcceptedMap(viewKey) : undefined} />}
      {arrivalMap && showHud && <MapPreparationNotice preparation={arrivalMap} arrival
        retry={arrivalMap.state === 'partial' || arrivalMap.state === 'failed' ? retryMap : undefined} />}
      {message || (requested === customPlanId && !applied.plan) ?
        <p className="pilot-error" role="alert">{message || applied.error || '적용된 사용자 계획이 없어 가상 샘플을 표시합니다.'}</p>
        : reading?.notice && <div className="pilot-error pilot-notice">
          <span role="status">{reading.notice.text}</span>
          <button type="button" aria-label="연출 안내 닫기" onClick={() => {
            if (reading.notice) session.current?.dismissNotice(reading.notice)
          }}>×</button>
        </div>}

      {!presenting && panel && <aside className="pilot-panel" aria-label={panel === 'settings' ? '재생 설정' : '개발자 진단'}>
        <div className="pilot-panel-heading"><h2>{panel === 'settings' ? '재생 설정' : '개발자 진단'}</h2>
          <button aria-label="패널 닫기" onClick={() => setPanel(null)}>×</button></div>
        {panel === 'settings' ? <>
        <label>그래픽 품질 <select value={quality} onChange={e => {
          const next = parseQuality(e.target.value)
          activeRenderer?.setQuality(next)
          setQuality(next)
          try { localStorage.setItem(qualityKey, next) } catch { /* Available for this session. */ }
          if (state === 'ready' && elapsed === 0) setViewRevision(value => value + 1)
          if (atArrival) setArrivalRevision(value => value + 1)
        }}>
          {(Object.keys(profiles) as GraphicsQuality[]).map(id => <option key={id} value={id}>{profiles[id].label}</option>)}
        </select></label>
        <label>가상 계획 <select value={plan} onChange={(e) => {
          session.current?.pause()
          if (explore) {
            session.current?.explore(false)
            setExplore(false)
          }
          setGuide(null)
          setViewRevision(value => value + 1)
          setPlanError('')
          setLoaded('')
          const next = e.target.value
            if (next === customPlanId || plan === customPlanId) {
              const settings = next === customPlanId ? customPlan.current?.playbackSettings.presentation : undefined
              setPresentation(settings ?? defaultPresentation)
              session.current?.configure(settings ?? defaultPresentation)
            }
          setSettingsNotice('')
          setPlan(next)
        }}>
          {samples.map(sample => <option key={sample.id} value={sample.id}>{sample.label}</option>)}
          {applied.plan && <option value={customPlanId}>{applied.plan.name} · 사용자 계획</option>}
        </select></label>
        <div className="pilot-buttons">
          <select aria-label="재생 구간" value={leg} onChange={(e) => setLeg(e.target.value)}>
            {legIds.map((id, index) => {
              const range = guide?.legs.get(id)
              return <option key={id} value={id}>{guide && range && plan === customPlanId
                ? (index + 1) + '. ' + guide.visits[range.first].waypoint.name + ' → ' + guide.visits[range.last].waypoint.name
                : id}</option>
            })}
          </select>
          <button disabled={!leg || !ready}
            onClick={() => session.current?.playLeg(leg)}>구간 재생</button>
        </div>
        <CheckpointControls guide={guide} progress={progress} mode={checkpointMode} onMode={mode => {
          setCheckpointMode(mode)
          saveCustomSettings({ checkpointMode: mode, showCheckpointLabels: mode !== 'hidden' })
        }} />
        {settingsNotice && <p role="status">{settingsNotice}</p>}
        <PresentationControls presentation={presentation} onChange={updatePresentation}
          disabled={state === 'playing' || state === 'paused'} />
        <div className="pilot-buttons"><button aria-pressed={explore} onClick={() => {
          session.current?.explore(!explore)
          setExplore(!explore)
        }}>{explore ? '조종사 시점' : '지도 탐색'}</button></div>
        <p className="metadata">Space 재생·일시정지 · R 초기화 · F 전체화면 · H 정보·창틀 · ← → 지점 이동</p>
        </> : <>
        <nav className="renderer-nav" aria-label="지도 진단"><a href={mapDiagnosticsUrl}>지도 연결 진단</a></nav>
        <dl className="camera-reading">
          {data('현재 구간', plan === customPlanId && currentLegIndex >= 0 ? '구간 ' + (currentLegIndex + 1) : currentLeg ?? '—')}
          {data('계획 고도 (m)', altitude ? altitude.value.toFixed(1) + ' m ' + altitude.reference : '—')}
          {data('카메라 위도·경도', camera ? camera.latitude.toFixed(6) + ', ' + camera.longitude.toFixed(6) : '—')}
          {data('카메라 타원체 높이', camera ? camera.ellipsoidMeters.toFixed(1) + ' m' : '—')}
          {data('지형 타원체 높이', reading?.ground === undefined ? '—' : reading.ground.toFixed(1) + ' m')}
          {data('방위 / 피치', camera ? camera.heading.toFixed(1) + '° / ' + camera.pitch.toFixed(1) + '°' : '—')}
        </dl>
        {altitude?.reference === 'AMSL' && <p className="metadata">AMSL의 타원체 높이 변환에는 EGM96 근사값을 사용합니다.</p>}
        {(['departure', 'arrival'] as const).map(kind => {
          const check = reading?.endpointDiagnostics[kind]
          if (!check) return null
          const meters = (value?: number) => value === undefined ? '—' : value.toFixed(2) + ' m'
          return <dl className="camera-reading" key={kind} aria-label={kind === 'departure' ? '이륙 판단' : '착륙 판단'}>
            {data(kind === 'departure' ? '이륙 판단' : '착륙 판단', check.result)}
            {data('지형 / 지상 카메라 (타원체)', meters(check.ground) + ' / ' + meters(check.groundCamera))}
            {data('경로 카메라 (타원체)', meters(check.routeCamera))}
            {data('경로와 지형 차이', meters(check.routeCamera !== undefined && check.ground !== undefined
              ? check.routeCamera - check.ground : undefined))}
          </dl>
        })}
        <dl className="camera-reading">
          {(Object.keys(layers) as LayerId[]).map((id) => data(layerLabels[id], labels[layers[id]]))}
          {data('건물 타일 관측', buildingsSeen ? '렌더링 확인' : '대기')}
          {data('FPS', String(metrics.fps ?? '—'))}
          {data('프레임 P95 / P99', metrics.framePercentiles ?? '—')}
          {data('화면 → 렌더링 해상도', metrics.canvasSize ?? '—')}
          {data('영상 타일 · 공급자 최대 단계', metrics.imageryDetail ?? '—')}
          {data('건물 타일 메모리', metrics.buildingMiB === undefined ? '—' : metrics.buildingMiB + ' MiB')}
          {data('최장 프레임 / 100 ms 이상', (metrics.worstFrameMs ?? '—') + ' ms / ' + (metrics.over100ms ?? '—'))}
          {data('지형·영상 / 건물 대기', (metrics.globeTiles ?? '—') + ' / ' + (metrics.buildingTiles ?? '—'))}
        </dl>
        {token && (fatal || Object.values(layers).some(s => s === 'error' || s === 'tile-error')) &&
          (mapReady || !initialMap) && <button onClick={retryMap}>지도 다시 연결</button>}
        </>}
      </aside>}
    </div>
    <footer className="pilot-console" aria-label="재생 제어">
      <dl className="pilot-console-status">
        {data('시각적 단계', reading ? phases[reading.phase] : '—')}
        {data('상태', explore ? '지도 탐색' : reading?.pausedByVisibility ? '화면 숨김 · 일시정지' : states[state])}
        {reading?.animation && data('연출 시간', reading.animation.seconds.toFixed(1) + ' / ' + reading.animation.totalSeconds + ' s')}
      </dl>
      <div className="pilot-timeline">
        <div><label htmlFor="pilot-time">계획 경과</label><output htmlFor="pilot-time">{elapsed.toFixed(1)} / {total} s <small>· 남은 {remaining.toFixed(1)} s</small> <span>{percent.toFixed(0)}%</span></output></div>
        <div className="pilot-track">
          <input id="pilot-time" type="range" min="0" max={total || 1} step="any" value={elapsed}
            style={{ '--progress': percent + '%' } as CSSProperties}
            disabled={!canSeek} onChange={e => session.current?.seekFromSlider(e.currentTarget.valueAsNumber)} />
          <div className="pilot-ticks" aria-label="지점 도달 시각">
            {ticks.map(tick => <button key={tick.seconds} type="button" title={tick.title + ' · ' + tick.seconds.toFixed(1) + ' s'}
              aria-label={tick.title} data-seconds={tick.seconds} data-passed={elapsed >= tick.seconds}
              style={{ left: tick.percent + '%' }} disabled={!canSeek ||
                !!(snap?.selectedLegId && (tick.lastIndex < (progress?.first ?? 0) || tick.seconds > (guide?.visits[progress?.last ?? 0].seconds ?? 0)))}
              onClick={() => session.current?.seekFromSlider(tick.seconds)} />)}
          </div>
        </div>
      </div>
      <div className="pilot-transport">
        <div className="pilot-buttons">
          <button className="pilot-play" disabled={!ready || state === 'playing'} onClick={() => session.current?.play()}>
            {state === 'paused' ? '재개' : '재생'}</button>
          <button disabled={state !== 'playing'} onClick={() => session.current?.pause()}>일시정지</button>
          <button disabled={loaded !== plan} onClick={() => session.current?.reset()}>초기화</button>
          <button disabled={!canSeek || progress?.previous == null} onClick={() => jump('previous')}>이전 지점</button>
          <button disabled={!canSeek || progress?.next == null} onClick={() => jump('next')}>다음 지점</button>
        </div>
        <div className="pilot-buttons">
          <label>배속 <select value={snap?.speedMultiplier ?? 1}
            onChange={e => session.current?.setSpeed(Number(e.target.value))}>
            {snap && !playbackRates.some(rate => rate === snap.speedMultiplier) &&
              <option value={snap.speedMultiplier}>{snap.speedMultiplier}×</option>}
            {playbackRates.map(rate => <option key={rate} value={rate}>{rate}×</option>)}
          </select></label>
          {!presenting && <button disabled={explore} onClick={() => session.current?.center()}>정면 복귀</button>}
          <button aria-pressed={fullscreen} onClick={toggleFullscreen}>전체화면</button>
        </div>
      </div>
    </footer>
  </main>
}
