import {
  Cartesian2, Cartesian3, Color, ConstantProperty, DistanceDisplayCondition, HeightReference, LabelStyle, VerticalOrigin,
} from 'cesium'
import type { Entity, EntityCollection } from 'cesium'
import type { RouteGuide } from '../playback/timeline'
import type { CheckpointMarker } from './checkpoints'

const teal = Color.fromCssColorString('#54f2dc')
const current = Color.fromCssColorString('#ffd788')
const passed = Color.fromCssColorString('#a4b6be').withAlpha(0.64)
const regular = Color.fromCssColorString('#e5edf2')
const roleNames = { departure: '출발', destination: '도착', via: '경유', checkpoint: '' }

interface Entry {
  entity: Entity
  color: ConstantProperty
  size: ConstantProperty
  scale: ConstantProperty
  text: ConstantProperty
  labelRange: ConstantProperty
  labelOffset: ConstantProperty
  style?: CheckpointMarker
}

export class CesiumCheckpointLayer {
  private readonly entries = new Map<string, Entry>()

  constructor(private readonly entities: EntityCollection) {}

  replace(guide: RouteGuide | null) {
    this.entities.suspendEvents()
    try {
      for (const { entity } of this.entries.values()) this.entities.remove(entity)
      this.entries.clear()
      if (!guide) return
      for (const { waypoint } of guide.visits) {
        if (this.entries.has(waypoint.id)) continue
        const maxDistance = waypoint.type === 'via' ? 2400 : 6500
        const heightReference = HeightReference.RELATIVE_TO_TERRAIN
        const distance = new DistanceDisplayCondition(8, maxDistance)
        const color = new ConstantProperty(regular)
        const size = new ConstantProperty(8)
        const scale = new ConstantProperty(0.8)
        const text = new ConstantProperty('')
        const labelRange = new ConstantProperty(distance)
        const labelOffset = new ConstantProperty(new Cartesian2(0, -12))
        const entity = this.entities.add({
          id: 'checkpoint:' + waypoint.id,
          show: false,
          position: Cartesian3.fromDegrees(waypoint.longitude, waypoint.latitude, 2.5),
          point: {
            heightReference, distanceDisplayCondition: distance, disableDepthTestDistance: 0,
            outlineColor: Color.BLACK, outlineWidth: 2, color, pixelSize: size,
          },
          label: {
            heightReference, distanceDisplayCondition: labelRange, disableDepthTestDistance: 0,
            pixelOffset: labelOffset, verticalOrigin: VerticalOrigin.BOTTOM,
            style: LabelStyle.FILL_AND_OUTLINE, outlineColor: Color.BLACK, outlineWidth: 3,
            font: '600 17px "Segoe UI", "Malgun Gothic", sans-serif', fillColor: color, scale, text,
          },
        })
        this.entries.set(waypoint.id, { entity, color, size, scale, text, labelRange, labelOffset })
      }
    } finally {
      this.entities.resumeEvents()
    }
  }

  update(markers: readonly CheckpointMarker[]) {
    const visible = new Map(markers.map(marker => [marker.waypoint.id, marker]))
    for (const [id, entry] of this.entries) {
      const marker = visible.get(id)
      const { entity, style } = entry
      entity.show = !!marker
      if (!marker || (style?.ordinal === marker.ordinal && style.status === marker.status &&
          style.activeLeg === marker.activeLeg)) continue
      const { status, waypoint, ordinal, activeLeg } = marker
      const role = roleNames[waypoint.type]
      const color = status === 'next' ? teal : status === 'current' ? current : status === 'passed' ? passed : regular
      const emphasis = status === 'next' || status === 'current'
      const far = emphasis ? (waypoint.type === 'via' ? 2400 : 6500) : status === 'passed' ? 250 : activeLeg ? 1500 : 800
      entry.labelRange.setValue(new DistanceDisplayCondition(8, far))
      entry.labelOffset.setValue(new Cartesian2(0, status === 'next' ? -34 : -12))
      entry.color.setValue(color)
      entry.size.setValue(emphasis ? 13 : activeLeg ? 10 : waypoint.type === 'via' ? 6 : 8)
      entry.scale.setValue(emphasis ? 1 : activeLeg ? 0.9 : 0.8)
      entry.text.setValue(ordinal + '  ' + waypoint.name + (role ? ' · ' + role : ''))
      entry.style = marker
    }
  }

  destroy() { this.replace(null) }
}
