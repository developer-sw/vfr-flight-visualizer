import type { LayerId, LayerStatus, SceneTileEvidence } from '../rendering/mapStatus'

export const mapWaitMs = 15_000
type Layers = Record<LayerId, LayerStatus>
export type MapPreparationState = 'loading' | 'ready' | 'partial' | 'failed'
export type LayerReading = '연결 대기' | '타일 대기' | '영상 응답 확인' | '현재 시야 영상 확인' | '카메라 위치 지형 확인' |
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
    imagery: describe('imagery', evidence?.aerialInView ? '현재 시야 영상 확인' :
      evidence?.aerialObserved ? '영상 응답 확인' : '타일 대기'),
    terrain: describe('terrain', cameraApplied && evidence?.terrainAtCamera ? '카메라 위치 지형 확인' : '타일 대기'),
    buildings: describe('buildings', cameraApplied && evidence?.buildingsVisible ? '표시 관측' :
      cameraApplied && evidence?.buildingsSettled ? '화면 내 표시 미관측' : '타일 대기'),
  } satisfies Record<LayerId, LayerReading>
  const core = [layers.imagery, layers.terrain]
  const failed = core.some(status => status === 'error' || status === 'missing-token')
  const canContinue = !failed && core.every(status => status !== 'loading') &&
    cameraApplied && !!evidence?.terrainAtCamera && evidence.aerialObserved
  const complete = canContinue && settledSamples >= 2 && layers.imagery === 'ready' && layers.terrain === 'ready' &&
    layers.buildings === 'ready' && evidence.aerialInView && evidence.globeSettled && evidence.buildingsSettled
  const state = failed ? 'failed' : complete ? 'ready' : milliseconds >= mapWaitMs ? canContinue ? 'partial' : 'failed' : 'loading'
  return { state, readings, canContinue, milliseconds }
}

interface SceneObservation {
  layers: Layers
  evidence?: SceneTileEvidence
  cameraApplied: boolean
}

export function observePreparation(sample: () => SceneObservation, publish: (value: Preparation) => void) {
  const start = performance.now()
  let lastEvidence = start
  let settled = 0
  let previous: Preparation | undefined
  const timer = setInterval(() => {
    const { layers, evidence, cameraApplied } = sample()
    const fresh = evidence && evidence.observedAt > start && cameraApplied ? evidence : undefined
    if (!fresh) settled = 0
    else if (fresh.observedAt > lastEvidence) {
      lastEvidence = fresh.observedAt
      settled = fresh.globeSettled && fresh.buildingsSettled && fresh.terrainAtCamera && fresh.aerialInView ? settled + 1 : 0
    }
    const next = mapPreparation(layers, fresh, cameraApplied, settled, Math.round(performance.now() - start))
    if (next.state === 'loading' && next.milliseconds < 1000) return
    if (previous?.state !== next.state || previous.canContinue !== next.canContinue ||
        previous.readings.imagery !== next.readings.imagery || previous.readings.terrain !== next.readings.terrain ||
        previous.readings.buildings !== next.readings.buildings) {
      publish(next)
      previous = next
    }
    const connectionFailed = [layers.imagery, layers.terrain].some(
      status => status === 'error' || status === 'missing-token')
    if (next.state === 'ready' || connectionFailed) clearInterval(timer)
  }, 250)
  return () => clearInterval(timer)
}
