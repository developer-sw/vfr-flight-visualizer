import type { FlightLeg, FlightPlan, PresentationHeadings, ValidationIssue, Waypoint } from '../domain/flightPlan'
import { distanceToMeters, durationToSeconds, speedToMetersPerSecond } from '../domain/flightPlanRoute'
import { compilePath } from './route'

export type PlaybackIssue = Omit<ValidationIssue, 'code'> & {
  code: ValidationIssue['code'] | 'altitude-discontinuity' | 'altitude-reference-change'
}
export type DurationSource = 'planned-duration' | 'planned-distance-and-speed' | 'coordinate-distance-and-speed'

interface TimedLeg {
  leg: FlightLeg
  start: number
  end: number
  startMeters: number
  endMeters: number
  durationSource: DurationSource
  path: NonNullable<ReturnType<typeof compilePath>>
}

export interface PlaybackTimeline {
  legs: TimedLeg[]
  stops: { id: string; seconds: number }[]
  totalSeconds: number
  guide: RouteGuide
  headings: PresentationHeadings
}

export interface RouteVisit {
  readonly waypoint: Readonly<Pick<Waypoint, 'id' | 'name' | 'latitude' | 'longitude' | 'type'>>
  readonly seconds: number
}

export interface RouteGuide {
  readonly visits: readonly RouteVisit[]
  readonly legs: ReadonlyMap<string, { readonly first: number; readonly last: number }>
  readonly showLabels: boolean
}

function altitudeMeters(altitude: FlightLeg['startAltitude']) {
  return altitude.value * (altitude.unit === 'ft' ? 0.3048 : 1)
}

function legDuration(leg: FlightLeg, coordinateMeters: number): { seconds: number; source: DurationSource } {
  if (leg.plannedDuration) {
    return { seconds: leg.plannedDuration.value * durationToSeconds[leg.plannedDuration.unit], source: 'planned-duration' }
  }
  const distance = leg.plannedDistance
  const meters = distance ? distance.value * distanceToMeters[distance.unit] : coordinateMeters
  const speed = leg.plannedGroundSpeed
  return {
    seconds: meters / (speed.value * speedToMetersPerSecond[speed.unit]),
    source: distance ? 'planned-distance-and-speed' : 'coordinate-distance-and-speed',
  }
}

/** Input is the owned, normalized copy returned by S02 validation. */
export function buildTimeline(plan: FlightPlan, issues: PlaybackIssue[]): PlaybackTimeline | null {
  const waypoints = new Map(plan.waypoints.map((point) => [point.id, point]))
  const legs: TimedLeg[] = []
  const stops = [{ id: plan.legs[0].fromWaypointId, seconds: 0 }]
  const visits: RouteVisit[] = [{ waypoint: waypoints.get(stops[0].id)!, seconds: 0 }]
  const guideLegs = new Map<string, { first: number; last: number }>()
  let totalSeconds = 0
  for (const [index, leg] of plan.legs.entries()) {
    const ids = [leg.fromWaypointId, ...leg.viaWaypointIds, leg.toWaypointId]
    const points = ids.map((id) => waypoints.get(id)!)
    const path = compilePath(points)
    if (!path) {
      issues.push({ severity: 'error', code: 'invalid-route', path: `legs[${index}]`,
        message: '서로 정반대에 있는 두 좌표의 이동 방향을 정할 수 없습니다. 경유점을 지정하세요.' })
      return null
    }
    const duration = legDuration(leg, path.distanceMeters)
    const end = totalSeconds + duration.seconds
    if (!Number.isFinite(end) || end <= totalSeconds) {
      issues.push({ severity: 'error', code: 'out-of-range', path: `legs[${index}].plannedDuration`,
        message: '재생 시간축에서 구분 가능한 양수 소요시간이 필요합니다.' })
      return null
    }
    const startMeters = altitudeMeters(leg.startAltitude)
    const previous = legs.at(-1)
    if (previous && previous.leg.altitudeReference !== leg.altitudeReference) {
      issues.push({ severity: 'warning', code: 'altitude-reference-change', path: `legs[${index}].altitudeReference`,
        message: '구간 경계에서 고도 기준이 바뀝니다. 실제 카메라 높이의 연속성은 수직 기준 변환 후 확인하세요.' })
    } else if (previous && Math.abs(previous.endMeters - startMeters) > 1e-8) {
      issues.push({ severity: 'error', code: 'altitude-discontinuity', path: `legs[${index}].startAltitude`,
        message: '같은 기준에서 이전 종료 고도와 현재 시작 고도가 다릅니다. 경계의 원본 고도를 확인하세요.' })
      return null
    }
    legs.push({ leg, start: totalSeconds, end, startMeters, endMeters: altitudeMeters(leg.endAltitude),
      durationSource: duration.source, path })
    const firstVisit = visits.length - 1
    for (let i = 1; i < points.length; i++) {
      const progress = path.waypointProgress[i]
      visits.push({ waypoint: points[i], seconds: progress === 1 ? end : totalSeconds + (end - totalSeconds) * progress })
    }
    guideLegs.set(leg.id, { first: firstVisit, last: visits.length - 1 })
    totalSeconds = end
    if (points[points.length - 1].type !== 'via') stops.push({ id: leg.toWaypointId, seconds: end })
  }
  const { takeoffHeadingDegrees, landingHeadingDegrees, showCheckpointLabels } = plan.playbackSettings
  return {
    legs, stops, totalSeconds, guide: { visits, legs: guideLegs, showLabels: showCheckpointLabels },
    headings: { takeoffHeadingDegrees, landingHeadingDegrees },
  }
}
