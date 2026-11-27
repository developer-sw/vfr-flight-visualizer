/* global document, getComputedStyle, Image, XMLSerializer */
import assert from 'node:assert/strict'
import console from 'node:console'
import process from 'node:process'
import { mkdir, writeFile } from 'node:fs/promises'
import { URL } from 'node:url'
import { chromium } from 'playwright-core'
import { enterFullscreen, measureFrames, permitPlayback } from './test-pilot-integration.mjs'

const host = new URL(process.argv[2] ?? 'http://localhost:4173')
const variant = process.argv[3] ?? 'redesign'
assert.ok(['baseline', 'r22', 'redesign'].includes(variant))
const prefix = 'test-results/s12-2-' + variant
const sizes = [[1280, 720], [1920, 1080], [2560, 1440]]
const display = { width: 1920, height: 1080 }
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  await mkdir('test-results', { recursive: true })
  const page = await browser.newPage({ viewport: display, screen: display, deviceScaleFactor: 1 })
  const errors = []
  let consoleErrors = 0
  page.on('pageerror', error => errors.push(error.name))
  page.on('console', message => { if (message.type() === 'error') consoleErrors++ })
  const cdp = await browser.newBrowserCDPSession()
  const { gpu } = await cdp.send('SystemInfo.getInfo')
  const button = name => page.getByRole('button', { name, exact: true })
  const field = name => page.getByText(name, { exact: true }).locator('..').locator('dd')
  const cockpit = page.locator('.cockpit-frame')
  const canvas = page.locator('.cesium-host canvas')
  const slider = page.getByRole('slider')
  const rate = page.getByRole('combobox', { name: /^배속/ })
  const setVisible = async visible => {
    if (Boolean(await cockpit.count()) !== visible) await button('조종석 창틀').click()
    assert.equal(await cockpit.count(), Number(visible))
  }

  await page.goto(new URL('/?mode=pilot&plan=synthetic-lakefront', host).href, { waitUntil: 'domcontentloaded' })
  await enterFullscreen(page)
  await page.waitForFunction(() => document.querySelector('.cesium-host canvas')?.width === 1920)
  const preparation = await permitPlayback(page)
  await button('발표 모드').click()
  const advance = async () => {
    await button('재생').click()
    await field('상태').filter({ hasText: '재생 중' }).waitFor()
  }
  await advance()
  await page.waitForTimeout(8500)
  await button('초기화').click()
  const frames = { visible: [], hidden: [] }
  for (const visible of [true, false, false, true, true, false]) {
    await setVisible(visible)
    await advance()
    frames[visible ? 'visible' : 'hidden'].push(await measureFrames(page, 8000))
    assert.ok(Number(await slider.inputValue()) >= 7.75, 'Flight time did not advance during the sample')
    await button('초기화').click()
  }
  await rate.selectOption('20')
  await advance()
  await page.waitForTimeout(8200)
  await button('초기화').click()
  const fastFrames = { visible: [], hidden: [] }
  for (const visible of [true, false, false, true]) {
    await setVisible(visible)
    await rate.selectOption('20')
    await advance()
    fastFrames[visible ? 'visible' : 'hidden'].push(await measureFrames(page, 8000))
    assert.ok(Number(await slider.inputValue()) > 145)
    await button('초기화').click()
  }
  await button('전체화면').click()
  await page.waitForFunction(() => !document.fullscreenElement)
  await setVisible(true)

  const openView = await cockpit.evaluate(async svg => {
    const copy = svg.cloneNode(true)
    copy.setAttribute('width', '160')
    copy.setAttribute('height', '90')
    const image = new Image()
    image.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(copy))
    await image.decode()
    const surface = document.createElement('canvas')
    surface.width = 160
    surface.height = 90
    const ctx = surface.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const transparent = (x, y, w, h) => {
      const pixels = ctx.getImageData(x, y, w, h).data
      let open = 0
      for (let index = 3; index < pixels.length; index += 4) open += Number(pixels[index] === 0)
      return +(open / (w * h)).toFixed(3)
    }
    return { central: transparent(64, 18, 56, 47), lower: transparent(40, 65, 80, 20) }
  })
  assert.equal(openView.central, 1)
  assert.ok(openView.lower > 0.7)

  // An exact timeline mark pins the camera for corresponding before/after captures.
  await page.locator('.pilot-ticks button[data-seconds="180"]').click()
  await page.waitForFunction(() => document.querySelector('#pilot-time')?.value === '180')
  await button('일반 재생').click()
  await button('진단').click()
  await field('지형·영상 / 건물 대기').filter({ hasText: /^0 \/ 0$/ }).waitFor({ timeout: 30000 })
  await field('건물 타일 관측').filter({ hasText: '렌더링 확인' }).waitFor()
  const scene = {
    position: await field('카메라 위도·경도').innerText(),
    altitude: await field('카메라 타원체 높이').innerText(),
    angle: await field('방위 / 피치').innerText(),
    queues: await field('지형·영상 / 건물 대기').innerText(),
  }
  await button('패널 닫기').click()
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(([w, h]) => {
      const el = document.querySelector('.cesium-host canvas')
      return el?.width === w && el.height === h
    }, [width, height])
    for (const mode of ['playback', 'presentation']) {
      if (mode === 'presentation') await button('발표 모드').click()
      const bounds = await page.evaluate(() => {
        const box = selector => {
          const { left, right, top, bottom } = document.querySelector(selector).getBoundingClientRect()
          return { left, right, top, bottom }
        }
        return { header: box('.pilot-header'), summary: box('.pilot-summary'), next: box('.pilot-next'),
          map: box('.pilot-minimap'), console: box('.pilot-console'), canopy: box('.cockpit-frame'),
          viewport: [document.documentElement.scrollWidth, document.documentElement.scrollHeight] }
      })
      assert.deepEqual(bounds.viewport, [width, height])
      for (const region of [bounds.header, bounds.summary, bounds.next, bounds.map, bounds.console, bounds.canopy]) {
        assert.ok(region.left >= 0 && region.top >= 0 && region.right <= width && region.bottom <= height, JSON.stringify(bounds))
      }
      assert.ok(bounds.header.bottom < bounds.summary.top && bounds.summary.right < bounds.next.left)
      assert.ok(bounds.summary.bottom < bounds.map.top && bounds.map.bottom < bounds.console.top)
      assert.ok(bounds.next.bottom < bounds.console.top)
      assert.equal(await cockpit.evaluate(svg => getComputedStyle(svg).pointerEvents), 'none')
      assert.equal(await cockpit.getAttribute('aria-hidden'), 'true')
      if (variant !== 'baseline') {
        const panel = await cockpit.locator('[data-instrument-panel]').boundingBox()
        assert.ok(panel && panel.x + panel.width < width * 0.47 && panel.y > height * 0.61)
        assert.ok(panel.y > bounds.map.bottom)
        const faces = await cockpit.locator('[data-instrument-panel] circle').evaluateAll(circles =>
          Math.max(...circles.map(circle => circle.getBoundingClientRect().bottom)))
        assert.ok(faces < bounds.console.top, JSON.stringify({ faces, consoleTop: bounds.console.top, width, mode }))
        if (variant === 'redesign' && width >= 1500) assert.ok(panel.x + panel.width < bounds.console.left)
      }
      await page.screenshot({ path: prefix + '-' + width + '-' + mode + '.png' })
    }
    if (width === 1920 && variant !== 'baseline') {
      await setVisible(false)
      await page.screenshot({ path: prefix + '-1920-hidden.png' })
      await setVisible(true)
    }
    await button('일반 재생').click()
  }

  if (variant !== 'baseline') {
    await page.setViewportSize(display)
    await button('진단').click()
    const angle = await field('방위 / 피치').innerText()
    const coordinates = await field('카메라 위도·경도').innerText()
    const alt = await field('카메라 타원체 높이').innerText()
    // Pick the panel itself. The scene canvas must receive the pointer through the SVG.
    const point = await cockpit.locator('[data-instrument-panel]').evaluate(panel => {
      const box = panel.getBoundingClientRect()
      const x = Math.round(box.left + box.width * 0.5)
      const y = Math.round(box.top + 8)
      return { x, y, canvas: document.elementFromPoint(x, y)?.matches('.cesium-host canvas') }
    })
    assert.ok(point.canvas)
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    await page.mouse.move(point.x + 100, point.y - 30, { steps: 6 })
    await page.mouse.up()
    await field('방위 / 피치').filter({ hasNotText: angle }).waitFor()
    assert.equal(await field('카메라 위도·경도').innerText(), coordinates)
    assert.equal(await field('카메라 타원체 높이').innerText(), alt)
    assert.equal(await slider.inputValue(), '180')
    await button('정면 복귀').click()
    await field('방위 / 피치').filter({ hasText: angle }).waitFor()
  }
  assert.equal(await canvas.count(), 1)
  assert.deepEqual(errors, [])
  const result = { variant, chrome: browser.version(), gpu: gpu.auxAttributes?.glRenderer,
    sizes, preparation, frames, fastFrames, scene, openView, errors, consoleErrors }
  await writeFile(prefix + '.json', JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result))
} finally {
  await browser.close()
}
