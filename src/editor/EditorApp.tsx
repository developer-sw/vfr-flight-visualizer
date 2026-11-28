import { cloneElement, useEffect, useRef, useState } from 'react'
import type { HTMLAttributes, ReactElement } from 'react'
import { altitudeReferences, altitudeUnits, dataSourceKinds, distanceUnits, durationUnits, speedUnits, waypointTypes } from '../domain/flightPlan'
import type { DataSource, Waypoint } from '../domain/flightPlan'
import { serializeFlightPlan } from '../domain/flightPlanJson'
import type { PlaybackIssue } from '../playback/timeline'
import { insertPoint, inspectDraft, moveItem, newDraft, newLeg, removePoint, toDraft } from './draft'
import type { DraftLeg, HeadingField, PlanDraft } from './draft'
import { readAppliedPlan, readPlanFile, samples, storeAppliedPlan } from './planFiles'
import { ImportPanel, OriginalRows } from './ImportPanel'
import { PresentationControls } from '../PresentationControls'
import { checkpointLabels, checkpointModes, defaultPresentation, type CheckpointMode } from '../domain/presentationSettings'
import { appliedPilotUrl, mapDiagnosticsUrl, pilotUrl } from '../navigation'

const pointTypes: Record<Waypoint['type'], string> = { departure: '출발지', checkpoint: '체크포인트', via: '경유점', destination: '목적지' }
const sourceNames = { user: '직접 입력', reference: '참고 자료', synthetic: '가상 데이터' }
const timingLabels = {
  'planned-duration': '입력한 계획 시간',
  'planned-distance-and-speed': '원본 거리·속도로 산출',
  'coordinate-distance-and-speed': '좌표 거리·속도로 산출',
}

function appliedPlan() {
  try {
    return readAppliedPlan(sessionStorage)
  } catch {
    return { plan: null, error: '이 탭의 적용 계획을 읽을 수 없습니다. JSON 파일로 계속 편집할 수 있습니다.' }
  }
}

function Options<T extends string>({ values, labels }: { values: readonly T[]; labels?: Record<T, string> }) {
  return <>{values.map(value => <option key={value} value={value}>{labels?.[value] ?? value}</option>)}</>
}

function OrderButtons({ name, index, size, move, remove }: {
  name: string; index: number; size: number; move: (offset: number) => void; remove: () => void
}) {
  return <div className="editor-actions">
    <button aria-label={name + ' 위로'} disabled={index === 0} onClick={() => move(-1)}>↑</button>
    <button aria-label={name + ' 아래로'} disabled={index === size - 1} onClick={() => move(1)}>↓</button>
    <button aria-label={name + ' 삭제'} onClick={remove}>삭제</button>
  </div>
}

export function EditorApp() {
  const [start] = useState(appliedPlan)
  const [draft, setDraft] = useState(() => start.plan ? toDraft(start.plan) : newDraft())
  const [hasAppliedPlan, setHasAppliedPlan] = useState(!!start.plan)
  const [notice, setNotice] = useState(start.error)
  const [result, setResult] = useState<ReturnType<typeof inspectDraft> | null>(null)
  const [importIssues, setImportIssues] = useState<PlaybackIssue[]>([])
  const [sample, setSample] = useState<string>(samples[0].id)
  const [addType, setAddType] = useState<Waypoint['type']>('checkpoint')
  const [importSession, setImportSession] = useState(0)
  const revision = useRef(0)
  const issues = result?.issues ?? []

  useEffect(() => {
    // A history entry restored from the back-forward cache keeps its in-memory draft.
    const refreshShortcut = (event: PageTransitionEvent) => {
      if (event.persisted) setHasAppliedPlan(!!appliedPlan().plan)
    }
    window.addEventListener('pageshow', refreshShortcut)
    return () => window.removeEventListener('pageshow', refreshShortcut)
  }, [])

  function edit(next: PlanDraft) {
    revision.current++
    setDraft(next)
    setResult(null)
    setImportIssues([])
    setNotice('')
  }

  function updatePoint(index: number, change: Partial<PlanDraft['waypoints'][number]>) {
    edit({ ...draft, waypoints: draft.waypoints.map((point, i) => i === index ? { ...point, ...change } : point) })
  }

  function updateLeg(index: number, change: Partial<DraftLeg>) {
    edit({ ...draft, legs: draft.legs.map((leg, i) => i === index ? { ...leg, ...change } : leg) })
  }

  async function load(read: () => Promise<string>) {
    const current = ++revision.current
    setNotice('계획을 읽는 중입니다.')
    setImportIssues([])
    try {
      const imported = readPlanFile(await read())
      if (revision.current !== current) return
      if (!imported.plan) {
        setImportIssues(imported.issues)
        setNotice('가져오기 실패. 편집 중인 계획을 유지했습니다.')
        return
      }
      edit(toDraft(imported.plan))
      setImportSession(value => value + 1)
      setResult(imported)
      setNotice('편집기에 계획을 불러왔습니다.')
    } catch {
      if (revision.current === current) setNotice('파일을 읽지 못했습니다. 편집 중인 계획을 유지했습니다.')
    }
  }

  function validate() {
    const checked = inspectDraft(draft)
    setResult(checked)
    setImportIssues([])
    setNotice(checked.plan ? '입력 형식과 재생 시간 검증을 통과했습니다.' : '표시된 입력 오류를 확인하세요.')
    return checked.plan
  }

  function save() {
    const plan = validate()
    if (!plan) return
    const data = serializeFlightPlan(plan)
    if (!data.ok) return
    const url = URL.createObjectURL(new Blob([data.json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = (plan.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 80) || 'flight-plan') + '.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function apply() {
    const plan = validate()
    if (!plan) return
    try {
      if (!storeAppliedPlan(sessionStorage, plan)) return
      setHasAppliedPlan(true)
      location.assign(appliedPilotUrl)
    } catch {
      setNotice('이 탭에 계획을 적용할 수 없습니다. JSON 파일로 저장할 수 있습니다.')
    }
  }

  function field(path: string, label: string, control: ReactElement<HTMLAttributes<HTMLElement>>) {
    const messages = issues.filter(issue => issue.path === path)
    const invalid = messages.some(issue => issue.severity === 'error')
    const controlId = 'field-' + path
    return <div className="editor-field" id={'edit-' + path}>
      <label htmlFor={controlId}>{label}</label>
      {cloneElement(control, {
        id: controlId, 'aria-invalid': invalid || undefined, 'aria-describedby': messages.length ? 'issue-' + path : undefined,
      })}
      {messages.length > 0 && <div id={'issue-' + path} className="editor-messages">
        {messages.map((issue, i) => <p key={i} data-severity={issue.severity}>{issue.message}</p>)}
      </div>}
    </div>
  }

  function input(path: string, label: string, value: string, update: (text: string) => void, numeric = false) {
    return field(path, label, <input value={value} inputMode={numeric ? 'decimal' : undefined}
      onChange={event => update(event.target.value)} />)
  }

  function sourceFields(path: string, source: DataSource, update: (source: DataSource) => void) {
    return <>
      {field(path + '.kind', '출처 유형', <select value={source.kind}
        onChange={event => update({ ...source, kind: event.target.value as DataSource['kind'] })}>
        <Options values={dataSourceKinds} labels={sourceNames} />
      </select>)}
      {input(path + '.label', '출처 설명', source.label, label => update({ ...source, label }))}
    </>
  }

  function quantity<T extends string>(path: string, label: string, entry: { value: string; unit: T },
    units: readonly T[], update: (entry: { value: string; unit: T }) => void) {
    return <div className="editor-quantity" id={'edit-' + path}>
      {input(path + '.value', label, entry.value, value => update({ ...entry, value }), true)}
      {field(path + '.unit', label + ' 단위', <select value={entry.unit}
        onChange={event => update({ ...entry, unit: event.target.value as T })}><Options values={units} /></select>)}
      {issues.filter(issue => issue.path === path).map((issue, i) =>
        <p className="editor-messages" data-severity={issue.severity} key={i}>{issue.message}</p>)}
    </div>
  }

  function pointSelector(path: string, label: string, value: string, update: (id: string) => void, via = false) {
    const points = via ? draft.waypoints.filter(point => point.type === 'via') : draft.waypoints
    return field(path, label, <select value={value} onChange={event => update(event.target.value)}>
      <option value="">지점 선택</option>
      {value && !points.some(point => point.id === value) && <option value={value}>연결을 확인하세요 ({value})</option>}
      {points.map(point => <option key={point.id} value={point.id}>
        {draft.waypoints.indexOf(point) + 1}. {point.name || pointTypes[point.type]}
      </option>)}
    </select>)
  }

  function headingFields(key: HeadingField, label: string) {
    const value = draft.playbackSettings[key]
    const update = (text: string | undefined) =>
      edit({ ...draft, playbackSettings: { ...draft.playbackSettings, [key]: text } })
    return <>
      {field(key + '.mode', label + ' 방향', <select value={value === undefined ? 'auto' : 'manual'}
        onChange={event => update(event.target.value === 'manual' ? '' : undefined)}>
        <option value="auto">자동</option><option value="manual">직접 설정</option>
      </select>)}
      {field('playbackSettings.' + key, label + ' 헤딩 (°)', <input value={value ?? ''} disabled={value === undefined}
        inputMode="decimal" onChange={event => update(event.target.value)} />)}
    </>
  }

  return <main className="editor-shell">
    <header className="editor-header">
      <div>
        <p className="editor-product">VFR Flight Visualizer</p>
        <h1>비행계획 편집</h1>
        <p className="metadata">교육 발표용 가상 시각화 · 실제 항법에 사용할 수 없습니다.</p>
      </div>
      <nav className="renderer-nav" aria-label="화면 이동">
        {hasAppliedPlan
          ? <a href={appliedPilotUrl}>적용된 계획 재생</a>
          : <a href={pilotUrl}>가상 샘플 재생</a>}
      </nav>
    </header>
    <div className="editor-toolbar editor-actions">
      <button onClick={() => { edit(newDraft()); setImportSession(value => value + 1) }}>새 계획</button>
      <label>가상 샘플 <select value={sample} onChange={event => setSample(event.target.value)}>
        {samples.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select></label>
      <button onClick={() => void load(async () => {
        const response = await fetch('./samples/' + sample + '.json')
        if (!response.ok) throw new Error('Sample unavailable')
        return response.text()
      })}>샘플 불러오기</button>
      <label className="editor-file">JSON 불러오기 <input type="file" accept=".json,application/json" onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) void load(() => file.text())
      }} /></label>
      <button onClick={validate}>계획 검증</button>
      <button onClick={save}>JSON 저장</button>
      <button className="editor-primary" onClick={apply}>검증 후 재생</button>
    </div>
    <p className="metadata">편집 내용은 검증 후 재생을 누를 때 적용됩니다. 계속 보관하려면 JSON으로 저장하세요.
      {' '}<a className="editor-diagnostics" href={mapDiagnosticsUrl}>지도 연결 진단</a>
    </p>
    {notice && <p role="status" className="editor-notice">{notice}</p>}
    {(issues.length > 0 || importIssues.length > 0) && <ul aria-label="검증 결과" className="editor-messages">
      {(importIssues.length ? importIssues : issues).map((issue, i) => <li key={i} data-severity={issue.severity}>
        {issue.severity === 'error' ? '오류' : '경고'} · {issue.message} {importIssues.length ? <code>{issue.path}</code> :
          <a href={'#edit-' + issue.path.replace(/\.id$/, '')}>{issue.path}</a>}
      </li>)}
    </ul>}

    <ImportPanel key={importSession} base={draft} apply={next => {
      edit(next)
      setResult(inspectDraft(next))
      setNotice('가져온 지점과 구간을 편집기에 적용했습니다.')
    }} />
    <section className="panel">
      <h2>계획 정보</h2>
      <div className="editor-grid">
        {input('name', '계획 명칭', draft.name, name => edit({ ...draft, name }))}
        {input('aircraft', '기종', draft.aircraft, aircraft => edit({ ...draft, aircraft }))}
        {sourceFields('source', draft.source, source => edit({ ...draft, source }))}
        <label>체크포인트 기본 표시 <select value={draft.playbackSettings.checkpointMode ??
          (draft.playbackSettings.showCheckpointLabels ? 'major' : 'hidden')} onChange={event => {
          const mode = event.target.value as CheckpointMode
          edit({ ...draft, playbackSettings: { ...draft.playbackSettings, checkpointMode: mode, showCheckpointLabels: mode !== 'hidden' } })
        }}><Options values={checkpointModes} labels={checkpointLabels} /></select></label>
      </div>
      {draft.importRecords && <OriginalRows rows={draft.importRecords} />}
    </section>

    <section className="panel">
      <h2>이착륙 시점 방향</h2>
      <p className="metadata">지상 연출의 진북 기준 카메라 방향입니다. 0° 북 · 90° 동 · 180° 남 · 270° 서</p>
      <div className="editor-grid">
        {headingFields('takeoffHeadingDegrees', '이륙')}
        {headingFields('landingHeadingDegrees', '착륙')}
      </div>
      <PresentationControls presentation={draft.playbackSettings.presentation ?? defaultPresentation}
        onChange={change => edit({ ...draft, playbackSettings: { ...draft.playbackSettings,
          presentation: { ...(draft.playbackSettings.presentation ?? defaultPresentation), ...change } } })} />
    </section>

    <section className="panel" id="edit-waypoints">
      <h2>지점 목록</h2>
      <p className="metadata">명칭·유형·위도·경도는 필수입니다. 이 목록의 표시 순서와 구간의 재생 순서는 각각 설정합니다.</p>
      <div className="editor-actions">
        <label>추가할 지점 유형 <select value={addType} onChange={event => setAddType(event.target.value as Waypoint['type'])}>
          <Options values={waypointTypes} labels={pointTypes} />
        </select></label>
        <button onClick={() => edit(insertPoint(draft, addType))}>지점 추가</button>
      </div>
      {draft.waypoints.map((point, index) => {
        const path = 'waypoints[' + index + ']'
        const title = '지점 ' + (index + 1)
        const sourceHasError = issues.some(issue => issue.path.startsWith(path + '.source') && issue.severity === 'error')
        return <fieldset className="editor-point" key={point.id} id={'edit-' + path}>
          <legend>{title} · {point.name || pointTypes[point.type]}</legend>
          <div className="editor-grid">
            {input(path + '.name', '지점 명칭', point.name, name => updatePoint(index, { name }))}
            {field(path + '.type', '지점 유형', <select value={point.type}
              onChange={event => updatePoint(index, { type: event.target.value as Waypoint['type'] })}>
              <Options values={waypointTypes} labels={pointTypes} />
            </select>)}
            {input(path + '.latitude', '위도 (WGS84 °)', point.latitude, latitude => updatePoint(index, { latitude }), true)}
            {input(path + '.longitude', '경도 (WGS84 °)', point.longitude, longitude => updatePoint(index, { longitude }), true)}
          </div>
          <OrderButtons name={title} index={index} size={draft.waypoints.length}
            move={offset => edit({ ...draft, waypoints: moveItem(draft.waypoints, index, offset) })}
            remove={() => edit(removePoint(draft, point.id))} />
          <details className="editor-point-details" open={sourceHasError || undefined}>
            <summary>출처 세부 정보</summary>
            <div className="editor-grid">{sourceFields(path + '.source', point.source, source => updatePoint(index, { source }))}</div>
          </details>
        </fieldset>
      })}
    </section>

    <section className="panel" id="edit-legs">
      <h2>재생 구간</h2>
      <p className="metadata">위에서 아래 순으로 재생합니다. 연결 지점과 시작·종료 고도를 입력하세요. 시간이나 속도가 필요하며 원본 계획 거리와 메모는 선택입니다.</p>
      <div className="editor-actions"><button onClick={() => edit({
        ...draft, legs: [...draft.legs, newLeg(draft.legs.at(-1)?.toWaypointId)],
      })}>구간 추가</button></div>
      {draft.legs.map((leg, index) => {
        const path = 'legs[' + index + ']'
        const title = '구간 ' + (index + 1)
        const timing = result?.timings[index]
        return <fieldset key={leg.id} id={'edit-' + path}>
          <legend>{title}</legend>
          <OrderButtons name={title} index={index} size={draft.legs.length}
            move={offset => edit({ ...draft, legs: moveItem(draft.legs, index, offset) })}
            remove={() => edit({ ...draft, legs: draft.legs.filter(item => item.id !== leg.id) })} />
          <div className="editor-grid">
            {pointSelector(path + '.fromWaypointId', '구간 출발 지점', leg.fromWaypointId, id => updateLeg(index, { fromWaypointId: id }))}
            {pointSelector(path + '.toWaypointId', '구간 도착 지점', leg.toWaypointId, id => updateLeg(index, { toWaypointId: id }))}
            {field(path + '.altitudeReference', '계획 고도 기준', <select value={leg.altitudeReference}
              onChange={event => updateLeg(index, { altitudeReference: event.target.value as DraftLeg['altitudeReference'] })}>
              <Options values={altitudeReferences} />
            </select>)}
            {input(path + '.notes', '구간 설명·출처 메모', leg.notes, notes => updateLeg(index, { notes }))}
            {quantity(path + '.startAltitude', '시작 계획 고도', leg.startAltitude, altitudeUnits, entry => updateLeg(index, { startAltitude: entry }))}
            {quantity(path + '.endAltitude', '종료 계획 고도', leg.endAltitude, altitudeUnits, entry => updateLeg(index, { endAltitude: entry }))}
            {quantity(path + '.plannedDuration', '계획 소요시간', leg.plannedDuration, durationUnits, entry => updateLeg(index, { plannedDuration: entry }))}
            {quantity(path + '.plannedGroundSpeed', '계획 지상속도', leg.plannedGroundSpeed, speedUnits, entry => updateLeg(index, { plannedGroundSpeed: entry }))}
            {quantity(path + '.plannedDistance', '원본 계획 거리', leg.plannedDistance, distanceUnits, entry => updateLeg(index, { plannedDistance: entry }))}
            {timing && <p className="editor-timing">재생 시간 {new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 }).format(timing.seconds)} s · {timingLabels[timing.durationSource]}</p>}
          </div>
          {leg.viaWaypointIds.map((id, viaIndex) => <div className="editor-via" key={viaIndex}>
            {pointSelector(path + '.viaWaypointIds[' + viaIndex + ']', '구간 경유 ' + (viaIndex + 1), id, next => {
              updateLeg(index, { viaWaypointIds: leg.viaWaypointIds.map((value, i) => i === viaIndex ? next : value) })
            }, true)}
            <OrderButtons name={title + ' 경유 ' + (viaIndex + 1)} index={viaIndex} size={leg.viaWaypointIds.length}
              move={offset => updateLeg(index, { viaWaypointIds: moveItem(leg.viaWaypointIds, viaIndex, offset) })}
              remove={() => updateLeg(index, { viaWaypointIds: leg.viaWaypointIds.filter((_, i) => i !== viaIndex) })} />
          </div>)}
          <div className="editor-actions"><button onClick={() => updateLeg(index, { viaWaypointIds: [...leg.viaWaypointIds, ''] })}>구간 경유 추가</button></div>
        </fieldset>
      })}
    </section>
  </main>
}
