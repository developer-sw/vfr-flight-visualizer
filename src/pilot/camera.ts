import { FlightPlaybackEngine, type PlaybackSnapshot, type PlaybackState } from '../playback/FlightPlaybackEngine'
import type { Position } from '../playback/route'
import type { RouteGuide } from '../playback/timeline'
import type { CheckpointMarker } from './checkpoints'
import { resolveHeight, type HeightLookup } from './height'
import { defaultPresentation, EndpointAnimation, groundCue, shortestHeadingDelta, wrapHeading } from './presentation'
import type { EndpointKind, GroundCue, PresentationPhase, PresentationSettings } from './presentation'

export interface CameraPose extends Position {
  ellipsoidMeters: number
  heading: number
  pitch: number
}

/** Provider adapters own initialization, map events, and frame subscription lifetime. Angles are degrees. */
export interface PilotRenderer {
  onFrame(callback: (nowMs: number) => void): () => void
  apply(pose: CameraPose): void
  readCamera(): CameraPose
  groundHeight: HeightLookup
  sampleEndpointGround?(point: Position): Promise<number>
  groundError?(point: Position): boolean
  setExplore(enabled: boolean): void
  setCheckpointRoute?(guide: RouteGuide | null): void
  updateCheckpointMarkers?(markers: readonly CheckpointMarker[]): void
  destroy(): void
}

export interface PilotReading {
  snapshot: PlaybackSnapshot
  camera: CameraPose
  ground: number | undefined
  message: string
  notice: EndpointFeedback | null
  endpointDiagnostics: Partial<Record<EndpointKind, EndpointDiagnostic>>
  applied: boolean
  phase: PresentationPhase
  state: PlaybackState
  pausedByVisibility: boolean
  animation: { seconds: number; totalSeconds: number } | null
}

const cueMessages = {
  pending: '지형 높이 조회 중',
  'terrain-error': '지형 높이를 확인할 수 없어 해당 이착륙 연출을 생략합니다.',
  'vertical-reference': '계획 고도를 타원체 높이로 바꿀 수 없어 지상 연출을 연결할 수 없습니다.',
  'below-terrain': '계획 고도가 조회된 지표면보다 낮아 해당 이착륙 연출을 생략합니다.',
  'insufficient-height': '계획 고도가 지상 카메라보다 충분히 높지 않아 연출을 생략합니다.',
}
type Reason = keyof typeof cueMessages | 'already-in-plan'
type Cue = GroundCue | Reason
interface EndpointFeedback {
  kind: EndpointKind
  reason: Reason
  text: string
  legId?: string
}
interface EndpointDiagnostic {
  result: string
  ground?: number
  groundCamera?: number
  routeCamera?: number
}
function cueText(kind: EndpointKind, reason: Reason) {
  if (reason === 'already-in-plan') return kind === 'departure'
    ? '원본 비행 경로에 지상에서 상승하는 구간이 포함되어 있어 별도의 이륙 연출을 생략합니다.'
    : '원본 비행 경로에 지상까지 하강하는 구간이 포함되어 있어 별도의 착륙 연출을 생략합니다.'
  if (kind === 'arrival' && reason === 'pending') return '목적지 지형 높이를 기다리는 중이어서 도착 연출을 생략했습니다.'
  return cueMessages[reason]
}
type GroundSample = { height?: number; failed?: boolean }

export class PilotCamera {
  private off: (() => void) | null = null
  private heading = 0
  private yaw = 0
  private pitch = 0
  private snap = true
  private exploring = false
  private previousFrame = 0
  private previousUi = -Infinity
  private previousPose: CameraPose | null = null
  private previousTime = -1
  private settings = defaultPresentation
  private motion: EndpointAnimation | null = null
  private pausedByVisibility = false
  private endpoints: ReturnType<FlightPlaybackEngine['getEndpoints']> = null
  private groundSamples: Partial<Record<EndpointKind, GroundSample>> = {}
  private landed: GroundCue | null = null
  private feedback: EndpointFeedback | null = null
  private dismissed: EndpointFeedback | null = null
  private lastReading: PilotReading | null = null
  private endpointDiagnostics: PilotReading['endpointDiagnostics'] = {}
  geoid?: HeightLookup

  constructor(readonly engine: FlightPlaybackEngine, private renderer: PilotRenderer,
    private publish: (value: PilotReading) => void) {}

  connect() {
    this.off ??= this.renderer.onFrame((now) => this.advance(now))
  }

  /** Publish the pose for a UI command immediately, without advancing the playback clock. */
  refresh() {
    if (!this.off) return
    this.previousUi = -Infinity
    this.frame(this.previousFrame, this.engine.getSnapshot())
  }

  destroy() {
    this.off?.()
    this.off = null
    this.lastReading = null
    this.groundSamples = {}
  }

  realign() {
    this.snap = true
    this.previousPose = null
    this.previousUi = -Infinity
    this.center()
  }

  planChanged() {
    this.endpoints = this.engine.getEndpoints()
    this.groundSamples = {}
    this.resetVisuals()
  }

  private resetVisuals() {
    this.pausedByVisibility = false
    this.motion = null
    this.landed = null
    this.feedback = this.dismissed = null
    this.endpointDiagnostics = {}
    this.realign()
  }

  reset() {
    this.engine.reset()
    if (this.groundSamples.departure?.failed) delete this.groundSamples.departure
    if (this.groundSamples.arrival?.failed) delete this.groundSamples.arrival
    this.resetVisuals()
    this.refresh()
  }

  configure(settings: PresentationSettings) {
    this.settings = { ...settings }
    if (this.feedback && !settings[this.feedback.kind]) this.feedback = null
    if (this.engine.getSnapshot().state === 'ready') this.realign()
    this.refresh()
  }

  play() {
    this.pausedByVisibility = false
    if (this.motion) {
      this.motion.setPaused(false)
    } else {
      let snapshot = this.engine.getSnapshot()
      if (snapshot.state === 'completed') {
        if (snapshot.selectedLegId) {
          this.playLeg(snapshot.selectedLegId)
          return
        }
        // Preserve the user's current rate on replay.
        this.engine.reset()
        this.engine.setSpeedMultiplier(snapshot.speedMultiplier)
        this.resetVisuals()
        snapshot = this.engine.getSnapshot()
      }
      if (this.settings.departure && this.startsOnGround(snapshot)) {
        const cue = this.cue('departure')
        if (cue === 'pending' || cue === 'vertical-reference') { this.refresh(); return }
        if (typeof cue !== 'string') this.motion = new EndpointAnimation('departure', cue, this.settings.departureSeconds)
        else {
          this.setFeedback('departure', cue, snapshot)
          this.engine.play()
        }
      } else this.engine.play()
    }
    this.refresh()
  }

  pause(reason: 'manual' | 'hidden' = 'manual') {
    if (this.motion ? this.motion.paused : !this.engine.isPlaying) return
    this.pausedByVisibility = reason === 'hidden'
    if (this.motion) this.motion.setPaused(true)
    else if (this.engine.pause()) {
      const snapshot = this.engine.getSnapshot()
      if (snapshot.state === 'completed') this.finishAtEnd(snapshot, 'paused')
    }
    this.refresh()
  }

  playLeg(id: string) {
    if (!this.engine.playLeg(id)) return
    this.resetVisuals()
    this.refresh()
  }

  setSpeed(rate: number) {
    const wasPlaying = this.engine.isPlaying
    if (!this.engine.setSpeedMultiplier(rate)) return
    const snapshot = this.engine.getSnapshot()
    if (wasPlaying && snapshot.state === 'completed') this.finishAtEnd(snapshot, 'play')
    this.refresh()
  }

  private startsOnGround(snapshot: PlaybackSnapshot) {
    return !snapshot.selectedLegId && snapshot.state === 'ready' && snapshot.elapsedSeconds === 0
  }

  private setFeedback(kind: EndpointKind, reason: Reason, snapshot: PlaybackSnapshot) {
    const legId = snapshot.leg?.id
    if (this.feedback?.kind !== kind || this.feedback.reason !== reason || this.feedback.legId !== legId) {
      this.feedback = { kind, reason, legId, text: cueText(kind, reason) }
      this.dismissed = null
    }
  }

  dismissNotice(notice: EndpointFeedback) {
    if (this.feedback !== notice || this.lastReading?.notice !== notice) return
    this.dismissed = notice
    this.lastReading = { ...this.lastReading, notice: null }
    this.publish(this.lastReading)
  }

  private cue(kind: EndpointKind): Cue {
    const endpoint = this.endpoints?.[kind]
    if (!endpoint) return 'terrain-error'
    const point = endpoint.position
    let sample = this.groundSamples[kind]
    if (!sample && this.renderer.sampleEndpointGround) {
      sample = {}
      this.groundSamples[kind] = sample
      const request = sample
      void this.renderer.sampleEndpointGround(point).then((height) => {
        if (Number.isFinite(height)) request.height = height
        else request.failed = true
      }).catch(() => { request.failed = true })
    }
    const ground = sample ? sample.height : this.renderer.groundHeight(point)
    const groundAgl = this.settings.groundAglMeters
    const validGround = ground !== undefined && Number.isFinite(ground)
    const routeCamera = validGround ? resolveHeight(endpoint.altitude, point, this.geoid, () => ground) : undefined
    const cue = validGround ? groundCue(endpoint, ground, groundAgl, routeCamera)
      : sample?.failed || this.renderer.groundError?.(point) || ground !== undefined ? 'terrain-error' : 'pending'
    const result = cue === 'pending' ? cueMessages.pending : typeof cue === 'string' ? cueText(kind, cue) : '연출 가능'
    const groundCamera = validGround ? ground + groundAgl : undefined
    const previous = this.endpointDiagnostics[kind]
    if (previous?.result !== result || previous.ground !== ground || previous.groundCamera !== groundCamera ||
        previous.routeCamera !== routeCamera) {
      this.endpointDiagnostics = { ...this.endpointDiagnostics, [kind]: { result, ground, groundCamera, routeCamera } }
    }
    return cue
  }

  private finishAtEnd(snapshot: PlaybackSnapshot, mode: 'play' | 'paused' | 'seek', now?: number) {
    if (snapshot.selectedLegId || !this.settings.arrival) return
    const cue = this.cue('arrival')
    if (typeof cue === 'string') {
      this.setFeedback('arrival', cue, snapshot)
    } else if (mode !== 'seek') {
      this.feedback = null
      const target = this.endpoints?.arrival.heading ?? this.heading
      this.motion = new EndpointAnimation('arrival', cue, this.settings.arrivalSeconds, { from: this.heading, to: target })
      if (mode === 'paused') this.motion.setPaused(true)
      if (now !== undefined) this.motion.step(now)
    } else {
      this.feedback = null
      this.landed = cue
    }
  }

  private advance(now: number) {
    const wasPlaying = this.engine.isPlaying
    let snapshot = wasPlaying ? this.engine.tick() : this.engine.getSnapshot()
    if (this.motion) {
      this.motion.step(now)
      if (this.motion.progress === 1) {
        const { kind, cue } = this.motion
        this.motion = null
        if (kind === 'departure') {
          this.engine.play()
          snapshot = this.engine.getSnapshot()
        } else this.landed = cue
        this.previousUi = -Infinity
      }
    } else if (wasPlaying && snapshot.state === 'completed') {
      this.finishAtEnd(snapshot, 'play', now)
      this.previousUi = -Infinity
    }
    this.frame(now, snapshot)
  }

  seekFromSlider(seconds: number) {
    const end = this.engine.getSnapshot().totalSeconds
    // A browser range may serialize a double with fewer digits than the timeline.
    const atEnd = Math.abs(seconds - end) <= 4 * Number.EPSILON * end
    if (!this.engine.seek(atEnd ? end : seconds)) return
    this.pausedByVisibility = false
    this.motion = null
    this.landed = null
    const snapshot = this.engine.getSnapshot()
    if (this.feedback?.kind === 'arrival' && snapshot.state !== 'completed') this.feedback = null
    if (snapshot.state === 'completed') this.finishAtEnd(snapshot, 'seek')
    this.realign()
    this.refresh()
  }

  look(dx: number, dy: number) {
    if (this.exploring || !Number.isFinite(dx) || !Number.isFinite(dy)) return
    this.yaw = wrapHeading(this.yaw + dx * 0.16)
    this.pitch = Math.min(80, Math.max(-75, this.pitch - dy * 0.16))
  }

  center() { this.yaw = this.pitch = 0 }

  explore(enabled: boolean) {
    if (enabled) this.pause()
    this.exploring = enabled
    this.renderer.setExplore(enabled)
    this.realign()
  }

  private frame(now: number, snapshot: PlaybackSnapshot) {
    const dt = Math.min(0.1, Math.max(0, (now - this.previousFrame) / 1000))
    this.previousFrame = now
    const { position, plannedAltitude, courseDegrees } = snapshot
    let message = ''
    if (this.feedback?.kind === 'departure' && (snapshot.state === 'completed' ||
        snapshot.leg?.id !== this.feedback.legId)) this.feedback = null
    let applied = false
    let groundSample: number | undefined
    let phase: PresentationPhase = snapshot.state === 'ready' && this.settings.departure &&
      this.startsOnGround(snapshot) ? 'ground-start' : 'route-playback'
    if (this.settings.arrival && !snapshot.selectedLegId &&
        (snapshot.state === 'ready' || snapshot.state === 'playing')) this.cue('arrival')
    if (this.motion) phase = this.motion.kind === 'departure' ? 'departure-animation' : 'arrival-animation'
    else if (this.landed) phase = 'ground-end'

    if (position && plannedAltitude && !this.exploring) {
      const start = phase === 'ground-start' ? this.cue('departure') : undefined
      const groundView = this.motion?.cue ?? this.landed ?? (typeof start === 'object' ? start : null)
      if (typeof start === 'string') {
        if (start !== 'pending' && start !== 'vertical-reference') phase = 'route-playback'
        this.setFeedback('departure', start, snapshot)
      } else if (start) this.feedback = null
      groundSample = groundView?.ground
      const held = this.previousPose && snapshot.elapsedSeconds === this.previousTime
      const routeHeight = () => held ? this.previousPose!.ellipsoidMeters :
        resolveHeight(plannedAltitude, position, this.geoid, this.renderer.groundHeight)
      let height: number | undefined
      if (this.motion) height = this.motion.height
      else if (groundView) height = groundView.groundCamera
      else if (phase === 'route-playback') height = routeHeight()
      // The first route frame must use the airborne endpoint, not the preceding ground pose.
      if (!this.motion && phase === 'route-playback' && snapshot.elapsedSeconds === 0 && this.settings.departure &&
          !snapshot.selectedLegId && snapshot.state === 'playing') {
        const cue = this.cue('departure')
        if (typeof cue !== 'string') height = cue.routeCamera
      }
      if (height === undefined) {
        message ||= plannedAltitude.reference === 'AMSL' ? 'EGM96 변환 대기 또는 자료 오류' :
          this.renderer.groundError?.(position) ? '지형 높이 조회 실패 · 재시도 중' : '해당 위치의 지형 높이 대기'
      } else {
        const cueHeading = phase === 'ground-start' || phase === 'departure-animation'
          ? this.endpoints?.departure.heading
          : phase === 'ground-end' ? this.endpoints?.arrival.heading : this.motion?.heading
        const target = courseDegrees ?? (this.snap ? 0 : this.heading)
        if (cueHeading !== undefined) this.heading = cueHeading
        else if (this.snap) this.heading = target
        else if (snapshot.state === 'playing') {
          const delta = shortestHeadingDelta(this.heading, target)
          const limit = 100 * dt
          this.heading = wrapHeading(this.heading + Math.max(-limit, Math.min(limit, delta)))
        }
        this.snap = false
        const pose = { ...position, ellipsoidMeters: height, heading: wrapHeading(this.heading + this.yaw), pitch: -4 + this.pitch }
        const last = this.previousPose
        if (!last || last.latitude !== pose.latitude || last.longitude !== pose.longitude ||
            last.ellipsoidMeters !== height || last.heading !== pose.heading || last.pitch !== pose.pitch) {
          this.renderer.apply(pose)
          this.previousPose = pose
        }
        this.previousTime = snapshot.elapsedSeconds
        applied = true
      }
    }
    if (now - this.previousUi >= 250) {
      this.previousUi = now
      const camera = this.renderer.readCamera()
      const ground = groundSample ?? (applied && position ? this.renderer.groundHeight(position) : undefined)
      if (ground !== undefined && camera.ellipsoidMeters < ground) message = '카메라가 로딩된 지표면 아래에 있습니다.'
      const animation = this.motion && { seconds: this.motion.progress * this.motion.duration, totalSeconds: this.motion.duration }
      const state = this.motion ? this.motion.paused ? 'paused' : 'playing' : snapshot.state
      const informational = this.feedback?.reason === 'already-in-plan' || this.feedback?.reason === 'insufficient-height'
      if (this.feedback && !informational) message = this.feedback.text
      const notice = informational && this.feedback !== this.dismissed ? this.feedback : null
      this.lastReading = { snapshot, camera, message, notice, endpointDiagnostics: this.endpointDiagnostics, applied,
        ground, phase, state, animation, pausedByVisibility: state === 'paused' && this.pausedByVisibility }
      this.publish(this.lastReading)
    }
  }
}
