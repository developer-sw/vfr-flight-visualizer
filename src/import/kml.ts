import { DOMParser, type Element } from '@xmldom/xmldom'
import type { ImportRecord } from '../domain/flightPlan'

export interface Coordinate { longitude: number; latitude: number; altitude: number | null }
export interface KmlGeometry {
  type: 'Point' | 'LineString'
  name: string
  folder: string
  description: string
  altitudeMode: string
  coordinates: Coordinate[]
}

export interface KmlSource {
  file: string
  geometries: KmlGeometry[]
  records: ImportRecord[]
  warnings: string[]
}

const kmlNamespace = 'http://www.opengis.net/kml/2.2'
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i

function tuple(text: string): Coordinate {
  const parts = text.split(',')
  if (parts.length < 2 || parts.length > 3 || !parts.every(value => decimal.test(value) && Number.isFinite(Number(value)))) {
    throw new Error('coordinates에 올바른 경도,위도[,고도] 수치를 입력하세요.')
  }
  const [longitude, latitude, altitude = null] = parts.map(Number)
  if (Math.abs(longitude) > 180 || Math.abs(latitude) > 90) throw new Error('KML 위도 또는 경도가 범위를 벗어났습니다.')
  return { longitude, latitude, altitude }
}

export function parseKml(text: string, file: string): KmlSource {
  if (/<!DOCTYPE/i.test(text)) throw new Error('DTD가 포함된 KML은 지원하지 않습니다.')
  let root: Element | null
  try {
    root = new DOMParser({ onError() { throw new Error('XML') } }).parseFromString(text, 'application/xml').documentElement
  } catch {
    throw new Error('올바른 KML XML 문서가 아닙니다.')
  }
  if (root?.localName !== 'kml' || (root.namespaceURI && root.namespaceURI !== kmlNamespace)) {
    throw new Error('KML 2.2 문서를 선택하세요.')
  }
  const ns = root.namespaceURI
  const children = (el: Element) => Array.from(el.childNodes)
    .filter((node): node is Element => node.nodeType === 1 && (node as Element).namespaceURI === ns)
  const field = (el: Element, name: string) => children(el).find(node => node.localName === name)?.textContent?.trim() ?? ''
  const geometries: KmlGeometry[] = []
  const records: ImportRecord[] = []
  const warnings = new Set<string>()
  let count = 0
  function visit(el: Element, folder: string[], depth: number) {
    if (depth > 48) throw new Error('KML 폴더 중첩이 너무 깊습니다.')
    if (el.localName !== 'Placemark') {
      const label = field(el, 'name')
      const path = label ? [...folder, label] : folder
      for (const node of children(el)) {
        if (node.localName === 'Document' || node.localName === 'Folder' || node.localName === 'Placemark') visit(node, path, depth + 1)
        else if (node.localName === 'NetworkLink') warnings.add('NetworkLink 외부 자료는 불러오지 않습니다.')
      }
      return
    }
    const name = field(el, 'name')
    const description = field(el, 'description')
    const before = geometries.length
    function geometry(node: Element, level: number) {
      if (level > 48) throw new Error('KML 도형 중첩이 너무 깊습니다.')
      if (node.localName === 'MultiGeometry') {
        for (const child of children(node)) geometry(child, level + 1)
        return
      }
      const type = node.localName
      if (type !== 'Point' && type !== 'LineString') return
      const coordinates = field(node, 'coordinates').split(/\s+/).map(tuple)
      if (type === 'Point' ? coordinates.length !== 1 : coordinates.length < 2) {
        throw new Error((name || type) + '의 좌표 개수를 확인하세요.')
      }
      count += coordinates.length
      if (count > 1000) throw new Error('편집기에서 한 번에 지원하는 KML 좌표는 1,000개까지입니다.')
      const altitudeMode = field(node, 'altitudeMode') || Array.from(node.childNodes)
        .find(n => n.nodeType === 1 && (n as Element).namespaceURI === 'http://www.google.com/kml/ext/2.2'
          && (n as Element).localName === 'altitudeMode')?.textContent?.trim() || ''
      const path = folder.join(' / ')
      geometries.push({ type, name, folder: path, description, altitudeMode, coordinates })
      const section = type + ' ' + geometries.length
      records.push({ file, section, fields: { name, folder: path, description, altitudeMode: altitudeMode || null } })
      coordinates.forEach((coord, i) => records.push({ file, section, fields: { vertex: i + 1, ...coord } }))
      if (!name) warnings.add('이름 없는 도형이 있습니다. 편집기에서 명칭을 확인하세요.')
    }
    for (const node of children(el)) geometry(node, depth)
    if (geometries.length === before) warnings.add('Point 또는 LineString이 없는 Placemark를 건너뛰었습니다.')
  }
  visit(root, [], 0)
  if (!geometries.length) throw new Error('가져올 Point 또는 LineString이 없습니다.')
  return { file, geometries, records, warnings: [...warnings] }
}
