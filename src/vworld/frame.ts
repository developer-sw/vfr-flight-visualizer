import type { TestHeight, TestSite } from '../rendering/testViews'
import type { VWorldLayer } from './layers'

export interface Checkpoint {
  name: string
  latitude: number
  longitude: number
}

export interface CameraReading {
  latitude: number
  longitude: number
  ellipsoidMeters: number
  aglMeters: number | null
  heading: number
  pitch: number
  roll: number
  horizontalFov: number | null
  verticalFov: number | null
}

export interface SceneSnapshot {
  target: { siteId: TestSite['id']; heightId: TestHeight['id'] } | null
  view: 'overview' | 'sampling' | 'moving' | 'ready' | 'error'
  camera: CameraReading | null
  layers: VWorldLayer[]
  fps: number | null
  lastMoveFps: number | null
  globeTiles: number | null
  globeSettled: boolean | null
}

export interface MapFrame {
  setView(site: TestSite, height: TestHeight): void
  setLayer(id: 'buildings' | 'realistic' | 'trees', visible: boolean): void
  setCheckpoint(checkpoint: Checkpoint | null): void
}

export type FrameEvent =
  | { kind: 'vworld-ready' }
  | { kind: 'vworld-status'; scene: SceneSnapshot }
  | { kind: 'vworld-error'; code: 'configuration' | 'sdk' | 'initialization' | 'rendering' }

declare global {
  const __VWORLD_KEY_CONFIGURED__: boolean
  interface Window {
    vfrVWorldFrame?: MapFrame
  }
}

export function readCheckpoint(name: string, latitudeText: string, longitudeText: string): Checkpoint | null {
  const label = name.trim()
  if (!label || !latitudeText.trim() || !longitudeText.trim()) return null
  const latitude = Number(latitudeText)
  const longitude = Number(longitudeText)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  return { name: label, latitude, longitude }
}
