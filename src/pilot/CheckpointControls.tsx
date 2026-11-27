import { memo, useEffect } from 'react'
import type { RefObject } from 'react'
import type { PlaybackSnapshot } from '../playback/FlightPlaybackEngine'
import type { RouteGuide } from '../playback/timeline'
import type { PilotRenderer } from './camera'
import { checkpointMarkers, checkpointProgress } from './checkpoints'
import type { CheckpointMode } from './checkpoints'

const modes: Record<CheckpointMode, string> = {
  all: '전체 지점', major: '주요 지점만', focus: '현재·다음만', hidden: '모두 숨김',
}
const roles = { departure: '출발지', checkpoint: '체크포인트', via: '경유점', destination: '목적지' }

const ProgressList = memo(function ProgressList({ guide, first, last, current, next }: {
  guide: RouteGuide; first: number; last: number; current: number; next: number | null
}) {
  return <ol className="checkpoint-list" start={first + 1}>
    {guide.visits.slice(first, last + 1).map(({ waypoint }, offset) => {
      const index = first + offset
      const state = index === current ? 'current' : index === next ? 'next' : index < current ? 'passed' : 'upcoming'
      const label = { current: '현재', next: '다음', passed: '통과', upcoming: '미통과' }[state]
      return <li key={index} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
        {waypoint.name} <small>{roles[waypoint.type]} · {label}</small>
      </li>
    })}
  </ol>
})

export function CheckpointControls({ guide, snapshot, renderer, mode, onMode, onSeek, canSeek }: {
  guide: RouteGuide | null; snapshot: PlaybackSnapshot | undefined; renderer: RefObject<PilotRenderer | null>
  mode: CheckpointMode; onMode: (mode: CheckpointMode) => void; onSeek: (seconds: number) => void; canSeek: boolean
}) {
  const progress = guide && snapshot ? checkpointProgress(guide, snapshot) : null
  const first = progress?.first ?? 0
  const last = progress?.last ?? -1
  const current = progress?.current ?? -1
  const next = progress?.next ?? null
  const previous = progress?.previous ?? null
  const legId = snapshot?.leg?.id

  useEffect(() => { renderer.current?.setCheckpointRoute?.(guide) }, [renderer, guide])
  useEffect(() => {
    renderer.current?.updateCheckpointMarkers?.(guide ? checkpointMarkers(guide, { first, last, current, next }, legId, mode) : [])
  }, [renderer, guide, first, last, current, next, legId, mode])

  if (!guide || !progress) return null
  const leg = legId ? guide.legs.get(legId) : undefined
  const segment = leg ? guide.visits[leg.first].waypoint.name + ' → ' + guide.visits[leg.last].waypoint.name : '—'
  return <section className="checkpoint-controls" aria-label="체크포인트">
    <label>지도 지점 <select value={mode} onChange={event => onMode(event.target.value as CheckpointMode)}>
      {Object.entries(modes).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select></label>
    <dl className="camera-reading">
      <div><dt>구간 명칭</dt><dd>{segment}</dd></div>
      <div><dt>현재 지점</dt><dd>{current >= first ? guide.visits[current].waypoint.name : '—'}</dd></div>
      <div><dt>다음 체크포인트</dt><dd>{next === null ? '—' : guide.visits[next].waypoint.name}</dd></div>
      <div><dt>도달·통과 / 전체</dt><dd>{progress.passedCount} / {last - first + 1}</dd></div>
    </dl>
    <div className="pilot-buttons">
      <button disabled={!canSeek || previous === null} onClick={() => { if (previous !== null) onSeek(guide.visits[previous].seconds) }}>이전 지점</button>
      <button disabled={!canSeek || next === null} onClick={() => { if (next !== null) onSeek(guide.visits[next].seconds) }}>다음 지점</button>
    </div>
    <details>
      <summary>지점 진행 목록</summary>
      <ProgressList guide={guide} first={first} last={last} current={current} next={next} />
    </details>
  </section>
}
