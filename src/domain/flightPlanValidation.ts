import {
  FLIGHT_PLAN_SCHEMA_VERSION,
  altitudeReferences,
  altitudeUnits,
  dataSourceKinds,
  distanceUnits,
  durationUnits,
  speedUnits,
  waypointTypes,
} from './flightPlan'
import type {
  DataSource,
  FlightLeg,
  FlightPlanImportResult,
  ImportRecord,
  PlaybackSettings,
  Quantity,
  ValidationIssue,
  Waypoint,
} from './flightPlan'
import { validateRoute } from './flightPlanRoute'
import { checkpointModes, cueDurations, groundHeights } from './presentationSettings'

type JsonObject = Record<string, unknown>
type ErrorCode = ValidationIssue['code']

function isObject(value: unknown): value is JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function createReader(issues: ValidationIssue[]) {
  function error(code: ErrorCode, path: string, message: string) {
    issues.push({ severity: 'error', code, path, message })
  }

  function object(value: unknown, path: string, fields: readonly string[]) {
    if (!isObject(value)) {
      error(value === undefined ? 'required' : 'invalid-type', path, 'JSON 객체를 입력하세요.')
      return
    }
    for (const field of Object.keys(value)) {
      if (!fields.includes(field)) {
        error('unknown-field', path === '$' ? field : `${path}.${field}`, '스키마 버전 1에 없는 필드입니다.')
      }
    }
    return value
  }

  function list<T>(value: unknown, path: string, readItem: (item: unknown, itemPath: string) => T | undefined) {
    if (!Array.isArray(value)) {
      error(value === undefined ? 'required' : 'invalid-type', path, 'JSON 배열을 입력하세요.')
      return
    }
    const items: T[] = []
    for (let index = 0; index < value.length; index++) {
      const item = readItem(value[index], `${path}[${index}]`)
      if (item !== undefined) items.push(item)
    }
    return items.length === value.length ? items : undefined
  }

  function text(value: unknown, path: string) {
    if (typeof value !== 'string' || value.trim() === '') {
      const missing = value === undefined || value === null || typeof value === 'string'
      error(missing ? 'required' : 'invalid-type', path, '비어 있지 않은 문자열을 입력하세요.')
      return
    }
    return value.trim()
  }

  function number(value: unknown, path: string, min: number, max: number, includeMin = true) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      error(value === undefined || value === null ? 'required' : 'invalid-type', path, '유한한 숫자를 입력하세요.')
      return
    }
    if (value < min || value > max || (!includeMin && value === min)) {
      const range = Number.isFinite(max) ? `${min} 이상 ${max} 이하` : `${min} ${includeMin ? '이상' : '초과'}`
      error('out-of-range', path, `${range}의 숫자를 입력하세요.`)
      return
    }
    return value === 0 ? 0 : value
  }

  function choice<T extends string>(
    value: unknown,
    path: string,
    options: readonly T[],
    code: 'invalid-value' | 'invalid-unit' = 'invalid-value',
  ) {
    const selected = options.find((option) => option === value)
    if (selected === undefined) {
      const missing = value === undefined || value === null || value === ''
      error(missing ? 'required' : code, path, `허용 값은 ${options.join(', ')}입니다.`)
    }
    return selected
  }

  function quantity<T extends string>(
    value: unknown, path: string, units: readonly T[], min: number, includeMin = true,
  ): Quantity<T> | undefined {
    const data = object(value, path, ['value', 'unit'])
    if (!data) return
    const amount = number(data.value, `${path}.value`, min, Infinity, includeMin)
    const unit = choice(data.unit, `${path}.unit`, units, 'invalid-unit')
    if (amount === undefined || unit === undefined) return
    return { value: amount, unit }
  }

  function source(value: unknown, path: string): DataSource | undefined {
    const data = object(value, path, ['kind', 'label'])
    if (!data) return
    const kind = choice(data.kind, `${path}.kind`, dataSourceKinds)
    const label = text(data.label, `${path}.label`)
    if (kind && label) return { kind, label }
  }

  function waypoint(value: unknown, path: string): Waypoint | undefined {
    const data = object(value, path, ['id', 'name', 'latitude', 'longitude', 'type', 'source'])
    if (!data) return
    const id = text(data.id, `${path}.id`)
    const name = text(data.name, `${path}.name`)
    const latitude = number(data.latitude, `${path}.latitude`, -90, 90)
    const longitude = number(data.longitude, `${path}.longitude`, -180, 180)
    const type = choice(data.type, `${path}.type`, waypointTypes)
    const provenance = source(data.source, `${path}.source`)
    if (id && name && latitude !== undefined && longitude !== undefined && type && provenance) {
      return { id, name, latitude, longitude, type, source: provenance }
    }
  }

  function leg(value: unknown, path: string): FlightLeg | undefined {
    const data = object(value, path, [
      'id', 'fromWaypointId', 'toWaypointId', 'viaWaypointIds', 'startAltitude', 'endAltitude',
      'altitudeReference', 'plannedDistance', 'plannedDuration', 'plannedGroundSpeed', 'notes',
    ])
    if (!data) return
    const id = text(data.id, `${path}.id`)
    const fromWaypointId = text(data.fromWaypointId, `${path}.fromWaypointId`)
    const toWaypointId = text(data.toWaypointId, `${path}.toWaypointId`)
    const viaWaypointIds = list(data.viaWaypointIds, `${path}.viaWaypointIds`, text)
    const altitudeReference = choice(data.altitudeReference, `${path}.altitudeReference`, altitudeReferences)
    const minimumAltitude = altitudeReference === 'AGL' ? 0 : -Infinity
    const startAltitude = quantity(data.startAltitude, `${path}.startAltitude`, altitudeUnits, minimumAltitude)
    const endAltitude = quantity(data.endAltitude, `${path}.endAltitude`, altitudeUnits, minimumAltitude)
    const plannedDistance = data.plannedDistance === null ? null
      : quantity(data.plannedDistance, `${path}.plannedDistance`, distanceUnits, 0)
    const plannedDuration = data.plannedDuration === undefined ? undefined
      : quantity(data.plannedDuration, `${path}.plannedDuration`, durationUnits, 0, false)
    const plannedGroundSpeed = data.plannedGroundSpeed === undefined ? undefined
      : quantity(data.plannedGroundSpeed, `${path}.plannedGroundSpeed`, speedUnits, 0, false)
    const notes = data.notes === undefined ? undefined : text(data.notes, `${path}.notes`)
    if (data.plannedDuration === undefined && data.plannedGroundSpeed === undefined) {
      error('required', `${path}.plannedDuration`, '계획 소요시간 또는 계획 지상속도를 입력하세요.')
    }
    if (!id || !fromWaypointId || !toWaypointId || !viaWaypointIds || !altitudeReference ||
        !startAltitude || !endAltitude || plannedDistance === undefined) return
    const common = {
      id, fromWaypointId, toWaypointId, viaWaypointIds, altitudeReference,
      startAltitude, endAltitude, plannedDistance, ...(notes === undefined ? {} : { notes }),
    }
    if (plannedDuration) {
      return { ...common, plannedDuration, ...(plannedGroundSpeed ? { plannedGroundSpeed } : {}) }
    }
    if (plannedGroundSpeed) return { ...common, plannedGroundSpeed }
  }

  function playbackSettings(value: unknown): PlaybackSettings | undefined {
    const path = 'playbackSettings'
    const data = object(value, path, ['speedMultiplier', 'showCheckpointLabels', 'takeoffHeadingDegrees',
      'landingHeadingDegrees', 'checkpointMode', 'presentation'])
    if (!data) return
    const speedMultiplier = number(data.speedMultiplier, `${path}.speedMultiplier`, 0, Infinity, false)
    const showCheckpointLabels = data.showCheckpointLabels
    if (typeof showCheckpointLabels !== 'boolean') {
      error(showCheckpointLabels === undefined ? 'required' : 'invalid-type',
        `${path}.showCheckpointLabels`, 'true 또는 false를 입력하세요.')
      return
    }
    if (speedMultiplier === undefined) return
    const settings: PlaybackSettings = { speedMultiplier, showCheckpointLabels }
    if (data.checkpointMode !== undefined) {
      settings.checkpointMode = choice(data.checkpointMode, path + '.checkpointMode', checkpointModes)
      if (settings.checkpointMode && (settings.checkpointMode !== 'hidden') !== showCheckpointLabels) {
        error('invalid-value', path + '.checkpointMode', '지점 표시 모드와 기본 표시 여부를 일치시키세요.')
      }
    }
    if (data.presentation !== undefined) {
      const key = path + '.presentation'
      const p = object(data.presentation, key, ['departure', 'arrival', 'groundAglMeters', 'departureSeconds', 'arrivalSeconds'])
      if (p) {
        for (const flag of ['departure', 'arrival']) {
          if (typeof p[flag] !== 'boolean') error('invalid-type', key + '.' + flag, 'true 또는 false를 입력하세요.')
        }
        const setting = (field: string, options: readonly number[]) => {
          const v = options.find(n => n === p[field])
          if (v === undefined) error('invalid-value', key + '.' + field, '허용 값은 ' + options.join(', ') + '입니다.')
          return v
        }
        const groundAglMeters = setting('groundAglMeters', groundHeights)
        const departureSeconds = setting('departureSeconds', cueDurations)
        const arrivalSeconds = setting('arrivalSeconds', cueDurations)
        if (typeof p.departure === 'boolean' && typeof p.arrival === 'boolean' && groundAglMeters && departureSeconds && arrivalSeconds) {
          settings.presentation = { departure: p.departure, arrival: p.arrival, groundAglMeters, departureSeconds, arrivalSeconds }
        }
      }
    }
    for (const field of ['takeoffHeadingDegrees', 'landingHeadingDegrees'] as const) {
      if (data[field] === undefined) continue
      const fieldPath = path + '.' + field
      const heading = number(data[field], fieldPath, 0, Infinity)
      if (heading === undefined) continue
      if (heading >= 360) error('out-of-range', fieldPath, '헤딩은 0° 이상 360° 미만이어야 합니다.')
      else settings[field] = heading
    }
    return settings
  }

  function importRecord(value: unknown, path: string): ImportRecord | undefined {
    const row = object(value, path, ['file', 'section', 'fields'])
    if (!row) return
    const file = text(row.file, path + '.file')
    const section = text(row.section, path + '.section')
    if (!isObject(row.fields)) {
      error('invalid-type', path + '.fields', '원본 필드 객체가 필요합니다.')
      return
    }
    const entries: [string, string | number | null][] = []
    for (const [key, entry] of Object.entries(row.fields)) {
      if (entry === null || typeof entry === 'string' || (typeof entry === 'number' && Number.isFinite(entry))) {
        entries.push([key, entry])
      } else error('invalid-type', path + '.fields.' + key, '원본 값은 숫자, 문자열 또는 null이어야 합니다.')
    }
    if (file && section) return { file, section, fields: Object.fromEntries(entries) }
  }

  return { error, object, list, text, source, waypoint, leg, playbackSettings, importRecord }
}

export function validateFlightPlan(input: unknown): FlightPlanImportResult {
  const issues: ValidationIssue[] = []
  const read = createReader(issues)
  if (!isObject(input)) {
    read.error('invalid-type', '$', '비행계획은 JSON 객체여야 합니다.')
    return { ok: false, issues }
  }
  if (input.schemaVersion !== FLIGHT_PLAN_SCHEMA_VERSION) {
    if (input.schemaVersion === undefined) {
      read.error('required', 'schemaVersion', '스키마 버전을 입력하세요.')
    } else {
      read.error('unsupported-version', 'schemaVersion', `스키마 버전 ${FLIGHT_PLAN_SCHEMA_VERSION}을 사용하세요.`)
    }
    return { ok: false, issues }
  }

  read.object(input, '$', ['schemaVersion', 'id', 'name', 'aircraft', 'source', 'waypoints', 'legs', 'playbackSettings', 'importRecords'])
  const importRecords = input.importRecords === undefined ? undefined : read.list(input.importRecords, 'importRecords', read.importRecord)
  const id = read.text(input.id, 'id')
  const name = read.text(input.name, 'name')
  const aircraft = read.text(input.aircraft, 'aircraft')
  const source = read.source(input.source, 'source')
  const waypoints = read.list(input.waypoints, 'waypoints', read.waypoint)
  const legs = read.list(input.legs, 'legs', read.leg)
  const playbackSettings = read.playbackSettings(input.playbackSettings)

  if (!id || !name || !aircraft || !source || !waypoints || !legs || !playbackSettings ||
      issues.some(({ severity }) => severity === 'error')) return { ok: false, issues }
  validateRoute(waypoints, legs, issues)
  if (issues.some(({ severity }) => severity === 'error')) return { ok: false, issues }
  return {
    ok: true,
    plan: { schemaVersion: FLIGHT_PLAN_SCHEMA_VERSION, id, name, aircraft, source, waypoints, legs, playbackSettings,
      ...(importRecords ? { importRecords } : {}) },
    issues,
  }
}
