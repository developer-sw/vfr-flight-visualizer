import { describe, expect, it, vi } from 'vitest'
import { createVWorldLayers } from '../src/vworld/layers'
import type { VWorldLayer } from '../src/vworld/layers'

const statusFor = (layers: VWorldLayer[], id: VWorldLayer['id']) => layers.find((layer) => layer.id === id)?.status

function createControl() {
  return { show: vi.fn(), hide: vi.fn() }
}

describe('VWorld layer controls', () => {
  it('enables the documented aggregate and leaves the map provider identity unverified', () => {
    const aggregate = createControl()
    const getLayerElement = vi.fn((id: string) => id === '3차원 입체모형(all)' ? aggregate : undefined)
    const layers = createVWorldLayers({ getLayerElement })

    expect(aggregate.show).toHaveBeenCalledOnce()
    expect(getLayerElement).not.toHaveBeenCalledWith('facility_build')
    expect(statusFor(layers.getLayers(), 'buildings')).toBe('configured')
    expect(statusFor(layers.getLayers(), 'imagery')).toBe('unverified')
    expect(statusFor(layers.getLayers(), 'terrain')).toBe('unverified')
  })

  it('recognizes optional layers only when the SDK returns a named control', () => {
    const trees = { ...createControl(), visible: false }
    const layers = createVWorldLayers({
      getLayerElement: (id) => id === 'provider-tree-id' ? trees : undefined,
      getLayerAllElement: () => ({ _array: [
        { _name: '가로수', _id: 'provider-tree-id' },
        { name: '실감영상 안내', ...createControl() },
      ] }),
    })

    expect(statusFor(layers.getLayers(), 'trees')).toBe('hidden')
    expect(statusFor(layers.getLayers(), 'realistic')).toBe('unavailable')
    layers.setVisible('trees', true)
    expect(trees.show).toHaveBeenCalledOnce()
    expect(statusFor(layers.getLayers(), 'trees')).toBe('configured')
    layers.setVisible('trees', false)
    expect(trees.hide).toHaveBeenCalledOnce()
    expect(statusFor(layers.getLayers(), 'trees')).toBe('hidden')
  })

  it('accepts the sample array fallback and turns SDK exceptions into an error state', () => {
    const imagery = { name: '실감영상', ...createControl() }
    imagery.hide.mockImplementation(() => { throw new Error('provider error') })
    const layers = createVWorldLayers({
      getLayerElement: () => undefined,
      getLayerAllElement: () => ({ _array: null, array: [imagery] }),
    })

    layers.setVisible('realistic', false)
    expect(statusFor(layers.getLayers(), 'realistic')).toBe('error')
  })
})
