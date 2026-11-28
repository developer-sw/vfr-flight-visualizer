import { useEffect, useEffectEvent, useState } from 'react'
import type { LayerId, LayerStatus, SceneTileEvidence } from '../rendering/mapStatus'
import { mapPreparation, observePreparation, type Preparation } from './mapPreparation'

export function useMapPreparation(key: string, layers: Record<LayerId, LayerStatus>,
  evidence: SceneTileEvidence | undefined, cameraApplied: boolean, monitorFaults: boolean) {
  const [result, setResult] = useState<{ key: string; value: Preparation } | null>(null)
  const sample = useEffectEvent(() => ({ layers, evidence, cameraApplied }))

  const hasFault = monitorFaults && Object.values(layers).some(status => status === 'tile-error' || status === 'error')
  const observation = key && key + (hasFault ? '/fault' : '/view')
  useEffect(() => {
    if (!observation) return
    return observePreparation(() => sample(), value => setResult({ key: observation, value }))
  }, [observation])
  if (!key) return null
  return result?.key === observation ? result.value : mapPreparation(layers, undefined, false, 0, 0)
}
