import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { defaultPlanAltitude, type FlightPlan } from '../src/domain/flightPlan'
import { parseFlightPlanJson } from '../src/domain/flightPlanJson'
import { FlightPlaybackEngine, maxFrameGapMs, playbackRates } from '../src/playback/FlightPlaybackEngine'

const json = readFileSync(new URL('../public/samples/synthetic-flight-plan.json', import.meta.url), 'utf8')
function sample() {
  const result = parseFlightPlanJson(json)
  if (!result.ok) throw new Error('Invalid synthetic fixture')
  return result.plan
}

function setup(plan: unknown = sample()) {
  let now = 0
  const engine = new FlightPlaybackEngine(() => now)
  const loaded = engine.load(plan)
  return { engine, loaded, advance(ms: number) { now += ms }, tick(ms: number) { now += ms; return engine.tick() } }
}

function singleLeg(): FlightPlan {
  const plan = sample()
  const [start, , , end] = plan.waypoints
  plan.waypoints = [start, end]
  plan.legs = [{ ...plan.legs[0], toWaypointId: end.id, altitudeReference: defaultPlanAltitude.reference }]
  return plan
}

describe('playback state and clock', () => {
  it('ignores invalid transitions and recovers from a failed replacement load', () => {
    const engine = new FlightPlaybackEngine(() => 0)
    expect(engine.getSnapshot().state).toBe('idle')
    expect(engine.play()).toBe(false)
    expect(engine.playAll()).toBe(false)
    expect(engine.seek(0)).toBe(false)
    expect(engine.load(sample()).state).toBe('ready')
    expect(engine.resume()).toBe(false)
    expect(engine.pause()).toBe(false)
    expect(engine.play()).toBe(true)
    expect(engine.play()).toBe(false)
    const broken = sample()
    broken.waypoints[1].id = broken.waypoints[0].id
    expect(engine.load(broken)).toMatchObject({ state: 'error', position: null, leg: null,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'duplicate-id' })]) })
    expect(engine.playLeg('demo-leg-1')).toBe(false)
    engine.reset()
    expect(engine.getSnapshot().state).toBe('error')
    expect(engine.load({}).issues[0].path).toBe('schemaVersion')
    expect(engine.load(sample()).state).toBe('ready')
  })

  it('charges wall time at the old rate, pauses between ticks, resumes and resets', () => {
    const { engine, tick, advance } = setup()
    engine.play()
    advance(300)
    expect(engine.setSpeedMultiplier(20)).toBe(true)
    expect(engine.getSnapshot().elapsedSeconds).toBe(3)
    expect(tick(500).elapsedSeconds).toBe(13)
    advance(200)
    expect(engine.pause()).toBe(true)
    expect(tick(20000)).toMatchObject({ state: 'paused', elapsedSeconds: 17 })
    expect(engine.resume()).toBe(true)
    expect(tick(100).elapsedSeconds).toBe(19)
    engine.reset()
    expect(tick(1500)).toMatchObject({ state: 'ready', elapsedSeconds: 0, speedMultiplier: 10 })
  })

  it('supports every presentation rate and preserves valid state after rejected commands', () => {
    const { engine, tick } = setup()
    for (const rate of playbackRates) {
      expect(engine.playAll()).toBe(true)
      expect(engine.setSpeedMultiplier(rate)).toBe(true)
      expect(tick(1000).elapsedSeconds).toBe(rate)
    }
    const before = engine.getSnapshot()
    for (const invalid of [0, -1, NaN, Infinity]) expect(engine.setSpeedMultiplier(invalid)).toBe(false)
    expect(engine.playLeg('missing')).toBe(false)
    expect(engine.seek(NaN)).toBe(false)
    expect(engine.getSnapshot()).toEqual(before)
  })

  it('samples the same instant at different frame cadences and discards suspended time', () => {
    const fine = setup(), coarse = setup()
    fine.engine.play()
    coarse.engine.play()
    for (let i = 0; i < 125; i++) fine.tick(16)
    coarse.tick(1000)
    expect(coarse.tick(1000)).toEqual(fine.engine.getSnapshot())
    expect(coarse.tick(maxFrameGapMs + 1).elapsedSeconds).toBe(20)
    expect(coarse.tick(-200).elapsedSeconds).toBe(20)
    expect(coarse.tick(700).elapsedSeconds).toBe(25)
  })

  it('clamps absolute seeks and holds the exact endpoint until explicit repositioning', () => {
    const { engine, tick } = setup()
    engine.seek(-10)
    expect(engine.getSnapshot()).toMatchObject({ state: 'ready', elapsedSeconds: 0 })
    engine.play()
    engine.seek(215)
    const end = tick(500)
    expect(end).toMatchObject({ state: 'completed', progress: 1, elapsedSeconds: 216, totalSeconds: 216,
      position: { latitude: 0.04, longitude: -139.98 }, currentCheckpointId: 'demo-end', nextCheckpointId: null,
      leg: { id: 'demo-leg-2', progress: 1 } })
    expect(tick(1000)).toEqual(end)
    expect(engine.play()).toBe(false)
    engine.seek(10000)
    expect(engine.getSnapshot()).toEqual(end)
    engine.seek(12)
    expect(engine.getSnapshot().state).toBe('paused')
    expect(engine.resume()).toBe(true)
  })

  it('keeps leg-only playback, seeks and checkpoint jumps inside the selected leg', () => {
    const { engine, tick } = setup()
    engine.playLeg('demo-leg-1')
    engine.seek(71)
    expect(tick(1000)).toMatchObject({ state: 'completed', selectedLegId: 'demo-leg-1', elapsedSeconds: 72,
      leg: { id: 'demo-leg-1', progress: 1 }, currentCheckpointId: 'demo-check' })
    expect(engine.nextCheckpoint()).toBe(false)
    expect(engine.previousCheckpoint()).toBe(true)
    engine.playLeg('demo-leg-2')
    engine.seek(-100)
    expect(engine.getSnapshot().elapsedSeconds).toBe(72)
    expect(engine.previousCheckpoint()).toBe(false)
    expect(engine.nextCheckpoint()).toBe(true)
    expect(engine.getSnapshot().state).toBe('completed')
    engine.playAll()
    expect(engine.getSnapshot()).toMatchObject({ state: 'playing', selectedLegId: null, elapsedSeconds: 0 })
  })
})

describe('ordered route and plan altitudes', () => {
  it('uses leg order and tracks repeated checkpoint visits when seeking in either direction', () => {
    const plan = sample()
    const [first, last] = plan.legs
    const extra = { ...plan.waypoints[1], id: 'second-check', longitude: -139.99 }
    plan.waypoints.reverse().push(extra)
    const detour = { ...last, id: 'out', viaWaypointIds: [], toWaypointId: extra.id }
    const back = { ...detour, id: 'back', fromWaypointId: extra.id, toWaypointId: last.fromWaypointId }
    plan.legs = [first, detour, back, last]
    const { engine } = setup(plan)
    for (const id of ['demo-check', extra.id, 'demo-check', 'demo-end']) {
      expect(engine.nextCheckpoint()).toBe(true)
      expect(engine.getSnapshot().currentCheckpointId).toBe(id)
    }
    expect(engine.getSnapshot().passedCheckpointIds).toEqual(['demo-start', 'demo-check', extra.id, 'demo-check', 'demo-end'])
    engine.seek(300)
    expect(engine.previousCheckpoint()).toBe(true)
    expect(engine.getSnapshot()).toMatchObject({ elapsedSeconds: 216, currentCheckpointId: extra.id, nextCheckpointId: 'demo-check' })
  })

  it('passes multiple vias in supplied order at distance-weighted times, including across the date line', () => {
    const plan = singleLeg()
    const [start, end] = plan.waypoints
    Object.assign(start, { latitude: 0, longitude: 178 })
    Object.assign(end, { latitude: 0, longitude: -178 })
    const via = { ...start, id: 'first-via', type: 'via' as const, longitude: 179 }
    const via2 = { ...via, id: 'second-via', longitude: -179 }
    plan.waypoints.push(via2, via)
    plan.legs[0].viaWaypointIds = [via.id, via2.id]
    const { engine, loaded } = setup(plan)
    expect(loaded.position).toEqual({ latitude: 0, longitude: 178 })
    for (const [seconds, longitude] of [[18, 179], [36, 180], [54, -179], [72, -178]]) {
      engine.seek(seconds)
      const snapshot = engine.getSnapshot()
      expect(Math.abs(snapshot.position!.longitude - longitude) % 360).toBeCloseTo(0, 8)
      expect(snapshot.position!.latitude).toBeCloseTo(0)
      expect(snapshot.passedCheckpointIds).not.toContain(via.id)
    }
  })

  it('keeps positions continuous on both sides of a leg boundary and skips zero-length subarcs', () => {
    const plan = sample()
    const check = plan.waypoints[1]
    const duplicate = { ...check, id: 'coincident-via', type: 'via' as const }
    plan.waypoints.push(duplicate)
    plan.legs[1].viaWaypointIds.unshift(duplicate.id)
    const { engine } = setup(plan)
    for (const instant of [71.999999, 72, 72.000001]) {
      engine.seek(instant)
      const point = engine.getSnapshot()
      expect(point.position!.latitude).toBeCloseTo(check.latitude, 8)
      expect(point.position!.longitude).toBeCloseTo(check.longitude, 8)
      expect(point.leg!.id).toBe(instant < 72 ? 'demo-leg-1' : 'demo-leg-2')
    }
  })

  it('interpolates climbing, level and descending AMSL altitudes in meters while retaining the original plan', () => {
    const plan = sample()
    for (const leg of plan.legs) leg.altitudeReference = 'AMSL'
    const original = structuredClone(plan)
    const { engine } = setup(plan)
    engine.seek(36)
    expect(engine.getSnapshot().plannedAltitude).toEqual({ reference: 'AMSL', value: 91.44, unit: 'm' })
    engine.seek(144)
    expect(engine.getSnapshot().plannedAltitude!.value).toBeCloseTo(152.4)
    expect(plan).toEqual(original)
    plan.legs[1].endAltitude = { value: -10, unit: 'm' }
    engine.seek(216)
    expect(engine.getSnapshot().plannedAltitude!.value).toBeCloseTo(152.4)
    engine.load(plan)
    engine.seek(144)
    expect(engine.getSnapshot().plannedAltitude!.value).toBeCloseTo(71.2)
  })

  it('switches explicit altitude references only at the boundary and flags incompatible shared altitudes', () => {
    const plan = sample()
    plan.legs[1].altitudeReference = 'ELLIPSOID'
    plan.legs[1].startAltitude = { value: 999, unit: 'm' }
    const { loaded, engine } = setup(plan)
    expect(loaded.issues).toContainEqual(expect.objectContaining({ severity: 'warning', code: 'altitude-reference-change' }))
    engine.seek(71.999)
    expect(engine.getSnapshot().plannedAltitude!.reference).toBe('AGL')
    engine.seek(72)
    expect(engine.getSnapshot().plannedAltitude).toEqual({ reference: 'ELLIPSOID', value: 999, unit: 'm' })
    plan.legs[1].altitudeReference = 'AGL'
    expect(engine.load(plan)).toMatchObject({ state: 'error', issues: expect.arrayContaining([
      expect.objectContaining({ code: 'altitude-discontinuity', path: 'legs[1].startAltitude' }),
    ]) })
  })
})

describe('playback timing sources and exceptional geometries', () => {
  it('prioritizes explicit duration and distinguishes the two distance/speed fallbacks', () => {
    const plan = singleLeg()
    const leg = { ...plan.legs[0], plannedGroundSpeed: { value: 36, unit: 'km/h' as const } }
    leg.plannedDistance = { value: 1, unit: 'km' }
    plan.legs = [leg]
    const { loaded, engine } = setup(plan)
    expect(loaded.leg).toMatchObject({ durationSeconds: 72, durationSource: 'planned-duration' })
    expect(loaded.issues.some((issue) => issue.code === 'timing-mismatch')).toBe(true)
    delete leg.plannedDuration
    expect(engine.load(plan).leg).toMatchObject({ durationSeconds: 100, durationSource: 'planned-distance-and-speed',
      plannedDistance: { value: 1, unit: 'km' } })
    leg.plannedDistance = null
    const derived = engine.load(plan).leg!
    expect(derived.durationSource).toBe('coordinate-distance-and-speed')
    expect(derived.durationSeconds).toBeCloseTo(derived.coordinateDistanceMeters / 10, 10)
  })

  it('allows timed stationary altitude changes and requires positive time for a speed-only stationary leg', () => {
    const plan = singleLeg()
    plan.waypoints[1].latitude = plan.waypoints[0].latitude
    plan.waypoints[1].longitude = plan.waypoints[0].longitude
    plan.legs[0].plannedDistance = null
    const { loaded, engine } = setup(plan)
    engine.seek(36)
    expect(engine.getSnapshot().position).toEqual(loaded.position)
    expect(engine.getSnapshot().plannedAltitude!.value).toBeCloseTo(91.44)
    delete plan.legs[0].plannedDuration
    expect(engine.load(plan)).toMatchObject({ state: 'error', position: null })
  })

  it('rejects invalid raw, overflowing and numerically indistinguishable timeline durations', () => {
    const plan = sample()
    for (const value of [0, -1, Infinity, Number.MAX_VALUE]) {
      plan.legs[0].plannedDuration = { value, unit: 'min' }
      expect(setup(plan).loaded.state).toBe('error')
    }
    plan.legs[0].plannedDuration = { value: 1e40, unit: 's' }
    expect(setup(plan).loaded.state).toBe('error')
  })

  it('rejects ambiguous antipodes and traverses a high-latitude arc with finite coordinates', () => {
    const plan = singleLeg()
    const [start, end] = plan.waypoints
    Object.assign(start, { latitude: 0, longitude: 0 })
    Object.assign(end, { latitude: 0, longitude: 180 })
    const { loaded, engine } = setup(plan)
    expect(loaded.state).toBe('error')
    start.latitude = 80
    end.latitude = 80
    end.longitude = 90
    expect(engine.load(plan).state).toBe('ready')
    engine.seek(36)
    expect(engine.getSnapshot().position!.latitude).toBeGreaterThan(80)
    expect(engine.getSnapshot().position!.longitude).toBeCloseTo(45)
  })
})
