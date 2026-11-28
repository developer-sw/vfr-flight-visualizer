import type { PlaybackSnapshot } from '../playback/FlightPlaybackEngine'
import type { RouteGuide, RouteVisit } from '../playback/timeline'

import type { CheckpointMode } from '../domain/presentationSettings'
export type { CheckpointMode } from '../domain/presentationSettings'
export type CheckpointStatus = 'upcoming' | 'passed' | 'current' | 'next'

export interface CheckpointMarker {
  readonly waypoint: RouteVisit['waypoint']
  readonly ordinal: number
  readonly status: CheckpointStatus
  readonly activeLeg: boolean
}

export function checkpointProgress(guide: RouteGuide, snapshot: PlaybackSnapshot) {
  const range = (snapshot.selectedLegId && guide.legs.get(snapshot.selectedLegId)) ||
    { first: 0, last: guide.visits.length - 1 }
  const { first, last } = range
  // Include simultaneous visits at a boundary, within the selected leg's limits.
  let low = first
  let high = last + 1
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (guide.visits[middle].seconds <= snapshot.elapsedSeconds) low = middle + 1
    else high = middle
  }
  const current = low - 1
  const next = current < last ? current + 1 : null
  let previous = current
  while (previous >= first && guide.visits[previous].seconds >= snapshot.elapsedSeconds) previous--
  return {
    first, last, current, next, previous: previous >= first ? previous : null,
    passedCount: current - first + 1,
  }
}

const priorities = { upcoming: 0, passed: 1, current: 2, next: 3 } satisfies Record<CheckpointStatus, number>

export function checkpointMarkers(guide: RouteGuide, progress: Pick<ReturnType<typeof checkpointProgress>, 'first' | 'last' | 'current' | 'next'>,
  activeLegId: string | undefined, mode: CheckpointMode): CheckpointMarker[] {
  if (mode === 'hidden') return []
  const active = activeLegId ? guide.legs.get(activeLegId) : undefined
  const markers = new Map<string, CheckpointMarker>()
  for (let i = progress.first; i <= progress.last; i++) {
    const { waypoint } = guide.visits[i]
    const status = i === progress.next ? 'next' : i === progress.current ? 'current' :
      i < progress.current ? 'passed' : 'upcoming'
    if (mode === 'major' && waypoint.type === 'via') continue
    if (mode === 'focus' && status !== 'next' && status !== 'current') continue
    const candidate: CheckpointMarker = { waypoint, ordinal: i + 1, status, activeLeg: !!active && i >= active.first && i <= active.last }
    const prior = markers.get(waypoint.id)
    if (!prior || priorities[status] > priorities[prior.status] ||
        (status === 'passed' && prior.status === status)) markers.set(waypoint.id, candidate)
  }
  // Collocated IDs stay separate in the list; only the highest-priority label occupies the map position.
  const locations = new Map<string, CheckpointMarker>()
  for (const marker of markers.values()) {
    const { latitude, longitude } = marker.waypoint
    const location = latitude + ',' + (longitude === 180 ? -180 : longitude)
    const prior = locations.get(location)
    if (!prior || priorities[marker.status] > priorities[prior.status]) locations.set(location, marker)
  }
  return [...locations.values()]
}
