/* global document, window, performance, sessionStorage, structuredClone */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'
import console from 'node:console'
import { chromium } from 'playwright-core'
import { enterFullscreen, measureFrames } from './test-pilot-integration.mjs'

const variant = process.argv[2] ?? 'balanced'
assert.ok(['before', 'performance', 'balanced', 'quality'].includes(variant))
const suite = process.argv[3] ?? 'all'
const stationId = process.argv[4]
assert.ok(['all', 'playback', 'preferences', 'stations', 'ground', 'sky', 'pacing'].includes(suite))
const prefix = 'test-results/' + (['sky', 'pacing'].includes(suite) ? 's14-' : 's13-') + variant + '-' + suite + (stationId ? '-' + stationId : '')
const viewport = { width: 1920, height: 1080 }
const base = 'http://localhost:4173/?mode=pilot&plan='
const browser = await chromium.launch({ channel: 'chrome', headless: false })
const result = { variant, suite, chrome: browser.version(), loading: [], playback: [], views: [], errors: {} }
const button = (page, name) => page.getByRole('button', { name, exact: true })
const field = (page, name) => page.getByText(name, { exact: true }).locator('..').locator('dd')
const save = () => writeFile(prefix + '.json', JSON.stringify(result, null, 2))
const responseTimes = new WeakMap()
async function context() {
  const ctx = await browser.newContext({ viewport, screen: viewport, deviceScaleFactor: 1 })
  if (variant !== 'before') await ctx.addInitScript(value => {
    window.localStorage.setItem('vfr-render-quality', value)
  }, variant)
  return ctx
}
async function ready(page, cache) {
  const notice = page.getByRole('region', { name: '초기 지도 준비' })
  try {
    await notice.locator('xpath=self::*[@data-map-state="ready"]').waitFor({ timeout: 120000 })
  } catch (error) {
    await page.screenshot({ path: prefix + '-' + cache + '-timeout.png' })
    result.timeout = { cache, state: await notice.getAttribute('data-map-state', { timeout: 1000 }).catch(() => null),
      text: await page.locator('main').innerText() }
    throw error
  }
  const timings = responseTimes.get(page).splice(0).sort((a, b) => a - b)
  result.loading.push({ cache, ms: Number(await notice.getAttribute('data-map-ms')),
    navigationMs: Math.round(await page.evaluate(() => performance.now())), readings: await notice.innerText(),
    remoteCompletions: timings.length, remoteRequestP95Ms: timings.length ? Math.round(timings[Math.ceil(timings.length * 0.95) - 1]) : null })
  await save()
}
function observe(page) {
  const timings = []
  responseTimes.set(page, timings)
  page.on('requestfinished', r => {
    if (!r.url().startsWith('https://')) return
    const { requestStart, responseEnd } = r.timing()
    if (responseEnd >= requestStart && requestStart >= 0) timings.push(responseEnd - requestStart)
  })
  const count = key => { result.errors[key] = (result.errors[key] ?? 0) + 1 }
  page.on('response', r => { if (r.status() >= 400) count('HTTP ' + r.status()) })
  page.on('requestfailed', r => count(r.failure()?.errorText ?? 'requestFailed'))
  page.on('pageerror', e => count(e.name))
  page.on('console', m => { if (m.type() === 'error') count('console') })
}
async function runPlayback(page) {
  await enterFullscreen(page)
  await button(page, '발표 모드').click()
  const rate = page.getByRole('combobox', { name: /^배속/ })
  for (const speed of (variant === 'balanced' ? [1, 20, 10, 60] : [1, 20])) {
    await rate.selectOption(String(speed))
    const duration = speed === 60 ? 4000 : 8000
    await button(page, '재생').click()
    await page.waitForTimeout(duration)
    await button(page, '초기화').click()
    for (let run = 0; run < 3; run++) {
      for (const shown of (['balanced', 'before'].includes(variant) && [1, 20].includes(speed) ? [true, false] : [true])) {
        const cockpit = button(page, '조종석 창틀')
        if ((await cockpit.getAttribute('aria-pressed') === 'true') !== shown) await cockpit.click()
        await rate.selectOption(String(speed))
        await button(page, '재생').click()
        const frames = await measureFrames(page, duration)
        assert.ok(Number(await page.getByRole('slider').inputValue()) >= speed * duration / 1000 * 0.88)
        result.playback.push({ speed, shown, run, ...frames })
        await button(page, '초기화').click()
        await save()
      }
    }
  }
  await page.locator('.pilot-ticks button[data-seconds="180"]').click()
  await button(page, '일반 재생').click()
  await capture(page, 'chicago')
}
async function capture(page, id) {
  const cockpit = button(page, '조종석 창틀')
  if (await cockpit.getAttribute('aria-pressed') === 'true') await cockpit.click()
  await button(page, '진단').click()
  const queues = field(page, '지형·영상 / 건물 대기')
  await queues.filter({ hasText: /^0 \/ 0$/ }).waitFor({ timeout: 60000 })
  await page.waitForTimeout(1500)
  await queues.filter({ hasText: /^0 \/ 0$/ }).waitFor({ timeout: 30000 })
  const diag = await page.getByRole('complementary', { name: '개발자 진단' }).innerText()
  const canvas = await page.locator('.cesium-host canvas').evaluate(c => [c.clientWidth, c.clientHeight, c.width, c.height])
  await button(page, '패널 닫기').click()
  await page.screenshot({ path: prefix + '-' + id + '.png' })
  result.views.push({ id, canvas, diag })
  await save()
}

async function checkPreferences() {
  // Unseeded storage exercises the production change handler and a real navigation.
  const ctx = await browser.newContext({ viewport, screen: viewport, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  observe(page)
  await page.goto(base + 'synthetic-lakefront')
  await ready(page, 'preference-test')
  const settings = () => button(page, '설정').click()
  const select = page.getByRole('combobox', { name: '그래픽 품질' })
  const slider = page.getByRole('slider')
  const rate = page.getByRole('combobox', { name: /^배속/ })
  const canvas = await page.locator('.cesium-host canvas').elementHandle()
  await settings()
  assert.equal(await select.inputValue(), 'balanced')
  await rate.selectOption('10')
  await button(page, '재생').click()
  await select.selectOption('quality')
  await page.waitForFunction(() => document.querySelector('.cesium-host canvas').width === 2208)
  await field(page, '상태').filter({ hasText: '재생 중' }).waitFor()
  await button(page, '일시정지').click()
  const held = await slider.inputValue()
  const passed = await field(page, '도달·통과 / 전체').innerText()
  await select.selectOption('performance')
  await page.waitForFunction(() => document.querySelector('.cesium-host canvas').width === 1632)
  assert.equal(await slider.inputValue(), held)
  assert.equal(await rate.inputValue(), '10')
  assert.equal(await field(page, '도달·통과 / 전체').innerText(), passed)
  assert.ok(await canvas.evaluate(c => c === document.querySelector('.cesium-host canvas')))
  await page.reload()
  await settings()
  assert.equal(await select.inputValue(), 'performance')
  await select.selectOption('balanced')
  await button(page, '패널 닫기').click()
  await ready(page, 'after-preference')
  await button(page, '발표 모드').click()
  result.layouts = []
  for (const [width, height] of [[1280, 720], [2560, 1440]]) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(w => document.querySelector('.cesium-host canvas').width === w, width)
    const box = await page.locator('.pilot-console').boundingBox()
    assert.ok(Math.abs(box.x + box.width / 2 - width / 2) <= 2 && box.y + box.height <= height)
    await button(page, '재생').click()
    const frames = await measureFrames(page, 4000)
    await button(page, '초기화').click()
    result.layouts.push({ width, height, frames })
    await page.screenshot({ path: prefix + '-' + width + '.png' })
  }
  await ctx.close()
}
// Independent stationary viewpoints. The second point only sets the synthetic camera's north heading.
const stations = [
  ['coast', 36.594474, 126.295798, 55], ['rural', 36.061814, 127.555361, 245],
  ['mountain', 36.345, 127.207, 890], ['reservoir', 36.465, 127.487, 215],
  ['urban', 37.554, 126.974, 255],
]
try {
  await mkdir('test-results', { recursive: true })
  const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo')
  result.renderer = gpu.auxAttributes?.glRenderer
  if (suite === 'pacing') {
    const ctx = await context()
    const page = await ctx.newPage()
    await page.bringToFront()
    await page.setContent('<title>S14 프레임 측정</title><h1>Chrome 프레임 간격 측정 중</h1><p>기준 화면을 측정한 뒤 가상 계획의 실제 지도로 자동 전환합니다.</p>' +
      '<button>전체화면</button><div style="background:teal;width:60px;height:60px"></div>')
    await page.locator('button').evaluate(b => { b.onclick = () => document.documentElement.requestFullscreen() })
    await enterFullscreen(page)
    await page.locator('div').evaluate(box => {
      function move(now) {
        box.style.transform = 'translateX(' + (now / 5 % 500) + 'px)'
        window.requestAnimationFrame(move)
      }
      window.requestAnimationFrame(move)
    })
    result.control = await measureFrames(page, 10000)
    const glAvailable = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 1920
      canvas.height = 1080
      document.body.append(canvas)
      const gl = canvas.getContext('webgl2')
      if (!gl) return false
      function draw(now) {
        gl.clearColor(0, 0.35, 0.4 + Math.sin(now / 1000) * 0.1, 1)
        gl.clear(gl.COLOR_BUFFER_BIT)
        window.requestAnimationFrame(draw)
      }
      window.requestAnimationFrame(draw)
      return true
    })
    if (glAvailable) result.webglControl = await measureFrames(page, 10000)
    observe(page)
    await page.goto(base + 'synthetic-lakefront')
    await ready(page, 'sample')
    await enterFullscreen(page)
    await button(page, '재생').click()
    result.live = await measureFrames(page, 10000)
    await ctx.close()
  }
  if (suite === 'preferences') await checkPreferences()
  if (suite === 'all' || suite === 'playback') {
    for (let i = 0; i < (['before', 'balanced'].includes(variant) ? 3 : 1); i++) {
      const ctx = await context()
      const page = await ctx.newPage()
      observe(page)
      await page.goto(base + 'synthetic-lakefront', { waitUntil: 'domcontentloaded' })
      await ready(page, 'fresh-context')
      await page.reload({ waitUntil: 'domcontentloaded' })
      await ready(page, 'revisit')
      if (!i) await runPlayback(page)
      await ctx.close()
    }
  }
  if (['all', 'stations', 'ground', 'sky'].includes(suite)) {
    const template = JSON.parse(await readFile('public/samples/synthetic-lakefront.json', 'utf8'))
    // The baseline terrain observation at this test site was 25.4 m ellipsoid.
    const viewpoints = ['ground', 'sky'].includes(suite) ? [['ground', 36.594474, 126.295798, 27.9]] : stations
    for (const [id, lat, lon, meters] of viewpoints) {
      if (stationId && stationId !== id) continue
      const ctx = await context()
      const plan = structuredClone(template)
      plan.name = '지도 단일 시점 시험'
      plan.waypoints = [plan.waypoints[0], plan.waypoints.at(-1)].map((p, i) => ({
        ...p, latitude: lat + i * 0.001, longitude: lon,
      }))
      plan.legs = [{ ...plan.legs[0], toWaypointId: plan.waypoints[1].id, altitudeReference: 'ELLIPSOID',
        startAltitude: { value: meters, unit: 'm' }, endAltitude: { value: meters, unit: 'm' } }]
      await ctx.addInitScript(p => sessionStorage.setItem('vfr-applied-plan-v1', JSON.stringify(p)), plan)
      if (suite === 'sky') await ctx.addInitScript(() => {
        document.addEventListener('webglcontextlost', () => {
          sessionStorage.setItem('sky-context-loss', String(Number(sessionStorage.getItem('sky-context-loss')) + 1))
        }, true)
      })
      const page = await ctx.newPage()
      observe(page)
      await page.goto(base + 'custom', { waitUntil: 'domcontentloaded' })
      if (suite === 'sky') {
        await page.locator('.cesium-host canvas').waitFor({ state: 'attached' })
        const region = page.getByRole('region', { name: '초기 지도 준비' })
        result.initialState = await region.count() ? await region.getAttribute('data-map-state') : 'before-notice'
        await page.screenshot({ path: prefix + '-initial.png' })
      }
      await ready(page, id)
      await capture(page, id)
      if (suite === 'sky') {
        const canvas = await page.locator('.cesium-host canvas').elementHandle()
        for (const preset of ['quality', 'performance', 'balanced']) {
          await button(page, '설정').click()
          await page.getByLabel('그래픽 품질').selectOption(preset)
          await button(page, '패널 닫기').click()
          await ready(page, preset)
          await capture(page, preset)
        }
        assert.ok(await canvas.evaluate(c => c === document.querySelector('.cesium-host canvas')))
        await button(page, '재생').click()
        await button(page, '초기화').click()
        await capture(page, 'reset')
        const endpoint = 'https://api.cesium.com/v1/assets/2/endpoint*'
        await page.route(endpoint, route => route.fulfill({ status: 503, body: '{}' }))
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.locator('[data-map-state="failed"]').waitFor()
        await page.unroute(endpoint)
        await button(page, '지도 다시 연결').click()
        await ready(page, 'retry')
        await capture(page, 'retry')
        result.contextsLost = await page.evaluate(() => Number(sessionStorage.getItem('sky-context-loss')))
        assert.equal(result.contextsLost, 0)
      }
      await ctx.close()
    }
  }
  result.completed = true
} finally {
  await save()
  console.log(prefix, result.playback.length, result.views.length)
  await browser.close()
}
