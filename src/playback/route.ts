import type { Waypoint } from '../domain/flightPlan'
import { horizontalDistanceMeters } from '../domain/flightPlanRoute'

export type Position = Pick<Waypoint, 'latitude' | 'longitude'>
type Vector = [number, number, number]
interface Arc {
  from: Position
  to: Position
  a: Vector
  tangent: Vector
  angle: number
  start: number
  length: number
}
const radians = Math.PI / 180

function unitVector(point: Position): Vector {
  const latitude = point.latitude * radians
  const longitude = point.longitude * radians
  return [Math.cos(latitude) * Math.cos(longitude), Math.cos(latitude) * Math.sin(longitude), Math.sin(latitude)]
}

function cross(a: Vector, b: Vector): Vector {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

function position(point: Position): Position {
  return { latitude: point.latitude, longitude: point.longitude }
}

/** Compile the ordered WGS84 coordinates once. Angular interpolation uses a sphere. */
export function compilePath(points: readonly Position[]) {
  const arcs: Arc[] = []
  const offsets = [0]
  let distanceMeters = 0
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]
    const to = points[i]
    const length = horizontalDistanceMeters(from, to)
    offsets.push(distanceMeters + length)
    if (length === 0) continue
    const a = unitVector(from)
    const b = unitVector(to)
    const normal = cross(a, b)
    const sine = Math.hypot(...normal)
    const cosine = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    // Antipodes have no unique shorter arc. Only the plan author can resolve it.
    if (cosine < 0 && sine < 1e-14) return null
    const tangent: Vector = sine > 0 ? cross([normal[0] / sine, normal[1] / sine, normal[2] / sine], a) : [0, 0, 0]
    arcs.push({ from, to, a, tangent, angle: Math.atan2(sine, cosine), start: distanceMeters, length })
    distanceMeters += length
  }

  function arcAt(progress: number) {
    const distance = progress * distanceMeters
    return arcs.find((part) => distance < part.start + part.length) ?? arcs.at(-1)
  }

  function sample(progress: number): Position {
    if (progress >= 1) return position(points[points.length - 1])
    if (progress <= 0 || distanceMeters === 0) return position(points[0])
    const distance = progress * distanceMeters
    const arc = arcAt(progress)
    if (!arc) return position(points[points.length - 1])
    const fraction = (distance - arc.start) / arc.length
    if (fraction >= 1) return position(arc.to)
    if (fraction <= 0) return position(arc.from)
    const c = Math.cos(fraction * arc.angle)
    const s = Math.sin(fraction * arc.angle)
    const [x, y, z] = arc.a.map((value, i) => value * c + arc.tangent[i] * s)
    return { latitude: Math.atan2(z, Math.hypot(x, y)) / radians, longitude: Math.atan2(y, x) / radians }
  }
  function courseDegrees(progress: number, point: Position) {
    const arc = arcAt(progress)
    if (!arc) return null
    // The great-circle normal crossed with the local radius is the forward tangent.
    const forward = cross(cross(arc.a, arc.tangent), unitVector(point))
    const lon = point.longitude * radians
    const lat = point.latitude * radians
    const east = -Math.sin(lon) * forward[0] + Math.cos(lon) * forward[1]
    const north = -Math.sin(lat) * (Math.cos(lon) * forward[0] + Math.sin(lon) * forward[1]) + Math.cos(lat) * forward[2]
    return (Math.atan2(east, north) / radians + 360) % 360
  }
  const waypointProgress = offsets.map((offset, i) => distanceMeters > 0 ? offset / distanceMeters : i / (points.length - 1))
  return { distanceMeters, sample, courseDegrees, waypointProgress }
}
