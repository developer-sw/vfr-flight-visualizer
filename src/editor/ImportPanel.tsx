import { useMemo, useRef, useState } from 'react'
import type { ImportRecord } from '../domain/flightPlan'
import type { KmlSource } from '../import/kml'
import { parseNavLog, type NavSource } from '../import/navLog'
import { buildImportDraft } from '../import/routeDraft'
import { inspectDraft, type PlanDraft } from './draft'

export function OriginalRows({ rows }: { rows: ImportRecord[] }) {
  const [open, setOpen] = useState(false)
  return <details onToggle={event => setOpen(event.currentTarget.open)}><summary>원본 필드 {rows.length}행</summary>
    {open && <div className="import-scroll"><table><thead><tr><th>파일</th><th>원본 위치</th><th>원본 값</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}><td>{r.file}</td><td>{r.section}</td><td>
        {Object.entries(r.fields).map(([k, v]) => k + ' = ' + (v ?? '미제공')).join(' · ')}
      </td></tr>)}</tbody></table></div>}</details>
}

type Slot = 'kml' | 'nav'
export function ImportPanel({ base, apply }: { base: PlanDraft; apply: (draft: PlanDraft) => void }) {
  const [kml, setKml] = useState<KmlSource | null>(null)
  const [nav, setNav] = useState<NavSource | null>(null)
  const [line, setLine] = useState(-1)
  const [bindings, setBindings] = useState(new Map<string, string>())
  const [error, setError] = useState({ kml: '', nav: '' })
  const [busy, setBusy] = useState({ kml: false, nav: false })
  const revisions = useRef({ kml: 0, nav: 0 })
  const preview = useMemo(() => kml || nav ? buildImportDraft(base, kml, nav, line, bindings) : null, [base, kml, nav, line, bindings])
  const issues = useMemo(() => preview ? inspectDraft(preview.draft).issues : [], [preview])
  function clear(slot: Slot) {
    revisions.current[slot]++
    if (slot === 'kml') { setKml(null); setLine(-1) } else setNav(null)
    setBindings(new Map())
    setError(state => ({ ...state, [slot]: '' }))
    setBusy(state => ({ ...state, [slot]: false }))
  }
  async function read(slot: Slot, file: File) {
    clear(slot)
    const generation = revisions.current[slot]
    setBusy(state => ({ ...state, [slot]: true }))
    try {
      if (slot === 'kml' && !/\.kml$/i.test(file.name)) throw new Error('표준 .kml 파일을 선택하세요. KMZ는 KML로 내보낸 뒤 열 수 있습니다.')
      if (file.size > 2 * 1024 * 1024) throw new Error('파일당 2 MiB까지 열 수 있습니다.')
      const text = await file.text()
      if (generation !== revisions.current[slot]) return
      if (slot === 'kml') {
        const { parseKml } = await import('../import/kml')
        if (generation !== revisions.current[slot]) return
        const source = parseKml(text, file.name)
        const lines = source.geometries.flatMap((g, i) => g.type === 'LineString' ? [i] : [])
        setLine(lines.length === 1 ? lines[0] : -1)
        setKml(source)
      } else setNav(parseNavLog(text, file.name))
    } catch (e) {
      if (generation === revisions.current[slot]) setError(state => ({ ...state, [slot]: e instanceof Error ? e.message : '파일을 읽지 못했습니다.' }))
    } finally {
      if (generation === revisions.current[slot]) setBusy(state => ({ ...state, [slot]: false }))
    }
  }
  const blocked = busy.kml || busy.nav || !!error.kml || !!error.nav
  const lines = kml?.geometries.map((g, i) => ({ ...g, index: i })).filter(g => g.type === 'LineString') ?? []
  const points = new Map(preview?.draft.waypoints.map(p => [p.id, p.name]))
  return <section className="panel import-panel" aria-label="경로 자료 가져오기">
    <h2>경로 자료 가져오기</h2>
    <p className="metadata">KML 지점·경로와 NAV LOG 구간을 함께 열 수 있습니다. KMZ는 Google Earth에서 KML로 내보내세요. 가상 예제 다운로드 · <a download href="./samples/import-demo.kml">KML</a> · <a download href="./samples/import-demo-navlog.json">NAV LOG JSON</a></p>
    <div className="import-files">{(['kml', 'nav'] as const).map(slot => {
      const source = slot === 'kml' ? kml : nav
      return <div key={slot} className="editor-actions">
        <label className="editor-file">{slot === 'kml' ? 'KML 가져오기' : 'NAV LOG 가져오기'}
          <input type="file" accept={slot === 'kml' ? '.kml' : '.json,.html,.htm'} onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void read(slot, file)
          }} /></label>
        <small>{source?.file ?? (slot === 'kml' ? 'Point · LineString' : 'navlog-v1 JSON · DATA HTML')}</small>
        {(source || error[slot] || busy[slot]) && <button aria-label={(slot === 'kml' ? 'KML' : 'NAV LOG') + ' 선택 해제'} onClick={() => clear(slot)}>선택 해제</button>}
        {error[slot] && <p role="alert">{error[slot]}</p>}
        {busy[slot] && <p role="status">읽는 중…</p>}
      </div>
    })}</div>
    {preview && <div className="import-preview">
      <h3>가져오기 미리보기</h3>
      {!!lines.length && <label>사용할 LineString <select value={line} onChange={event => {
        setLine(Number(event.target.value)); setBindings(new Map())
      }}><option value={-1}>경로선 사용 안 함</option>{lines.map(g =>
        <option key={g.index} value={g.index}>{g.folder} / {g.name || '이름 없음'} · #{g.index + 1} ({g.coordinates.length}좌표)</option>)}</select></label>}
      {kml && <p className="metadata">지점은 Point 표시 순서, 경로선은 원본 좌표 순서입니다. KML 높이(m)와 altitudeMode는 원본 필드에서 확인하세요. 계획 고도는 NAV LOG 또는 직접 입력값을 사용합니다.</p>}
      {nav && kml && <details open><summary>NAV LOG 지점 연결</summary><div className="import-bindings">
        <p>반복 명칭은 방문별로 연결하세요. 연결에 사용하지 않은 좌표도 원본 필드에 보존됩니다.</p>
        {[...preview.selected].map(([key, id]) => <label key={key}>{preview.labels.get(key)}
          <select aria-label={'KML 연결 ' + preview.labels.get(key)} value={id} onChange={event => setBindings(new Map(bindings).set(key, event.target.value))}>
            <option value="">좌표 직접 입력</option>{preview.candidates.map(p => <option key={p.id} value={p.id}>
              {p.name || '이름 없음'} ({p.latitude}, {p.longitude}) · {p.source.label}
            </option>)}</select></label>)}
      </div></details>}
      <div className="import-scroll"><table aria-label="지점 미리보기"><caption>지점 {points.size}개</caption><thead>
        <tr><th>명칭</th><th>위도</th><th>경도</th><th>좌표 출처</th></tr></thead><tbody>
        {preview.draft.waypoints.map(p => <tr key={p.id}><td>{p.name || '입력 필요'}</td><td>{p.latitude || '입력 필요'}</td>
          <td>{p.longitude || '입력 필요'}</td><td>{p.source.label}</td></tr>)}</tbody></table></div>
      <div className="import-scroll"><table aria-label="구간 미리보기"><caption>재생 구간 {preview.draft.legs.length}개</caption>
        <thead><tr><th>순서</th><th>구간 / 경유</th><th>시작 → 종료 고도</th><th>원본 거리</th><th>계획 시간</th><th>계획 속도</th><th>메모</th></tr></thead><tbody>
        {preview.draft.legs.map((l, i) => <tr key={l.id}><td>{i + 1}</td>
          <td>{[l.fromWaypointId, ...l.viaWaypointIds, l.toWaypointId].map(id => points.get(id) || '연결 필요').join(' → ')}</td>
          <td>{l.startAltitude.value || '—'} → {l.endAltitude.value || '—'} {l.endAltitude.unit} {l.altitudeReference}</td>
          <td>{l.plannedDistance.value || '—'} {l.plannedDistance.unit}</td><td>{l.plannedDuration.value || '—'} {l.plannedDuration.unit}</td>
          <td>{l.plannedGroundSpeed.value || '—'} {l.plannedGroundSpeed.unit}</td><td>{l.notes}</td></tr>)}</tbody></table></div>
      <OriginalRows rows={preview.draft.importRecords ?? []} />
      {(preview.warnings.length + issues.length > 0) && <details open className="import-issues"><summary>확인할 항목 {preview.warnings.length + issues.length}개</summary>
        <ul>{preview.warnings.map(w => <li key={w}>확인 · {w}</li>)}{issues.map((issue, i) =>
          <li key={i}>{issue.severity === 'error' ? '입력 필요' : '경고'} · {issue.path} · {issue.message}</li>)}</ul>
      </details>}
      <p className="metadata">적용하면 편집 중인 지점·구간과 출처를 교체합니다. 계획 이름·기종·재생 설정은 유지합니다.</p>
      <div className="editor-actions">
        <button className="editor-primary" disabled={blocked} onClick={() => { apply(preview.draft); clear('kml'); clear('nav') }}>편집기에 적용</button>
        <button onClick={() => { clear('kml'); clear('nav') }}>가져오기 취소</button>
      </div>
    </div>}
  </section>
}
