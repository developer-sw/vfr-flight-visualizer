/* global document, performance, PerformanceObserver, sessionStorage, window */
import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import console from 'node:console'
import process from 'node:process'
import { chromium } from 'playwright-core'
import { enterFullscreen, measureFrames, permitPlayback } from './test-pilot-integration.mjs'

const host = process.argv[2] ?? 'http://localhost:4173'
const suite = process.argv[3] ?? 's11'
assert.ok(['s11', 's13', 's13-repeat', 's14', 's14-focused', 's14-route'].includes(suite))
const repeat = suite === 's13-repeat'
const routeOnly = suite === 's14-route'
const focused = routeOnly || suite === 's14-focused'
const s14 = focused || suite === 's14'
const recordTiles = suite !== 's11'
const prefix = 'test-results/' + suite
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
const result = { minutes: [], runs: [], errors: {}, contextsLost: null }
const save = () => writeFile(prefix + '-endurance.json', JSON.stringify(result, null, 2))
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  await mkdir('test-results', { recursive: true })
  const screen = focused ? { width: 1920, height: 1080 } : { width: 2560, height: 1440 }
  const page = await browser.newPage({ viewport: screen, screen, deviceScaleFactor: 1 })
  await page.addInitScript(plan => {
    sessionStorage.setItem('vfr-applied-plan-v1', JSON.stringify(plan))
    window.lostContexts = 0
    document.addEventListener('webglcontextlost', () => window.lostContexts++, true)
  }, plan)
  const count = key => { result.errors[key] = (result.errors[key] ?? 0) + 1 }
  page.on('pageerror', e => count('JS ' + e.name))
  page.on('console', m => { if (m.type() === 'error') count('console error') })
  page.on('requestfailed', request => count(request.failure()?.errorText ?? 'network'))
  page.on('response', response => { if (response.status() >= 400) count('HTTP ' + response.status()) })
  const button = name => page.getByRole('button', { name, exact: true })
  const field = name => page.getByText(name, { exact: true }).locator('..').locator('dd')
  const state = name => field('상태').filter({ hasText: name }).waitFor({ timeout: 25000 })
  const rate = page.getByRole('combobox', { name: /^배속/ })
  const slider = page.getByRole('slider')
  const cdp = await page.context().newCDPSession(page)
  const heap = async () => Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576)
  const collectHeap = async () => { await cdp.send('HeapProfiler.collectGarbage'); return heap() }
  await page.goto(host + '/?mode=pilot&plan=custom')
  result.startup = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0]
    return { domMs: nav.domContentLoadedEventEnd, loadMs: nav.loadEventEnd }
  })
  await enterFullscreen(page)
  if (focused) {
    await page.bringToFront()
    result.wakeLock = await page.evaluate(async () => {
      try {
        window.testWakeLock = await window.navigator.wakeLock.request('screen')
        return !window.testWakeLock.released
      } catch { return false }
    })
  }
  await page.waitForFunction(width => document.querySelector('.cesium-host canvas')?.width === width, screen.width)
  await page.waitForSelector('.pilot-minimap')
  await page.evaluate(() => { window.initialCanvas = document.querySelector('.cesium-host canvas') })
  result.initial = await permitPlayback(page)
  await button('재생').click()
  await state('재생 중')
  await button('발표 모드').click()
  await page.screenshot({ path: prefix + (focused ? '-fhd.png' : '-qhd.png') })
  if (!focused) await button('전체화면').click()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await button('일반 재생').click()
  await button('진단').click()
  result.startHeapMiB = await collectHeap()
  if (repeat) {
    // Revisit the same section separately from the ten-minute uninterrupted measurement.
    await page.locator('.pilot-ticks button[data-seconds="120"]').click()
    await page.evaluate(() => {
      window.longFrames = { count: 0, longest: 0 }
      new PerformanceObserver(list => {
        for (const task of list.getEntries()) {
          window.longFrames.count++
          window.longFrames.longest = Math.max(window.longFrames.longest, task.duration)
        }
      }).observe({ type: 'longtask' })
    })
  }
  const start = Number(await slider.inputValue())
  const minutes = routeOnly ? 0 : focused ? 2 : repeat ? 3 : 10
  for (let minute = 1; minute <= minutes; minute++) {
    const frames = await measureFrames(page, 60000)
    const seconds = Number(await slider.inputValue())
    const row = { minute, seconds, ...frames, heapMiB: await heap(), queue: await field('지형·영상 / 건물 대기').innerText() }
    if (s14) row.window = await page.evaluate(() => ({
      focused: document.hasFocus(), visibility: document.visibilityState, fullscreen: !!document.fullscreenElement,
      keepingDisplayOn: window.testWakeLock ? !window.testWakeLock.released : false,
    }))
    if (recordTiles) {
      row.buildingMemory = await field('건물 타일 메모리').innerText()
      result.contextsLost = await page.evaluate(() => window.lostContexts)
    }
    if (repeat) row.browser = await page.evaluate(() => ({
      focused: document.hasFocus(), visibility: document.visibilityState, longTasks: { ...window.longFrames },
      lost: window.lostContexts,
    }))
    result.minutes.push(row)
    if (recordTiles) await save()
    console.log(JSON.stringify(row))
    await state('재생 중')
  }
  // Verify uninterrupted simulated time as well as ten minutes of wall-clock measurements.
  if (!repeat && !focused) {
    result.tenMinutesOnTimeline = true
    await page.waitForFunction(s => Number(document.querySelector('#pilot-time').value) >= s + 600, start, { timeout: 30000 })
      .catch(error => {
        if (!recordTiles || error.name !== 'TimeoutError') throw error
        result.tenMinutesOnTimeline = false
      })
  }
  await button('일시정지').click()
  await button('패널 닫기').click()
  await button('설정').click()
  await button('초기화').click()
  await page.getByLabel('이륙 연출').check()
  await page.getByLabel('착륙 연출').check()
  await button('패널 닫기').click()
  await permitPlayback(page)
  await rate.selectOption('60')
  if (recordTiles) await button('진단').click()
  for (let run = 1; run <= (focused ? 1 : 3); run++) {
    await button('재생').click()
    await state('재생 중')
    const started = Date.now()
    const measurement = measureFrames(page, 55000)
    const tileSamples = recordTiles ? page.evaluate(() => new Promise(resolve => {
      const readings = []
      const timer = window.setInterval(() => {
        const queue = Array.from(document.querySelectorAll('.camera-reading dt'))
          .find(dt => dt.textContent === '지형·영상 / 건물 대기')?.nextElementSibling?.textContent
        readings.push(queue ?? null)
        if (readings.length >= 55) { window.clearInterval(timer); resolve(readings) }
      }, 1000)
    })) : undefined
    if (run === 1 && !routeOnly) {
      await rate.selectOption('30')
      await page.waitForTimeout(2000)
      await rate.selectOption('20')
      await page.waitForTimeout(1000)
      await rate.selectOption('60')
    }
    const frames = await measurement
    if (routeOnly) {
      // Record the actual timeline even if frame gaps prevent real-time progress.
      result.routeProgress = []
      while (Date.now() - started < 12 * 60000) {
        result.routeProgress.push({ wallSeconds: (Date.now() - started) / 1000, elapsed: Number(await slider.inputValue()),
          passed: await field('도달·통과 / 전체').innerText() })
        await save()
        if (await field('상태').innerText() === '완료') break
        await field('상태').filter({ hasText: '완료' }).waitFor({ timeout: 30000 })
          .catch(error => { if (error.name !== 'TimeoutError') throw error })
      }
    }
    await field('상태').filter({ hasText: '완료' }).waitFor({ timeout: 45000 })
    await field('시각적 단계').filter({ hasText: '도착 지상' }).waitFor()
    assert.equal(Number(await slider.inputValue()), plan.legs.length * 120)
    assert.equal(await field('도달·통과 / 전체').innerText(), visits + ' / ' + visits)
    const row = { run, wallSeconds: (Date.now() - started) / 1000, frames, postGcMiB: await collectHeap() }
    if (recordTiles) {
      const notice = page.getByRole('region', { name: '도착 지도 준비' })
      await notice.locator('xpath=self::*[@data-map-state!="loading"]').waitFor({ timeout: 30000 })
      if (await notice.getAttribute('data-map-state') !== 'ready') {
        // Keep a late or partial arrival in the evidence for this run, including its outstanding queues.
        await notice.locator('xpath=self::*[@data-map-state="ready"]').waitFor({ timeout: 30000 })
          .catch(error => { if (error.name !== 'TimeoutError') throw error })
      }
      row.arrivalState = await notice.getAttribute('data-map-state')
      row.arrivalReadings = await notice.innerText()
      row.arrivalMs = Number(await notice.getAttribute('data-map-ms'))
      row.arrivalQueue = await field('지형·영상 / 건물 대기').innerText()
      row.buildingMemory = await field('건물 타일 메모리').innerText()
      row.queues = await tileSamples
    }
    result.runs.push(row)
    if (recordTiles) await save()
    console.log(JSON.stringify(row))
  }
  await button('설정').click()
  await page.getByLabel('가상 계획').selectOption('synthetic-inland')
  await page.getByLabel('가상 계획').selectOption('custom')
  await button('패널 닫기').click()
  await permitPlayback(page)
  await button('재생').click()
  await state('재생 중')
  result.contextsLost = await page.evaluate(() => window.lostContexts)
  assert.equal(result.contextsLost, 0)
  assert.equal(await page.evaluate(() => window.initialCanvas === document.querySelector('.cesium-host canvas')), true)
  assert.equal(await page.locator('.cesium-host canvas').count(), 1)
  assert.notEqual(result.tenMinutesOnTimeline, false, 'The 1× timeline lost more than thirty seconds during the ten-minute run')
  result.completed = true
} finally {
  await save()
  await browser.close()
}
