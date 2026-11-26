import { Cartographic, sampleTerrainMostDetailed } from 'cesium'
import type { TerrainProvider } from 'cesium'

export async function getGroundHeight(
  provider: TerrainProvider,
  latitude: number,
  longitude: number,
) {
  const position = Cartographic.fromDegrees(longitude, latitude)
  const [sample] = await sampleTerrainMostDetailed(provider, [position], true)
  if (!sample || !Number.isFinite(sample.height)) {
    throw new Error('Terrain did not return a finite ellipsoid height')
  }
  return sample.height
}
