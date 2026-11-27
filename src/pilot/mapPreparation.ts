import type { LayerId, LayerStatus, SceneTileEvidence } from '../rendering/mapStatus'

export const mapWaitMs = 15_000
type Layers = Record<LayerId, LayerStatus>
export type MapPreparationState = 'loading' | 'ready' | 'partial' | 'failed'
export type LayerReading = '연결 대기' | '타일 대기' | '영상 응답 확인' | '카메라 위치 지형 확인' |
  '표시 관측' | '화면 내 표시 미관측' | '연결 실패' | '타일 오류' | '토큰 필요'

export interface Preparation {
  state: MapPreparationState
  readings: Record<LayerId, LayerReading>
  canContinue: boolean
  milliseconds: number
}

export function mapPreparation(layers: Layers, evidence: SceneTileEvidence | undefined,
  cameraApplied: boolean, settledSamples: number, milliseconds: number): Preparation {
  const describe = (id: LayerId, ready: LayerReading): LayerReading => {
    const status = layers[id]
    if (status === 'missing-token') return '토큰 필요'
    if (status === 'loading') return '연결 대기'
    if (status === 'error') return '연결 실패'
    if (status === 'tile-error') return '타일 오류'
    return ready
  }
  const readings = {
    imagery: describe('imagery', evidence?.aerialObserved ? '영상 응답 확인' : '타일 대기'),
    terrain: describe('terrain', cameraApplied && evidence?.terrainAtCamera ? '카메라 위치 지형 확인' : '타일 대기'),
    buildings: describe('buildings', cameraApplied && evidence?.buildingsVisible ? '표시 관측' :
      cameraApplied && evidence?.buildingsSettled ? '화면 내 표시 미관측' : '타일 대기'),
  } satisfies Record<LayerId, LayerReading>
  const core = [layers.imagery, layers.terrain]
  const failed = core.some(status => status === 'error' || status === 'missing-token')
  const canContinue = !failed && core.every(status => status !== 'loading') &&
    cameraApplied && !!evidence?.terrainAtCamera && evidence.aerialObserved
  const complete = canContinue && settledSamples >= 2 && layers.imagery === 'ready' && layers.terrain === 'ready' &&
    layers.buildings === 'ready' && !!evidence?.buildingsSettled
  const state = failed ? 'failed' : complete ? 'ready' : milliseconds >= mapWaitMs ? canContinue ? 'partial' : 'failed' : 'loading'
  return { state, readings, canContinue, milliseconds }
}
