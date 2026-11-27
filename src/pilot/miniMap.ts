import { compilePath, type Position } from '../playback/route'
import type { RouteGuide } from '../playback/timeline'

const width = 320
const height = 164
const pad = 21
const wrap = (degrees: number) => ((degrees + 180) % 360 + 360) % 360 - 180

export function buildMiniMap(guide: RouteGuide) {
  const visits = guide.visits
  const origin = visits[0].waypoint
  const last = visits.at(-1)!
  const longitudeScale = Math.max(0.01, Math.cos((origin.latitude + last.waypoint.latitude) * Math.PI / 360))
  const route = [{ position: origin as Position, longitude: origin.longitude, seconds: visits[0].seconds }]
  const markerIndices = [0]
  for (let i = 1; i < visits.length; i++) {
    const from = visits[i - 1]
    const to = visits[i]
    const arc = compilePath([from.waypoint, to.waypoint])!
    const count = Math.max(1, Math.ceil(arc.distanceMeters / 150_000))
    for (let step = 1; step <= count; step++) {
      const fraction = step / count
      const position = arc.sample(fraction)
      const previousLongitude = route[route.length - 1].longitude
      route.push({ position, longitude: previousLongitude + wrap(position.longitude - previousLongitude),
        seconds: from.seconds + (to.seconds - from.seconds) * fraction })
    }
    markerIndices.push(route.length - 1)
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const { position, longitude } of route) {
    minX = Math.min(minX, longitude)
    maxX = Math.max(maxX, longitude)
    minY = Math.min(minY, position.latitude)
    maxY = Math.max(maxY, position.latitude)
  }
  const center = (minX + maxX) / 2
  const centerLat = (minY + maxY) / 2
  const scale = Math.min((width - 2 * pad) / Math.max(1e-6, (maxX - minX) * longitudeScale),
    (height - 2 * pad) / Math.max(1e-6, maxY - minY))
  const project = (position: Position, longitude: number) => ({
    x: width / 2 + (longitude - center) * longitudeScale * scale,
    y: height / 2 - (position.latitude - centerLat) * scale,
  })
  let length = 0
  const vertices = route.map(({ position, longitude, seconds }, i) => {
    const point = project(position, longitude)
    if (i) {
      const prev = project(route[i - 1].position, route[i - 1].longitude)
      length += Math.hypot(point.x - prev.x, point.y - prev.y)
    }
    return { ...point, seconds, length }
  })
  const markers = visits.map((visit, index) => ({ ...vertices[markerIndices[index]], waypoint: visit.waypoint }))
  function locate(seconds: number, position: Position) {
    let low = 1, high = vertices.length - 1
    while (low < high) {
      const index = Math.floor((low + high) / 2)
      if (vertices[index].seconds <= seconds) low = index + 1
      else high = index
    }
    const from = vertices[low - 1]
    const to = vertices[low]
    const longitude = route[low - 1].longitude
    const point = project(position, longitude + wrap(position.longitude - longitude))
    const chord = Math.hypot(to.x - from.x, to.y - from.y)
    const along = chord ? ((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / chord : 0
    return { ...point, covered: length ? (from.length + Math.max(0, Math.min(chord, along))) / length : 0 }
  }
  // Keep all visits for progress and focus, even where static symbols coincide.
  const isEndpoint = (marker: typeof markers[number]) =>
    marker.waypoint.type === 'departure' || marker.waypoint.type === 'destination'
  const cellOf = ({ x, y }: typeof markers[number]) => Math.round(x / 7) + ',' + Math.round(y / 7)
  const cells = new Set(markers.filter(isEndpoint).map(cellOf))
  const symbols = markers.filter(marker => {
    if (isEndpoint(marker)) return true
    const cell = cellOf(marker)
    if (cells.has(cell)) return false
    cells.add(cell)
    return true
  })
  return { width, height, markers, symbols, locate,
    path: 'M ' + vertices.map(p => p.x.toFixed(2) + ' ' + p.y.toFixed(2)).join(' L ') }
}
