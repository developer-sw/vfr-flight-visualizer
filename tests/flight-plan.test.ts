import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseFlightPlanJson, serializeFlightPlan } from '../src/domain/flightPlanJson'
import type { FlightPlanImportResult, ValidationIssue } from '../src/domain/flightPlan'
import { validateFlightPlan } from '../src/domain/flightPlanValidation'

const fixture = readFileSync(new URL('../public/samples/synthetic-flight-plan.json', import.meta.url), 'utf8')

function samplePlan() {
  const result = parseFlightPlanJson(fixture)
  if (!result.ok) throw new Error('The synthetic flight-plan fixture must be valid')
  return result.plan
}

function expectError(result: Pick<FlightPlanImportResult, 'ok' | 'issues'>, code: ValidationIssue['code'], path: string) {
  expect(result.ok).toBe(false)
  expect(result.issues).toContainEqual(expect.objectContaining({ severity: 'error', code, path }))
}

describe('flight-plan validation', () => {
  it('round-trips checkpoint mode, presentation cues and independent headings together', () => {
    const plan = samplePlan()
    plan.playbackSettings = { ...plan.playbackSettings, showCheckpointLabels: true, checkpointMode: 'focus',
      takeoffHeadingDegrees: 0, landingHeadingDegrees: 359,
      presentation: { departure: true, arrival: false, groundAglMeters: 2.5, departureSeconds: 2, arrivalSeconds: 8 } }
    const saved = serializeFlightPlan(plan)
    if (!saved.ok) throw new Error('Valid presentation settings rejected')
    expect(parseFlightPlanJson(saved.json)).toMatchObject({ ok: true, plan })
  })
  it('rejects invalid cue durations and conflicting checkpoint visibility', () => {
    const plan = samplePlan()
    const result = validateFlightPlan({ ...plan, playbackSettings: { ...plan.playbackSettings, showCheckpointLabels: false,
      checkpointMode: 'all', presentation: { departure: true, arrival: true, groundAglMeters: 1, departureSeconds: -1, arrivalSeconds: 2 } } })
    expect(result.ok).toBe(false)
    expect(result.issues.map(issue => issue.path)).toEqual(expect.arrayContaining([
      'playbackSettings.presentation.departureSeconds', 'playbackSettings.checkpointMode']))
  })
  it('accepts the synthetic plan with all four waypoint types and explicit source information', () => {
    const result = parseFlightPlanJson(fixture)
    expect(result.ok).toBe(true)
    expect(result.issues).toEqual([])
    const plan = samplePlan()
    expect(plan.source.kind).toBe('synthetic')
    expect(plan.waypoints.map(({ type }) => type)).toEqual(['departure', 'checkpoint', 'via', 'destination'])
    expect(plan.legs[1].viaWaypointIds).toEqual(['demo-via'])
  })

  it.each([
    ['latitude', 90.01, 'out-of-range'],
    ['longitude', -180.01, 'out-of-range'],
    ['latitude', Number.NaN, 'invalid-type'],
    ['longitude', Number.POSITIVE_INFINITY, 'invalid-type'],
    ['latitude', '0.02', 'invalid-type'],
    ['longitude', undefined, 'required'],
  ] as const)('rejects %s = %s', (field, value, code) => {
    const plan = samplePlan()
    const waypoints = [{ ...plan.waypoints[0], [field]: value }, ...plan.waypoints.slice(1)]
    expectError(validateFlightPlan({ ...plan, waypoints }), code, `waypoints[0].${field}`)
  })

  it('reports several missing required fields at their respective paths', () => {
    const plan = samplePlan()
    const legs = [{ ...plan.legs[0], startAltitude: undefined }, plan.legs[1]]
    const result = validateFlightPlan({ ...plan, aircraft: undefined, source: undefined, legs })
    expectError(result, 'required', 'aircraft')
    expectError(result, 'required', 'source')
    expectError(result, 'required', 'legs[0].startAltitude')
  })

  it('rejects duplicate waypoint and leg IDs after trimming', () => {
    const waypointPlan = samplePlan()
    waypointPlan.waypoints[1].id = ' demo-start '
    expectError(validateFlightPlan(waypointPlan), 'duplicate-id', 'waypoints[1].id')
    const legPlan = samplePlan()
    legPlan.legs[1].id = ' demo-leg-1 '
    expectError(validateFlightPlan(legPlan), 'duplicate-id', 'legs[1].id')
  })

  it('reports missing endpoint and via references', () => {
    const plan = samplePlan()
    plan.legs[1].toWaypointId = 'no-destination'
    plan.legs[1].viaWaypointIds = ['no-via']
    const result = validateFlightPlan(plan)
    expectError(result, 'unknown-waypoint', 'legs[1].toWaypointId')
    expectError(result, 'unknown-waypoint', 'legs[1].viaWaypointIds[0]')
  })

  it('checks leg continuity and that the route starts and ends at the correct types', () => {
    const plan = samplePlan()
    plan.legs[0].fromWaypointId = 'demo-via'
    plan.legs[1].fromWaypointId = 'demo-via'
    plan.legs[1].toWaypointId = 'demo-check'
    const result = validateFlightPlan(plan)
    expectError(result, 'invalid-route', 'legs[0].fromWaypointId')
    expectError(result, 'invalid-route', 'legs[1].fromWaypointId')
    expectError(result, 'invalid-route', 'legs[1].toWaypointId')
  })

  it('rejects an empty route and invalid intermediate waypoint types', () => {
    const plan = samplePlan()
    expectError(validateFlightPlan({ ...plan, legs: [] }), 'invalid-route', 'legs')
    plan.legs[1].viaWaypointIds = ['demo-check']
    expectError(validateFlightPlan(plan), 'invalid-route', 'legs[1].viaWaypointIds[0]')
  })

  it('accepts ordered revisits and distinct waypoint IDs at the same location', () => {
    const plan = samplePlan()
    plan.waypoints[2].latitude = plan.waypoints[1].latitude
    plan.waypoints[2].longitude = plan.waypoints[1].longitude
    plan.legs.splice(1, 0, {
      ...structuredClone(plan.legs[0]),
      id: 'detour',
      fromWaypointId: 'demo-check',
      toWaypointId: 'demo-check',
      viaWaypointIds: ['demo-via'],
    })
    expect(validateFlightPlan(plan).ok).toBe(true)
  })

  it('allows negative AMSL and ellipsoid heights and preserves their separate references and units', () => {
    const plan = samplePlan()
    plan.legs[0].altitudeReference = 'AMSL'
    plan.legs[0].startAltitude = { value: -30, unit: 'm' }
    plan.legs[1].altitudeReference = 'ELLIPSOID'
    plan.legs[1].startAltitude = { value: -12, unit: 'ft' }
    const result = validateFlightPlan(plan)
    expect(result.ok && result.plan.legs).toEqual(plan.legs)
  })

  it('requires an altitude reference and rejects unrecognized references or negative AGL', () => {
    const plan = samplePlan()
    const withReference = (altitudeReference: unknown) =>
      validateFlightPlan({ ...plan, legs: [{ ...plan.legs[0], altitudeReference }, plan.legs[1]] })
    expectError(withReference(undefined), 'required', 'legs[0].altitudeReference')
    expectError(withReference('MSL'), 'invalid-value', 'legs[0].altitudeReference')
    plan.legs[0].startAltitude.value = -1
    expectError(validateFlightPlan(plan), 'out-of-range', 'legs[0].startAltitude.value')
  })

  it('rejects invalid units, zero duration and nonpositive playback speed', () => {
    const plan = samplePlan()
    const result = validateFlightPlan({
      ...plan,
      playbackSettings: { ...plan.playbackSettings, speedMultiplier: 0 },
      legs: [{
        ...plan.legs[0],
        startAltitude: { value: 1, unit: 'FL' },
        plannedDuration: { value: 0, unit: 's' },
        plannedGroundSpeed: { value: 60, unit: 'mph' },
      }, plan.legs[1]],
    })
    expectError(result, 'invalid-unit', 'legs[0].startAltitude.unit')
    expectError(result, 'out-of-range', 'legs[0].plannedDuration.value')
    expectError(result, 'invalid-unit', 'legs[0].plannedGroundSpeed.unit')
    expectError(result, 'out-of-range', 'playbackSettings.speedMultiplier')
  })

  it('requires planned time or ground speed and preserves plans supplied with speed only', () => {
    const plan = samplePlan()
    const speedOnly = { ...plan.legs[1], plannedDuration: undefined, plannedGroundSpeed: { value: 110, unit: 'km/h' } }
    const result = validateFlightPlan({ ...plan, legs: [plan.legs[0], speedOnly] })
    if (!result.ok) throw new Error('Speed-only data should pass')
    expect(result.plan.legs[1]).not.toHaveProperty('plannedDuration')
    expect(result.plan.legs[1].plannedGroundSpeed).toEqual({ value: 110, unit: 'km/h' })
    const missing = { ...speedOnly, plannedGroundSpeed: undefined }
    expectError(validateFlightPlan({ ...plan, legs: [plan.legs[0], missing] }), 'required', 'legs[1].plannedDuration')
  })

  it('returns distance and timing warnings without overwriting the original quantities', () => {
    const plan = samplePlan()
    plan.legs[0].plannedDistance = { value: 4, unit: 'km' }
    plan.legs[1].plannedDistance = null
    const result = validateFlightPlan(plan)
    expect(result.ok && result.plan.legs).toEqual(plan.legs)
    expect(result.issues.map(({ severity, code }) => [severity, code])).toEqual([
      ['warning', 'distance-mismatch'],
      ['warning', 'timing-mismatch'],
      ['warning', 'missing-planned-distance'],
    ])
  })
})

describe('flight-plan JSON I/O', () => {
  it('round-trips normalized data and accepts a UTF-8 BOM', () => {
    const plan = samplePlan()
    plan.name = '  합성 계획  '
    plan.source.label = '  출처  '
    plan.legs[0].notes = '  첫 줄\n두 번째 줄  '
    plan.legs[0].toWaypointId = ' demo-check '
    plan.waypoints.reverse()
    plan.playbackSettings.showCheckpointLabels = false
    const save = serializeFlightPlan(plan)
    if (!save.ok) throw new Error('Saving a valid plan should succeed')
    const load = parseFlightPlanJson('\uFEFF' + save.json)
    if (!load.ok) throw new Error('The saved plan should be readable')
    expect(load.plan).toEqual({
      ...plan,
      name: '합성 계획',
      source: { ...plan.source, label: '출처' },
      legs: [{ ...plan.legs[0], toWaypointId: 'demo-check', notes: '첫 줄\n두 번째 줄' }, plan.legs[1]],
    })
    expect(plan.name).toBe('  합성 계획  ')
    expect(serializeFlightPlan(load.plan)).toEqual(save)
  })

  it('rejects unsupported schema versions on both import and export', () => {
    const badVersion = { ...samplePlan(), schemaVersion: 2 }
    expectError(parseFlightPlanJson(JSON.stringify(badVersion)), 'unsupported-version', 'schemaVersion')
    expectError(serializeFlightPlan(badVersion), 'unsupported-version', 'schemaVersion')
  })

  it.each(['', '{', '<script>throw new Error()</script>', '{"schemaVersion":1,}'])(
    'returns a parse error for %j',
    (invalid) => expectError(parseFlightPlanJson(invalid), 'invalid-json', '$'),
  )

  it('rejects wrong root and nested shapes, non-text input, and unknown v1 fields', () => {
    const plan = samplePlan()
    expectError(parseFlightPlanJson(42), 'invalid-type', '$')
    expectError(parseFlightPlanJson('[]'), 'invalid-type', '$')
    expectError(parseFlightPlanJson('null'), 'invalid-type', '$')
    expectError(parseFlightPlanJson(JSON.stringify({ ...plan, legs: {} })), 'invalid-type', 'legs')
    expectError(parseFlightPlanJson(JSON.stringify({ ...plan, otherVersionData: {} })), 'unknown-field', 'otherVersionData')
    expectError(serializeFlightPlan({ ...plan, playbackSettings: { ...plan.playbackSettings, showCheckpointLabels: 'true' } }),
      'invalid-type', 'playbackSettings.showCheckpointLabels')
  })
})
