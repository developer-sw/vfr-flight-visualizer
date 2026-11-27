import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { FlightPlaybackEngine } from '../src/playback/FlightPlaybackEngine'
import { PilotCamera, type CameraPose, type PilotReading, type PilotRenderer } from '../src/pilot/camera'
import { readEgm96, resolveHeight } from '../src/pilot/height'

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
  session.geoid = grid
  session.connect()
  const tick = (ms = 250) => { now += ms; frame?.(now); return actual }
  return { session, engine, tick, renderer, remove, readings }
}

describe('pilot camera integration with the S03 engine', () => {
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
