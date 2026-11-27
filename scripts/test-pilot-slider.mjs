import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { URL } from 'node:url'
import process from 'node:process'
import console from 'node:console'
import { chromium } from 'playwright-core'

// Exercise the real range control, the S03 clock and Cesium's actual camera readback.
const plan = JSON.parse(await readFile(new URL('../public/samples/synthetic-lakefront.json', import.meta.url), 'utf8'))
plan.legs[1].plannedDuration.value += 0.037
const total = plan.legs.reduce((sum, leg) => sum + leg.plannedDuration.value, 0)
const endpoint = plan.waypoints.find(point => point.type === 'destination')
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  await page.route('**/samples/synthetic-lakefront.json', route => route.fulfill({ json: plan }))
  await page.goto(new URL('/?mode=pilot', process.argv[2] ?? 'http://localhost:5173').href, { waitUntil: 'domcontentloaded' })
  const button = name => page.getByRole('button', { name, exact: true })
  const slider = page.getByRole('slider')
  const field = label => page.getByText(label, { exact: true }).locator('..').locator('dd')
  const waitForField = (label, text) => field(label).filter({ hasText: text }).waitFor({ timeout: 10000 })
  const pose = () => Promise.all(['상태', '현재 구간', '계획 고도 (m)', '카메라 위도·경도', '카메라 타원체 높이',
    '지형 타원체 높이', '방위 / 피치'].map(name => field(name).textContent()))
  await button('진단').click()
  await button('재생').click({ trial: true })
  assert.equal(await page.locator('.cesium-host canvas').count(), 1)
  assert.equal(Number(await slider.getAttribute('max')), total)
  const initialPose = await pose()
  // Independent four-node check of the shipped NGA grid at the synthetic fixture endpoints.
  assert.equal(initialPose[2], '289.6 m AMSL')
  assert.equal(initialPose[4], '255.6 m')

  for (const method of ['keyboard', 'pointer']) {
    await button('재생').click()
    await waitForField('상태', '재생 중')
    if (method === 'keyboard') {
      await button('일시정지').click()
      await slider.press('End')
    } else {
      const box = await slider.boundingBox()
      await slider.click({ position: { x: box.width - 1, y: box.height / 2 } })
    }
    assert.ok(Math.abs(Number(await slider.inputValue()) - total) <= 4 * Number.EPSILON * total,
      'The thumb must reach the plan end within numeric serialization precision')
    await waitForField('상태', '완료')
    await waitForField('카메라 위도·경도', endpoint.latitude.toFixed(6) + ', ' + endpoint.longitude.toFixed(6))
    const last = await pose()
    assert.equal(last[2], (plan.legs[1].endAltitude.value * 0.3048).toFixed(1) + ' m AMSL')
    assert.equal(last[4], '270.8 m')
    await page.waitForTimeout(650)
    const held = await pose()
    // Terrain tile refinement may change the diagnostic ground reading independently.
    for (const i of [0, 1, 2, 3, 4, 6]) assert.equal(held[i], last[i])
    await button('재생').click()
    await waitForField('상태', '재생 중')
    assert.ok(Number(await slider.inputValue()) < 5)
    await button('초기화').click()
    await waitForField('상태', '준비')
    assert.equal(Number(await slider.inputValue()), 0)
    const reset = await pose()
    for (const i of [1, 2, 3, 4, 6]) assert.equal(reset[i], initialPose[i])
  }
  assert.deepEqual(errors, [])
  console.log('PASS: fractional endpoint, paused End key, playing pointer seek, final pose hold, replay and reset in Chrome')
} finally {
  await browser.close()
}
