/* global document, performance, sessionStorage, window */
import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import console from 'node:console'
import process from 'node:process'
import { chromium } from 'playwright-core'
import { enterFullscreen, measureFrames, permitPlayback } from './test-pilot-integration.mjs'

const host = process.argv[2] ?? 'http://localhost:4173'
const plan = JSON.parse(await readFile('public/samples/synthetic-inland.json', 'utf8'))
const template = plan.legs[0]
plan.name = 'S11 가상 호숫가 순환 계획'
plan.id = 'endurance'
plan.waypoints = Array.from({ length: 31 }, (_, i) => ({
  id: 'p' + i, name: '가상 지점 ' + (i + 1), type: i === 0 ? 'departure' : i === 30 ? 'destination' : 'checkpoint',
  latitude: 41.87 + i * 0.00048, longitude: -87.623 + Math.sin(i / 3) * 0.003, source: plan.source,
}))
plan.legs = plan.waypoints.slice(1).map((p, i) => ({ ...template, id: 'leg' + i, fromWaypointId: 'p' + i,
  toWaypointId: p.id, plannedDuration: { value: 120, unit: 's' } }))
const result = { minutes: [], runs: [], errors: {}, contextsLost: 0 }
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  await mkdir('test-results', { recursive: true })
  const screen = { width: 2560, height: 1440 }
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
  await page.waitForFunction(() => document.querySelector('.cesium-host canvas')?.width === 2560)
  await page.waitForSelector('.pilot-minimap')
  await page.evaluate(() => { window.initialCanvas = document.querySelector('.cesium-host canvas') })
  result.initial = await permitPlayback(page)
  await button('재생').click()
  await state('재생 중')
  await button('발표 모드').click()
  await page.screenshot({ path: 'test-results/s11-qhd.png' })
  await button('전체화면').click()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await button('일반 재생').click()
  await button('진단').click()
  result.startHeapMiB = await collectHeap()
  const start = Number(await slider.inputValue())
  for (let minute = 1; minute <= 10; minute++) {
    const frames = await measureFrames(page, 60000)
    const seconds = Number(await slider.inputValue())
    const row = { minute, seconds, ...frames, heapMiB: await heap(), queue: await field('지형·영상 / 건물 대기').innerText() }
    result.minutes.push(row)
    console.log(JSON.stringify(row))
    await state('재생 중')
  }
  // Verify uninterrupted simulated time as well as ten minutes of wall-clock measurements.
  await page.waitForFunction(s => Number(document.querySelector('#pilot-time').value) >= s + 600, start, { timeout: 30000 })
  await button('일시정지').click()
  await button('패널 닫기').click()
  await button('설정').click()
  await button('초기화').click()
  await page.getByLabel('이륙 연출').check()
  await page.getByLabel('착륙 연출').check()
  await button('패널 닫기').click()
  await permitPlayback(page)
  await rate.selectOption('60')
  for (let run = 1; run <= 3; run++) {
    await button('재생').click()
    await state('재생 중')
    const started = Date.now()
    const measurement = measureFrames(page, 55000)
    if (run === 1) {
      await rate.selectOption('30')
      await page.waitForTimeout(2000)
      await rate.selectOption('20')
      await page.waitForTimeout(1000)
      await rate.selectOption('60')
    }
    const frames = await measurement
    await field('상태').filter({ hasText: '완료' }).waitFor({ timeout: 45000 })
    await field('시각적 단계').filter({ hasText: '도착 지상' }).waitFor()
    assert.equal(Number(await slider.inputValue()), 3600)
    assert.equal(await field('도달·통과 / 전체').innerText(), '31 / 31')
    const row = { run, wallSeconds: (Date.now() - started) / 1000, frames, postGcMiB: await collectHeap() }
    result.runs.push(row)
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
  result.completed = true
} finally {
  await writeFile('test-results/s11-endurance.json', JSON.stringify(result, null, 2))
  await browser.close()
}
