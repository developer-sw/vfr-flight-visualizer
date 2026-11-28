import { describe, expect, it } from 'vitest'
import type { Cesium3DTileset, Viewer } from 'cesium'
import { applyGraphicsQuality, parseQuality, profiles } from '../src/rendering/graphicsQuality'

describe('graphics preferences', () => {
  it('uses balanced for first visits or an obsolete stored value', () => {
    expect([null, 'balanced', 'unknown'].map(parseQuality)).toEqual(['balanced', 'balanced', 'balanced'])
    expect(parseQuality('quality')).toBe('quality')
    expect(parseQuality('performance')).toBe('performance')
  })

  it('applies to the same globe and to buildings that connect after the preference changes', () => {
    const globe = { show: true, verticalExaggeration: 1 }
    const viewer = { scene: { globe } } as unknown as Viewer
    const buildings = {} as Cesium3DTileset
    applyGraphicsQuality(viewer, undefined, 'performance')
    expect(viewer.resolutionScale).toBeLessThan(1)
    applyGraphicsQuality(viewer, undefined, 'quality')
    applyGraphicsQuality(viewer, buildings, 'quality')
    expect(viewer.scene.globe).toBe(globe)
    expect(globe).toMatchObject({ show: true, verticalExaggeration: 1, preloadSiblings: false, preloadAncestors: false })
    expect(buildings.maximumScreenSpaceError).toBeLessThan(profiles.balanced.buildingError)
    expect(viewer.resolutionScale).toBeGreaterThan(1)
    applyGraphicsQuality(viewer, buildings, 'balanced')
    expect(viewer.resolutionScale).toBe(1)
    expect(buildings.cacheBytes).toBe(profiles.balanced.cacheMiB * 1048576)
    expect(buildings.maximumCacheOverflowBytes).toBe(profiles.balanced.overflowMiB * 1048576)
    expect(viewer.scene.globe.maximumScreenSpaceError).toBe(1)
  })
})
