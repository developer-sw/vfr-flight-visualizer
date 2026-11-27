import assert from 'node:assert/strict'
import console from 'node:console'
import process from 'node:process'
import { mkdir } from 'node:fs/promises'
import { URL } from 'node:url'
import { chromium } from 'playwright-core'

const host = new URL(process.argv[2] ?? 'http://localhost:5173')
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  const display = { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport: display, screen: display, deviceScaleFactor: 1 })
  const browserSession = await browser.newBrowserCDPSession()
  const { gpu } = await browserSession.send('SystemInfo.getInfo')
  const pageErrors = []
  const assets = {}
  let httpErrors = 0
  let networkErrors = 0
  let consoleErrors = 0
  page.on('pageerror', (error) => pageErrors.push(error.name))
  page.on('response', (response) => {
    const url = new URL(response.url())
    const id = url.pathname.match(/^\/v1\/assets\/(1|2|96188)\/endpoint$/)?.[1]
    if (url.hostname === 'api.cesium.com' && id) assets[id] = response.status()
    if (response.status() >= 400) httpErrors++
  })
  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') networkErrors++
  })
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors++ })
  await page.goto(new URL('/?mode=pilot', host).href, { waitUntil: 'domcontentloaded' })
  const button = name => page.getByRole('button', { name, exact: true })
  const field = name => page.getByText(name, { exact: true }).locator('..').locator('dd')
  const wait = (name, value) => field(name).filter({ hasText: value }).waitFor({ timeout: 20000 })
  const phase = value => wait('시각적 단계', value)
  const slider = page.getByRole('slider')
  const height = async name => Number.parseFloat(await field(name).innerText())
  const checkGround = async () => {
    const camera = await height('카메라 타원체 높이')
    const terrain = await height('지형 타원체 높이')
    assert.ok(Math.abs(camera - terrain - 2.5) < 0.11)
    return { camera, terrain }
  }

  await button('전체화면').click()
  const canvas = page.locator('.cesium-host canvas')
  assert.equal(await canvas.count(), 1)
  assert.deepEqual(await canvas.evaluate(element => [element.width, element.height]), [1920, 1080])
  await button('설정').click()
  await page.getByLabel('이륙 연출').check()
  await page.getByLabel('착륙 연출').check()
  await button('진단').click()
  await phase('출발 지상')
  await button('재생').click({ trial: true })
  const departure = await checkGround()
  await wait('건물 타일 관측', '렌더링 확인')
  const groundQueue = await field('지형·영상 / 건물 대기').innerText()
  await mkdir('test-results', { recursive: true })
  await page.screenshot({ path: 'test-results/s05-' + host.port + '-departure.png' })

  await page.evaluate(() => {
    // Playwright serializes this closure in the browser.
    /* global document, requestAnimationFrame, window */
    const get = name => [...document.querySelectorAll('dt')].find(el => el.textContent === name)?.nextElementSibling?.textContent
    const measured = new Map()
    let last
    let lastPhase
    let active = true
    function sample(now) {
      if (!active) return
      const current = get('시각적 단계')
      if (current && current === lastPhase && last !== undefined && get('상태') === '재생 중') {
        const row = measured.get(current) ?? { count: 0, ms: 0, maxMs: 0, over100: 0, maxQueue: 0, minRenderFps: Infinity }
        const interval = now - last
        row.count++
        row.ms += interval
        row.maxMs = Math.max(row.maxMs, interval)
        row.over100 += Number(interval >= 100)
        row.maxQueue = Math.max(row.maxQueue, Number.parseInt(get('지형·영상 / 건물 대기'), 10) || 0)
        row.minRenderFps = Math.min(row.minRenderFps, Number.parseInt(get('FPS'), 10) || Infinity)
        measured.set(current, row)
      }
      last = now
      lastPhase = current
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
    window.finishPresentationMetrics = () => {
      active = false
      return Object.fromEntries([...measured].map(([key, row]) => [key, {
        average: +(row.count * 1000 / row.ms).toFixed(1),
        maxMs: +row.maxMs.toFixed(1), over100: row.over100, maxQueue: row.maxQueue,
        minRenderFps: row.minRenderFps,
      }]))
    }
  })

  await page.getByLabel('배속').selectOption('60')
  await button('재생').click()
  await phase('이륙 연출')
  assert.equal(await slider.inputValue(), '0')
  await button('일시정지').click()
  const heldHeight = await height('카메라 타원체 높이')
  const beforeLook = await field('방위 / 피치').innerText()
  await page.mouse.move(500, 420)
  await page.mouse.down()
  await page.mouse.move(625, 460, { steps: 6 })
  await page.mouse.up()
  await field('방위 / 피치').filter({ hasNotText: beforeLook }).waitFor()
  assert.equal(await height('카메라 타원체 높이'), heldHeight)
  assert.equal(await slider.inputValue(), '0')
  await button('정면 복귀').click()
  await page.waitForFunction((expected) => {
    const label = [...document.querySelectorAll('dt')].find(el => el.textContent === '방위 / 피치')
    const angles = label?.nextElementSibling?.textContent?.split('/').map(Number.parseFloat) ?? []
    const [heading, pitch] = expected.split('/').map(Number.parseFloat)
    const headingError = Math.abs(((angles[0] - heading + 540) % 360) - 180)
    return headingError <= 0.2 && Math.abs(angles[1] - pitch) <= 0.2
  }, beforeLook, { timeout: 8000 })
  await button('재개').click()
  await phase('계획 경로')
  await phase('착륙 연출')
  assert.equal(await slider.inputValue(), '330')
  await phase('도착 지상')
  await wait('상태', '완료')
  const arrival = await checkGround()
  assert.equal(await field('카메라 위도·경도').innerText(), '41.888000, -87.615000')
  const metrics = await page.evaluate(() => window.finishPresentationMetrics())
  await page.screenshot({ path: 'test-results/s05-' + host.port + '-arrival.png' })
  assert.deepEqual(await checkGround(), arrival)
  const arrivalQueue = await field('지형·영상 / 건물 대기').innerText()

  await button('재생').click()
  await phase('이륙 연출')
  await button('초기화').click()
  await phase('출발 지상')
  assert.equal(await slider.inputValue(), '0')
  await slider.press('End')
  await phase('도착 지상')
  assert.deepEqual(await checkGround(), arrival)
  await button('설정').click()
  await page.getByLabel('재생 구간').selectOption('demo-leg-2')
  await button('구간 재생').click()
  await button('진단').click()
  await phase('계획 경로')
  await wait('현재 구간', 'demo-leg-2')
  await slider.press('End')
  await wait('상태', '완료')
  await phase('계획 경로')
  assert.equal(await height('카메라 타원체 높이'), 270.8)
  assert.equal(await canvas.count(), 1)
  assert.deepEqual(assets, { 1: 200, 2: 200, 96188: 200 })
  assert.deepEqual(pageErrors, [])
  console.log(JSON.stringify({ port: host.port, gpu: gpu.auxAttributes?.glRenderer,
    display, metrics, groundQueue, arrivalQueue, departure, arrival, assets, httpErrors, networkErrors, consoleErrors, pageErrors }))
} finally {
  await browser.close()
}
