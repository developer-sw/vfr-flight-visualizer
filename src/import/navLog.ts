import { altitudeReferences, altitudeUnits, defaultPlanAltitude, type AltitudeReference, type ImportRecord } from '../domain/flightPlan'

interface NavLeg {
  section: string
  from: string
  to: string
  name: string
  notes: string
  source: string
  distanceNm: number | null
  durationMin: number | null
  groundSpeedKt: number | null
  startAltitude: number | null
  endAltitude: number | null
  altitudeUnit: 'ft' | 'm'
  altitudeReference: AltitudeReference
}
export interface NavSource { file: string; legs: NavLeg[]; records: ImportRecord[]; warnings: string[] }

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('NAV LOG 행은 JSON 객체여야 합니다.')
  return value as Record<string, unknown>
}

function originalFields(row: Record<string, unknown>, keys: string[]): ImportRecord['fields'] {
  const result: ImportRecord['fields'] = {}
  for (const key of keys) {
    const value = row[key]
    if (value === null || typeof value === 'number' || typeof value === 'string') result[key] = value
  }
  return result
}

// Read exactly one JSON object literal. Never evaluate the surrounding HTML or JavaScript.
function referenceData(html: string) {
  const declarations = [...html.matchAll(/(?:^|[\r\n]|<script(?:\s[^<>]*)?>)\s*const[ \t]+DATA\s*=\s*(?=\{)/g)]
  if (declarations.length !== 1) throw new Error('참고 HTML에는 const DATA JSON 선언이 하나 있어야 합니다.')
  const start = declarations[0].index + declarations[0][0].length
  let depth = 0
  let quoted = false
  for (let i = start; i < html.length; i++) {
    const char = html[i]
    if (quoted && char === '\\') { i++; continue }
    if (char === '"') quoted = !quoted
    if (quoted) continue
    if (char === '{') depth++
    if (char === '}') {
      depth--
      if (depth !== 0) continue
      if (!/^\s*;/.test(html.slice(i + 1))) break
      return html.slice(start, i + 1)
    }
  }
  throw new Error('참고 HTML의 DATA는 세미콜론으로 끝나는 JSON 객체여야 합니다.')
}

const fields = ['from', 'to', 'name', 'source', 'notes', 'distanceNm', 'durationMin', 'groundSpeedKt',
  'startAltitude', 'endAltitude', 'altitudeUnit', 'altitudeReference']

export function parseNavLog(text: string, file: string): NavSource {
  const legacy = /\.html?$/i.test(file)
  if (!legacy && !/\.json$/i.test(file)) throw new Error('NAV LOG는 정형 JSON 또는 참고 DATA HTML을 선택하세요.')
  const literal = legacy ? referenceData(text) : text
  let input: unknown
  try { input = JSON.parse(literal.replace(/^\uFEFF/, '')) } catch { throw new Error('올바른 NAV LOG JSON 문법이 아닙니다.') }
  const data = object(input)
  if (!legacy && data.format !== 'navlog-v1') throw new Error('format이 navlog-v1인 NAV LOG JSON을 선택하세요.')
  if (!legacy && Object.keys(data).some(key => key !== 'format' && key !== 'legs')) throw new Error('navlog-v1 최상위 필드는 format과 legs입니다.')
  if (!Array.isArray(data.legs) || !data.legs.length) throw new Error('NAV LOG에 구간 배열 legs가 필요합니다.')
  const records: ImportRecord[] = []
  const legs: NavLeg[] = []
  const warnings = new Set<string>()
  function read(row: Record<string, unknown>, section: string, sourceFields?: ImportRecord['fields']) {
    if (legs.length >= 500) throw new Error('한 번에 지원하는 NAV LOG 구간은 500개까지입니다.')
    const original: ImportRecord['fields'] = {}
    for (const [key, value] of Object.entries(row)) {
      if (!fields.includes(key)) throw new Error(section + '의 미지원 필드 ' + key)
      if (value === undefined) continue
      if (value !== null && typeof value !== 'number' && typeof value !== 'string') throw new Error(section + '의 잘못된 필드 ' + key)
      original[key] = value
    }
    records.push({ file, section, fields: sourceFields ?? original })
    const str = (key: string) => {
      const value = row[key]
      if (value == null) return ''
      if (typeof value !== 'string') throw new Error(section + '의 ' + key + '에 문자열이 필요합니다.')
      return value.trim()
    }
    const num = (key: string) => {
      const value = row[key]
      if (value == null) return null
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(section + '의 ' + key + '에 유한한 숫자가 필요합니다.')
      return value
    }
    const unit = row.altitudeUnit === undefined ? defaultPlanAltitude.unit : row.altitudeUnit
    const reference = row.altitudeReference === undefined ? defaultPlanAltitude.reference : row.altitudeReference
    const altitudeUnit = altitudeUnits.find(value => value === unit)
    const altitudeReference = altitudeReferences.find(value => value === reference)
    if (!altitudeUnit || !altitudeReference) throw new Error(section + '의 고도 단위 또는 기준을 확인하세요.')
    if (row.altitudeUnit === undefined || row.altitudeReference === undefined) warnings.add('생략된 NAV LOG 고도 단위·기준에는 계획 입력 기본값(ft·AMSL)을 적용합니다. 출처와 대조하세요.')
    legs.push({
      section, from: str('from'), to: str('to'), name: str('name'), source: str('source'), notes: str('notes'),
      distanceNm: num('distanceNm'), durationMin: num('durationMin'), groundSpeedKt: num('groundSpeedKt'),
      startAltitude: num('startAltitude'), endAltitude: num('endAltitude'), altitudeUnit, altitudeReference,
    })
  }
  if (legacy) {
    if (typeof data.total === 'number') records.push({ file, section: 'DATA', fields: { totalNm: data.total } })
    data.legs.forEach((item, i) => {
      const parent = object(item)
      if (!Array.isArray(parent.sub) || !parent.sub.length) throw new Error('참고 HTML은 각 상위 구간에 sub 배열이 필요합니다.')
      const section = 'legs[' + i + ']'
      const aggregate = originalFields(parent, ['a', 'b', 'd', 'ete', 'fuel', 'tc', 'wca', 'minalt', 'basis', 'route', 'why', 'caut'])
      if (Array.isArray(parent.wind)) aggregate.wind = JSON.stringify(parent.wind)
      records.push({ file, section, fields: aggregate })
      parent.sub.forEach((item, j) => {
        const sub = object(item)
        read({ from: sub.a, to: sub.b, distanceNm: sub.d, durationMin: sub.ete, groundSpeedKt: sub.gs,
          startAltitude: sub.alt0, endAltitude: sub.alt1, notes: parent.route }, section + '.sub[' + j + ']',
        originalFields(sub, ['a', 'b', 'd', 'ete', 'alt0', 'alt1', 'gs', 'fuel', 'tc', 'wca', 'tas']))
      })
    })
    const parents = data.legs.map(item => object(item).d)
    if (parents.every((d): d is number => typeof d === 'number') && legs.every(leg => leg.distanceNm !== null)) {
      const parentNm = parents.reduce((sum, d) => sum + d, 0)
      const detailNm = legs.reduce((sum, leg) => sum + (leg.distanceNm ?? 0), 0)
      if (Math.abs(parentNm - detailNm) > 0.000001) {
        warnings.add('상위 구간 거리 합계 ' + parentNm.toFixed(2) + ' NM · 세부 구간 합계 ' +
          detailNm.toFixed(2) + ' NM. 원본과 대조하세요. 편집 초안에는 세부 행의 값을 유지합니다.')
      }
    }
  } else data.legs.forEach((item, i) => read(object(item), 'legs[' + i + ']'))
  return { file, legs, records, warnings: [...warnings] }
}
