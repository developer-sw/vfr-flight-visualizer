import type { FlightPlanImportResult, ValidationIssue } from './flightPlan'
import { validateFlightPlan } from './flightPlanValidation'

export type FlightPlanExportResult =
  | { ok: true; json: string; issues: ValidationIssue[] }
  | { ok: false; issues: ValidationIssue[] }

export function parseFlightPlanJson(text: unknown): FlightPlanImportResult {
  if (typeof text !== 'string') {
    return { ok: false, issues: [
      { severity: 'error', code: 'invalid-type', path: '$', message: 'JSON 파일의 텍스트를 입력하세요.' },
    ] }
  }
  let value: unknown
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return { ok: false, issues: [
      { severity: 'error', code: 'invalid-json', path: '$', message: '올바른 JSON 문서가 아닙니다.' },
    ] }
  }
  return validateFlightPlan(value)
}

export function serializeFlightPlan(input: unknown): FlightPlanExportResult {
  const result = validateFlightPlan(input)
  if (!result.ok) return result
  return { ok: true, json: JSON.stringify(result.plan, null, 2) + '\n', issues: result.issues }
}
