import { cueDurations, groundHeights, type PresentationSettings } from './domain/presentationSettings'

export function PresentationControls({ presentation, onChange, disabled = false }: {
  presentation: PresentationSettings
  onChange: (change: Partial<PresentationSettings>) => void
  disabled?: boolean
}) {
  return <fieldset className="pilot-cues" disabled={disabled}>
    <legend>발표용 지상 연출</legend>
    <label><input type="checkbox" checked={presentation.departure}
      onChange={(e) => onChange({ departure: e.target.checked })} /> 이륙 연출</label>
    <label><input type="checkbox" checked={presentation.arrival}
      onChange={(e) => onChange({ arrival: e.target.checked })} /> 착륙 연출</label>
    <label>지상 카메라 <select value={presentation.groundAglMeters}
      onChange={(e) => onChange({ groundAglMeters: Number(e.target.value) })}>
      {groundHeights.map(m => <option key={m} value={m}>{m} m AGL</option>)}
    </select></label>
    <label>이륙 길이 <select value={presentation.departureSeconds}
      onChange={(e) => onChange({ departureSeconds: Number(e.target.value) })}>
      {cueDurations.map(s => <option key={s} value={s}>{s}초</option>)}
    </select></label>
    <label>착륙 길이 <select value={presentation.arrivalSeconds}
      onChange={(e) => onChange({ arrivalSeconds: Number(e.target.value) })}>
      {cueDurations.map(s => <option key={s} value={s}>{s}초</option>)}
    </select></label>
  </fieldset>
}
