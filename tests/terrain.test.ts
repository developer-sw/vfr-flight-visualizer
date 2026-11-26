import { describe, expect, it, vi } from 'vitest'
import { Cartographic, sampleTerrainMostDetailed } from 'cesium'
import type { TerrainProvider } from 'cesium'
import { getGroundHeight } from '../src/rendering/TerrainService'

vi.mock('cesium', () => ({
  Cartographic: { fromDegrees: vi.fn() },
  sampleTerrainMostDetailed: vi.fn(),
}))

const provider = {} as TerrainProvider

describe('getGroundHeight', () => {
  it('passes longitude first and accepts a measured height of zero', async () => {
    const sampled = { height: 0 } as Cartographic
    vi.mocked(Cartographic.fromDegrees).mockReturnValue(sampled)
    vi.mocked(sampleTerrainMostDetailed).mockResolvedValue([sampled])

    await expect(getGroundHeight(provider, 36.594474, 126.295798)).resolves.toBe(0)
    expect(Cartographic.fromDegrees).toHaveBeenCalledWith(126.295798, 36.594474)
    expect(sampleTerrainMostDetailed).toHaveBeenCalledWith(provider, [sampled], true)
  })

  it('rejects missing samples and non-finite heights', async () => {
    vi.mocked(sampleTerrainMostDetailed)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ height: Number.NaN } as Cartographic])

    await expect(getGroundHeight(provider, 36, 126)).rejects.toThrow('finite ellipsoid height')
    await expect(getGroundHeight(provider, 36, 126)).rejects.toThrow('finite ellipsoid height')
  })

  it('propagates the terrain provider failure', async () => {
    vi.mocked(sampleTerrainMostDetailed).mockRejectedValueOnce(new Error('Terrain request failed'))

    await expect(getGroundHeight(provider, 36, 126)).rejects.toThrow('Terrain request failed')
  })
})
