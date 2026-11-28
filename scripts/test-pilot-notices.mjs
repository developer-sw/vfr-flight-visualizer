/* global sessionStorage, document, MutationObserver, Element, window */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { URL } from 'node:url'
import { chromium } from 'playwright-core'
import { enterFullscreen, permitPlayback } from './test-pilot-integration.mjs'

const origin = process.argv[2] ?? 'http://localhost:4173'
const plan = JSON.parse(await readFile(new URL('../public/samples/synthetic-lakefront.json', import.meta.url), 'utf8'))
plan.playbackSettings.presentation = { departure: true, arrival: true, groundAglMeters: 2.5,
  departureSeconds: 5, arrivalSeconds: 5 }
for (const leg of plan.legs) leg.altitudeReference = 'AGL'
plan.legs[0].startAltitude = { value: 1, unit: 'm' }
plan.legs.at(-1).endAltitude = { value: 1, unit: 'm' }

const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--start-maximized'] })
try {
  const page = await browser.newPage({ viewport: null })
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  await page.goto(origin)
  await page.evaluate(json => sessionStorage.setItem('vfr-applied-plan-v1', json), JSON.stringify(plan))
  await page.addInitScript(() => {
    window.cockpitNotices = 0
    const selector = '.pilot-error, .pilot-notice, [aria-label="연출 안내 닫기"]'
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) window.cockpitNotices++
        }
      }
    }).observe(document, { childList: true, subtree: true })
  })
  await page.goto(new URL('/?mode=pilot&plan=custom', origin).href)
  await permitPlayback(page)
  const button = name => page.getByRole('button', { name, exact: true })
  const time = page.locator('#pilot-time')
  const status = page.locator('.pilot-console-status')
  await button('진단').click()
  await page.locator('dl[aria-label="이륙 판단"]').getByText(/이륙 연출을 생략/).waitFor()
  await button('패널 닫기').click()
  await page.locator('.pilot-transport select').selectOption('1')
  await button('재생').click()
  await page.waitForFunction(() => Number(document.querySelector('#pilot-time').value) > 0)
  assert.ok(Number(await time.inputValue()) > 0)
  assert.match(await status.innerText(), /재생 중/)
  await button('일시정지').click()
  await button('재개').click()
  await page.locator('.pilot-transport select').selectOption('60')
  await button('발표 모드').click()
  await time.focus()
  await page.keyboard.press('End')
  assert.match(await status.innerText(), /완료/)
  await enterFullscreen(page)
  await button('초기화').click()
  assert.equal(await time.inputValue(), '0')
  assert.ok(await page.evaluate(() => !!document.fullscreenElement))
  await button('전체화면').click()
  await button('일반 재생').click()
  await button('재생').click()
  await time.focus()
  await page.keyboard.press('End')
  await button('진단').click()
  assert.match(await page.locator('dl[aria-label="착륙 판단"]').innerText(), /착륙 연출을 생략/)
  assert.equal(await page.evaluate(() => window.cockpitNotices), 0)

  // Exercise the existing recovery UI using a fresh AMSL sample and a failed grid request.
  await page.route('**/egm96_15.gtx', route => route.abort())
  await page.goto(new URL('/?mode=pilot', origin).href)
  await status.getByText('재생 불가 · 진단 확인', { exact: true }).waitFor()
  assert.ok(await button('재생').isDisabled())
  await button('진단').click()
  await page.getByRole('alert').filter({ hasText: 'EGM96' }).waitFor()
  await button('패널 닫기').click()
  await page.unroute('**/egm96_15.gtx')
  await button('지도 다시 연결').click()
  await permitPlayback(page)
  await button('재생').click()
  assert.match(await status.innerText(), /재생 중/)
  assert.equal(await page.evaluate(() => window.cockpitNotices), 0)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
