import type { Cesium3DTileset, Viewer } from 'cesium'

export const profiles = {
  performance: { label: '성능 우선', scale: 0.85, terrainError: 1.75, terrainCache: 100, descendants: 20,
    buildingError: 24, cacheMiB: 128, overflowMiB: 64 },
  balanced: { label: '균형', scale: 1, terrainError: 1, terrainCache: 160, descendants: 24,
    buildingError: 12, cacheMiB: 256, overflowMiB: 128 },
  quality: { label: '품질 우선', scale: 1.15, terrainError: 0.8, terrainCache: 220, descendants: 24,
    buildingError: 8, cacheMiB: 320, overflowMiB: 160 },
} as const

export type GraphicsQuality = keyof typeof profiles
export const qualityKey = 'vfr-render-quality'
export function parseQuality(value: string | null): GraphicsQuality {
  return value === 'performance' || value === 'quality' ? value : 'balanced'
}

export function readQuality(): GraphicsQuality {
  try { return parseQuality(localStorage.getItem(qualityKey)) }
  catch { return 'balanced' }
}

export function applyGraphicsQuality(viewer: Viewer, buildings: Cesium3DTileset | undefined, quality: GraphicsQuality) {
  const profile = profiles[quality]
  // Use a multiple of CSS pixels, independent of OS scaling or browser devicePixelRatio.
  viewer.useBrowserRecommendedResolution = true
  viewer.resolutionScale = profile.scale
  const globe = viewer.scene.globe
  globe.maximumScreenSpaceError = profile.terrainError
  globe.tileCacheSize = profile.terrainCache
  globe.loadingDescendantLimit = profile.descendants
  globe.preloadAncestors = false
  globe.preloadSiblings = false
  if (buildings) {
    buildings.maximumScreenSpaceError = profile.buildingError
    buildings.cacheBytes = profile.cacheMiB * 1048576
    buildings.maximumCacheOverflowBytes = profile.overflowMiB * 1048576
  }
}
