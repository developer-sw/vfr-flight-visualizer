import { Cartesian3, Cartographic, Math as CesiumMath } from 'cesium'
import type { TerrainProvider } from 'cesium'
import { createMapViewer } from '../rendering/MapViewer'
import type { MapEvents } from '../rendering/mapStatus'
import type { GraphicsQuality } from '../rendering/graphicsQuality'
import { getGroundHeight } from '../rendering/TerrainService'
import type { Position } from '../playback/route'
import type { PilotRenderer } from './camera'
import { CesiumCheckpointLayer } from './cesiumCheckpoints'

export function createPilotRenderer(container: HTMLElement, token: string, updates: MapEvents, quality: GraphicsQuality):
  PilotRenderer & { setQuality: (quality: GraphicsQuality) => void } {
  let terrain: TerrainProvider | undefined
  let finishTerrain!: (provider?: TerrainProvider) => void
  const terrainReady = new Promise<TerrainProvider | undefined>((resolve) => { finishTerrain = resolve })
  if (!token) finishTerrain()
  const map = createMapViewer(container, token, {
    ...updates,
    quality,
    layer(id, status) {
      if (id === 'terrain' && status === 'error') finishTerrain()
      updates.layer(id, status)
    },
    terrainReady(provider) {
      terrain = provider
      finishTerrain(provider)
    },
  })
  const { scene, camera } = map.viewer
  const checkpoints = new CesiumCheckpointLayer(map.viewer.entities)
  const controller = scene.screenSpaceCameraController
  controller.enableCollisionDetection = false
  const destination = new Cartesian3()
  const location = new Cartographic()
  let closed = false
  let pending = false
  let lastRequest = -Infinity
  let sampled: (Position & { height: number }) | undefined
  let failed: Position | undefined
  return {
    setQuality: map.setQuality,
    onFrame(callback) { return scene.preUpdate.addEventListener(() => callback(performance.now())) },
    apply(pose) {
      camera.setView({
        destination: Cartesian3.fromDegrees(pose.longitude, pose.latitude, pose.ellipsoidMeters, undefined, destination),
        orientation: { heading: CesiumMath.toRadians(pose.heading), pitch: CesiumMath.toRadians(pose.pitch), roll: 0 },
      })
      map.revealAtCamera()
    },
    readCamera() {
      const p = camera.positionCartographic
      return { latitude: CesiumMath.toDegrees(p.latitude), longitude: CesiumMath.toDegrees(p.longitude),
        ellipsoidMeters: p.height, heading: CesiumMath.toDegrees(camera.heading), pitch: CesiumMath.toDegrees(camera.pitch) }
    },
    async sampleEndpointGround({ latitude, longitude }) {
      const provider = await terrainReady
      if (!provider || closed) throw new Error('Terrain provider unavailable')
      return getGroundHeight(provider, latitude, longitude)
    },
    groundHeight({ latitude, longitude }) {
      if (!terrain) return
      if (sampled?.latitude === latitude && sampled.longitude === longitude) return sampled.height
      const rendered = scene.globe.getHeight(Cartographic.fromDegrees(longitude, latitude, 0, location))
      if (rendered !== undefined && Number.isFinite(rendered)) return rendered
      const now = performance.now()
      if (!pending && now - lastRequest >= 500) {
        pending = true
        lastRequest = now
        void getGroundHeight(terrain, latitude, longitude).then((height) => {
          if (!closed) {
            sampled = { latitude, longitude, height }
            failed = undefined
          }
        }).catch(() => { if (!closed) failed = { latitude, longitude } })
          .finally(() => { pending = false })
      }
    },
    groundError: (point) => failed?.latitude === point.latitude && failed.longitude === point.longitude,
    setCheckpointRoute: (guide) => checkpoints.replace(guide),
    updateCheckpointMarkers: (markers) => checkpoints.update(markers),
    setExplore(enabled) {
      if (enabled) map.revealAtCamera()
      camera.cancelFlight()
      controller.enableInputs = enabled
      controller.enableCollisionDetection = enabled
    },
    destroy() { closed = true; finishTerrain(); checkpoints.destroy(); map.destroy() },
  }
}
