/* global document, performance, requestAnimationFrame */
import assert from 'node:assert/strict'
import console from 'node:console'
import { URL } from 'node:url'

const buttonOn = (page, name) => page.getByRole('button', { name, exact: true })
const fieldOn = (page, name) => page.getByText(name, { exact: true }).locator('..').locator('dd')

async function inspectMap(page, regionName) {
  const region = page.getByRole('region', { name: regionName })
  await region.locator('xpath=self::*[@data-map-state!="loading"]').waitFor({ timeout: 22000 })
  return { state: await region.getAttribute('data-map-state'),
    milliseconds: Number(await region.getAttribute('data-map-ms')), details: await region.innerText() }
}

export async function permitPlayback(page) {
  const result = await inspectMap(page, '초기 지도 준비')
  assert.notEqual(result.state, 'failed', JSON.stringify(result))
  if (result.state === 'partial') {
    try { await buttonOn(page, '지도 확인 후 계속').click({ timeout: 6000 }) }
    catch (error) {
      const latest = await inspectMap(page, '초기 지도 준비')
      if (latest.state !== 'ready') throw error
    }
  }
  return result
}

export function measureFrames(page, milliseconds) {
  return page.evaluate(duration => new Promise(resolve => {
    const start = performance.now()
    let previous = start
    let frames = 0
    let maxMs = 0
    let over100 = 0
    const intervals = []
    function sample(now) {
      if (now > previous) {
        const frame = now - previous
        frames++
        intervals.push(frame)
        maxMs = Math.max(maxMs, frame)
        over100 += Number(frame >= 100)
      }
      previous = now
      if (now - start < duration) requestAnimationFrame(sample)
      else {
        intervals.sort((a, b) => a - b)
        const percentile = p => +intervals[Math.ceil(p * intervals.length) - 1].toFixed(1)
        resolve({ fps: +(frames * 1000 / (now - start)).toFixed(1), maxMs: +maxMs.toFixed(1),
          p95: percentile(0.95), p99: percentile(0.99), over100 })
      }
    }
    requestAnimationFrame(sample)
  }), milliseconds)
}

export async function enterFullscreen(page) {
  const control = buttonOn(page, '전체화면')
  for (let attempt = 0; attempt < 2 && await control.getAttribute('aria-pressed') !== 'true'; attempt++) {
    await page.bringToFront()
    await control.click()
    try {
      await page.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 2000 })
      return
    } catch (error) {
      if (attempt === 1) throw error
    }
  }
  assert.ok(await page.evaluate(() => !!document.fullscreenElement))
}

export async function verifyIntegration({ page, browser, host, plan, preparation, output = 'test-results' }) {
  const cdp = await browser.newBrowserCDPSession()
  const { gpu } = await cdp.send('SystemInfo.getInfo')
  const url = mode => new URL('/?mode=' + mode, host).href
  const screenshot = name => page.screenshot({ path: output + '/s10-' + host.port + '-' + name + '.png' })
  const button = name => buttonOn(page, name)
  const field = name => fieldOn(page, name)
  const state = name => field('상태').filter({ hasText: name }).waitFor()
  const mini = page.getByRole('figure', { name: '전체 경로 미니맵' })
  const slider = page.getByRole('slider')
  const position = mini.locator('.mini-position')
  const rate = page.getByRole('combobox', { name: /^배속/ })
  const synchronized = async (elapsed, visit) => {
    assert.equal(Number(await slider.inputValue()), elapsed)
    assert.equal(Number(await position.getAttribute('data-elapsed')), elapsed)
    assert.equal(Number(await mini.locator('[data-state=current]').getAttribute('data-visit')), visit)
  }
  const arrival = await inspectMap(page, '도착 지도 준비')
  const arrivalQueues = await field('지형·영상 / 건물 대기').innerText()
  let lateArrival
  if (arrival.state !== 'ready') {
    const deadline = Date.now() + 15000
    do {
      await page.waitForTimeout(500)
      lateArrival = await inspectMap(page, '도착 지도 준비')
    } while (lateArrival.state !== 'ready' && Date.now() < deadline)
  }
  await synchronized(81, 3)
  assert.equal(await position.getAttribute('data-heading'), '270.0')
  assert.equal(await field('계획 속도').innerText(), '미제공')
  await screenshot('arrival')
  await button('패널 닫기').click()
  for (let i = 0; i < 2; i++) {
    await button('이전 지점').click()
    await synchronized(45, 2)
    await button('다음 지점').click()
    await synchronized(81, 3)
  }
  await slider.focus()
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Home')
    await synchronized(0, 0)
    await page.keyboard.press('End')
    await synchronized(81, 3)
  }
  await page.keyboard.press('Home')
  await synchronized(0, 0)
  assert.equal(await field('계획 속도').innerText(), '25 kt')
  await button('설정').click()
  await page.getByLabel('재생 구간').selectOption(plan.legs[1].id)
  await rate.selectOption('1')
  await button('구간 재생').click()
  await button('일시정지').click()
  await state('일시정지')
  const held = await slider.inputValue()
  assert.ok(Math.abs(Number(held) - Number(await position.getAttribute('data-elapsed'))) < 1e-6)
  assert.equal(await mini.locator('[data-state=current]').getAttribute('data-visit'), '2')
  await page.waitForTimeout(400)
  assert.equal(await slider.inputValue(), held)
  await button('재개').click()
  await state('재생 중')
  await rate.selectOption('60')
  await state('완료')
  await synchronized(81, 3)
  await button('재생').click()
  await state('재생 중')
  await button('초기화').click()
  await synchronized(0, 0)
  await button('패널 닫기').click()
  await enterFullscreen(page)
  await button('발표 모드').click()
  await button('조종석 창틀').click()
  assert.equal(await page.locator('.cockpit-frame').count(), 0)
  await button('조종석 창틀').click()
  assert.equal(await page.locator('.cockpit-frame').count(), 1)
  await screenshot('fhd-presentation')
  await button('전체화면').click()
  await page.waitForFunction(() => !document.fullscreenElement)

  const s14 = output.endsWith('s14-integration')
  const sizes = s14 ? [[1280, 720], [1920, 1080], [2560, 1440]] : [[1920, 1080], [2560, 1440]]
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    for (const mode of ['일반 재생', '발표 모드']) {
      await button(mode).click()
      const layout = await page.evaluate(() => {
        const bounds = selector => {
          const { left, top, right, bottom } = document.querySelector(selector).getBoundingClientRect()
          return { left, top, right, bottom }
        }
        return { header: bounds('.pilot-header'), console: bounds('.pilot-console'),
          main: bounds('.pilot-summary'), next: bounds('.pilot-next'), map: bounds('.pilot-minimap'),
          page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight] }
      })
      assert.deepEqual(layout.page, [width, height])
      for (const box of [layout.header, layout.console, layout.main, layout.next, layout.map]) {
        assert.ok(box.top >= 0 && box.left >= 0 && box.right <= width && box.bottom <= height, JSON.stringify(layout))
      }
      assert.ok(layout.header.bottom < layout.main.top && layout.main.bottom < layout.map.top)
      assert.ok(layout.map.bottom < layout.console.top && layout.next.bottom < layout.console.top)
      assert.ok(layout.main.right <= layout.next.left)
      if (s14 && width === 1280) await screenshot('720-' + (mode === '일반 재생' ? 'normal' : 'presentation'))
    }
  }
  await screenshot('qhd-presentation')

  const originalCanvas = await page.locator('.cesium-host canvas').elementHandle()
  await button('일반 재생').click()
  for (const [id, title] of [['synthetic-inland', '가상 육상 경로'], ['custom', plan.name]]) {
    await button('설정').click()
    await page.getByLabel('가상 계획').selectOption(id)
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    await button('패널 닫기').click()
    await permitPlayback(page)
    await button('재생').click()
    await state('재생 중')
    await button('일시정지').click()
    await state('일시정지')
    assert.ok(await originalCanvas.evaluate(canvas => canvas === document.querySelector('.cesium-host canvas')))
  }
  await originalCanvas.dispose()

  // Measure warmed playback on an existing real-map sample using comparable route positions.
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto(url('pilot'), { waitUntil: 'domcontentloaded' })
  await enterFullscreen(page)
  await page.waitForFunction(() => document.querySelector('.cesium-host canvas')?.width === 1920)
  const samplePreparation = await permitPlayback(page)
  if (s14) {
    const credit = page.locator('.cesium-widget-credits a:visible').first()
    assert.ok(await credit.evaluate(link => {
      const {x,y,width,height} = link.getBoundingClientRect()
      return link.contains(document.elementFromPoint(x + width/2, y + height/2))
    }), 'Visible and clickable map attribution')
    await button('진단').click()
    const reading = field('방위 / 피치')
    const heading = await reading.innerText()
    await page.mouse.move(560, 420)
    await page.mouse.down()
    await page.mouse.move(675, 452, { steps: 6 })
    await page.mouse.up()
    await reading.filter({ hasNotText: heading }).waitFor()
    await button('정면 복귀').click()
    await reading.filter({ hasText: heading }).waitFor()
    await button('패널 닫기').click()
    await button('설정').click()
    await button('재생').click()
    await page.getByLabel('그래픽 품질').selectOption('performance')
    await page.waitForFunction(() => document.querySelector('.cesium-host canvas').width === 1632)
    await page.getByLabel('그래픽 품질').selectOption('quality')
    await page.waitForFunction(() => document.querySelector('.cesium-host canvas').width === 2208)
    await state('재생 중')
    await page.getByLabel('그래픽 품질').selectOption('balanced')
    await button('초기화').click()
    await button('패널 닫기').click()
  }
  await rate.selectOption('1')
  await button('재생').click()
  await page.waitForTimeout(5300)
  await button('초기화').click()
  const fps = {}
  for (const visible of [false, true]) {
    if ((await mini.count() === 1) !== visible) await button('미니맵').click()
    assert.equal(await mini.count(), Number(visible))
    await button('재생').click()
    fps[visible ? 'oneXVisible' : 'oneXHidden'] = await measureFrames(page, 5000)
    await button('초기화').click()
  }
  await rate.selectOption('20')
  await button('재생').click()
  fps.twentyXVisible = await measureFrames(page, 5000)
  await button('초기화').click()
  await button('전체화면').click()

  // Inject a local test failure for only the imagery bootstrap request, then restore the real provider.
  const recoveryPage = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const recoveryErrors = { javascript:0, console:0, http:0, failedRequests:0 }
  recoveryPage.on('pageerror', () => recoveryErrors.javascript++)
  recoveryPage.on('console', msg => { if (msg.type()==='error') recoveryErrors.console++ })
  recoveryPage.on('response', response => { if (response.status()>=400) recoveryErrors.http++ })
  recoveryPage.on('requestfailed', () => recoveryErrors.failedRequests++)
  const aerialEndpoint = 'https://api.cesium.com/v1/assets/2/endpoint*'
  let failedRequests = 0
  await recoveryPage.route(aerialEndpoint, route => { failedRequests++; return route.fulfill({ status: 503, body: '{}' }) })
  await recoveryPage.goto(url('pilot'), { waitUntil: 'domcontentloaded' })
  const failure = await inspectMap(recoveryPage, '초기 지도 준비')
  assert.equal(failure.state, 'failed')
  assert.ok(failedRequests > 0)
  assert.equal(await buttonOn(recoveryPage, '재생').isDisabled(), true)
  await buttonOn(recoveryPage, '설정').click()
  await recoveryPage.getByLabel('이륙 연출').check()
  await buttonOn(recoveryPage, '패널 닫기').click()
  await recoveryPage.unroute(aerialEndpoint)
  let delayedBootstrap
  if (output.includes('/s14-p/')) {
    await recoveryPage.route(aerialEndpoint, async route => {
      const start = Date.now()
      await recoveryPage.waitForTimeout(1500)
      delayedBootstrap = { heldMs: Date.now()-start, playDisabled: await buttonOn(recoveryPage, '재생').isDisabled() }
      await route.continue()
    }, {times:1})
  }
  await Promise.all([
    recoveryPage.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    buttonOn(recoveryPage, '지도 다시 연결').click(),
  ])
  const recovery = await permitPlayback(recoveryPage)
  if (output.includes('/s14-p/')) assert.equal(delayedBootstrap?.playDisabled, true)
  await fieldOn(recoveryPage, '시각적 단계').filter({ hasText: '출발 지상' }).waitFor()
  await buttonOn(recoveryPage, '재생').click({ trial: true })
  assert.equal(await recoveryPage.locator('.cesium-host canvas').count(), 1)
  let arrivalReconnect
  if (s14) {
    let failed = 0
    recoveryPage.on('requestfailed', () => { failed++ })
    await recoveryPage.getByRole('combobox', { name: /^배속/ }).selectOption('60')
    await buttonOn(recoveryPage, '재생').click()
    await recoveryPage.waitForFunction(() => {
      const slider = document.querySelector('#pilot-time')
      return Number(slider.value) > Number(slider.max) / 3
    })
    await recoveryPage.context().setOffline(true)
    try {
      await fieldOn(recoveryPage, '상태').filter({ hasText: '완료' }).waitFor({ timeout: 30000 })
      arrivalReconnect = { offline: await inspectMap(recoveryPage, '도착 지도 준비'), failedRequests: failed }
      if (output.includes('/s14-p/')) assert.equal(await recoveryPage.getByRole('region', {name:'초기 지도 준비'}).count(), 0)
    } finally { await recoveryPage.context().setOffline(false) }
    const notice = recoveryPage.getByRole('region', { name: '도착 지도 준비' })
    await notice.locator('xpath=self::*[@data-map-state="ready"]').waitFor({ timeout: 30000 })
      .catch(error => { if (error.name !== 'TimeoutError') throw error })
    arrivalReconnect.afterOnline = await inspectMap(recoveryPage, '도착 지도 준비')
    assert.equal(await fieldOn(recoveryPage, '상태').innerText(), '완료')
    if (output.includes('/s14-p/') && arrivalReconnect.afterOnline.state !== 'ready') {
      await buttonOn(recoveryPage, '처음부터 지도 다시 연결').click()
      await fieldOn(recoveryPage, '상태').filter({ hasText: '준비' }).waitFor()
      arrivalReconnect.manual = await permitPlayback(recoveryPage)
      assert.equal(await recoveryPage.getByRole('slider').inputValue(), '0')
      assert.equal(await recoveryPage.locator('.cesium-host canvas').count(), 1)
      await buttonOn(recoveryPage, '재생').click()
      await fieldOn(recoveryPage, '상태').filter({ hasText: '재생 중' }).waitFor()
    }
  }
  await recoveryPage.close()
  assert.equal(recoveryErrors.javascript, 0)
  const result = { gpu: gpu.auxAttributes?.glRenderer, preparation, arrival, arrivalQueues, lateArrival,
    samplePreparation, failure, delayedBootstrap, recovery, failedRequests, recoveryErrors, fps, sizes, arrivalReconnect }
  console.log(JSON.stringify(result))
  return result
}
