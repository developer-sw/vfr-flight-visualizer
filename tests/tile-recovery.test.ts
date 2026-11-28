import { describe, expect, it, vi } from 'vitest'
import { watchTileRecovery } from '../src/rendering/tileRecovery'

describe('tile recovery', () => {
  it('requires a response after the latest failure and evidence from the current view', async () => {
    const publish = vi.fn()
    const tiles = watchTileRecovery(publish)
    tiles.failed('imagery')
    const stale = tiles.observeRequest('imagery', Promise.resolve('old'))
    tiles.failed('imagery')
    await stale
    tiles.confirmView('imagery', true)
    expect(publish.mock.calls).toEqual([['imagery', 'tile-error']])
    expect(tiles.observeRequest('imagery', undefined)).toBeUndefined()
    await tiles.observeRequest('imagery', Promise.resolve('new'))
    tiles.confirmView('imagery', false)
    expect(publish).toHaveBeenCalledTimes(1)
    tiles.confirmView('imagery', true)
    tiles.confirmView('imagery', true)
    expect(publish.mock.calls).toEqual([['imagery', 'tile-error'], ['imagery', 'ready']])
  })

  it('keeps failures independent, preserves rejection and does not issue another request', async () => {
    const publish = vi.fn()
    const tiles = watchTileRecovery(publish)
    tiles.failed('terrain')
    tiles.failed('buildings')
    await expect(tiles.observeRequest('terrain', Promise.reject(new Error('offline')))).rejects.toThrow('offline')
    tiles.buildingLoaded()
    tiles.confirmView('buildings', true)
    tiles.confirmView('terrain', true)
    expect(publish.mock.calls).toEqual([['terrain', 'tile-error'], ['buildings', 'tile-error'], ['buildings', 'ready']])
  })
})
