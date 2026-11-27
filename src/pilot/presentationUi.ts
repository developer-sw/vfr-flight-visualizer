import type { PlaybackSnapshot } from '../playback/FlightPlaybackEngine'
import type { RouteGuide } from '../playback/timeline'

type Command = 'toggle-play' | 'reset' | 'fullscreen' | 'visibility' | 'previous' | 'next'
const commands: Readonly<Record<string, Command>> = {
  ' ': 'toggle-play', r: 'reset', f: 'fullscreen', h: 'visibility', arrowleft: 'previous', arrowright: 'next',
}

export function presentationShortcut(event: Pick<KeyboardEvent,
  'key' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'isComposing'>,
  editing: boolean, activatable: boolean): Command | undefined {
  if (editing || event.defaultPrevented || event.isComposing || event.repeat ||
      event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || (activatable && event.key === ' ')) return
  return commands[event.key.toLowerCase()]
}

export function timelineLayout(guide: RouteGuide | null, total: number) {
  if (!guide || !Number.isFinite(total) || total <= 0) return []
  // A single mark can represent multiple visits at the same planned instant.
  const ticks = new Map<number, { seconds: number; percent: number; title: string; lastIndex: number }>()
  guide.visits.forEach(({ waypoint, seconds }, index) => {
    const title = (index + 1) + '. ' + waypoint.name
    const existing = ticks.get(seconds)
    if (existing) {
      existing.title += ' · ' + title
      existing.lastIndex = index
    } else ticks.set(seconds, { seconds, percent: seconds / total * 100, title, lastIndex: index })
  })
  return [...ticks.values()]
}

export function presentationAltitude(altitude: PlaybackSnapshot['plannedAltitude'] | undefined) {
  if (!altitude) return '—'
  const amsl = altitude.reference === 'AMSL'
  return (amsl ? altitude.value / 0.3048 : altitude.value).toFixed(amsl ? 0 : 1) +
    (amsl ? ' ft ' : ' m ') + altitude.reference
}
