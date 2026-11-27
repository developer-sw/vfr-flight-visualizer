import { readFileSync } from 'node:fs'
import { Cartographic, Color, EntityCollection, HeightReference, JulianDate, Math as CesiumMath } from 'cesium'
import { describe, expect, it } from 'vitest'
import type { FlightPlan } from '../src/domain/flightPlan'
import { CesiumCheckpointLayer } from '../src/pilot/cesiumCheckpoints'
import { checkpointMarkers, checkpointProgress } from '../src/pilot/checkpoints'
import { FlightPlaybackEngine } from '../src/playback/FlightPlaybackEngine'

function setup() {
  const plan = JSON.parse(readFileSync(new URL('../public/samples/synthetic-inland.json', import.meta.url), 'utf8')) as FlightPlan
  let time = 0
  const engine = new FlightPlaybackEngine(() => time)
  const load = () => {
    expect(engine.load(plan).state).toBe('ready')
    return engine.getRouteGuide()!
  }
  const guide = load()
  const advance = (ms: number) => { time += ms; return engine.tick() }
  return { engine, guide, plan, advance, load }
}

describe('route checkpoint state', () => {
  it('keeps the route order, IDs and names, regardless of waypoint storage order or duplicate names', () => {
    const { plan, load } = setup()
    plan.waypoints[3].name = plan.waypoints[1].name
    plan.waypoints.reverse()
    const { visits } = load()
    expect(visits.map(({ waypoint }) => waypoint.id)).toEqual(['inland-start', 'inland-south', 'inland-via', 'inland-north', 'inland-end'])
    expect(visits[1].waypoint.name).toBe(visits[3].waypoint.name)
    expect(visits[2].seconds).toBeGreaterThan(40)
    expect(visits[2].seconds).toBeLessThan(85)
  })

  it('derives checkpoint status at 60×, on backward seek, and after reset', () => {
    const { engine, guide, advance } = setup()
    engine.seek(39)
    engine.play()
    engine.setSpeedMultiplier(60)
    expect(checkpointProgress(guide, advance(1000))).toMatchObject({ current: 3, next: 4, passedCount: 4 })
    expect(checkpointProgress(guide, advance(1000))).toMatchObject({ current: 4, next: null, passedCount: 5 })
    engine.seek(20)
    expect(checkpointProgress(guide, engine.getSnapshot())).toMatchObject({ current: 0, next: 1, previous: 0, passedCount: 1 })
    engine.reset()
    expect(checkpointProgress(guide, engine.getSnapshot())).toMatchObject({ current: 0, next: 1, previous: null, passedCount: 1 })
  })

  it('scopes counts, navigation and markers to the selected leg, including the route via', () => {
    const { engine, guide } = setup()
    engine.playLeg('inland-2')
    const progress = checkpointProgress(guide, engine.getSnapshot())
    expect(progress).toEqual({ first: 1, last: 3, current: 1, next: 2, previous: null, passedCount: 1 })
    const all = checkpointMarkers(guide, progress, 'inland-2', 'all')
    expect(all.map(({ waypoint, status }) => [waypoint.id, status])).toEqual([
      ['inland-south', 'current'], ['inland-via', 'next'], ['inland-north', 'upcoming'],
    ])
    expect(all.every(marker => marker.activeLeg)).toBe(true)
    expect(checkpointMarkers(guide, progress, 'inland-2', 'major').map(marker => marker.waypoint.type)).toEqual(['checkpoint', 'checkpoint'])
    expect(checkpointMarkers(guide, progress, 'inland-2', 'focus').map(marker => marker.waypoint.id)).toEqual(['inland-south', 'inland-via'])
    expect(checkpointMarkers(guide, progress, 'inland-2', 'hidden')).toEqual([])
    engine.seek(100)
    expect(checkpointProgress(guide, engine.getSnapshot())).toMatchObject({ current: 3, next: null, previous: 2, passedCount: 3 })
  })

  it('keeps repeat visits in the timeline and gives the upcoming visit a single map marker', () => {
    const { plan, load, engine } = setup()
    const leg = plan.legs[2]
    plan.legs.splice(2, 1,
      { ...leg, id: 'back', toWaypointId: 'inland-south' },
      { ...leg, id: 'finish', fromWaypointId: 'inland-south' })
    const guide = load()
    engine.seek(95)
    const before = checkpointProgress(guide, engine.getSnapshot())
    expect(before).toMatchObject({ current: 3, next: 4, passedCount: 4 })
    const seen = checkpointMarkers(guide, before, 'back', 'all').filter(marker => marker.waypoint.id === 'inland-south')
    expect(seen).toMatchObject([{ ordinal: 5, status: 'next' }])
    engine.seek(105)
    expect(checkpointProgress(guide, engine.getSnapshot())).toMatchObject({ current: 4, passedCount: 5 })
    engine.seek(45)
    expect(checkpointProgress(guide, engine.getSnapshot())).toMatchObject({ current: 1, passedCount: 2 })
  })
})

it('prioritizes the next label and shortens the range of a passed label while retaining its point', () => {
  const { engine, guide } = setup()
  const entities = new EntityCollection()
  const layer = new CesiumCheckpointLayer(entities)
  const now = JulianDate.now()
  layer.replace(guide)
  const update = () => layer.update(checkpointMarkers(guide, checkpointProgress(guide, engine.getSnapshot()),
    engine.getSnapshot().leg?.id, 'all'))
  const marker = entities.getById('checkpoint:inland-south')!
  update()
  expect(marker.label!.pixelOffset!.getValue(now).y).toBe(-34)
  expect(marker.label!.distanceDisplayCondition!.getValue(now).far).toBe(6500)
  engine.seek(95)
  update()
  expect(marker.label!.distanceDisplayCondition!.getValue(now).far).toBe(250)
  expect(marker.point!.distanceDisplayCondition!.getValue(now).far).toBe(6500)
  expect(marker.label!.pixelOffset!.getValue(now).y).toBe(-12)
  layer.destroy()
})

it('updates existing Cesium entities and releases only its own entities on plan replacement and destruction', () => {
  const { engine, guide, plan, load } = setup()
  const entities = new EntityCollection()
  entities.add({ id: 'other-layer' })
  const layer = new CesiumCheckpointLayer(entities)
  layer.replace(guide)
  const id = 'checkpoint:inland-south'
  const marker = entities.getById(id)!
  const engineTime = JulianDate.now()
  const position = Cartographic.fromCartesian(marker.position!.getValue(engineTime)!)
  expect(CesiumMath.toDegrees(position.latitude)).toBeCloseTo(41.87)
  expect(CesiumMath.toDegrees(position.longitude)).toBeCloseTo(-87.6214)
  expect(marker.label!.heightReference!.getValue(engineTime)).toBe(HeightReference.RELATIVE_TO_TERRAIN)
  expect(marker.label!.disableDepthTestDistance!.getValue(engineTime)).toBe(0)
  const progress = checkpointProgress(guide, engine.getSnapshot())
  layer.update(checkpointMarkers(guide, progress, 'inland-1', 'all'))
  expect(marker.label!.text!.getValue(engineTime)).toBe('2  공원 산책로')
  expect(marker.label!.fillColor!.getValue(engineTime)).toEqual(Color.fromCssColorString('#54f2dc'))
  layer.update([])
  expect(marker.show).toBe(false)
  layer.update(checkpointMarkers(guide, progress, 'inland-1', 'focus'))
  expect(entities.getById(id)).toBe(marker)
  expect(marker.show).toBe(true)
  plan.waypoints[1].id = plan.legs[0].toWaypointId = plan.legs[1].fromWaypointId = 'replacement'
  layer.replace(load())
  expect(entities.getById(id)).toBeUndefined()
  expect(entities.getById('checkpoint:replacement')).toBeDefined()
  layer.destroy()
  expect(entities.values.map(entity => entity.id)).toEqual(['other-layer'])
})
