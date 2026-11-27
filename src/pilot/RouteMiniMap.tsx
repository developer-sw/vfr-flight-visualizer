import { memo, useMemo } from 'react'
import type { Position } from '../playback/route'
import type { RouteGuide } from '../playback/timeline'
import { buildMiniMap } from './miniMap'

type Layout = ReturnType<typeof buildMiniMap>

const RouteMarkers = memo(function RouteMarkers({ layout }: { layout: Layout }) {
  return <>{layout.markers.map(({ x, y, waypoint }, i) => {
    const endpoint = waypoint.type === 'departure' || waypoint.type === 'destination'
    return <g key={i} data-type={waypoint.type}>
      <title>{waypoint.name}</title>
      {endpoint ? <rect x={x - 4} y={y - 4} width="8" height="8" rx="1"
        transform={waypoint.type === 'destination' ? `rotate(45 ${x} ${y})` : undefined} /> :
        <circle cx={x} cy={y} r={waypoint.type === 'via' ? 2.5 : 4} />}
    </g>
  })}</>
})

export function RouteMiniMap({ guide, position, cameraPosition, heading, elapsed, current, next }: {
  guide: RouteGuide; position: Position | null; cameraPosition: Position | undefined
  heading: number | undefined; elapsed: number; current: number; next: number | null
}) {
  const layout = useMemo(() => buildMiniMap(guide), [guide])
  const marker = position && layout.locate(elapsed, position)
  const camera = cameraPosition ? layout.locate(elapsed, cameraPosition) : marker
  const focus = (index: number | null, state: string) => {
    const point = index === null ? undefined : layout.markers[index]
    return point ? <circle className="mini-focus" data-state={state} data-visit={index ?? undefined}
      cx={point.x} cy={point.y} r={state === 'current' ? 7 : 9}><title>{point.waypoint.name}</title></circle> : null
  }
  return <figure className="pilot-minimap" aria-label="전체 경로 미니맵">
    <figcaption><strong>전체 경로</strong><small>발표용 경로 개요</small></figcaption>
    <svg viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="북쪽이 위인 계획 경로와 현재 카메라 방향">
      <text x="299" y="20" className="mini-north">N</text>
      <path className="mini-remaining" d={layout.path} />
      {!!marker?.covered && <path className="mini-covered" d={layout.path} pathLength={1}
        strokeDasharray={`${marker.covered} 1`} />}
      <RouteMarkers layout={layout} />
      {focus(current, 'current')}{focus(next, 'next')}
      {camera && <g className="mini-position" data-heading={heading?.toFixed(1)} data-elapsed={elapsed}
        transform={`translate(${camera.x} ${camera.y}) rotate(${heading ?? 0})`}>
        <circle r="4" />
        {heading !== undefined && <path d="M 0 -15 L -5 -6 L 0 -8 L 5 -6 Z" />}
      </g>}
    </svg>
    <div className="mini-key"><span>■ 출발</span><span>◆ 도착</span><span>● 지점</span><span>· 경유</span><span>━ 재생 경로</span></div>
  </figure>
}
