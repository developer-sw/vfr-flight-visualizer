import type { CheckpointMode, PresentationSettings } from './presentationSettings'

export const FLIGHT_PLAN_SCHEMA_VERSION = 1

export const altitudeReferences = ['AGL', 'AMSL', 'ELLIPSOID'] as const
export const waypointTypes = ['departure', 'checkpoint', 'via', 'destination'] as const
export const dataSourceKinds = ['user', 'reference', 'synthetic'] as const
export const altitudeUnits = ['ft', 'm'] as const
export const durationUnits = ['s', 'min'] as const
export const distanceUnits = ['m', 'km', 'nm'] as const
export const speedUnits = ['kt', 'km/h', 'm/s'] as const

export type AltitudeReference = typeof altitudeReferences[number]

/** Entry defaults for new plans. Imported quantities always require explicit metadata. */
export const defaultPlanAltitude = { reference: 'AMSL', unit: 'ft' } as const

export interface DataSource {
  kind: typeof dataSourceKinds[number]
  label: string
}

export interface Waypoint {
  id: string
  name: string
  /** WGS84 decimal degrees supplied for this waypoint. */
  latitude: number
  longitude: number
  type: typeof waypointTypes[number]
  source: DataSource
}

export interface Quantity<Unit extends string> {
  value: number
  unit: Unit
}

type Altitude = Quantity<typeof altitudeUnits[number]>
type Duration = Quantity<typeof durationUnits[number]>
type Speed = Quantity<typeof speedUnits[number]>

export type FlightLeg = {
  id: string
  fromWaypointId: string
  toWaypointId: string
  /** Intermediate waypoints, in traversal order. */
  viaWaypointIds: string[]
  startAltitude: Altitude
  endAltitude: Altitude
  altitudeReference: AltitudeReference
  /** Original planned distance. null explicitly records that it was unavailable. */
  plannedDistance: Quantity<typeof distanceUnits[number]> | null
  notes?: string
} & (
  | { plannedDuration: Duration; plannedGroundSpeed?: Speed }
  | { plannedDuration?: never; plannedGroundSpeed: Speed }
)

/** True-north visual headings. Omit either endpoint to follow its route course. */
export interface PresentationHeadings {
  takeoffHeadingDegrees?: number
  landingHeadingDegrees?: number
}

export interface PlaybackSettings extends PresentationHeadings {
  speedMultiplier: number
  showCheckpointLabels: boolean
  checkpointMode?: CheckpointMode
  presentation?: PresentationSettings
}

/** Original imported values. Editing a waypoint or a planned quantity leaves these rows intact. */
export interface ImportRecord {
  file: string
  section: string
  fields: Record<string, number | string | null>
}

export interface FlightPlan {
  schemaVersion: typeof FLIGHT_PLAN_SCHEMA_VERSION
  id: string
  name: string
  aircraft: string
  source: DataSource
  importRecords?: ImportRecord[]
  waypoints: Waypoint[]
  /** The ordered route. Waypoint storage order does not define traversal order. */
  legs: FlightLeg[]
  playbackSettings: PlaybackSettings
}

export interface ValidationIssue {
  severity: 'error' | 'warning'
  code:
    | 'invalid-json'
    | 'required'
    | 'invalid-type'
    | 'invalid-value'
    | 'invalid-unit'
    | 'out-of-range'
    | 'unknown-field'
    | 'unsupported-version'
    | 'duplicate-id'
    | 'unknown-waypoint'
    | 'invalid-route'
    | 'unused-waypoint'
    | 'missing-planned-distance'
    | 'distance-mismatch'
    | 'timing-mismatch'
  /** Location in the JSON document, with $ meaning the root. */
  path: string
  message: string
}

export type FlightPlanImportResult =
  | { ok: true; plan: FlightPlan; issues: ValidationIssue[] }
  | { ok: false; issues: ValidationIssue[] }
