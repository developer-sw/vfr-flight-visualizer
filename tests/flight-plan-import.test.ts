import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseFlightPlanJson, serializeFlightPlan } from '../src/domain/flightPlanJson'
import { inspectDraft, newDraft, toDraft } from '../src/editor/draft'
import { parseKml } from '../src/import/kml'
import { parseNavLog } from '../src/import/navLog'
import { buildImportDraft } from '../src/import/routeDraft'
import { FlightPlaybackEngine } from '../src/playback/FlightPlaybackEngine'

const sample = (file: string) => readFileSync(new URL('../public/samples/' + file, import.meta.url), 'utf8')
const kml = parseKml(sample('import-demo.kml'), 'demo.kml')
const nav = parseNavLog(sample('import-demo-navlog.json'), 'demo.json')
const parsePoint = (coords: string) => parseKml('<kml><Placemark><Point><coordinates>' + coords + '</coordinates></Point></Placemark></kml>', 'test.kml')
const readNav = (rows: unknown[]) => parseNavLog(JSON.stringify({ format: 'navlog-v1', legs: rows }), 'log.json')
const base = { ...newDraft(), name: '가상 계획', aircraft: '가상 기종', playbackSettings: {
  speedMultiplier: 10, showCheckpointLabels: true, takeoffHeadingDegrees: '359', landingHeadingDegrees: '270',
} }

describe('KML geometry and raw vertical data', () => {
  it('preserves Korean names, folder paths, descriptions and display order independently of LineString order', () => {
    expect(kml.geometries.map(g => g.name)).toEqual(['가상 도착', '가상 출발', '가상 중앙', '가상 공원선'])
    expect(kml.geometries[1]).toMatchObject({ folder: '가상 공원 시각화 / 지점', altitudeMode: 'absolute', description: '발표용 가상 지점',
      coordinates: [{ longitude: -87.6217, latitude: 41.8667, altitude: 180 }] })
    expect(kml.geometries[0].coordinates[0].altitude).toBeNull()
    expect(kml.geometries[3].coordinates).toHaveLength(4)
  })
  it('ignores foreign geometry and supports prefixed KML, CDATA and Google altitude mode as source text', () => {
    const xml = '<k:kml xmlns:k="http://www.opengis.net/kml/2.2" xmlns:g="http://www.google.com/kml/ext/2.2"><k:Placemark><k:name>A &amp; B</k:name>'
      + '<k:description><![CDATA[<img src="unused">]]></k:description><g:Point/><k:MultiGeometry><k:Point>'
      + '<g:altitudeMode>relativeToSeaFloor</g:altitudeMode><k:coordinates>0,0,0</k:coordinates></k:Point></k:MultiGeometry></k:Placemark></k:kml>'
    expect(parseKml(xml, 'test.kml').geometries).toMatchObject([{ name: 'A & B', description: '<img src="unused">',
      altitudeMode: 'relativeToSeaFloor', coordinates: [{ longitude: 0, latitude: 0, altitude: 0 }] }])
  })
  it.each(['181,30', '10,-91', '1,', '1,2,nan', '1,2,3,4', '1,0x2', '0,0 1,1'])('rejects invalid Point %s', coords => {
    expect(() => parsePoint(coords)).toThrow()
  })
  it.each(['<kml><Placemark></kml>', '<!DOCTYPE kml><kml/>', '<html/>', '<kml><NetworkLink/></kml>'])('rejects invalid or unsupported XML', xml => {
    expect(() => parseKml(xml, 'invalid.kml')).toThrow()
  })
  it('does not make legs from Point order or assign KML height as planned altitude', () => {
    expect(buildImportDraft(base, kml, null, -1, new Map()).draft.legs).toHaveLength(0)
    const draft = buildImportDraft(base, kml, null, 3, new Map()).draft
    expect(draft.legs[0]).toMatchObject({ startAltitude: { value: '' }, endAltitude: { value: '' } })
    expect(draft.legs[0].viaWaypointIds).toHaveLength(2)
    expect(inspectDraft(draft).plan).toBeNull()
  })
})

describe('NAV LOG input formats', () => {
  it('keeps aggregate data separate from ordered sublegs and ignores executable content and pixel arrays', () => {
    const data = { total: 7, cps: { A: [40, 80] }, legs: [{ a: 'A', b: 'B', d: 6, ete: 3, path: [[1, 2]],
      sub: [{ a: 'A', b: 'B', d: 5, ete: 3, gs: null, alt0: 700, alt1: 800, tas: 65 }], route: '문자열 }; " 끝' }] }
    const source = parseNavLog('<script type="text/javascript">const DATA = ' + JSON.stringify(data) + ';\nthrow Error("unused");</script>', 'input.html')
    expect(source.records.map(r => r.fields.totalNm ?? r.fields.d ?? r.fields.distanceNm)).toEqual([7, 6, 5])
    expect(source.legs[0]).toMatchObject({ altitudeUnit: 'ft', altitudeReference: 'AMSL', groundSpeedKt: null })
    expect(source.warnings.join(' ')).toContain('6.00 NM · 세부 구간 합계 5.00 NM')
    expect(source.records.at(-1)?.fields).toMatchObject({ gs: null, alt0: 700, tas: 65 })
    const { draft } = buildImportDraft(base, null, source, -1, new Map())
    expect(draft.waypoints.every(p => !p.latitude && !p.longitude)).toBe(true)
    expect(draft.legs[0].plannedDuration).toEqual({ value: '3', unit: 'min' })
  })
  it.each([['{', 'x.json'], ['{"legs":[]}', 'x.json'], ['{}', 'x.csv'],
    ['\nconst DATA = {legs: calc()};', 'x.htm'], ['\nconst DATA = {} + other;', 'x.html']])('rejects incorrect document %s', (s, file) => {
    expect(() => parseNavLog(s, file)).toThrow()
  })
  it.each([{ durationMin: '1' }, { foo: 0 }, { altitudeUnit: 'NM' }, { altitudeReference: 'unknown' }])('rejects unsupported quantity or field', row => {
    expect(() => readNav([row])).toThrow()
  })
  it('shows missing fields without filling inferred values and accepts explicit zero altitude and other datums', () => {
    const { draft } = buildImportDraft(base, null, readNav([{ from: 'X', altitudeReference: 'AGL', altitudeUnit: 'm', startAltitude: 0 }]), -1, new Map())
    expect(draft.legs[0]).toMatchObject({ startAltitude: { value: '0', unit: 'm' }, endAltitude: { value: '', unit: 'm' }, toWaypointId: '' })
    expect(inspectDraft(draft).plan).toBeNull()
  })
})

describe('preview, reconciliation and editable plan', () => {
  it('separates nonconsecutive visits with the same name and keeps adjacent leg ends connected', () => {
    const names = ['A', '반복', 'B', '반복', 'C']
    const source = readNav(names.slice(1).map((to, i) => ({ from: names[i], to })))
    const preview = buildImportDraft(base, parsePoint('1,2,0'), source, -1, new Map())
    const repeated = [...preview.labels].filter(([, label]) => label.startsWith('반복'))
    expect(repeated.map(([, label]) => label)).toEqual(['반복 · 방문 2', '반복 · 방문 4'])
    const { draft } = buildImportDraft(base, parsePoint('1,2,0'), source, -1, new Map([[repeated[0][0], 'import-point-1']]))
    const visits = draft.waypoints.filter(p => p.name === '반복')
    expect(visits.map(p => p.latitude)).toEqual(['2', ''])
    expect(draft.legs[1].fromWaypointId).toBe(draft.legs[0].toWaypointId)
    expect(draft.legs[3].fromWaypointId).toBe(draft.legs[2].toWaypointId)
    expect(draft.legs[1].fromWaypointId).not.toBe(draft.legs[3].fromWaypointId)
  })
  it('keeps unmatched nearby geometry in source records and leaves unidentified visits blank', () => {
    const geometry = parseKml('<kml><Placemark><name>A</name><Point><coordinates>1,2,17</coordinates></Point></Placemark>' +
      '<Placemark><LineString><coordinates>1.00001,2,0 2,2,0</coordinates></LineString></Placemark></kml>', 'test.kml')
    const { draft } = buildImportDraft(base, geometry, readNav([{ from: 'A', to: 'B' }]), 1, new Map())
    expect(draft.waypoints.map(p => [p.name, p.longitude])).toEqual([['A', '1'], ['B', '']])
    expect(draft.legs[0].viaWaypointIds).toEqual([])
    expect(draft.legs[0].startAltitude.value).toBe('')
    expect(draft.importRecords?.some(r => r.fields.longitude === 1.00001 && r.fields.altitude === 0)).toBe(true)
    expect(inspectDraft(draft).plan).toBeNull()
  })
  it('leaves the base unchanged and provides unresolved names until the user binds them', () => {
    const old = structuredClone(base)
    const preview = buildImportDraft(base, kml, nav, 3, new Map())
    expect(preview.selected.get('중앙 CP')).toBe('')
    expect(preview.warnings.some(w => w.includes('좌표 연결 필요'))).toBe(true)
    expect(inspectDraft(preview.draft).plan).toBeNull()
    expect(base).toEqual(old)
  })
  it('never guesses between duplicate names or coincident placemarks', () => {
    const dup = parseKml('<kml>' + '<Placemark><name>X</name><Point><coordinates>0,0</coordinates></Point></Placemark>'.repeat(2) + '</kml>', 'dup.kml')
    const preview = buildImportDraft(base, dup, readNav([{ from: 'X', to: 'Y' }]), -1, new Map())
    expect(preview.selected.get('X')).toBe('')
    expect(preview.warnings.join(' ')).toMatch(/중복 지점명.*같은 좌표/)
  })
  it('requires review when the endpoints run against the line direction', () => {
    const preview = buildImportDraft(base, kml, readNav([{ from: '가상 도착', to: '가상 출발' }]), 3, new Map())
    expect(preview.draft.legs[0].viaWaypointIds).toEqual([])
    expect(preview.warnings.some(w => w.includes('불일치'))).toBe(true)
  })
  it('keeps different lines separate and preserves all source vertices when one is selected', () => {
    const lines = parseKml('<kml><Placemark><MultiGeometry><LineString><coordinates>1,2 3,4</coordinates></LineString>'
      + '<LineString><coordinates>5,6 7,8</coordinates></LineString></MultiGeometry></Placemark></kml>', 'lines.kml')
    const preview = buildImportDraft(base, lines, null, 1, new Map())
    expect(preview.draft.waypoints.map(p => p.longitude)).toEqual(['5', '7'])
    expect(preview.draft.legs).toHaveLength(1)
    expect(preview.draft.importRecords).toHaveLength(6)
  })
  it('reports broken sequence and keeps the original NAV LOG order', () => {
    const source = readNav([{ from: 'A', to: 'B' }, { from: 'C', to: 'D' }])
    const preview = buildImportDraft(base, null, source, -1, new Map())
    expect(preview.warnings.some(w => w.includes('이전 도착점'))).toBe(true)
    expect(preview.draft.waypoints.map(p => p.name)).toEqual(['A', 'B', 'C', 'D'])
  })
  it('round-trips original fields, edits, via order and independent headings, then plays the imported route', () => {
    const binding = new Map([['중앙 CP', 'import-point-3']])
    const { draft } = buildImportDraft(base, kml, nav, 3, binding)
    draft.waypoints[2].name = '발표용 수정 명칭'
    draft.legs[0].plannedDuration.value = '0.75'
    const { plan } = inspectDraft(draft)
    expect(plan?.legs[0].viaWaypointIds).toEqual(['import-point-4'])
    expect(plan?.importRecords?.some(r => r.fields.durationMin === 0.5)).toBe(true)
    expect(plan?.importRecords?.some(r => r.fields.name === '가상 중앙')).toBe(true)
    const saved = serializeFlightPlan(plan)
    if (!saved.ok) throw new Error(JSON.stringify(saved.issues))
    const restored = parseFlightPlanJson(saved.json)
    if (!restored.ok) throw new Error('Invalid round-trip')
    expect(inspectDraft(toDraft(restored.plan)).plan).toEqual(plan)
    const engine = new FlightPlaybackEngine(() => 0)
    expect(engine.load(restored.plan)).toMatchObject({ state: 'ready', totalSeconds: 81 })
    expect(engine.getEndpoints()).toMatchObject({ departure: { heading: 359 }, arrival: { heading: 270 } })
    engine.play()
    engine.seek(81)
    expect(engine.getSnapshot().state).toBe('completed')
  })
})
