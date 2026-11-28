import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { FlightPlaybackEngine } from '../src/playback/FlightPlaybackEngine'
import { PilotCamera, type CameraPose, type PilotReading, type PilotRenderer } from '../src/pilot/camera'
import { readEgm96, resolveHeight } from '../src/pilot/height'
import { defaultPresentation, groundCue, interpolateHeading, shortestHeadingDelta } from '../src/pilot/presentation'

const plan = JSON.parse(readFileSync(new URL('../public/samples/synthetic-lakefront.json', import.meta.url), 'utf8'))
const bytes = readFileSync(new URL('../public/egm96_15.gtx', import.meta.url))
const grid = readEgm96(Uint8Array.from(bytes).buffer)

describe('vertical references', () => {
  it('reproduces the PROJ EGM96 tutorial example and wraps the longitude seam', () => {
    // PROJ: WGS84 h=100 at 13E 52N corresponds to H=58.1917.
    expect(grid({ longitude: 13, latitude: 52 })).toBeCloseTo(41.8083, 4)
    const point = { longitude: 179.875, latitude: 12.125 }
    const nodes = [12, 12.25].flatMap(latitude => [179.75, -180].map(longitude => grid({ longitude, latitude })!))
    expect(grid(point)).toBeCloseTo(nodes.reduce((a,b) => a+b, 0) / 4, 8)
    expect(grid({ latitude: 90, longitude: -180 })).toBe(grid({ latitude: 90, longitude: 180 }))
    expect(grid({ latitude: 91, longitude: 0 })).toBeUndefined()
    expect(() => readEgm96(new ArrayBuffer(40))).toThrow()
  })

  it('keeps ellipsoid, orthometric and above-ground heights separate, including failures', () => {
    const p = { longitude: 13, latitude: 52 }
    const height = { value: 58.1917, unit: 'm' as const }
    const terrain = vi.fn(() => 30)
    expect(resolveHeight({ ...height, reference: 'AMSL' }, p, grid, terrain)).toBeCloseTo(100, 4)
    expect(resolveHeight({ ...height, reference: 'AMSL' }, p, undefined, terrain)).toBeUndefined()
    expect(resolveHeight({ ...height, reference: 'ELLIPSOID' }, p, undefined, terrain)).toBe(height.value)
    expect(terrain).not.toHaveBeenCalled()
    expect(resolveHeight({ ...height, reference: 'AGL' }, p, grid, terrain)).toBeCloseTo(88.1917)
    expect(resolveHeight({ ...height, reference: 'AGL' }, p, grid, () => NaN)).toBeUndefined()
  })
})

function setup(input: unknown = plan) {
  let now = 0
  let frame: ((n: number) => void) | undefined
  let actual: CameraPose = { latitude: 0, longitude: 0, ellipsoidMeters: 0, heading: 0, pitch: 0 }
  const engine = new FlightPlaybackEngine(() => now)
  engine.load(input)
  const remove = vi.fn(() => { frame = undefined })
  const renderer: PilotRenderer = {
    apply: vi.fn(pose => { actual = pose }), readCamera: () => actual,
    groundHeight: vi.fn(() => 180), setExplore: vi.fn(), destroy: vi.fn(),
    onFrame: vi.fn(fn => { frame = fn; return remove }),
  }
  const readings: PilotReading[] = []
  const session = new PilotCamera(engine, renderer, value => readings.push(value))
  session.planChanged()
  session.geoid = grid
  session.connect()
  const tick = (ms = 250) => { now += ms; frame?.(now); return actual }
  return { session, engine, tick, renderer, remove, readings, advanceTime: (ms: number) => { now += ms } }
}

describe('pilot camera integration with the S03 engine', () => {
  it('holds a hidden pause until explicit resume and preserves a previous manual pause', () => {
    const { session, tick, readings, engine, renderer } = setup()
    session.play()
    tick(500)
    session.pause('hidden')
    const held = readings.at(-1)!
    expect(held).toMatchObject({ state: 'paused', pausedByVisibility: true })
    tick(60000)
    expect(readings.at(-1)).toEqual(held)
    session.play()
    tick(250)
    expect(engine.getSnapshot().elapsedSeconds).toBe(0.75)
    session.pause()
    session.pause('hidden')
    tick(60000)
    expect(readings.at(-1)).toMatchObject({ state: 'paused', pausedByVisibility: false })
    expect(renderer.onFrame).toHaveBeenCalledTimes(1)
  })

  it('discards a long frame gap without a visibility signal and continues the same leg', () => {
    const { session, tick, readings } = setup()
    session.play()
    session.setSpeed(60)
    tick(250)
    const held = readings.at(-1)!
    tick(30000)
    expect(readings.at(-1)).toEqual(held)
    tick(250)
    expect(readings.at(-1)).toMatchObject({ state: 'playing', snapshot: { elapsedSeconds: 30 } })
  })
  it('seeks to a fractional endpoint at browser precision and publishes the completed camera immediately', () => {
    const data = structuredClone(plan)
    data.legs[1].plannedDuration.value += 0.037
    const { engine, session, tick, readings } = setup(data)
    tick()
    engine.play()
    engine.pause()
    session.seekFromSlider(330)
    expect(readings.at(-1)!.snapshot.state).toBe('paused')
    session.seekFromSlider(330.037)
    const final = readings.at(-1)!
    expect(final.snapshot.state).toBe('completed')
    expect(final.snapshot.elapsedSeconds).toBe(final.snapshot.totalSeconds)
    expect(final.camera).toMatchObject({ latitude: 41.888, longitude: -87.615 })
    expect(tick(1000)).toEqual(final.camera)
  })

  it('applies the route tangent and model-derived height in one loop and releases its subscription', () => {
    const { session, engine, tick, renderer, remove, readings } = setup()
    session.connect()
    expect(renderer.onFrame).toHaveBeenCalledTimes(1)
    const first = tick(0)
    expect(first.latitude).toBe(41.863)
    expect(first.heading).toBeGreaterThan(300)
    expect(first.pitch).toBe(-4)
    expect(first.ellipsoidMeters).toBeCloseTo(950 * 0.3048 + grid(first)!)
    engine.play()
    const next = tick(500)
    expect(next.latitude).toBeGreaterThan(first.latitude)
    expect(readings.at(-1)!.snapshot.plannedAltitude?.reference).toBe('AMSL')
    session.destroy()
    session.destroy()
    expect(remove).toHaveBeenCalledOnce()
    expect(tick(500)).toEqual(next)
  })

  it('keeps a paused pose fixed and restores forward view after looking, seeking and resetting', () => {
    const { session, engine, tick, renderer, readings } = setup()
    const start = tick(0)
    engine.play()
    tick()
    engine.pause()
    const paused = tick()
    const calls = vi.mocked(renderer.apply).mock.calls.length
    tick(1000)
    expect(renderer.apply).toHaveBeenCalledTimes(calls)
    session.look(100, -50)
    expect(tick()).toMatchObject({ latitude: paused.latitude, longitude: paused.longitude, pitch: 4 })
    session.center()
    expect(tick()).toEqual(paused)
    engine.resume()
    expect(tick().latitude).toBeGreaterThan(paused.latitude)
    engine.seek(330)
    session.realign()
    session.refresh()
    expect(readings.at(-1)).toMatchObject({
      snapshot: { state: 'completed', elapsedSeconds: 330 },
      camera: { latitude: 41.888, longitude: -87.615 },
    })
    expect(tick()).toMatchObject({ latitude: 41.888, longitude: -87.615 })
    engine.reset()
    session.realign()
    expect(tick()).toEqual(start)
  })

  it('limits turns at a via and restores the local tangent immediately after a seek', () => {
    const { session, engine, tick } = setup()
    engine.seek(179.99)
    session.realign()
    const before = tick(0)
    engine.play()
    const after = tick(20)
    expect(Math.abs(after.heading - before.heading)).toBeLessThanOrEqual(2.00001)
    session.realign()
    const aligned = tick(20)
    expect(Math.min(aligned.heading, 360 - aligned.heading)).toBeLessThan(1)
  })

  it('holds camera updates in exploration, on a missing vertical model or on invalid plan input', () => {
    const { session, engine, tick, renderer, readings } = setup()
    session.geoid = undefined
    tick()
    expect(renderer.apply).not.toHaveBeenCalled()
    expect(readings.at(-1)!.message).toContain('EGM96')
    session.geoid = grid
    tick()
    session.explore(true)
    engine.seek(100)
    tick()
    expect(renderer.setExplore).toHaveBeenCalledWith(true)
    expect(renderer.apply).toHaveBeenCalledTimes(1)
    session.explore(false)
    tick()
    expect(renderer.apply).toHaveBeenCalledTimes(2)
    engine.load({})
    session.realign()
    tick()
    expect(readings.at(-1)!.snapshot.state).toBe('error')
    expect(renderer.apply).toHaveBeenCalledTimes(2)
  })

  it('reports failed AGL sampling and holds a paused camera through terrain refinement', () => {
    const data = structuredClone(plan)
    for (const leg of data.legs) leg.altitudeReference = 'AGL'
    const { renderer, tick, readings } = setup(data)
    vi.mocked(renderer.groundHeight).mockReturnValue(undefined)
    renderer.groundError = () => true
    tick()
    expect(readings.at(-1)).toMatchObject({ applied: false, message: expect.stringContaining('조회 실패') })
    vi.mocked(renderer.groundHeight).mockReturnValue(40)
    const pose = tick()
    expect(pose.ellipsoidMeters).toBeCloseTo(40 + 950 * 0.3048)
    vi.mocked(renderer.groundHeight).mockReturnValue(500)
    expect(tick()).toEqual(pose)
    expect(readings.at(-1)!.message).toContain('지표면 아래')
  })
})

describe('presentation endpoints', () => {
  const settings = { ...defaultPresentation, departure: true, arrival: true, departureSeconds: 2, arrivalSeconds: 2 }

  it('freezes both endpoint animations on hide and resumes from their current pose', () => {
    const { session, tick, readings, renderer } = setup()
    session.configure(settings)
    session.play()
    tick(0)
    tick(500)
    const hold = (phase: string, elapsedSeconds: number) => {
      session.pause('hidden')
      const held = readings.at(-1)!
      expect(held).toMatchObject({ state: 'paused', pausedByVisibility: true, phase,
        animation: { seconds: 0.5 }, snapshot: { elapsedSeconds } })
      expect(tick(30000)).toEqual(held.camera)
      session.play()
      expect(tick(0)).toEqual(held.camera)
      tick(250)
      expect(readings.at(-1)).toMatchObject({ state: 'playing', pausedByVisibility: false,
        animation: { seconds: 0.75 }, snapshot: { elapsedSeconds } })
    }
    hold('departure-animation', 0)
    tick(1000)
    tick(250)
    session.seekFromSlider(329.5)
    tick(500)
    tick(500)
    hold('arrival-animation', 330)
    expect(renderer.onFrame).toHaveBeenCalledTimes(1)
  })

  it('uses the first and last moving legs for automatic headings when the endpoint legs are stationary', () => {
    const input = structuredClone(plan)
    const [first, last] = input.legs
    const start = input.waypoints[0]
    const end = input.waypoints.at(-1)
    input.waypoints.push({ ...start, type: 'checkpoint', id: 'start-hold' }, { ...end, type: 'checkpoint', id: 'end-hold' })
    input.legs = [
      { ...first, id: 'lead', toWaypointId: 'start-hold', endAltitude: first.startAltitude },
      { ...first, fromWaypointId: 'start-hold' }, { ...last, toWaypointId: 'end-hold' },
      { ...last, id: 'trail', fromWaypointId: 'end-hold', viaWaypointIds: [], startAltitude: last.endAltitude },
    ]
    const { engine } = setup(input)
    const ends = engine.getEndpoints()!
    const { engine: baseline } = setup()
    expect(ends.departure).toMatchObject({ stationary: true, heading: baseline.getEndpoints()?.departure.heading })
    expect(ends.arrival).toMatchObject({ stationary: true, heading: baseline.getEndpoints()?.arrival.heading })
  })

  it('takes the short path across north in both directions', () => {
    expect(shortestHeadingDelta(359, 1)).toBe(2)
    expect(shortestHeadingDelta(1, 359)).toBe(-2)
    expect(interpolateHeading(359, 1, 0.5)).toBe(0)
    expect(interpolateHeading(1, 359, 0.5)).toBe(0)
  })

  it('holds independent manual headings and blends routes through pause, replay and seek', () => {
    const input = structuredClone(plan)
    input.playbackSettings.takeoffHeadingDegrees = 15
    input.playbackSettings.landingHeadingDegrees = 270
    const { session, tick, engine, readings } = setup(input)
    session.configure(settings)
    expect(tick(0).heading).toBe(15)
    session.play()
    tick(500)
    expect(tick(500).heading).toBe(15)
    session.pause()
    session.look(50, 0)
    expect(tick(500).heading).toBe(23)
    session.center()
    expect(tick(500).heading).toBe(15)
    session.play()
    tick(0)
    tick(1000)
    tick(450)
    const handoff = tick(50)
    expect(engine.getSnapshot().elapsedSeconds).toBe(0)
    expect(shortestHeadingDelta(15, handoff.heading)).toBeCloseTo(-5)
    session.seekFromSlider(329.5)
    const preLanding = tick(0).heading
    const arrivalStart = tick(500)
    expect(readings.at(-1)?.phase).toBe('arrival-animation')
    expect(arrivalStart.heading).toBeCloseTo(preLanding)
    const blended = tick(500).heading
    expect(shortestHeadingDelta(preLanding, blended)).toBeCloseTo(shortestHeadingDelta(preLanding, 270) / 2)
    expect(tick(500).heading).toBe(270)
    expect(tick(1000).heading).toBe(270)
    expect(tick(500).heading).toBe(270)
    session.play()
    expect(tick(0).heading).toBe(15)
    session.seekFromSlider(330)
    expect(tick(0).heading).toBe(270)
    session.configure(defaultPresentation)
    session.reset()
    expect(tick(0).heading).toBeCloseTo(engine.getSnapshot().courseDegrees!)
    session.seekFromSlider(330)
    expect(tick(0).heading).toBeCloseTo(engine.getSnapshot().courseDegrees!)
  })

  it('runs a full presentation with a stable route clock, continuous heights and a held landing pose', () => {
    const input = structuredClone(plan)
    const { session, tick, readings, renderer } = setup(input)
    const latest = () => readings.at(-1)!
    session.configure(settings)
    expect(latest()).toMatchObject({ phase: 'ground-start', camera: { ellipsoidMeters: 182.5 } })
    session.play()
    tick(0)
    tick(500)
    expect(latest()).toMatchObject({ phase: 'departure-animation', snapshot: { elapsedSeconds: 0 } })
    session.pause()
    const held = tick(500)
    session.look(20, 25)
    expect(tick(500)).toMatchObject({ latitude: held.latitude, ellipsoidMeters: held.ellipsoidMeters, pitch: -8 })
    session.center()
    session.setSpeed(60)
    session.play()
    tick(250)
    tick(750)
    expect(latest().animation).toEqual({ seconds: 1.25, totalSeconds: 2 })
    const routeStart = tick(750)
    expect(routeStart.ellipsoidMeters).toBeCloseTo(255.59844)
    expect(latest()).toMatchObject({ phase: 'route-playback', snapshot: { state: 'playing', elapsedSeconds: 0 } })
    for (let i = 0; i < 11; i++) tick(500)
    expect(latest()).toMatchObject({ phase: 'arrival-animation', state: 'playing',
      snapshot: { elapsedSeconds: 330, state: 'completed' } })
    expect(latest().camera.ellipsoidMeters).toBeCloseTo(270.81586)
    tick(1000)
    session.explore(true)
    tick(500)
    session.explore(false)
    expect(tick(500).ellipsoidMeters).toBeCloseTo((270.81586 + 182.5) / 2)
    expect(latest().state).toBe('paused')
    session.play()
    tick(500)
    const landing = tick(1000)
    expect(latest()).toMatchObject({ state: 'completed', phase: 'ground-end' })
    expect(landing).toMatchObject({ latitude: 41.888, longitude: -87.615, ellipsoidMeters: 182.5 })
    expect(tick(1000)).toEqual(landing)
    session.play()
    expect(latest()).toMatchObject({ state: 'playing', phase: 'departure-animation',
      snapshot: { elapsedSeconds: 0, speedMultiplier: 60 } })
    session.reset()
    expect(latest()).toMatchObject({ state: 'ready', phase: 'ground-start', snapshot: { elapsedSeconds: 0 } })
    expect(renderer.onFrame).toHaveBeenCalledOnce()
    expect(input).toEqual(plan)
  })

  it('cancels animation on seek, snaps to the full endpoint and skips cues in selected-leg mode', () => {
    const { session, engine, tick, readings } = setup()
    const latest = () => readings.at(-1)!
    session.configure(settings)
    session.play()
    tick()
    session.seekFromSlider(50)
    expect(latest()).toMatchObject({ phase: 'route-playback', snapshot: { elapsedSeconds: 50 } })
    session.seekFromSlider(330)
    expect(latest()).toMatchObject({ state: 'completed', phase: 'ground-end', camera: { ellipsoidMeters: 182.5 } })
    session.playLeg('demo-leg-2')
    expect(latest()).toMatchObject({ state: 'playing', phase: 'route-playback', snapshot: { selectedLegId: 'demo-leg-2' } })
    engine.setSpeedMultiplier(60)
    for (let i = 0; i < 5; i++) tick(500)
    expect(latest()).toMatchObject({ state: 'completed', phase: 'route-playback' })
    expect(latest().camera.ellipsoidMeters).toBeCloseTo(270.81586)
    session.play()
    expect(latest().snapshot.selectedLegId).toBe('demo-leg-2')
  })

  it('distinguishes pending terrain, failed terrain and unavailable EGM96 without fabricating a ground pose', async () => {
    const { session, engine, tick, readings, renderer } = setup()
    const latest = () => readings.at(-1)!
    let fail!: (reason: Error) => void
    renderer.sampleEndpointGround = vi.fn(() => new Promise<number>((_, reject) => { fail = reject }))
    session.configure({ ...settings, arrival: false })
    expect(latest()).toMatchObject({ applied: false, message: expect.stringContaining('조회 중') })
    session.play()
    expect(engine.isPlaying).toBe(false)
    fail(new Error('No tiles'))
    await Promise.resolve()
    await Promise.resolve()
    tick()
    expect(latest()).toMatchObject({ applied: true, phase: 'route-playback',
      message: expect.stringContaining('생략') })
    session.play()
    expect(engine.isPlaying).toBe(true)
    session.reset()
    session.planChanged()
    session.geoid = undefined
    renderer.sampleEndpointGround = undefined
    tick()
    expect(latest()).toMatchObject({ applied: false, message: expect.stringContaining('타원체') })
    expect(engine.isPlaying).toBe(false)
  })

  it('respects cue toggles and avoids duplicating an original climb or descent connected to ground', () => {
    const input = structuredClone(plan)
    for (const leg of input.legs) leg.altitudeReference = 'AGL'
    input.legs[0].startAltitude = { value: 0, unit: 'm' }
    input.legs[1].endAltitude = { value: 1, unit: 'm' }
    const { session, tick, readings } = setup(input)
    const latest = () => readings.at(-1)!
    session.configure(settings)
    expect(latest()).toMatchObject({ phase: 'route-playback', notice: { text: expect.stringContaining('이륙 연출을 생략') } })
    session.play()
    expect(latest()).toMatchObject({ phase: 'route-playback', state: 'playing' })
    session.seekFromSlider(330)
    expect(latest()).toMatchObject({ phase: 'route-playback', state: 'completed', camera: { ellipsoidMeters: 181 } })
    session.reset()
    session.configure(defaultPresentation)
    tick()
    expect(latest()).toMatchObject({ phase: 'route-playback', message: '' })
  })

  it.each([true, false])('checks surface clearance for stationary=%s in either direction', stationary => {
    const endpoint = { ...setup().engine.getEndpoints()!.departure, stationary }
    endpoint.otherAltitudeMeters = endpoint.altitude.value + 20
    const decide = (height?: number) => groundCue(endpoint, 100, 10, height)
    expect(decide(101)).toBe('already-in-plan')
    expect(decide(110)).toBe('insufficient-height')
    expect(decide(109)).toBe('insufficient-height')
    expect(decide(130)).toEqual({ ground: 100, groundCamera: 110, routeCamera: 130 })
    expect(decide(97)).toBe('below-terrain')
    expect(decide(undefined)).toBe('vertical-reference')
    endpoint.otherAltitudeMeters = endpoint.altitude.value - 20
    expect(decide(100)).toBe('insufficient-height')
  })

  it('scopes dismissals to the occurrence, independently of the clock, pose and diagnostic record', () => {
    const input = structuredClone(plan)
    for (const leg of input.legs) leg.altitudeReference = 'AGL'
    input.legs[0].startAltitude = input.legs.at(-1).endAltitude = { value: 1, unit: 'm' }
    const { session, tick, readings } = setup(input)
    const current = () => readings.at(-1)!
    session.configure(settings)
    session.play()
    tick(500)
    const first = current()
    session.dismissNotice(first.notice!)
    expect(current()).toEqual({ ...first, notice: null })
    session.pause()
    session.play()
    tick(500)
    expect(current().notice).toBeNull()
    session.seekFromSlider(325)
    expect(current().notice).toBeNull()
    session.setSpeed(60)
    tick(500)
    const arrival = current().notice!
    expect(arrival.text).toContain('착륙 연출을 생략')
    session.dismissNotice(first.notice!)
    expect(current().notice).toBe(arrival)
    session.dismissNotice(arrival)
    session.seekFromSlider(330)
    expect(current().notice).toBeNull()
    expect(current().endpointDiagnostics.arrival?.result).toBe(arrival.text)
    session.play()
    expect(current().notice?.kind).toBe('departure')
    session.dismissNotice(current().notice!)
    session.reset()
    expect(current().notice?.kind).toBe('departure')
    session.dismissNotice(current().notice!)
    session.planChanged()
    session.refresh()
    expect(current().notice?.kind).toBe('departure')
    session.play()
    session.setSpeed(60)
    for (let i = 0; i < 10; i++) tick(500)
    expect(current().state).toBe('playing')
    expect(current().notice).toBeNull()
  })

  it('starts arrival if a speed change crosses the route endpoint between frame callbacks', () => {
    const { session, tick, readings, advanceTime } = setup()
    session.configure({ ...settings, departure: false })
    session.seekFromSlider(329.9)
    session.play()
    advanceTime(200)
    session.setSpeed(5)
    expect(readings.at(-1)).toMatchObject({ phase: 'arrival-animation', state: 'playing' })
    tick()
    expect(readings.at(-1)?.snapshot.elapsedSeconds).toBe(330)
  })
})
