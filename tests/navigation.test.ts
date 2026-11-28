import { describe, expect, it } from 'vitest'
import { appliedPilotUrl, editorUrl, mapDiagnosticsUrl, pilotUrl, screenFromSearch } from '../src/navigation'

describe('query-based screen navigation', () => {
  it.each(['', '?mode=', '?mode=unrecognized', '?plan=custom', '?mode=%E0%A4%A'])(
    'opens the editor for a missing or unrecognized mode (%s)',
    (search) => expect(screenFromSearch(search)).toBe('editor'),
  )

  it('keeps the explicit editor and pilot URLs compatible', () => {
    expect(screenFromSearch(new URL(editorUrl, 'https://example.com/').search)).toBe('editor')
    expect(screenFromSearch(new URL(pilotUrl, 'https://example.com/').search)).toBe('pilot')
    const applied = new URL(appliedPilotUrl, 'https://example.com/')
    expect(screenFromSearch(applied.search)).toBe('pilot')
    expect(applied.searchParams.get('plan')).toBe('custom')
  })

  it('opens the preserved map diagnostic only when explicitly requested', () => {
    expect(screenFromSearch(new URL(mapDiagnosticsUrl, 'https://example.com/').search)).toBe('map')
    expect(screenFromSearch('?mode=MAP')).toBe('editor')
  })
})
