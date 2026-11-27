import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { FlightPlan } from '../src/domain/flightPlan'
import { serializeFlightPlan } from '../src/domain/flightPlanJson'
import { insertPoint, inspectDraft, moveItem, newDraft, newLeg, removePoint, toDraft } from '../src/editor/draft'
import { readAppliedPlan, readPlanFile, storeAppliedPlan } from '../src/editor/planFiles'
import { FlightPlaybackEngine } from '../src/playback/FlightPlaybackEngine'

const fixture = JSON.parse(readFileSync(new URL('../public/samples/synthetic-inland.json', import.meta.url), 'utf8')) as FlightPlan

function enteredDraft() {
  const draft = insertPoint(newDraft(), 'checkpoint')
  draft.name = '직접 입력 가상 계획'
  draft.aircraft = '발표용'
  draft.waypoints.forEach((point, index) => Object.assign(point, {
    name: '시험 지점 ' + (index + 1), latitude: String(41.866 + index * 0.003), longitude: '-87.621',
  }))
  const [start, checkpoint, end] = draft.waypoints
  draft.legs[0].toWaypointId = checkpoint.id
  draft.legs.push(newLeg(checkpoint.id, end.id))
  for (const leg of draft.legs) {
    leg.startAltitude.value = leg.endAltitude.value = '900'
    leg.plannedDuration.value = '45'
  }
  return { draft, start, checkpoint, end }
}

it('creates a blank AMSL-ft draft and validates required entries without fabricating values', () => {
  const draft = newDraft()
  expect(draft.legs[0]).toMatchObject({ altitudeReference: 'AMSL', startAltitude: { unit: 'ft', value: '' } })
  expect(draft.waypoints.map(point => point.type)).toEqual(['departure', 'destination'])
  const checked = inspectDraft(draft)
  expect(checked.plan).toBeNull()
  expect(checked.issues).toContainEqual(expect.objectContaining({ severity: 'error', path: 'waypoints[0].latitude' }))
})

it('keeps connections by ID through renaming and reordering, and surfaces broken links after deletion', () => {
  const { draft, start, checkpoint, end } = enteredDraft()
  checkpoint.name = '수정한 이름'
  draft.waypoints = moveItem(draft.waypoints, 1, -1)
  const result = inspectDraft(draft)
  expect(result.plan?.waypoints.map(point => point.id)).toEqual([checkpoint.id, start.id, end.id])
  expect(result.plan?.legs[0].toWaypointId).toBe(checkpoint.id)
  expect(result.plan?.waypoints[0].name).toBe('수정한 이름')
  const broken = inspectDraft(removePoint(draft, checkpoint.id))
  expect(broken.issues).toContainEqual(expect.objectContaining({ code: 'unknown-waypoint', path: 'legs[0].toWaypointId' }))
  const reordered = inspectDraft({ ...draft, legs: moveItem(draft.legs, 1, -1) })
  expect(reordered.issues).toContainEqual(expect.objectContaining({ code: 'invalid-route', path: 'legs[1].fromWaypointId' }))
})

it('reports invalid numeric text and boundary altitude through the shared validators', () => {
  const { draft, start } = enteredDraft()
  for (const value of ['Infinity', 'NaN', 'abc', '0x2a', '91']) {
    start.latitude = value
    expect(inspectDraft(draft).issues).toContainEqual(expect.objectContaining({ severity: 'error', path: 'waypoints[0].latitude' }))
  }
  start.latitude = '41.866'
  draft.legs[1].startAltitude.value = '901'
  expect(inspectDraft(draft).issues).toContainEqual(expect.objectContaining({ code: 'altitude-discontinuity', path: 'legs[1].startAltitude' }))
  draft.legs[1].startAltitude.value = '900'
  draft.legs[1].plannedDuration.value = '-1'
  expect(inspectDraft(draft).issues).toContainEqual(expect.objectContaining({ path: 'legs[1].plannedDuration.value', severity: 'error' }))
})

it('round-trips mixed units, ordered IDs, sources and notes without altering the sample', () => {
  const before = structuredClone(fixture)
  const draft = toDraft(fixture)
  draft.waypoints[0].source.label = '수정한 가상 출처'
  draft.legs[0].startAltitude = { value: '274.32', unit: 'm' }
  draft.legs[0].plannedDuration = { value: '1', unit: 'min' }
  draft.legs[0].notes = '출처 메모'
  draft.legs[1].plannedDuration.value = ''
  draft.legs[1].plannedDistance = { unit: 'km', value: '1' }
  draft.legs[1].plannedGroundSpeed = { unit: 'km/h', value: '60' }
  const checked = inspectDraft(draft)
  expect(checked.timings.slice(0, 2)).toEqual([
    { seconds: 60, durationSource: 'planned-duration' }, { seconds: 60, durationSource: 'planned-distance-and-speed' },
  ])
  const saved = serializeFlightPlan(checked.plan)
  expect(saved.ok).toBe(true)
  if (!saved.ok) return
  expect(readPlanFile(saved.json).plan).toEqual(checked.plan)
  expect(fixture).toEqual(before)
  expect(readPlanFile('{ broken').issues[0]).toMatchObject({ code: 'invalid-json' })
  expect(readPlanFile('{"schemaVersion":2}').issues[0]).toMatchObject({ code: 'unsupported-version' })
})

it('round-trips optional endpoint headings, defaults old JSON to auto, and rejects invalid explicit angles', () => {
  const draft = toDraft(fixture)
  expect(inspectDraft(draft).plan?.playbackSettings).not.toHaveProperty('takeoffHeadingDegrees')
  draft.playbackSettings.takeoffHeadingDegrees = '359.5'
  draft.playbackSettings.landingHeadingDegrees = '0'
  const result = serializeFlightPlan(inspectDraft(draft).plan)
  if (!result.ok) throw Error('Heading round trip failed')
  const reloaded = readPlanFile(result.json).plan
  expect(reloaded?.playbackSettings).toMatchObject({ takeoffHeadingDegrees: 359.5, landingHeadingDegrees: 0 })
  expect(toDraft(reloaded!).playbackSettings.landingHeadingDegrees).toBe('0')
  for (const text of ['', 'NaN', 'Infinity', '-1', '360', '999']) {
    draft.playbackSettings.takeoffHeadingDegrees = text
    expect(inspectDraft(draft)).toMatchObject({
      plan: null, issues: expect.arrayContaining([expect.objectContaining({ path: 'playbackSettings.takeoffHeadingDegrees', severity: 'error' })]),
    })
  }
  draft.playbackSettings.takeoffHeadingDegrees = undefined
  expect(inspectDraft(draft).plan?.playbackSettings).toEqual({ ...fixture.playbackSettings, landingHeadingDegrees: 0 })
})

it('applies only valid plans, resets the engine route, and completes the custom checkpoint sequence', () => {
  const { draft, start, checkpoint, end } = enteredDraft()
  const checked = inspectDraft(draft)
  if (!checked.plan) throw Error('Failed to validate test plan')
  let storageValue: string | null = null
  const storage = { getItem: () => storageValue, setItem: (_key: string, value: string) => { storageValue = value } }
  expect(storeAppliedPlan(storage, checked.plan)).toBe(true)
  expect(storeAppliedPlan(storage, { ...checked.plan, name: '' })).toBe(false)
  const applied = readAppliedPlan(storage)
  expect(applied.plan).toEqual(checked.plan)
  const engine = new FlightPlaybackEngine()
  engine.load(fixture)
  engine.seek(105)
  expect(engine.getSnapshot().state).toBe('completed')
  expect(engine.load(applied.plan)).toMatchObject({ state: 'ready', elapsedSeconds: 0, nextCheckpointId: checkpoint.id })
  expect(engine.getRouteGuide()?.visits.map(visit => visit.waypoint.id)).toEqual([start.id, checkpoint.id, end.id])
  engine.seek(90)
  expect(engine.getSnapshot()).toMatchObject({ state: 'completed', passedCheckpointIds: [start.id, checkpoint.id, end.id] })
  storageValue = 'invalid'
  expect(readAppliedPlan(storage)).toMatchObject({ plan: null, error: expect.any(String) })
})
