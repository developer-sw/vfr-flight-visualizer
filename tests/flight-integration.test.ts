import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { parseFlightPlanJson } from '../src/domain/flightPlanJson'
import { FlightPlaybackEngine } from '../src/playback/FlightPlaybackEngine'
import { buildMiniMap } from '../src/pilot/miniMap'
import { checkpointProgress } from '../src/pilot/checkpoints'
import { mapPreparation, mapWaitMs, observePreparation, type Preparation } from '../src/pilot/mapPreparation'
import type { SceneTileEvidence } from '../src/rendering/mapStatus'

const source = parseFlightPlanJson(readFileSync(new URL('../public/samples/synthetic-flight-plan.json', import.meta.url), 'utf8'))
if (!source.ok) throw new Error('Invalid synthetic plan')
const syntheticPlan = source.plan

function playback() {
  const engine = new FlightPlaybackEngine(() => 0)
  engine.load(syntheticPlan)
  const guide = engine.getRouteGuide()!
  return { engine, guide, map: buildMiniMap(guide) }
}

describe('route overview', () => {
  it('starts at departure, follows an intermediate visit and fills at completion', () => {
    const { engine, guide, map } = playback()
    const mark = () => {
      const snap = engine.getSnapshot()
      return map.locate(snap.elapsedSeconds, snap.position!)
    }
    expect(mark()).toMatchObject({ x: map.markers[0].x, y: map.markers[0].y, covered: 0 })
    engine.seek(guide.visits[1].seconds)
    expect(mark().x).toBeCloseTo(map.markers[1].x)
    expect(mark().y).toBeCloseTo(map.markers[1].y)
    expect(mark().covered).toBeGreaterThan(0)
    engine.seek(engine.getSnapshot().totalSeconds)
    expect(mark().covered).toBeCloseTo(1)
    expect(checkpointProgress(guide, engine.getSnapshot()).current).toBe(guide.visits.length - 1)
    engine.reset()
    expect(mark().covered).toBe(0)
  })

  it('keeps the full path while the active checkpoint range follows selected-leg playback', () => {
    const { engine, guide, map } = playback()
    const lastLeg = engine.getLegIds().at(-1)!
    engine.playLeg(lastLeg)
    const snap = engine.getSnapshot()
    const progress = checkpointProgress(guide, snap)
    expect(progress.current).toBe(guide.legs.get(lastLeg)?.first)
    expect(map.markers).toHaveLength(guide.visits.length)
    expect(map.locate(snap.elapsedSeconds, snap.position!).covered).toBeGreaterThan(0)
  })

  it('unwraps antimeridian segments in both the path and current location', () => {
    const { guide } = playback()
    const coordinates = [{ latitude: 10, longitude: 179.9 }, { latitude: 10, longitude: -179.9 }]
    const route = buildMiniMap({ ...guide, visits: coordinates.map((p, index) => ({
      waypoint: { ...guide.visits[index].waypoint, ...p }, seconds: index,
    })) })
    const p = route.locate(0.5, { latitude: 10, longitude: -180 })
    expect(p.x).toBeCloseTo(route.width / 2)
    expect(p.covered).toBeCloseTo(0.5)
  })

  it('centers a stationary route without creating a non-finite path', () => {
    const { guide } = playback()
    const point = guide.visits[0].waypoint
    const map = buildMiniMap({ ...guide, visits: [{ waypoint: point, seconds: 0 }, { waypoint: point, seconds: 15 }] })
    expect(map.locate(12, point)).toMatchObject({ x: map.width / 2, y: map.height / 2, covered: 0 })
  })

  it('preserves coincident visits for navigation while reserving endpoint symbols in dense routes', () => {
    const { guide } = playback()
    const point = guide.visits[0].waypoint
    const visits = Array.from({ length: 32 }, (_, i) => ({
      seconds: i * 120,
      waypoint: { ...point, id: String(i), type: i === 0 ? 'departure' as const :
        i === 31 ? 'destination' as const : 'checkpoint' as const,
      longitude: point.longitude + (i === 0 ? 0 : i === 31 ? 0.02 : 0.01) },
    }))
    visits[1].waypoint.longitude = point.longitude
    visits[30].waypoint.longitude = visits[31].waypoint.longitude
    const map = buildMiniMap({ ...guide, visits })
    expect(map.symbols.map(marker => marker.waypoint.id)).toEqual(['0', '2', '31'])
    expect(map.markers.map(marker => marker.waypoint.id)).toEqual(visits.map(visit => visit.waypoint.id))
    expect(map.locate(visits[31].seconds, visits[31].waypoint).covered).toBeCloseTo(1)
  })

  it('supplies only the active leg’s provided planned speed with its original unit', () => {
    const plan = structuredClone(syntheticPlan)
    plan.legs[0].plannedGroundSpeed = { value: 220, unit: 'km/h' }
    delete plan.legs.at(-1)!.plannedGroundSpeed
    const engine = new FlightPlaybackEngine(() => 0)
    expect(engine.load(plan).leg?.plannedGroundSpeed).toEqual({ value: 220, unit: 'km/h' })
    expect(engine.playLeg(plan.legs.at(-1)!.id)).toBe(true)
    expect(engine.getSnapshot().leg?.plannedGroundSpeed).toBeUndefined()
  })
})

const connected = { imagery: 'ready', terrain: 'ready', buildings: 'ready' } as const
const tiles: SceneTileEvidence = { observedAt: 2000, aerialObserved: true, aerialInView: true, terrainAtCamera: true, globeSettled: true,
  buildingsSettled: true, buildingsVisible: false }

describe('scene preparation', () => {
  it('keeps a previous imagery response partial until the current ground view has imagery and settles', () => {
    expect(mapPreparation(connected, { ...tiles, aerialInView: false }, true, 2, mapWaitMs).state).toBe('partial')
    expect(mapPreparation(connected, { ...tiles, globeSettled: false }, true, 2, mapWaitMs).state).toBe('partial')
  })
  it('continues sampling after timeout and publishes late readiness once for the same camera', () => {
    vi.useFakeTimers()
    try {
      const observed = vi.fn<(value: Preparation) => void>()
      let evidence: SceneTileEvidence | undefined
      const stop = observePreparation(() => ({ layers: connected, evidence, cameraApplied: true }), observed)
      vi.advanceTimersByTime(mapWaitMs)
      expect(observed.mock.lastCall?.[0].state).toBe('failed')
      evidence = { ...tiles, observedAt: performance.now() }
      vi.advanceTimersByTime(1500)
      expect(observed.mock.lastCall?.[0].state).toBe('partial')
      evidence = { ...tiles, observedAt: performance.now() }
      vi.advanceTimersByTime(2500)
      expect(observed.mock.calls.map(([p]) => p.state)).toEqual(['loading', 'failed', 'partial', 'ready'])
      expect(vi.getTimerCount()).toBe(0)
      stop()
    } finally { vi.useRealTimers() }
  })

  it('releases the timer after a provider failure or camera replacement', () => {
    vi.useFakeTimers()
    try {
      const publish = vi.fn()
      const stop = observePreparation(() => ({ layers: connected, cameraApplied: false }), publish)
      stop()
      observePreparation(() => ({ layers: { ...connected, imagery: 'error' }, cameraApplied: false }), publish)
      vi.advanceTimersByTime(mapWaitMs)
      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish.mock.calls[0][0].state).toBe('failed')
      expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
  })
  it('requires camera, aerial data and sustained globe observations, and distinguishes absent building observation', () => {
    expect(mapPreparation(connected, tiles, false, 2, 650).state).toBe('loading')
    expect(mapPreparation(connected, { ...tiles, aerialObserved: false }, true, 2, 650).state).toBe('loading')
    expect(mapPreparation(connected, tiles, true, 1, 650).state).toBe('loading')
    expect(mapPreparation(connected, tiles, true, 2, 1200)).toMatchObject({
      state: 'ready', readings: { buildings: '화면 내 표시 미관측' },
    })
    expect(mapPreparation(connected, { ...tiles, buildingsVisible: true }, true, 2, 1200).readings.buildings).toBe('표시 관측')
  })

  it('allows explicit continuation when core tiles load and buildings timeout', () => {
    expect(mapPreparation(connected, { ...tiles, buildingsSettled: false }, true, 2, mapWaitMs))
      .toMatchObject({ state: 'partial', canContinue: true })
  })

  it('ends on core failure or timeout without evidence and a later attempt can succeed', () => {
    expect(mapPreparation({ ...connected, imagery: 'error' }, undefined, false, 0, 100))
      .toMatchObject({ state: 'failed', canContinue: false })
    expect(mapPreparation(connected, undefined, false, 0, mapWaitMs).state).toBe('failed')
    expect(mapPreparation(connected, tiles, true, 2, 2500).state).toBe('ready')
  })
})
