import { testHeights, testSites } from './rendering/testViews'
import type { TestHeight, TestSite } from './rendering/testViews'

interface Props {
  site: TestSite
  height: TestHeight
  siteDisabled: boolean
  heightDisabled: boolean
  onSite: (site: TestSite) => void
  onHeight: (height: TestHeight) => void
}

export function TestViewControls({ site, height, siteDisabled, heightDisabled, onSite, onHeight }: Props) {
  return (
    <>
      <section className="panel">
        <h2>테스트 지점</h2>
        <div className="site-options">
          {testSites.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={site === option}
              disabled={siteDisabled}
              onClick={() => onSite(option)}
            >
              <span className="site-indicator" aria-hidden="true" />
              <span>
                <strong>{option.name}</strong>
                <small>{option.latitude.toFixed(6)}, {option.longitude.toFixed(6)}</small>
              </span>
            </button>
          ))}
        </div>
      </section>
      <section className="panel">
        <h2>카메라 높이</h2>
        <div className="height-options">
          {testHeights.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={height === option}
              disabled={heightDisabled}
              onClick={() => onHeight(option)}
            >
              <strong>{option.name}</strong>
              <small>{option.meters} m AGL</small>
            </button>
          ))}
        </div>
        <p className="metadata">AGL은 지표면 기준 높이입니다.</p>
        <p className="metadata">고정 방향 · 방위 0° / 피치 0° / 롤 0°</p>
      </section>
    </>
  )
}
