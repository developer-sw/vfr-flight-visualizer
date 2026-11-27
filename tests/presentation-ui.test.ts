import { describe, expect, it } from 'vitest'
import type { RouteGuide } from '../src/playback/timeline'
import { presentationAltitude, presentationShortcut, timelineLayout } from '../src/pilot/presentationUi'

const key = (value: string) => ({
  key: value, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
  repeat: false, defaultPrevented: false, isComposing: false,
})

describe('presentation shortcuts', () => {
  it('maps keyboard controls without interfering with form input or native button activation', () => {
    expect(presentationShortcut(key(' '), false, false)).toBe('toggle-play')
    expect(presentationShortcut(key('ArrowLeft'), false, false)).toBe('previous')
    expect(presentationShortcut(key('F'), false, true)).toBe('fullscreen')
    expect(presentationShortcut(key('H'), false, false)).toBe('visibility')
    expect(presentationShortcut(key('R'), false, false)).toBe('reset')
    expect(presentationShortcut(key('R'), true, false)).toBeUndefined()
    expect(presentationShortcut(key('ArrowRight'), true, false)).toBeUndefined()
    expect(presentationShortcut(key(' '), false, true)).toBeUndefined()
  })

  it('leaves browser modifiers, repeat, and composition to the existing input behavior', () => {
    for (const flag of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'repeat', 'isComposing', 'defaultPrevented']) {
      expect(presentationShortcut({ ...key('f'), [flag]: true }, false, false)).toBeUndefined()
    }
    expect(presentationShortcut(key('Escape'), false, false)).toBeUndefined()
  })
})

it('places uneven visits at their planned times and combines simultaneous visits into one mark', () => {
  const endpoint = (id: string, seconds: number) => ({ seconds, waypoint: { id, name: id, latitude: 0, longitude: 0, type: 'via' as const } })
  const guide: RouteGuide = { legs: new Map(), showLabels: true,
    visits: [endpoint('A', 0), endpoint('B', 10), endpoint('C', 10), endpoint('D', 75), endpoint('E', 100)] }
  expect(timelineLayout(guide, 100)).toEqual([
    { seconds: 0, percent: 0, title: '1. A', lastIndex: 0 },
    { seconds: 10, percent: 10, title: '2. B · 3. C', lastIndex: 2 },
    { seconds: 75, percent: 75, title: '4. D', lastIndex: 3 },
    { seconds: 100, percent: 100, title: '5. E', lastIndex: 4 },
  ])
  expect(timelineLayout(guide, 0)).toEqual([])
  expect(timelineLayout({ ...guide, visits: [endpoint('끝', 1e307)] }, 1e307)[0]?.percent).toBe(100)
})

it('shows AMSL in feet and retains the distinct AGL and ellipsoid references', () => {
  expect(presentationAltitude({ value: 274.32, unit: 'm', reference: 'AMSL' })).toBe('900 ft AMSL')
  expect(presentationAltitude({ value: 274.32, unit: 'm', reference: 'AGL' })).toBe('274.3 m AGL')
  expect(presentationAltitude({ value: 274.32, unit: 'm', reference: 'ELLIPSOID' })).toBe('274.3 m ELLIPSOID')
})
