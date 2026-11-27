import { memo, useEffect } from 'react'
import type { RefObject } from 'react'
import type { RouteGuide } from '../playback/timeline'
import type { PilotRenderer } from './camera'
import { checkpointMarkers } from './checkpoints'
import type { checkpointProgress } from './checkpoints'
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

type Progress = ReturnType<typeof checkpointProgress>

export function useCheckpointMarkers(guide: RouteGuide | null, progress: Progress | null, legId: string | undefined,
  renderer: RefObject<PilotRenderer | null>, mode: CheckpointMode) {
  const first = progress?.first ?? 0
  const last = progress?.last ?? -1
  const current = progress?.current ?? -1
  const next = progress?.next ?? null

  useEffect(() => { renderer.current?.setCheckpointRoute?.(guide) }, [renderer, guide])
  useEffect(() => {
    renderer.current?.updateCheckpointMarkers?.(guide ? checkpointMarkers(guide, { first, last, current, next }, legId, mode) : [])
  }, [renderer, guide, first, last, current, next, legId, mode])
}

export function CheckpointControls({ guide, progress, mode, onMode }: {
  guide: RouteGuide | null; progress: Progress | null; mode: CheckpointMode; onMode: (mode: CheckpointMode) => void
}) {
  if (!guide || !progress) return null
  const { first, last, current, next } = progress
  return <section className="checkpoint-controls" aria-label="체크포인트">
    <label>지도 지점 <select value={mode} onChange={event => onMode(event.target.value as CheckpointMode)}>
      {Object.entries(modes).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select></label>
    <details>
      <summary>지점 진행 목록</summary>
      <ProgressList guide={guide} first={first} last={last} current={current} next={next} />
    </details>
  </section>
}
