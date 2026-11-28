import type { LayerId, LayerStatus } from './mapStatus'

/** A tile failure describes its view at the time; bootstrap failures have a separate lifecycle. */
export function watchTileRecovery(publish: (id: LayerId, status: LayerStatus) => void) {
  const generations: Record<LayerId, number> = { imagery: 0, terrain: 0, buildings: 0 }
  const pending = new Set<LayerId>()
  const received = new Set<LayerId>()
  return {
    failed(id: LayerId) {
      generations[id]++
      received.delete(id)
      if (!pending.has(id)) publish(id, 'tile-error')
      pending.add(id)
    },
    observeRequest<T>(id: LayerId, request: Promise<T> | undefined) {
      if (!request || !pending.has(id)) return request
      const generation = generations[id]
      return request.then(value => {
        if (value != null && generations[id] === generation) received.add(id)
        return value
      })
    },
    buildingLoaded() {
      if (pending.has('buildings')) received.add('buildings')
    },
    confirmView(id: LayerId, settledInView: boolean) {
      if (settledInView && received.delete(id) && pending.delete(id)) publish(id, 'ready')
    },
  }
}
