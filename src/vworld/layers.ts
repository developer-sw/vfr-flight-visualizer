type ToggleLayerId = 'buildings' | 'realistic' | 'trees'

export interface VWorldLayer {
  id: 'imagery' | 'terrain' | ToggleLayerId
  name: string
  status: 'configured' | 'hidden' | 'unverified' | 'unavailable' | 'error'
}

export interface VWorldLayerMap {
  getLayerElement(id: string): unknown
  getLayerAllElement?(): unknown
}

interface LayerControl {
  visible?: boolean
  show(): void
  hide(): void
}

const modelNames: Record<ToggleLayerId, string> = {
  buildings: '3차원 입체모형(all)',
  realistic: '실감영상',
  trees: '가로수',
}

function isLayerControl(value: unknown): value is LayerControl {
  return value !== null && typeof value === 'object'
    && 'show' in value && typeof value.show === 'function'
    && 'hide' in value && typeof value.hide === 'function'
}

function getLayerEntries(collection: unknown): unknown[] {
  if (Array.isArray(collection)) return collection
  if (!collection || typeof collection !== 'object') return []
  // The official LoD1–4 sample exposes collection arrays on these properties.
  if ('_array' in collection && Array.isArray(collection._array)) return collection._array
  if ('array' in collection && Array.isArray(collection.array)) return collection.array
  return []
}

function findLayerControl(map: VWorldLayerMap, title: string): LayerControl | undefined {
  const direct = map.getLayerElement(title)
  if (isLayerControl(direct)) return direct

  for (const entry of getLayerEntries(map.getLayerAllElement?.())) {
    if (!entry || typeof entry !== 'object') continue
    const name = ('_name' in entry && entry._name) || ('name' in entry && entry.name)
    if (typeof name !== 'string' || name.trim() !== title) continue
    if (isLayerControl(entry)) return entry
    const id = ('_id' in entry && entry._id) || ('id' in entry && entry.id)
    if (typeof id !== 'string') continue
    const listed = map.getLayerElement(id)
    if (isLayerControl(listed)) return listed
  }
}

export function createVWorldLayers(map: VWorldLayerMap) {
  const controls = new Map<ToggleLayerId, LayerControl>()
  const models = (Object.keys(modelNames) as ToggleLayerId[]).map<VWorldLayer>((id) => {
    const name = modelNames[id]
    try {
      const control = findLayerControl(map, name)
      if (!control) return { id, name, status: 'unavailable' }
      if (id === 'buildings') control.show()
      controls.set(id, control)
      return { id, name, status: control.visible === false ? 'hidden' : 'configured' }
    } catch {
      return { id, name, status: 'error' }
    }
  })

  return {
    getLayers(): VWorldLayer[] {
      return [
        { id: 'imagery', name: 'SDK 기본 영상', status: 'unverified' },
        { id: 'terrain', name: 'SDK 기본 지형', status: 'unverified' },
        ...models.map((layer) => ({ ...layer })),
      ]
    },
    setVisible(id: ToggleLayerId, visible: boolean): void {
      const control = controls.get(id)
      const layer = models.find((model) => model.id === id)
      if (!control || !layer) return
      try {
        if (visible) control.show()
        else control.hide()
        layer.status = visible ? 'configured' : 'hidden'
      } catch {
        layer.status = 'error'
      }
    },
  }
}
