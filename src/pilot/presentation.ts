import { maxFrameGapMs, type PlaybackEndpoint } from '../playback/FlightPlaybackEngine'
export { defaultPresentation, type PresentationSettings } from '../domain/presentationSettings'

export type PresentationPhase = 'ground-start' | 'departure-animation' | 'route-playback' | 'arrival-animation' | 'ground-end'
export type EndpointKind = 'departure' | 'arrival'

export interface GroundCue {
  ground: number
  groundCamera: number
  routeCamera: number
}

export const wrapHeading = (degrees: number) => ((degrees % 360) + 360) % 360
export const shortestHeadingDelta = (from: number, to: number) => wrapHeading(to - from + 180) - 180
const smooth = (t: number) => t * t * (3 - 2 * t)

export function interpolateHeading(from: number, to: number, progress: number) {
  return wrapHeading(from + shortestHeadingDelta(from, to) * smooth(progress))
}

// One metre accommodates metre-rounded presentation inputs at the sampled surface.
// This visual tolerance is independent of eye height and is not terrain accuracy.
export const surfaceToleranceMeters = 1

export function groundCue(endpoint: PlaybackEndpoint, ground: number, groundAgl: number, routeCamera: number | undefined) {
  if (routeCamera === undefined) return 'vertical-reference'
  const groundCamera = ground + groundAgl
  const clearance = routeCamera - ground
  if (clearance < 0) return 'below-terrain'
  // The other end is later at departure and earlier at arrival, in the same leg datum.
  if (clearance <= surfaceToleranceMeters &&
      endpoint.otherAltitudeMeters > endpoint.altitude.value) return 'already-in-plan'
  if (routeCamera <= groundCamera + 0.05) return 'insufficient-height'
  return { ground, groundCamera, routeCamera }
}

export class EndpointAnimation {
  private elapsed = 0
  private lastFrame: number | undefined
  paused = false

  constructor(readonly kind: EndpointKind, readonly cue: GroundCue, readonly duration: number,
    private readonly turn?: { from: number; to: number }) {}

  step(now: number) {
    if (this.paused) return
    const delta = now - (this.lastFrame ?? now)
    this.lastFrame = now
    if (delta > 0 && delta <= maxFrameGapMs) this.elapsed = Math.min(this.duration, this.elapsed + delta / 1000)
  }

  setPaused(paused: boolean) {
    this.paused = paused
    this.lastFrame = undefined
  }

  get progress() { return this.elapsed / this.duration }

  get height() {
    const eased = smooth(this.progress)
    const airborne = this.kind === 'departure' ? eased : 1 - eased
    if (airborne === 0) return this.cue.groundCamera
    if (airborne === 1) return this.cue.routeCamera
    return this.cue.groundCamera + (this.cue.routeCamera - this.cue.groundCamera) * airborne
  }

  get heading() {
    return this.turn ? interpolateHeading(this.turn.from, this.turn.to, Math.min(this.progress * 2, 1)) : undefined
  }
}
