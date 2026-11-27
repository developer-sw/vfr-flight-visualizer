import { maxFrameGapMs, type PlaybackEndpoint } from '../playback/FlightPlaybackEngine'
import { resolveHeight, type HeightLookup } from './height'

export type PresentationPhase = 'ground-start' | 'departure-animation' | 'route-playback' | 'arrival-animation' | 'ground-end'
export type EndpointKind = 'departure' | 'arrival'

export interface PresentationSettings {
  departure: boolean
  arrival: boolean
  groundAglMeters: number
  departureSeconds: number
  arrivalSeconds: number
}

export const defaultPresentation: PresentationSettings = {
  departure: false, arrival: false, groundAglMeters: 2.5, departureSeconds: 5, arrivalSeconds: 5,
}

export interface GroundCue {
  ground: number
  groundCamera: number
  routeCamera: number
}

export function groundCue(endpoint: PlaybackEndpoint, ground: number, groundAgl: number, geoid?: HeightLookup) {
  const routeCamera = resolveHeight(endpoint.altitude, endpoint.position, geoid, () => ground)
  if (routeCamera === undefined) return 'vertical-reference'
  const groundCamera = ground + groundAgl
  // A rising first leg or descending last leg already supplies the transition if it is vertical
  // or its endpoint is already at ground-camera height. A slope at cruise height is distinct.
  if (endpoint.otherAltitudeMeters > endpoint.altitude.value &&
      (endpoint.stationary || routeCamera <= groundCamera + 1)) return 'already-in-plan'
  if (routeCamera <= groundCamera + 0.05) return 'insufficient-height'
  return { ground, groundCamera, routeCamera }
}

export class EndpointAnimation {
  private elapsed = 0
  private lastFrame: number | undefined
  paused = false

  constructor(readonly kind: EndpointKind, readonly cue: GroundCue, readonly duration: number) {}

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
    const t = this.progress
    const eased = t * t * (3 - 2 * t)
    const airborne = this.kind === 'departure' ? eased : 1 - eased
    if (airborne === 0) return this.cue.groundCamera
    if (airborne === 1) return this.cue.routeCamera
    return this.cue.groundCamera + (this.cue.routeCamera - this.cue.groundCamera) * airborne
  }
}
