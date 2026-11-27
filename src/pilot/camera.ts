import { FlightPlaybackEngine, type PlaybackSnapshot } from '../playback/FlightPlaybackEngine'
import type { Position } from '../playback/route'
import { resolveHeight, type HeightLookup } from './height'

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
  groundError?(point: Position): boolean
  setExplore(enabled: boolean): void
  destroy(): void
}

export interface PilotReading {
  snapshot: PlaybackSnapshot
  camera: CameraPose
  ground: number | undefined
  message: string
  applied: boolean
}

const wrap = (degrees: number) => ((degrees % 360) + 360) % 360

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
  geoid?: HeightLookup

  constructor(readonly engine: FlightPlaybackEngine, private renderer: PilotRenderer,
    private publish: (value: PilotReading) => void) {}

  connect() {
    this.off ??= this.renderer.onFrame((now) => this.frame(now, this.engine.tick()))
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
  }

  realign() {
    this.snap = true
    this.previousPose = null
    this.previousUi = -Infinity
    this.center()
  }

  seekFromSlider(seconds: number) {
    const end = this.engine.getSnapshot().totalSeconds
    // A browser range may serialize a double with fewer digits than the timeline.
    const atEnd = Math.abs(seconds - end) <= 4 * Number.EPSILON * end
    if (!this.engine.seek(atEnd ? end : seconds)) return
    this.realign()
    this.refresh()
  }

  look(dx: number, dy: number) {
    if (this.exploring || !Number.isFinite(dx) || !Number.isFinite(dy)) return
    this.yaw = wrap(this.yaw + dx * 0.16)
    this.pitch = Math.min(80, Math.max(-75, this.pitch - dy * 0.16))
  }

  center() { this.yaw = this.pitch = 0 }

  explore(enabled: boolean) {
    this.exploring = enabled
    this.renderer.setExplore(enabled)
    this.realign()
  }

  private frame(now: number, snapshot: PlaybackSnapshot) {
    const dt = Math.min(0.1, Math.max(0, (now - this.previousFrame) / 1000))
    this.previousFrame = now
    const { position, plannedAltitude, courseDegrees } = snapshot
    let message = ''
    let applied = false
    if (position && plannedAltitude && !this.exploring) {
      const held = this.previousPose && snapshot.elapsedSeconds === this.previousTime
      const height = held ? this.previousPose!.ellipsoidMeters :
        resolveHeight(plannedAltitude, position, this.geoid, this.renderer.groundHeight)
      if (height === undefined) {
        message = plannedAltitude.reference === 'AMSL' ? 'EGM96 변환 대기 또는 자료 오류' :
          this.renderer.groundError?.(position) ? '지형 높이 조회 실패 · 재시도 중' : '해당 위치의 지형 높이 대기'
      } else {
        const target = courseDegrees ?? (this.snap ? 0 : this.heading)
        if (this.snap) this.heading = target
        else if (snapshot.state === 'playing') {
          const delta = wrap(target - this.heading + 180) - 180
          const limit = 100 * dt
          this.heading = wrap(this.heading + Math.max(-limit, Math.min(limit, delta)))
        }
        this.snap = false
        const pose = { ...position, ellipsoidMeters: height, heading: wrap(this.heading + this.yaw), pitch: -4 + this.pitch }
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
      const ground = applied && position ? this.renderer.groundHeight(position) : undefined
      if (ground !== undefined && camera.ellipsoidMeters < ground) message = '카메라가 로딩된 지표면 아래에 있습니다.'
      this.publish({ snapshot, camera, message, applied, ground })
    }
  }
}
