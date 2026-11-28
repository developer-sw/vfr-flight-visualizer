export const editorUrl = './?mode=editor'
export const pilotUrl = './?mode=pilot'
export const appliedPilotUrl = './?mode=pilot&plan=custom'
export const mapDiagnosticsUrl = './?mode=map'

export function screenFromSearch(search: string) {
  const mode = new URLSearchParams(search).get('mode')
  return mode === 'pilot' || mode === 'map' ? mode : 'editor'
}
