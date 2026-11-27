export type LayerId = 'imagery' | 'terrain' | 'buildings'
export type LayerStatus = 'loading' | 'ready' | 'missing-token' | 'error' | 'tile-error'

export interface SceneTileEvidence {
  observedAt: number
  aerialObserved: boolean
  terrainAtCamera: boolean
  globeSettled: boolean
  buildingsSettled: boolean
  buildingsVisible: boolean
}

export interface SceneMetrics {
  fps: number | null
  globeTiles: number | null
  buildingTiles: number | null
  worstFrameMs?: number
  over100ms?: number
  tileEvidence?: SceneTileEvidence
}

export interface MapEvents {
  layer: (id: LayerId, status: LayerStatus) => void
  metrics: (metrics: SceneMetrics) => void
  renderError: () => void
  buildingVisible?: () => void
  observeTiles?: boolean
}
