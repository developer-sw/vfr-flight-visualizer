import type { AltitudeReference, FlightLeg } from '../domain/flightPlan'
import { validateFlightPlan } from '../domain/flightPlanValidation'
import type { Position } from './route'
import { buildTimeline, type DurationSource, type PlaybackIssue, type PlaybackTimeline } from './timeline'

export const playbackRates = [0.5, 1, 2, 5, 10, 20, 30, 60] as const
export const maxFrameGapMs = 1000
export type PlaybackState = 'idle' | 'ready' | 'playing' | 'paused' | 'completed' | 'error'

export interface PlaybackSnapshot {
  state: PlaybackState
  elapsedSeconds: number
  totalSeconds: number
  progress: number
  speedMultiplier: number
  selectedLegId: string | null
  position: Position | null
  courseDegrees: number | null
  plannedAltitude: { value: number; unit: 'm'; reference: AltitudeReference } | null
  leg: {
    id: string
    elapsedSeconds: number
    durationSeconds: number
    progress: number
    durationSource: DurationSource
    plannedDistance: FlightLeg['plannedDistance']
    plannedGroundSpeed: FlightLeg['plannedGroundSpeed']
    coordinateDistanceMeters: number
  } | null
  currentCheckpointId: string | null
  nextCheckpointId: string | null
  passedCheckpointIds: string[]
  issues: readonly Readonly<PlaybackIssue>[]
}

export interface PlaybackEndpoint {
  position: Position
  altitude: NonNullable<PlaybackSnapshot['plannedAltitude']>
  otherAltitudeMeters: number
  stationary: boolean
  heading: number
}

export class FlightPlaybackEngine {
  private state: PlaybackState = 'idle'
  private timeline: PlaybackTimeline | null = null
  private selected: PlaybackTimeline['legs'][number] | null = null
  private issues: readonly Readonly<PlaybackIssue>[] = []
  private elapsed = 0
  private speed = 1
  private initialSpeed = 1
  private lastMs: number | null = null
  private anchorMs: number | null = null
  private anchorSeconds = 0

  constructor(private readonly nowMs: () => number = () => performance.now()) {}

  load(input: unknown): PlaybackSnapshot {
    const result = validateFlightPlan(input)
    const issues: PlaybackIssue[] = [...result.issues]
    this.timeline = result.ok ? buildTimeline(result.plan, issues) : null
    this.issues = Object.freeze(issues.map((issue) => Object.freeze(issue)))
    this.initialSpeed = result.ok ? result.plan.playbackSettings.speedMultiplier : 1
    this.reset()
    return this.getSnapshot()
  }

  reset(): void {
    this.selected = null
    this.elapsed = 0
    this.speed = this.initialSpeed
    this.lastMs = null
    this.anchorMs = null
    this.state = this.timeline ? 'ready' : this.issues.length ? 'error' : 'idle'
  }

  getLegIds() {
    return this.timeline?.legs.map(({ leg }) => leg.id) ?? []
  }

  getRouteGuide() { return this.timeline?.guide ?? null }

  get isPlaying() { return this.state === 'playing' }

  getEndpoints(): { departure: PlaybackEndpoint; arrival: PlaybackEndpoint } | null {
    if (!this.timeline) return null
    const first = this.timeline.legs[0]
    const last = this.timeline.legs[this.timeline.legs.length - 1]
    const outbound = this.timeline.legs.find(({ path }) => path.distanceMeters > 0)?.path
    const inbound = this.timeline.legs.findLast(({ path }) => path.distanceMeters > 0)?.path
    const { takeoffHeadingDegrees, landingHeadingDegrees } = this.timeline.headings
    return {
      departure: {
        position: first.path.sample(0),
        altitude: { value: first.startMeters, unit: 'm', reference: first.leg.altitudeReference },
        otherAltitudeMeters: first.endMeters,
        stationary: first.path.distanceMeters === 0,
        heading: takeoffHeadingDegrees ?? outbound?.courseDegrees(0, outbound.sample(0)) ?? 0,
      },
      arrival: {
        position: last.path.sample(1),
        altitude: { value: last.endMeters, unit: 'm', reference: last.leg.altitudeReference },
        otherAltitudeMeters: last.startMeters,
        stationary: last.path.distanceMeters === 0,
        heading: landingHeadingDegrees ?? inbound?.courseDegrees(1, inbound.sample(1)) ?? 0,
      },
    }
  }

  private get end() { return this.selected?.end ?? this.timeline?.totalSeconds ?? 0 }

  private anchor(ms: number | null) {
    this.anchorMs = this.lastMs = ms
    this.anchorSeconds = this.elapsed
  }

  private start() {
    this.state = 'playing'
    const now = this.nowMs()
    this.anchor(Number.isFinite(now) ? now : null)
    return true
  }

  play() {
    return (this.state === 'ready' || this.state === 'paused') && this.start()
  }

  resume() { return this.state === 'paused' && this.start() }

  pause() {
    if (this.state !== 'playing') return false
    this.advanceClock()
    if (this.state === 'playing') this.state = 'paused'
    return true
  }

  playAll() {
    if (!this.timeline) return false
    this.selected = null
    this.elapsed = 0
    return this.start()
  }

  playLeg(id: string) {
    const leg = this.timeline?.legs.find(({ leg }) => leg.id === id)
    if (!leg) return false
    this.selected = leg
    this.elapsed = leg.start
    return this.start()
  }

  private advanceClock() {
    if (this.state !== 'playing') return
    const now = this.nowMs()
    if (!Number.isFinite(now) || (this.lastMs !== null && now < this.lastMs)) return
    if (this.anchorMs === null || this.lastMs === null || now - this.lastMs > maxFrameGapMs) {
      this.anchor(now)
      return
    }
    this.lastMs = now
    this.elapsed = Math.min(this.end, this.anchorSeconds + (now - this.anchorMs) / 1000 * this.speed)
    if (this.elapsed === this.end) this.state = 'completed'
  }

  tick(): PlaybackSnapshot {
    this.advanceClock()
    return this.getSnapshot()
  }

  setSpeedMultiplier(speed: number) {
    if (!this.timeline || !Number.isFinite(speed) || speed <= 0) return false
    this.advanceClock()
    this.speed = speed
    this.anchor(this.lastMs)
    return true
  }

  private moveTo(seconds: number) {
    this.elapsed = Math.max(this.selected?.start ?? 0, Math.min(seconds, this.end))
    if (this.elapsed === this.end) this.state = 'completed'
    else if (this.state === 'completed') this.state = 'paused'
    this.anchor(this.lastMs)
    return true
  }

  seek(seconds: number) {
    if (!this.timeline || !Number.isFinite(seconds)) return false
    this.advanceClock()
    return this.moveTo(seconds)
  }

  previousCheckpoint() {
    this.advanceClock()
    const start = this.selected?.start ?? 0
    const stop = this.timeline?.stops.findLast((stop) => stop.seconds < this.elapsed && stop.seconds >= start)
    return stop ? this.moveTo(stop.seconds) : false
  }

  nextCheckpoint() {
    this.advanceClock()
    const stop = this.timeline?.stops.find((stop) => stop.seconds > this.elapsed && stop.seconds <= this.end)
    return stop ? this.moveTo(stop.seconds) : false
  }

  getSnapshot(): PlaybackSnapshot {
    const timeline = this.timeline
    const total = timeline?.totalSeconds ?? 0
    const snapshot: PlaybackSnapshot = {
      state: this.state, elapsedSeconds: this.elapsed, totalSeconds: total, progress: total ? this.elapsed / total : 0,
      speedMultiplier: this.speed, selectedLegId: this.selected?.leg.id ?? null, position: null, plannedAltitude: null,
      leg: null, courseDegrees: null, currentCheckpointId: null, nextCheckpointId: null, passedCheckpointIds: [], issues: this.issues,
    }
    if (!timeline) return snapshot
    // Whole-plan boundaries belong to the incoming leg. A selected leg owns its endpoint.
    const active = this.selected ?? timeline.legs.find(({ end }) => this.elapsed < end) ?? timeline.legs[timeline.legs.length - 1]
    const elapsed = this.elapsed - active.start
    const duration = active.end - active.start
    const progress = elapsed / duration
    snapshot.position = active.path.sample(progress)
    snapshot.courseDegrees = active.path.courseDegrees(progress, snapshot.position)
    snapshot.plannedAltitude = {
      value: active.startMeters * (1 - progress) + active.endMeters * progress,
      unit: 'm', reference: active.leg.altitudeReference,
    }
    snapshot.leg = {
      id: active.leg.id, elapsedSeconds: elapsed, durationSeconds: duration, progress, durationSource: active.durationSource,
      plannedDistance: active.leg.plannedDistance && { ...active.leg.plannedDistance }, coordinateDistanceMeters: active.path.distanceMeters,
      plannedGroundSpeed: active.leg.plannedGroundSpeed && { ...active.leg.plannedGroundSpeed },
    }
    for (const stop of timeline.stops) {
      if (stop.seconds > this.elapsed) {
        snapshot.nextCheckpointId = stop.id
        break
      }
      snapshot.passedCheckpointIds.push(stop.id)
    }
    snapshot.currentCheckpointId = snapshot.passedCheckpointIds.at(-1) ?? null
    return snapshot
  }
}
