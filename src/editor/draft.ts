import type { FlightLeg, FlightPlan, Quantity, Waypoint } from '../domain/flightPlan'
import { validateFlightPlan } from '../domain/flightPlanValidation'
import { buildTimeline, type PlaybackIssue } from '../playback/timeline'
import { newPoint, type Entry, type PlanDraft } from './draftModel'

export { newDraft, newLeg, newPoint, type DraftLeg, type HeadingField, type PlanDraft } from './draftModel'

export function toDraft(plan: FlightPlan): PlanDraft {
  const copy = structuredClone(plan)
  const { takeoffHeadingDegrees, landingHeadingDegrees, ...settings } = copy.playbackSettings
  return {
    ...copy,
    playbackSettings: {
      ...settings, takeoffHeadingDegrees: takeoffHeadingDegrees?.toString(), landingHeadingDegrees: landingHeadingDegrees?.toString(),
    },
    waypoints: copy.waypoints.map(point => ({ ...point, latitude: String(point.latitude), longitude: String(point.longitude) })),
    legs: copy.legs.map(leg => {
      const fields = newLegValues(leg)
      return { ...leg, ...fields, notes: leg.notes ?? '' }
    }),
  }
}

function newLegValues(leg: FlightLeg) {
  const entry = <U extends string>(quantity: Quantity<U> | null | undefined, defaultUnit: U): Entry<U> =>
    quantity ? { value: String(quantity.value), unit: quantity.unit } : { value: '', unit: defaultUnit }
  return {
    startAltitude: entry(leg.startAltitude, 'ft'), endAltitude: entry(leg.endAltitude, 'ft'),
    plannedDuration: entry(leg.plannedDuration, 's'), plannedDistance: entry(leg.plannedDistance, 'nm'),
    plannedGroundSpeed: entry(leg.plannedGroundSpeed, 'kt'),
  }
}

export function moveItem<T>(items: T[], index: number, offset: number) {
  const target = index + offset
  if (target < 0 || target >= items.length) return items
  const copy = [...items]
  const [item] = copy.splice(index, 1)
  copy.splice(target, 0, item)
  return copy
}

export function insertPoint(draft: PlanDraft, type: Waypoint['type']): PlanDraft {
  const waypoints = [...draft.waypoints]
  const destination = waypoints.findIndex(point => point.type === 'destination')
  waypoints.splice(destination < 0 || type === 'destination' ? waypoints.length : destination, 0, newPoint(type))
  return { ...draft, waypoints }
}

export function removePoint(draft: PlanDraft, id: string): PlanDraft {
  // Keep leg references and values so validation can identify each connection needing repair.
  return { ...draft, waypoints: draft.waypoints.filter(point => point.id !== id) }
}

function number(value: string) {
  const input = value.trim()
  if (!input) return undefined
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input) ? Number(input) : NaN
}

export function inspectPlan(input: unknown) {
  const checked = validateFlightPlan(input)
  const issues: PlaybackIssue[] = [...checked.issues]
  if (!checked.ok) return { plan: null, issues, timings: [] }
  const timeline = buildTimeline(checked.plan, issues)
  return {
    plan: timeline ? checked.plan : null,
    issues,
    timings: timeline?.legs.map(({ start, end, durationSource }) => ({ seconds: end - start, durationSource })) ?? [],
  }
}

export function inspectDraft(draft: PlanDraft) {
  const quantity = (entry: Entry<string>) => ({ unit: entry.unit, value: number(entry.value) })
  const optional = (entry: Entry<string>) => entry.value.trim() ? quantity(entry) : undefined
  const { takeoffHeadingDegrees, landingHeadingDegrees, ...settings } = draft.playbackSettings
  const heading = (value?: string) => value === undefined ? undefined : number(value) ?? null
  return inspectPlan({
    ...draft,
    playbackSettings: {
      ...settings, takeoffHeadingDegrees: heading(takeoffHeadingDegrees), landingHeadingDegrees: heading(landingHeadingDegrees),
    },
    waypoints: draft.waypoints.map(point => ({ ...point, latitude: number(point.latitude), longitude: number(point.longitude) })),
    legs: draft.legs.map(leg => ({
      ...leg, notes: leg.notes.trim() || undefined,
      startAltitude: quantity(leg.startAltitude), endAltitude: quantity(leg.endAltitude),
      plannedDuration: optional(leg.plannedDuration), plannedGroundSpeed: optional(leg.plannedGroundSpeed),
      plannedDistance: optional(leg.plannedDistance) ?? null,
    })),
  })
}
