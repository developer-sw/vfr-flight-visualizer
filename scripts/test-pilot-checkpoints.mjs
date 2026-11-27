/* global document, requestAnimationFrame, createImageBitmap, fetch, performance */
import assert from 'node:assert/strict'
import process from 'node:process'
import console from 'node:console'
import { mkdir } from 'node:fs/promises'
import { URL } from 'node:url'
import { chromium } from 'playwright-core'

const host = new URL(process.argv[2] ?? 'http://localhost:4173')
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  const screen = { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport: screen, screen, deviceScaleFactor: 1 })
  const errors = []
  const network = {}
  let consoleErrors = 0
  let failedRequests = 0
  page.on('pageerror', error => errors.push(error.name))
  page.on('console', message => { if (message.type() === 'error') consoleErrors++ })
  page.on('requestfailed', request => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') failedRequests++
  })
  page.on('response', response => {
    const url = new URL(response.url())
    const type = response.headers()['content-type'] ?? ''
    const group = url.pathname.match(/\/v1\/assets\/(1|2|96188)\/endpoint$/)?.[1] ??
      (/\.terrain$/.test(url.pathname) ? 'terrain' : /\.(b3dm|glb)$/.test(url.pathname) ? 'building' :
        /^(?:image)\//.test(type) && /bing\.com|virtualearth\.net/.test(url.hostname) ? 'aerial' : '')
    if (group) network[group + ':' + response.status()] = (network[group + ':' + response.status()] ?? 0) + 1
  })
  await page.goto(new URL('/?mode=pilot', host).href, { waitUntil: 'domcontentloaded' })
  const button = name => page.getByRole('button', { name, exact: true })
  const field = name => page.getByText(name, { exact: true }).locator('..').locator('dd')
  const wait = (name, value) => field(name).filter({ hasText: value }).waitFor({ timeout: 20000 })
  const plan = page.getByLabel('가상 계획')
  const mode = page.getByLabel('지도 지점')
  const slider = page.getByRole('slider')
  await button('전체화면').click()
  await button('설정').click()
  await plan.selectOption('synthetic-inland')
  await wait('현재 지점', '남쪽 잔디밭')
  assert.equal(await mode.inputValue(), 'major')
  await button('재생').click({ trial: true })
  await button('진단').click()
  await wait('건물 타일 관측', '렌더링 확인')
  await button('설정').click()
  const canvas = page.locator('.cesium-host canvas')
  assert.deepEqual(await canvas.evaluate(el => [el.width, el.height]), [1920, 1080])
  await mkdir('test-results', { recursive: true })
  const prefix = 'test-results/s06-' + host.port
  const clip = { x: 0, y: 0, width: 1520, height: screen.height }
  const countTeal = async (screenshot) => page.evaluate(async (image) => {
    const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + image)).blob())
    const imageCanvas = document.createElement('canvas')
    imageCanvas.width = bitmap.width
    imageCanvas.height = bitmap.height
    const context = imageCanvas.getContext('2d')
    context.drawImage(bitmap, 0, 0)
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] >= 80 && pixels[i] <= 88 && pixels[i + 1] >= 237 && pixels[i + 1] <= 247 &&
          pixels[i + 2] >= 216 && pixels[i + 2] <= 225) count++
    }
    bitmap.close()
    return count
  }, screenshot.toString('base64'))
  await mode.selectOption('all')
  await page.waitForTimeout(650)
  const visiblePixels = await countTeal(await page.screenshot({ clip }))
  await page.screenshot({ path: prefix + '-checkpoints.png' })
  await mode.selectOption('hidden')
  await page.waitForTimeout(650)
  const hiddenPixels = await countTeal(await page.screenshot({ clip }))
  assert.ok(visiblePixels - hiddenPixels > 20, 'The teal 3D marker should be visible on the Cesium canvas')

  // Warm the same initial section once, then compare two equal-motion, 1× samples.
  await button('재생').click()
  await page.waitForTimeout(5200)
  await button('초기화').click()
  const fps = {}
  for (const setting of ['hidden', 'all']) {
    await mode.selectOption(setting)
    await button('재생').click()
    fps[setting] = await page.evaluate(() => new Promise(resolve => {
      const start = performance.now()
      let previous = start
      let count = 0
      let maxMs = 0
      let over100 = 0
      function sample(now) {
        if (now > previous) {
          const interval = now - previous
          count++
          maxMs = Math.max(maxMs, interval)
          over100 += Number(interval >= 100)
        }
        previous = now
        if (now - start < 5000) requestAnimationFrame(sample)
        else resolve({ fps: +(count * 1000 / (now - start)).toFixed(1), maxMs: +maxMs.toFixed(1), over100 })
      }
      requestAnimationFrame(sample)
    }))
    await button('초기화').click()
  }

  await mode.selectOption('focus')
  await button('다음 지점').click()
  await wait('현재 지점', '공원 산책로')
  await wait('다음 체크포인트', '중앙 경유점')
  await button('다음 지점').click()
  await wait('도달·통과 / 전체', '3 / 5')
  await button('이전 지점').click()
  await wait('현재 지점', '공원 산책로')
  await slider.press('Home')
  await wait('도달·통과 / 전체', '1 / 5')
  await page.getByLabel('재생 구간').selectOption('inland-2')
  await button('구간 재생').click()
  await wait('도달·통과 / 전체', '1 / 3')
  await slider.press('End')
  await wait('도달·통과 / 전체', '3 / 3')
  await wait('현재 지점', '북쪽 잔디밭')

  await button('초기화').click()
  await page.getByLabel('이륙 연출').check()
  await page.getByLabel('착륙 연출').check()
  await button('진단').click()
  await wait('시각적 단계', '출발 지상')
  await button('재생').click({ trial: true })
  await page.waitForTimeout(2800)
  const departureQueue = await field('지형·영상 / 건물 대기').innerText()
  await page.screenshot({ path: prefix + '-land-departure.png' })
  await page.getByLabel('배속').selectOption('60')
  await button('재생').click()
  await wait('시각적 단계', '이륙 연출')
  await wait('시각적 단계', '착륙 연출')
  await wait('시각적 단계', '도착 지상')
  await wait('도달·통과 / 전체', '5 / 5')
  await page.waitForTimeout(2800)
  const arrivalQueue = await field('지형·영상 / 건물 대기').innerText()
  await page.screenshot({ path: prefix + '-land-arrival.png' })
  await button('설정').click()
  await plan.selectOption('synthetic-lakefront')
  await wait('현재 지점', '가상 출발지')
  assert.equal(await page.getByText('남쪽 잔디밭', { exact: true }).count(), 0)
  assert.equal(await canvas.count(), 1)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ port: host.port, screen, visiblePixels, hiddenPixels, fps, departureQueue, arrivalQueue,
    network, consoleErrors, failedRequests, errors }))
} finally {
  await browser.close()
}
