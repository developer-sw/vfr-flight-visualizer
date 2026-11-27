import type { FlightLeg, ValidationIssue, Waypoint } from './flightPlan'

export const distanceToMeters = { m: 1, km: 1000, nm: 1852 } as const
export const durationToSeconds = { s: 1, min: 60 } as const
export const speedToMetersPerSecond = { kt: 1852 / 3600, 'km/h': 1000 / 3600, 'm/s': 1 } as const
const meanEarthRadiusMeters = 6_371_008.8

export function horizontalDistanceMeters(start: Pick<Waypoint, 'latitude' | 'longitude'>, end: Pick<Waypoint, 'latitude' | 'longitude'>) {
  if (start.latitude === end.latitude && (Math.abs(start.latitude) === 90 ||
      Math.abs(start.longitude - end.longitude) === 360)) return 0
  const radians = Math.PI / 180
  const startLatitude = start.latitude * radians
  const endLatitude = end.latitude * radians
  const latitudeTerm = Math.sin((endLatitude - startLatitude) / 2) ** 2
  const longitudeTerm = Math.sin((end.longitude - start.longitude) * radians / 2) ** 2
  const a = latitudeTerm + Math.cos(startLatitude) * Math.cos(endLatitude) * longitudeTerm
  return 2 * meanEarthRadiusMeters * Math.asin(Math.sqrt(Math.min(1, a)))
}

function checkPlannedValues(leg: FlightLeg, points: Waypoint[], path: string, issues: ValidationIssue[]) {
  const differenceExceedsTolerance = (expected: number, actual: number) =>
    Number.isFinite(expected) && Number.isFinite(actual) &&
    Math.abs(expected - actual) > Math.max(185.2, expected * 0.05)

  if (leg.plannedDistance === null) {
    issues.push({
      severity: 'warning', code: 'missing-planned-distance', path: `${path}.plannedDistance`,
      message: '원본 계획 거리가 제공되지 않았습니다.',
    })
    return
  }
  const plannedMeters = leg.plannedDistance.value * distanceToMeters[leg.plannedDistance.unit]
  let coordinateMeters = 0
  for (let index = 1; index < points.length; index++) {
    coordinateMeters += horizontalDistanceMeters(points[index - 1], points[index])
  }
  if (differenceExceedsTolerance(plannedMeters, coordinateMeters)) {
    issues.push({
      severity: 'warning', code: 'distance-mismatch', path: `${path}.plannedDistance`,
      message: '원본 계획 거리와 지점 좌표로 추정한 수평 거리에 차이가 있습니다.',
    })
  }
  if (leg.plannedDuration && leg.plannedGroundSpeed) {
    const seconds = leg.plannedDuration.value * durationToSeconds[leg.plannedDuration.unit]
    const metersPerSecond = leg.plannedGroundSpeed.value * speedToMetersPerSecond[leg.plannedGroundSpeed.unit]
    if (differenceExceedsTolerance(plannedMeters, seconds * metersPerSecond)) {
      issues.push({
        severity: 'warning', code: 'timing-mismatch', path: `${path}.plannedDuration`,
        message: '계획 시간과 지상속도로 계산한 거리가 원본 계획 거리와 다릅니다.',
      })
    }
  }
}

export function validateRoute(waypoints: Waypoint[], legs: FlightLeg[], issues: ValidationIssue[]) {
  function error(code: 'duplicate-id' | 'unknown-waypoint' | 'invalid-route', path: string, message: string) {
    issues.push({ severity: 'error', code, path, message })
  }

  const byId = new Map<string, Waypoint>()
  let departures = 0
  let destinations = 0
  waypoints.forEach((point, index) => {
    if (byId.has(point.id)) {
      error('duplicate-id', `waypoints[${index}].id`, '중복된 지점 ID입니다.')
    } else {
      byId.set(point.id, point)
    }
    if (point.type === 'departure') departures += 1
    if (point.type === 'destination') destinations += 1
  })
  if (departures !== 1 || destinations !== 1) {
    error('invalid-route', 'waypoints', '출발지와 목적지를 각각 하나씩 입력하세요.')
  }
  if (legs.length === 0) {
    error('invalid-route', 'legs', '연결된 구간을 하나 이상 입력하세요.')
    return
  }

  const legIds = new Set<string>()
  const usedIds = new Set<string>()
  const pointsByLeg: Waypoint[][] = []
  legs.forEach((leg, index) => {
    const path = `legs[${index}]`
    if (legIds.has(leg.id)) error('duplicate-id', `${path}.id`, '중복된 구간 ID입니다.')
    legIds.add(leg.id)
    if (index > 0 && legs[index - 1].toWaypointId !== leg.fromWaypointId) {
      error('invalid-route', `${path}.fromWaypointId`, '이전 구간의 도착 지점이 현재 구간의 출발 지점이어야 합니다.')
    }

    const stops = [
      { id: leg.fromWaypointId, field: 'fromWaypointId' },
      ...leg.viaWaypointIds.map((id, viaIndex) => ({ id, field: `viaWaypointIds[${viaIndex}]` })),
      { id: leg.toWaypointId, field: 'toWaypointId' },
    ]
    const points: Waypoint[] = []
    stops.forEach(({ id, field }, stopIndex) => {
      const stopPath = `${path}.${field}`
      const point = byId.get(id)
      if (!point) {
        error('unknown-waypoint', stopPath, '지점 목록에 없는 ID입니다.')
        return
      }
      points.push(point)
      usedIds.add(id)
      if (id === stops[stopIndex - 1]?.id) {
        error('invalid-route', stopPath, '같은 지점 ID가 구간에서 연속으로 나타납니다.')
      }
      const requiredType = index === 0 && stopIndex === 0 ? 'departure'
        : index === legs.length - 1 && stopIndex === stops.length - 1 ? 'destination'
        : field.startsWith('viaWaypointIds') ? 'via' : null
      if (requiredType ? point.type !== requiredType : point.type === 'departure' || point.type === 'destination') {
        const message = requiredType === 'departure' ? '첫 구간은 출발지에서 시작해야 합니다.'
          : requiredType === 'destination' ? '마지막 구간은 목적지에서 끝나야 합니다.'
          : requiredType === 'via' ? '구간 내부 지점은 경유점 유형이어야 합니다.'
          : '출발지와 목적지는 전체 경로의 양 끝에서만 사용할 수 있습니다.'
        error('invalid-route', stopPath, message)
      }
    })
    pointsByLeg.push(points)
  })

  if (issues.some(({ severity }) => severity === 'error')) return
  waypoints.forEach((point, index) => {
    if (!usedIds.has(point.id)) {
      issues.push({
        severity: 'warning', code: 'unused-waypoint', path: `waypoints[${index}].id`,
        message: '이 지점을 참조하는 구간이 없습니다.',
      })
    }
  })
  legs.forEach((leg, index) => checkPlannedValues(leg, pointsByLeg[index], `legs[${index}]`, issues))
}
