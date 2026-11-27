import { useEffect, useEffectEvent, useState } from 'react'
import type { LayerId, LayerStatus, SceneTileEvidence } from '../rendering/mapStatus'
import { mapPreparation, observePreparation, type Preparation } from './mapPreparation'

export function useMapPreparation(key: string, layers: Record<LayerId, LayerStatus>,
  evidence: SceneTileEvidence | undefined, cameraApplied: boolean) {
  const [result, setResult] = useState<{ key: string; value: Preparation } | null>(null)
  const sample = useEffectEvent(() => ({ layers, evidence, cameraApplied }))

  useEffect(() => {
    if (!key) return
    return observePreparation(() => sample(), value => setResult({ key, value }))
  }, [key])
  if (!key) return null
  return result?.key === key ? result.value : mapPreparation(layers, undefined, false, 0, 0)
}
