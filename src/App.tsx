import { useEffect, useRef, useState } from 'react'
import { createCesiumScene } from './rendering/CesiumViewer'
import type { LayerId, LayerStatus, SceneMetrics, ViewStatus } from './rendering/CesiumViewer'
import { testHeights, testSites } from './rendering/testViews'
import type { TestHeight, TestSite } from './rendering/testViews'

const token = import.meta.env.VITE_CESIUM_ION_TOKEN?.trim() ?? ''
const initialLayerStatus = token ? 'loading' : 'missing-token'

const layerLabels: Record<LayerId, string> = {
  imagery: 'Cesium ion 위성영상',
  terrain: 'World Terrain',
  buildings: 'OSM Buildings',
}
const layerStatusLabels: Record<LayerStatus, string> = {
  loading: '연결 중',
  ready: '연결됨',
  'missing-token': '토큰 필요',
  error: '연결 실패',
  'tile-error': '타일 오류 감지',
}
const viewStatusLabels: Record<ViewStatus, string> = {
  overview: '진단용 상공 보기',
  sampling: '지표면 높이 조회 중',
  moving: '카메라 이동 중',
  ready: 'AGL 시점 적용',
  error: 'AGL 시점을 적용할 수 없음',
}

export default function App() {
  const canvasRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<ReturnType<typeof createCesiumScene>>(null)
  const [site, setSite] = useState<TestSite>(testSites[0])
  const [height, setHeight] = useState<TestHeight>(testHeights[1])
  const [viewStatus, setViewStatus] = useState<ViewStatus>('overview')
  const [viewerStatus, setViewerStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [layers, setLayers] = useState<Record<LayerId, LayerStatus>>({
    imagery: initialLayerStatus,
    terrain: initialLayerStatus,
    buildings: initialLayerStatus,
  })
  const [metrics, setMetrics] = useState<SceneMetrics>({
    fps: null,
    globeTiles: null,
    buildingTiles: null,
  })

  useEffect(() => {
    const container = canvasRef.current
    if (!container) return

    let active = true
    queueMicrotask(() => {
      if (!active) return
      try {
        sceneRef.current = createCesiumScene(container, token, testSites[0], testHeights[1], {
          layer: (layer, status) => setLayers((previous) => (
            previous[layer] === status ? previous : { ...previous, [layer]: status }
          )),
          view: setViewStatus,
          metrics: setMetrics,
        })
        setViewerStatus('ready')
      } catch {
        setViewerStatus('error')
      }
    })

    return () => {
      active = false
      sceneRef.current?.destroy()
      sceneRef.current = null
    }
  }, [])

  function selectSite(nextSite: TestSite) {
    if (nextSite === site) return
    setSite(nextSite)
    sceneRef.current?.setTestView(nextSite, height)
  }

  function selectHeight(nextHeight: TestHeight) {
    if (nextHeight === height) return
    setHeight(nextHeight)
    sceneRef.current?.setTestView(site, nextHeight)
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><i /></span>
          <h1>VFR Flight Visualizer</h1>
        </div>
        <span className="header-label">3D 렌더링 테스트</span>
      </header>

      <main className="workspace">
        <section className="viewport" aria-label="Cesium 3D 지도">
          <div className="cesium-host" ref={canvasRef} />
          <div className="viewport-heading">
            <h2>{site.name}</h2>
            <p>{site.latitude.toFixed(6)}° N / {site.longitude.toFixed(6)}° E</p>
          </div>
          {viewerStatus === 'error' && (
            <p className="viewport-message" role="alert">
              3D 장면을 열 수 없습니다. Chrome에서 WebGL 2와 그래픽 가속을 확인하세요.
            </p>
          )}
          {viewerStatus === 'loading' && (
            <p className="viewport-message" role="status">3D 장면을 여는 중</p>
          )}
          {viewerStatus === 'ready' && (
            <p className="view-label" role="status">
              {viewStatusLabels[viewStatus]}
              {viewStatus === 'ready' && ` · ${height.meters} m AGL`}
            </p>
          )}
        </section>

        <aside className="sidebar" aria-label="렌더링 테스트 설정">
          <section className="panel">
            <h2>테스트 지점</h2>
            <div className="site-options">
              {testSites.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={site === option}
                  disabled={viewerStatus !== 'ready'}
                  onClick={() => selectSite(option)}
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
                  disabled={viewerStatus !== 'ready' || !token}
                  onClick={() => selectHeight(option)}
                >
                  <strong>{option.name}</strong>
                  <small>{option.meters} m AGL</small>
                </button>
              ))}
            </div>
            <p className="metadata">AGL은 지표면 기준 높이입니다.</p>
            <p className="metadata">고정 방향 · 방위 0° / 피치 0° / 롤 0°</p>
          </section>

          <section className="panel">
            <h2>지도 데이터</h2>
            <dl className="layer-list">
              {(Object.keys(layerLabels) as LayerId[]).map((layer) => (
                <div key={layer}>
                  <dt>{layerLabels[layer]}</dt>
                  <dd data-status={layers[layer]}>
                    {viewerStatus === 'error' ? '장면 오류' : layerStatusLabels[layers[layer]]}
                  </dd>
                </div>
              ))}
            </dl>
            {!token && (
              <p className="configuration-note">
                실제 지도 데이터와 AGL 시점을 사용하려면 <code>.env.local</code>에서 Cesium ion 토큰을 설정하세요.
              </p>
            )}
            {viewStatus === 'error' && (
              <p className="configuration-note">
                지형 샘플 또는 장면 상태를 확인한 후 테스트 지점을 전환해 다시 시도하세요.
              </p>
            )}
          </section>

          <section className="panel performance-panel">
            <h2>렌더링 성능</h2>
            <dl className="performance-list">
              <div><dt>FPS</dt><dd>{metrics.fps ?? '—'}</dd></div>
              <div><dt>지형·영상 대기</dt><dd>{token ? metrics.globeTiles ?? '—' : '—'}</dd></div>
              <div><dt>건물 대기</dt><dd>{metrics.buildingTiles ?? '—'}</dd></div>
            </dl>
          </section>
        </aside>
      </main>
    </div>
  )
}
