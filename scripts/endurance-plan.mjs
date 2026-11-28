import { readFile } from 'node:fs/promises'

export async function endurancePlan(s14) {
  const plan = JSON.parse(await readFile('public/samples/synthetic-inland.json', 'utf8'))
  const template = plan.legs[0]
  plan.name = 'S11 가상 호숫가 순환 계획'
  plan.id = 'endurance'
  const visits = s14 ? 34 : 31
  if (s14) plan.name = '가상 호숫가 장시간 재생 검증'
  plan.waypoints = Array.from({ length: visits }, (_, i) => ({
    id: 'p' + i, name: (s14 && i % 3 === 1 ? '가상 호숫가 산책로 북쪽 전망대 ' : '가상 지점 ') + (i + 1),
    type: i === 0 ? 'departure' : i === visits - 1 ? 'destination' : 'checkpoint',
    latitude: 41.87 + i * 0.00048, longitude: -87.623 + Math.sin(i / 3) * 0.003, source: plan.source,
  }))
  plan.legs = plan.waypoints.slice(1).map((p, i) => ({ ...template, id: 'leg' + i, fromWaypointId: 'p' + i,
    toWaypointId: p.id, plannedDuration: { value: 120, unit: 's' } }))
  return plan
}
