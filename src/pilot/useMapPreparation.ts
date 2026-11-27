import { useEffect, useEffectEvent, useState } from 'react'
import type { LayerId, LayerStatus, SceneTileEvidence } from '../rendering/mapStatus'
import { mapPreparation, type Preparation } from './mapPreparation'

export function useMapPreparation(key: string, layers: Record<LayerId, LayerStatus>,
  evidence: SceneTileEvidence | undefined, cameraApplied: boolean) {
  const [result, setResult] = useState<{ key: string; value: Preparation } | null>(null)
  const sample = useEffectEvent(() => ({ layers, evidence, cameraApplied }))

  useEffect(() => {
    if (!key) return
    const start = performance.now()
    let lastEvidence = start
    let settled = 0
    const timer = window.setInterval(() => {
      const current = sample()
      const fresh = current.evidence && current.evidence.observedAt > start && current.cameraApplied
        ? current.evidence : undefined
      if (!fresh) settled = 0
      else if (fresh.observedAt > lastEvidence) {
        lastEvidence = fresh.observedAt
        settled = fresh.globeSettled && fresh.terrainAtCamera && fresh.aerialObserved ? settled + 1 : 0
      }
      const next = mapPreparation(current.layers, fresh, current.cameraApplied, settled,
        Math.round(performance.now() - start))
      if (next.state === 'loading') {
        if (performance.now() - start > 1000) setResult(previous => {
          const prior = previous?.key === key ? previous.value : undefined
          if (prior?.state === 'loading' && Object.keys(next.readings).every(
            layer => next.readings[layer as LayerId] === prior.readings[layer as LayerId])) return previous
          return { key, value: next }
        })
        return
      }
      setResult({ key, value: next })
      window.clearInterval(timer)
    }, 250)
    return () => window.clearInterval(timer)
  }, [key])
  if (!key) return null
  return result?.key === key ? result.value : mapPreparation(layers, undefined, false, 0, 0)
}
