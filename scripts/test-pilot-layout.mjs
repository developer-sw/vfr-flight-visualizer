/* global document, requestAnimationFrame, performance, getComputedStyle */
import assert from 'node:assert/strict'
import console from 'node:console'
import process from 'node:process'
import { mkdir } from 'node:fs/promises'
import { URL } from 'node:url'
import { chromium } from 'playwright-core'

const host = new URL(process.argv[2] ?? 'http://localhost:4173')
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  const screen = { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport: screen, screen, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  const cdp = await browser.newBrowserCDPSession()
  const { gpu } = await cdp.send('SystemInfo.getInfo')
  await mkdir('test-results', { recursive: true })
  await page.goto(new URL('/?mode=pilot', host).href, { waitUntil: 'domcontentloaded' })
  const button = name => page.getByRole('button', { name, exact: true })
  const slider = page.getByRole('slider')
  const canvas = page.locator('.cesium-host canvas')
  const field = name => page.getByText(name, { exact: true }).locator('..').locator('dd')
  const state = name => field('상태').filter({ hasText: name }).waitFor()
  const screenShot = name => page.screenshot({ path: 'test-results/s08-' + host.port + '-' + name + '.png' })
  const blur = () => page.evaluate(() => document.activeElement?.blur())
  await button('재생').click({ trial: true })
  assert.equal(await field('계획 고도').innerText(), '950 ft AMSL')
  const ticks = await page.locator('.pilot-ticks button').evaluateAll(elements =>
    elements.map(element => ({ seconds: Number(element.dataset.seconds), ratio: Number.parseFloat(element.style.left) })))
  assert.deepEqual(ticks.map(tick => tick.seconds).filter(t => t === 0 || t === 180 || t === 330), [0, 180, 330])
  for (const tick of ticks) assert.ok(Math.abs(tick.ratio - tick.seconds / 330 * 100) < 0.0002)
  await button('진단').click()
  await field('건물 타일 관측').filter({ hasText: '렌더링 확인' }).waitFor()
  const orientation = await field('방위 / 피치').innerText()
  await page.mouse.move(560, 420)
  await page.mouse.down()
  await page.mouse.move(675, 452, { steps: 6 })
  await page.mouse.up()
  await field('방위 / 피치').filter({ hasNotText: orientation }).waitFor()
  await button('정면 복귀').click()
  await field('방위 / 피치').filter({ hasText: orientation }).waitFor()
  await button('패널 닫기').click()
  await blur()
  await page.keyboard.press('f')
  await page.waitForFunction(() => !!document.fullscreenElement)
  await page.waitForFunction(() => document.querySelector('.cesium-host canvas')?.width === 1920)

  // FHD capture with settled imagery, using the same route and camera for both runs.
  await button('재생').click()
  await page.waitForTimeout(5200)
  await button('초기화').click()
  const results = {}
  for (const visible of [false, true]) {
    if ((await page.locator('.cockpit-frame').count() === 1) !== visible) await button('조종석 창틀').click()
    assert.equal(await page.locator('.cockpit-frame').count(), Number(visible))
    await button('재생').click()
    results[visible ? 'visible' : 'hidden'] = await page.evaluate(() => new Promise(resolve => {
      const start = performance.now()
      let prior = start, frames = 0, maxMs = 0, over100 = 0
      function measure(now) {
        if (now > prior) {
          frames++
          maxMs = Math.max(maxMs, now - prior)
          over100 += Number(now - prior >= 100)
        }
        prior = now
        if (now - start < 5000) requestAnimationFrame(measure)
        else resolve({ fps: +(frames * 1000 / (now - start)).toFixed(1), maxMs: +maxMs.toFixed(1), over100 })
      }
      requestAnimationFrame(measure)
    }))
    await button('초기화').click()
  }

  await screenShot('playback')
  await button('진단').click()
  await screenShot('diagnostics')
  await button('패널 닫기').click()
  await button('발표 모드').click()
  assert.equal(await button('진단').count(), 0)
  assert.equal(await button('설정').count(), 0)
  const credit = await page.locator('.cesium-widget-credits a:visible').first().boundingBox()
  assert.ok(credit && credit.y + credit.height <= screen.height)
  assert.ok(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.cesium-widget-credits') !== null,
    { x: credit.x + credit.width / 2, y: credit.y + credit.height / 2 }))
  assert.equal(await page.locator('.cockpit-frame').evaluate(element => getComputedStyle(element).pointerEvents), 'none')
  await screenShot('presentation')
  await blur()
  await page.keyboard.press('h')
  assert.equal(await page.locator('.cockpit-frame, .pilot-hud').count(), 0)
  await page.keyboard.press('h')
  assert.equal(await page.locator('.cockpit-frame, .pilot-hud').count(), 2)
  await page.keyboard.press('ArrowRight')
  assert.equal(Number(await slider.inputValue()), 180)
  await slider.focus()
  await page.keyboard.press('r')
  assert.equal(Number(await slider.inputValue()), 180)
  await blur()
  await page.keyboard.press('ArrowLeft')
  assert.equal(Number(await slider.inputValue()), 0)
  await page.keyboard.press('Space')
  await state('재생 중')
  await page.keyboard.press('Space')
  await state('일시정지')
  await page.keyboard.press('r')
  await state('준비')
  await page.keyboard.press('f')
  await page.waitForFunction(() => !document.fullscreenElement)
  assert.equal(await canvas.count(), 1)

  const sizes = []
  for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440]]) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(([w, h]) => {
      const canvas = document.querySelector('.cesium-host canvas')
      return canvas?.width === w && canvas.height === h
    }, [width, height])
    for (const toggle of ['일반 재생', '발표 모드']) {
      await button(toggle).click()
      const bounds = await page.evaluate(() => {
        const box = selector => {
          const rect = document.querySelector(selector).getBoundingClientRect()
          return [Math.round(rect.left), Math.round(rect.top), Math.round(rect.right), Math.round(rect.bottom)]
        }
        return { page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
          header: box('.pilot-header'), console: box('.pilot-console'), hud: box('.pilot-hud') }
      })
      assert.deepEqual(bounds.page, [width, height])
      for (const region of [bounds.header, bounds.console, bounds.hud]) {
        assert.ok(region[0] >= 0 && region[1] >= 0 && region[2] <= width && region[3] <= height)
      }
    }
    sizes.push([width, height])
  }
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ port: host.port, gpu: gpu.auxAttributes?.glRenderer, ticks, results, sizes, errors }))
} finally {
  await browser.close()
}
