import type { Preparation } from './mapPreparation'

export function MapPreparationNotice({ preparation, arrival, retry, proceed }: {
  preparation: Preparation; arrival: boolean; retry?: () => void; proceed?: () => void
}) {
  const title = preparation.state === 'ready' ? '지도 로딩 안정화' :
    preparation.state === 'partial' ? '일부 타일 확인 제한' :
      preparation.state === 'failed' ? '지도 준비 확인 실패' : '지도 로딩 중'
  return <section className="pilot-map-loading" aria-label={arrival ? '도착 지도 준비' : '초기 지도 준비'}
    data-map-state={preparation.state} data-map-ms={preparation.milliseconds}>
    <p role="status">{arrival ? '도착 지도' : '초기 지도'} · {title}</p>
    <dl>
      <div><dt>영상</dt><dd>{preparation.readings.imagery}</dd></div>
      <div><dt>지형</dt><dd>{preparation.readings.terrain}</dd></div>
      <div><dt>건물</dt><dd>{preparation.readings.buildings}</dd></div>
    </dl>
    {(retry || proceed) && <div className="pilot-buttons">
      {retry && <button onClick={retry}>지도 다시 연결</button>}
      {proceed && <button onClick={proceed}>지도 확인 후 계속</button>}
    </div>}
  </section>
}
