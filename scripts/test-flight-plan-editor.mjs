import assert from 'node:assert/strict'
import process from 'node:process'
import console from 'node:console'
import { mkdir, readFile } from 'node:fs/promises'
import { URL } from 'node:url'
import { Buffer } from 'node:buffer'
import { chromium } from 'playwright-core'

const host = new URL(process.argv[2] ?? 'http://localhost:4173')
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  const viewport = { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1, acceptDownloads: true })
  const errors = []
  const assets = {}
  page.on('pageerror', error => errors.push(error.name))
  page.on('response', response => {
    const url = new URL(response.url())
    const id = url.pathname.match(/^\/v1\/assets\/(1|2|96188)\/endpoint$/)?.[1]
    if (url.hostname === 'api.cesium.com' && id) assets[id] = response.status()
  })
  await page.goto(new URL('/?mode=editor', host).href)
  await mkdir('test-results', { recursive: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const field = name => page.getByText(name, { exact: true }).locator('..').locator('dd')
  const expectField = (name, text) => field(name).filter({ hasText: text }).waitFor({ timeout: 20000 })
  const editorPlan = page.getByLabel('계획 명칭', { exact: true })
  const names = ['가상 육상 출발', '가상 공원 체크포인트', '가상 육상 도착']
  const points = [[41.8667, -87.6217], [41.8700, -87.6214], [41.8751, -87.621]]
  const name = 'S07 직접 입력 가상 계획'
  const group = (prefix, i) => page.getByRole('group', { name: new RegExp('^' + prefix + ' ' + i + '(?: ·|$)') })
  const input = (scope, label) => scope.getByLabel(label, { exact: true })
  const downloadPlan = async () => {
    const waiting = page.waitForEvent('download')
    await button('JSON 저장').click()
    return readFile(await (await waiting).path(), 'utf8')
  }
  const importFile = (filename, text) => page.getByLabel('JSON 불러오기').setInputFiles({
    name: filename, mimeType: 'application/json', buffer: Buffer.from(text, 'utf8'),
  })

  await button('샘플 불러오기').click()
  await page.getByRole('status').filter({ hasText: '편집기에 계획을 불러왔습니다' }).waitFor()
  assert.equal(await editorPlan.inputValue(), '가상 도심 경로')
  await button('새 계획').click()
  await editorPlan.fill(name)
  await page.getByLabel('기종', { exact: true }).fill('가상 발표용')
  await button('지점 추가').click()
  for (let i = 0; i < points.length; i++) {
    const scope = group('지점', i + 1)
    await input(scope, '지점 명칭').fill(names[i])
    await input(scope, '위도 (WGS84 °)').fill(String(points[i][0]))
    await input(scope, '경도 (WGS84 °)').fill(String(points[i][1]))
  }
  const firstLeg = group('구간', 1)
  await input(firstLeg, '구간 도착 지점').selectOption({ label: '2. ' + names[1] })
  await button('구간 추가').click()
  await input(group('구간', 2), '구간 도착 지점').selectOption({ label: '3. ' + names[2] })
  for (let i = 1; i <= 2; i++) {
    const scope = group('구간', i)
    assert.equal(await input(scope, '계획 고도 기준').inputValue(), 'AMSL')
    await input(scope, '시작 계획 고도').fill('900')
    await input(scope, '종료 계획 고도').fill('900')
    await input(scope, '계획 소요시간').fill('45')
  }
  await input(group('지점', 1), '위도 (WGS84 °)').fill('Infinity')
  await button('계획 검증').click()
  assert.equal(await input(group('지점', 1), '위도 (WGS84 °)').getAttribute('aria-invalid'), 'true')
  await input(group('지점', 1), '위도 (WGS84 °)').fill(String(points[0][0]))
  await importFile('bad.json', '{"schemaVersion":2}')
  await page.getByRole('status').filter({ hasText: '가져오기 실패' }).waitFor()
  assert.equal(await editorPlan.inputValue(), name)
  await button('계획 검증').click()
  await page.getByRole('status').filter({ hasText: '검증을 통과' }).waitFor()
  await page.evaluate(() => {
    /* global window */
    window.scrollTo(0, 0)
  })
  await page.screenshot({ path: 'test-results/s07-' + host.port + '-editor.png' })
  const saved = await downloadPlan()
  const original = JSON.parse(saved)
  await button('새 계획').click()
  await importFile('saved.json', saved)
  await page.getByRole('status').filter({ hasText: '편집기에 계획을 불러왔습니다' }).waitFor()
  assert.deepEqual(JSON.parse(await downloadPlan()), original)

  await button('검증 후 재생').click()
  await page.waitForURL('**/?mode=pilot&plan=custom')
  await expectField('현재 지점', names[0])
  await expectField('다음 체크포인트', names[1])
  await page.getByLabel('이륙 연출').check()
  await page.getByLabel('착륙 연출').check()
  await page.getByLabel('이륙 길이').selectOption('2')
  await page.getByLabel('착륙 길이').selectOption('2')
  await expectField('시각적 단계', '출발 지상')
  await button('전체화면').click()
  await page.getByLabel('배속').selectOption('10')
  await button('재생').click()
  await expectField('시각적 단계', '이륙 연출')
  await expectField('시각적 단계', '계획 경로')
  await expectField('도달·통과 / 전체', '2 / 3')
  await page.screenshot({ path: 'test-results/s07-' + host.port + '-playback.png' })
  await expectField('시각적 단계', '착륙 연출')
  await expectField('시각적 단계', '도착 지상')
  await expectField('상태', '완료')
  await expectField('도달·통과 / 전체', '3 / 3')
  await expectField('현재 지점', names[2])
  const timeline = page.getByRole('slider')
  await page.getByLabel('재생 구간').selectOption(original.legs[1].id)
  await button('구간 재생').click()
  await expectField('현재 구간', '구간 2')
  await expectField('도달·통과 / 전체', '1 / 2')
  await button('일시정지').click()
  const paused = await timeline.inputValue()
  await page.waitForTimeout(350)
  assert.equal(await timeline.inputValue(), paused)
  await button('재개').click()
  await button('다음 지점').click()
  await expectField('도달·통과 / 전체', '2 / 2')
  await expectField('시각적 단계', '계획 경로')
  await button('이전 지점').click()
  await expectField('현재 지점', names[1])
  await button('초기화').click()
  await expectField('현재 지점', names[0])
  await page.getByLabel('가상 계획').selectOption('synthetic-inland')
  await expectField('현재 지점', '남쪽 잔디밭')
  await page.getByLabel('가상 계획').selectOption('custom')
  await expectField('현재 지점', names[0])
  assert.equal(await page.getByRole('slider').inputValue(), '0')
  assert.equal(await page.locator('.cesium-host canvas').count(), 1)

  await page.getByRole('link', { name: '계획 편집' }).click()
  await editorPlan.fill('')
  await button('검증 후 재생').click()
  await page.getByRole('status').filter({ hasText: '입력 오류' }).waitFor()
  await page.getByRole('link', { name: '1인칭 재생' }).click()
  await expectField('현재 지점', names[0])
  assert.equal(await page.getByLabel('가상 계획').inputValue(), 'custom')
  assert.deepEqual(assets, { 1: 200, 2: 200, 96188: 200 })
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ port: host.port, waypointCount: original.waypoints.length,
    legCount: original.legs.length, roundTrip: true, playbackCompleted: true, assets, errors }))
} finally {
  await browser.close()
}
