import { newLeg, type PlanDraft } from '../editor/draftModel'
import type { KmlSource } from './kml'
import type { NavSource } from './navLog'

type Point = PlanDraft['waypoints'][number]
const key = (latitude: number | string, longitude: number | string) => latitude + ',' + longitude
function group<K, V>(groups: Map<K, V[]>, id: K, value: V) {
  const values = groups.get(id)
  if (values) values.push(value)
  else groups.set(id, [value])
}

export function buildImportDraft(base: PlanDraft, kml: KmlSource | null, nav: NavSource | null,
  lineIndex: number, bindings: ReadonlyMap<string, string>) {
  const warnings = new Set([...(kml?.warnings ?? []), ...(nav?.warnings ?? [])])
  const points: Point[] = []
  const legs: PlanDraft['legs'] = []
  const geometry = kml?.geometries ?? []
  const named = new Map<string, Point[]>()
  const located = new Map<string, Point[]>()
  function point(name: string, latitude: string, longitude: string, label: string) {
    const p: Point = { type: 'checkpoint', id: 'import-point-' + (points.length + 1),
      name, latitude, longitude, source: { kind: 'reference' as const, label } }
    points.push(p)
    return p
  }
  for (const [index, item] of geometry.entries()) {
    if (item.type !== 'Point') continue
    const c = item.coordinates[0]
    const p = point(item.name, String(c.latitude), String(c.longitude), kml!.file + ' · Point ' + (index + 1))
    if (item.name) group(named, item.name, p)
    group(located, key(c.latitude, c.longitude), p)
  }
  for (const [name, list] of named) if (list.length > 1) warnings.add('중복 지점명 · ' + name)
  for (const [coord, list] of located) if (list.length > 1) warnings.add('같은 좌표의 Point가 여러 개입니다 · ' + coord)
  const line = geometry[lineIndex]
  const vertices: Point[] = []
  if (line?.type === 'LineString') {
    line.coordinates.forEach((c, i) => {
      const matches = located.get(key(c.latitude, c.longitude))
      const label = (line.name || 'LineString') + ' · 좌표 ' + (i + 1)
      vertices.push(matches?.length === 1 ? matches[0] :
        point(label, String(c.latitude), String(c.longitude), kml!.file + ' · LineString ' + (lineIndex + 1) + ' / ' + (i + 1)))
    })
  }
  const candidates = points.slice()
  const names = new Set(nav?.legs.flatMap(leg => [leg.from, leg.to]).filter(Boolean))
  const mapped = new Map<string, Point>()
  const selected = new Map<string, string>()
  for (const name of names) {
    const automatic = named.get(name)
    const id = bindings.get(name) ?? (automatic?.length === 1 ? automatic[0].id : '')
    const match = candidates.find(p => p.id === id)
    selected.set(name, match?.id ?? '')
    if (!match) warnings.add('좌표 연결 필요 · ' + name)
    mapped.set(name, match ?? point(name, '', '', nav!.file + ' · ' + name))
  }
  if (nav) {
    const positions = new Map<string, number[]>()
    vertices.forEach((p, i) => group(positions, p.id, i))
    nav.legs.forEach((row, i) => {
      const from = mapped.get(row.from)
      const to = mapped.get(row.to)
      const leg = newLeg(from?.id, to?.id, 'import-leg-' + (i + 1))
      const start = positions.get(leg.fromWaypointId)
      const end = positions.get(leg.toWaypointId)
      if (vertices.length) {
        if (start?.length === 1 && end?.length === 1 && start[0] < end[0]) {
          leg.viaWaypointIds = vertices.slice(start[0] + 1, end[0]).map(p => p.id)
        } else warnings.add('구간 ' + (i + 1) + '의 LineString 순서 또는 끝점이 불일치합니다. 중간 경유점을 확인하세요.')
      }
      if (i && legs[i - 1].toWaypointId !== leg.fromWaypointId) warnings.add('구간 ' + (i + 1) + '의 출발점이 이전 도착점과 다릅니다.')
      const value = (n: number | null) => n === null ? '' : String(n)
      leg.altitudeReference = row.altitudeReference
      leg.startAltitude = { unit: row.altitudeUnit, value: value(row.startAltitude) }
      leg.endAltitude = { unit: row.altitudeUnit, value: value(row.endAltitude) }
      leg.plannedDistance = { unit: 'nm', value: value(row.distanceNm) }
      leg.plannedDuration = { unit: 'min', value: value(row.durationMin) }
      leg.plannedGroundSpeed = { unit: 'kt', value: value(row.groundSpeedKt) }
      leg.notes = [row.name, row.source, row.notes, nav.file + ' · ' + row.section].filter(Boolean).join(' · ')
      legs.push(leg)
    })
  } else if (vertices.length) {
    const leg = newLeg(vertices[0].id, vertices.at(-1)!.id, 'import-leg-1')
    leg.viaWaypointIds = vertices.slice(1, -1).map(p => p.id)
    leg.notes = line.name
    legs.push(leg)
  } else warnings.add('경로가 지정되지 않았습니다. 구간과 출발·도착 지점을 편집기에서 지정하세요.')
  const via = new Set(legs.flatMap(leg => leg.viaWaypointIds))
  for (const p of points) if (via.has(p.id)) p.type = 'via'
  const first = points.find(p => p.id === legs[0]?.fromWaypointId)
  const last = points.find(p => p.id === legs.at(-1)?.toWaypointId)
  if (first) first.type = 'departure'
  if (last && last === first) {
    const arrival = { ...last, id: 'import-arrival', type: 'destination' as const }
    points.push(arrival)
    legs.at(-1)!.toWaypointId = arrival.id
  } else if (last) last.type = 'destination'
  const files = [kml?.file, nav?.file].filter(Boolean).join(' + ')
  const draft: PlanDraft = {
    ...base, waypoints: points, legs, source: { kind: 'reference', label: files },
    importRecords: [...(kml?.records ?? []), ...(nav?.records ?? [])],
  }
  return { draft, warnings: [...warnings], candidates, selected }
}
