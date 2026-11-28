import { useEffect, useRef, useState } from 'react'
import { TestViewControls } from './TestViewControls'
import { createCesiumScene } from './rendering/CesiumViewer'
import type { LayerId, LayerStatus, SceneMetrics, ViewStatus } from './rendering/CesiumViewer'
import { testHeights, testSites } from './rendering/testViews'
import type { TestHeight, TestSite } from './rendering/testViews'
import { editorUrl, pilotUrl } from './navigation'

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

export default function MapDiagnostics() {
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
          <div>
            <p className="editor-product">VFR Flight Visualizer</p>
            <h1>지도 연결 진단</h1>
            <p className="metadata">교육 발표용 가상 시각화 · 실제 항법에 사용할 수 없습니다.</p>
          </div>
        </div>
        <nav className="renderer-nav" aria-label="화면 이동">
          <a href={editorUrl}>비행계획 편집</a>
          <a href={pilotUrl}>가상 샘플 재생</a>
        </nav>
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

        <aside className="sidebar" aria-label="지도 연결 진단 설정">
          <TestViewControls
            site={site}
            height={height}
            siteDisabled={viewerStatus !== 'ready'}
            heightDisabled={viewerStatus !== 'ready' || !token}
            onSite={selectSite}
            onHeight={selectHeight}
          />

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
