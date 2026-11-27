import type { FlightPlan } from '../domain/flightPlan'
import { parseFlightPlanJson, serializeFlightPlan } from '../domain/flightPlanJson'
import { inspectPlan } from './draft'

export const samples = [
  { id: 'synthetic-lakefront', label: '도심 호숫가 · AMSL' },
  { id: 'synthetic-inland', label: '도심 육상 · AMSL' },
  { id: 'synthetic-flight-plan', label: '해상 경유점 · AGL' },
] as const
export const customPlanId = 'custom'
const appliedPlanKey = 'vfr-applied-plan-v1'

export function readPlanFile(text: string) {
  const imported = parseFlightPlanJson(text)
  return imported.ok ? inspectPlan(imported.plan) : { plan: null, issues: imported.issues, timings: [] }
}

export function storeAppliedPlan(storage: Pick<Storage, 'setItem'>, plan: FlightPlan) {
  const checked = inspectPlan(plan)
  if (!checked.plan) return false
  const serialized = serializeFlightPlan(checked.plan)
  if (!serialized.ok) return false
  storage.setItem(appliedPlanKey, serialized.json)
  return true
}

export function readAppliedPlan(storage: Pick<Storage, 'getItem'>) {
  const text = storage.getItem(appliedPlanKey)
  if (text === null) return { plan: null, error: '' }
  const result = readPlanFile(text)
  return { plan: result.plan, error: result.plan ? '' : '이 탭에 저장된 적용 계획을 읽을 수 없습니다.' }
}
