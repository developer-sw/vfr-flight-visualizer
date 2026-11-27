import type { PlaybackSnapshot } from '../playback/FlightPlaybackEngine'
import type { Position } from '../playback/route'

export type HeightLookup = (point: Position) => number | undefined

/** OSGeo EGM96 GTX: big-endian, south to north, west to east. Values are N in meters. */
export function readEgm96(buffer: ArrayBuffer): HeightLookup {
  const rows = 721, cols = 1440
  const data = new DataView(buffer)
  if (buffer.byteLength !== 40 + rows * cols * 4 ||
      data.getFloat64(0) !== -90 || data.getFloat64(8) !== -180 ||
      data.getFloat64(16) !== 0.25 || data.getFloat64(24) !== 0.25 ||
      data.getInt32(32) !== rows || data.getInt32(36) !== cols) throw new Error('EGM96 격자 형식 오류')
  const node = (row: number, col: number) => data.getFloat32(40 + 4 * (row * cols + col % cols))
  return ({ latitude, longitude }) => {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return
    const x = (longitude + 180) * 4, y = (latitude + 90) * 4
    const i = Math.floor(x), j = Math.floor(y), next = Math.min(j + 1, rows - 1)
    const f = x - i, g = y - j
    const value = (node(j, i) * (1 - f) + node(j, i + 1) * f) * (1 - g) +
      (node(next, i) * (1 - f) + node(next, i + 1) * f) * g
    if (Number.isFinite(value) && Math.abs(value) <= 150) return value
  }
}

export function resolveHeight(altitude: NonNullable<PlaybackSnapshot['plannedAltitude']>, position: Position,
  geoid: HeightLookup | undefined, terrain: HeightLookup) {
  if (!Number.isFinite(altitude.value) || altitude.unit !== 'm') return
  if (altitude.reference === 'ELLIPSOID') return altitude.value
  const offset = altitude.reference === 'AMSL' ? geoid?.(position) : terrain(position)
  if (offset === undefined || !Number.isFinite(offset)) return
  const height = altitude.value + offset
  if (Number.isFinite(height)) return height
}
