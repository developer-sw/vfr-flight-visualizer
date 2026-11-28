/* global window, HTMLCanvasElement */
import assert from 'node:assert/strict'
import console from 'node:console'
import process from 'node:process'
import { URL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const host = new URL(process.argv[2] ?? 'http://localhost:4173/')
const output = 'test-results/s15-3c'
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  const page = await browser.newPage({ viewport: null })
  const errors = []
  const requests = []
  const assets = new Map()
  page.on('pageerror', error => errors.push(error.name))
  page.on('request', request => {
    const url = new URL(request.url())
    requests.push(url.hostname + url.pathname)
  })
  page.on('response', response => {
    const url = new URL(response.url())
    const id = url.pathname.match(/^\/v1\/assets\/(1|2|96188)\/endpoint$/)?.[1]
    if (url.hostname === 'api.cesium.com' && id) assets.set(id, response.status())
  })
  await page.addInitScript(() => {
    const contexts = new WeakSet()
    let allocations = 0
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      const context = original.call(this, type, ...args)
      if (type.startsWith('webgl') && context && !contexts.has(context)) {
        contexts.add(context)
        allocations++
      }
      return context
    }
    window.webglContextsAllocated = () => allocations
  })
  const address = search => new URL('/' + search, host).href
  const button = name => page.getByRole('button', { name, exact: true })
  const link = name => page.getByRole('link', { name, exact: true })
  const heading = name => page.getByRole('heading', { name, exact: true })
  const planName = page.getByLabel('계획 명칭', { exact: true })
  const canvas = page.locator('.cesium-host canvas')
  const editor = async () => {
    await heading('비행계획 편집').waitFor()
    assert.equal(await canvas.count(), 0)
    assert.equal(await page.evaluate(() => window.webglContextsAllocated()), 0)
  }
  const pilot = async title => {
    await heading(title).waitFor()
    await canvas.waitFor()
    assert.equal(await canvas.count(), 1)
    assert.ok((await page.evaluate(() => window.webglContextsAllocated())) > 0)
    assert.equal(await page.locator('#pilot-time').inputValue(), '0')
  }

  await page.goto(address(''))
  await editor()
  await page.waitForLoadState('networkidle')
  assert.ok(requests.every(path => !/cesium\.com|\/(?:cesium\/|rendering\/|assets\/(?:TerrainService|MapViewer|PilotApp|App)-)/i.test(path)))
  assert.equal(await planName.inputValue(), '')
  assert.equal(await link('가상 샘플 재생').getAttribute('href'), './?mode=pilot')
  assert.equal(await link('적용된 계획 재생').count(), 0)
  await mkdir(output, { recursive: true })
  await page.screenshot({ path: output + '/editor-native.png' })
  await link('가상 샘플 재생').click()
  await pilot('가상 도심 경로')
  await page.goBack()
  await editor()

  for (const search of ['?mode=editor', '?mode=unknown', '?mode=', '?plan=custom']) {
    await page.goto(address(search))
    await editor()
    assert.equal(await planName.inputValue(), '')
  }
  await page.goto(address('?mode=pilot&plan=custom'))
  await pilot('가상 도심 경로')
  const fallback = page.getByText('적용된 사용자 계획이 없어', { exact: false })
  assert.equal(await fallback.count(), 0)
  await button('진단').click()
  await fallback.waitFor()
  await page.goto(address('?mode=map'))
  await heading('지도 연결 진단').waitFor()
  await page.getByText('World Terrain', { exact: true }).waitFor()
  await canvas.waitFor()
  assert.equal(await canvas.count(), 1)
  await link('비행계획 편집').click()
  assert.equal(page.url(), address('?mode=editor'))
  await editor()

  const title = '가상 계획 · 화면 이동 회귀 검증'
  await button('샘플 불러오기').click()
  await page.getByRole('status').filter({ hasText: '편집기에 계획을 불러왔습니다' }).waitFor()
  await planName.fill(title)
  await button('검증 후 재생').click()
  await page.waitForURL(address('?mode=pilot&plan=custom'))
  await pilot(title)
  await page.goBack()
  await editor()
  assert.equal(await planName.inputValue(), title)
  await link('적용된 계획 재생').waitFor()
  await page.goForward()
  await pilot(title)
  await link('계획 편집').click()
  await editor()
  assert.equal(await planName.inputValue(), title)
  await planName.fill('')
  await button('검증 후 재생').click()
  await page.getByRole('status').filter({ hasText: '입력 오류' }).waitFor()
  assert.equal(await planName.inputValue(), '')
  await link('적용된 계획 재생').click()
  await pilot(title)
  await button('진단').click()
  await link('지도 연결 진단').click()
  await heading('지도 연결 진단').waitFor()
  await canvas.waitFor()
  await link('비행계획 편집').click()
  await editor()
  assert.equal(await planName.inputValue(), title)
  await page.reload()
  await editor()
  assert.equal(await planName.inputValue(), title)
  await page.goto(address(''))
  await editor()
  assert.equal(await planName.inputValue(), title)
  assert.deepEqual(Object.fromEntries(assets), { 1: 200, 2: 200, 96188: 200 })
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ browser: browser.version(), routes: true, restoration: true, editorWebgl: 0,
    pilotCanvases: 1, assets: Object.fromEntries(assets), errors }))
} finally {
  await browser.close()
}
