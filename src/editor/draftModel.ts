import { defaultPlanAltitude, FLIGHT_PLAN_SCHEMA_VERSION } from '../domain/flightPlan'
import type { FlightLeg, FlightPlan, PresentationHeadings, Waypoint } from '../domain/flightPlan'

export type Entry<Unit extends string> = { value: string; unit: Unit }
type DraftPoint = Omit<Waypoint, 'latitude' | 'longitude'> & { latitude: string; longitude: string }
export type DraftLeg = Pick<FlightLeg, 'id' | 'fromWaypointId' | 'toWaypointId' | 'viaWaypointIds' | 'altitudeReference'> & {
  startAltitude: Entry<FlightLeg['startAltitude']['unit']>
  endAltitude: Entry<FlightLeg['endAltitude']['unit']>
  plannedDuration: Entry<NonNullable<FlightLeg['plannedDuration']>['unit']>
  plannedDistance: Entry<NonNullable<FlightLeg['plannedDistance']>['unit']>
  plannedGroundSpeed: Entry<NonNullable<FlightLeg['plannedGroundSpeed']>['unit']>
  notes: string
}

export type HeadingField = keyof PresentationHeadings
type DraftSettings = Omit<FlightPlan['playbackSettings'], HeadingField> & Partial<Record<HeadingField, string>>
export type PlanDraft = Omit<FlightPlan, 'waypoints' | 'legs' | 'playbackSettings'> & {
  waypoints: DraftPoint[]
  legs: DraftLeg[]
  playbackSettings: DraftSettings
}

export function newPoint(type: Waypoint['type']): DraftPoint {
  return { id: crypto.randomUUID(), type, name: '', latitude: '', longitude: '', source: { kind: 'user', label: '직접 입력' } }
}

export function newLeg(fromWaypointId = '', toWaypointId = '', id: string = crypto.randomUUID()): DraftLeg {
  return {
    id, fromWaypointId, toWaypointId, viaWaypointIds: [], notes: '',
    altitudeReference: defaultPlanAltitude.reference,
    startAltitude: { unit: defaultPlanAltitude.unit, value: '' },
    endAltitude: { unit: defaultPlanAltitude.unit, value: '' },
    plannedDuration: { unit: 's', value: '' }, plannedDistance: { unit: 'nm', value: '' },
    plannedGroundSpeed: { unit: 'kt', value: '' },
  }
}

export function newDraft(): PlanDraft {
  const departure = newPoint('departure')
  const destination = newPoint('destination')
  return {
    schemaVersion: FLIGHT_PLAN_SCHEMA_VERSION, id: crypto.randomUUID(), name: '', aircraft: '',
    source: { kind: 'user', label: '직접 입력' },
    waypoints: [departure, destination], legs: [newLeg(departure.id, destination.id)],
    playbackSettings: { speedMultiplier: 1, showCheckpointLabels: true },
  }
}
