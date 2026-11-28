/* global document, window, performance, requestAnimationFrame, cancelAnimationFrame, sessionStorage, MutationObserver */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { endurancePlan } from './endurance-plan.mjs'
import { permitPlayback } from './test-pilot-integration.mjs'

const output = resolve('test-results/s14-p2', new Date().toISOString().replace(/[:.]/g, '-') + '-visibility')
await mkdir(output, {recursive:true})
const report = {phases:[], cases:{}, interruptions:[], errors:0}
const profile = await mkdtemp(join(tmpdir(), 'vfr-visibility-'))
const chrome = spawn(join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'), [
  '--user-data-dir=' + profile, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
  '--start-maximized', 'about:blank',
], {stdio:'ignore'})
let browser, cover, page
const sh = (script, ...args) => execFileSync('powershell.exe',
  ['-NoProfile','-File','scripts/' + script, ...args.map(String)], {windowsHide:true, stdio:'pipe'})
const focus = pid => sh('Send-ResponsiveTestKey.ps1', pid, 'focus')
const pin = () => sh('Send-ResponsiveTestKey.ps1', chrome.pid, 'pin')
const move = action => sh('Show-VisibilityTestWindow.ps1', chrome.pid, action)
async function until(read, accepts, description, timeout = 10000) {
  const deadline = Date.now() + timeout
  do {
    const value = await read()
    if (accepts(value)) return value
    await delay(100)
  } while (Date.now() < deadline)
  throw new Error('Timed out waiting for ' + description)
}
async function host() {
  const log = join(output,'host.jsonl')
  sh('Measure-PlaybackHost.ps1', chrome.pid, log, '-Once')
  return JSON.parse((await readFile(log,'utf8')).trim().split('\n').at(-1).replace(/^\uFEFF/,''))
}
async function coverWindow(size) {
  cover = spawn('powershell.exe',['-NoProfile','-File','scripts/Show-VisibilityTestWindow.ps1',String(chrome.pid),size],
    {windowsHide:true,stdio:['ignore','pipe','ignore']})
  let ready = ''
  cover.stdout.on('data', data => { ready += data })
  await until(() => ready, text => text.includes('ready'), 'cover window')
  focus(cover.pid)
}
function closeCover() { cover?.kill(); cover = undefined }

try {
  const port = await until(
    () => readFile(join(profile,'DevToolsActivePort'),'utf8').then(text => Number(text.split('\n')[0]), () => 0),
    value => value > 0, 'owned Chrome CDP port')
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, {noDefaults:true})
  const context = browser.contexts()[0]
  page = context.pages()[0]
  page.on('pageerror', () => report.errors++)
  // Short leg durations make ordering observable without modifying any user file.
  const plan = await endurancePlan(true)
  for (const leg of plan.legs) leg.plannedDuration.value = 8
  await page.addInitScript(p => sessionStorage.setItem('vfr-applied-plan-v1',JSON.stringify(p)),plan)
  await page.goto('http://localhost:4173/?mode=pilot&plan=custom')
  await page.bringToFront()
  pin()
  report.preparation = await permitPlayback(page)
  const button = name => page.getByRole('button',{name,exact:true})
  await button('진단').click()
  const cdp = await context.newCDPSession(page)
  const system = await browser.newBrowserCDPSession()
  const newPage = context.waitForEvent('page')
  await system.send('Target.createTarget',{url:'about:blank', background:true})
  const otherTab = await newPage
  await page.bringToFront()
  focus(chrome.pid)
  await page.evaluate(() => {
    const field = key => [...document.querySelectorAll('dt')].find(dt => dt.textContent === key)?.nextElementSibling?.textContent
    const canvas = document.querySelector('.cesium-host canvas')
    const events = []
    const visits = []
    const visit = () => Number(document.querySelector('.mini-focus[data-state=current]')?.getAttribute('data-visit') ?? -1)
    function observeVisit() {
      const current = visit()
      if (current >= 0 && visits.at(-1) !== current) visits.push(current)
    }
    observeVisit()
    const observer = new MutationObserver(observeVisit)
    observer.observe(document.querySelector('.pilot-minimap'), {subtree:true,attributes:true,childList:true})
    function state() {
      return {visibility:document.visibilityState, focus:document.hasFocus(), status:field('상태'), phase:field('시각적 단계'),
        pose:{elapsed:Number(document.querySelector('#pilot-time').value), location:field('카메라 위도·경도'),
          heading:field('방위 / 피치'), height:field('카메라 타원체 높이'), visit:visit()},
        originalCanvas:canvas === document.querySelector('.cesium-host canvas'), time:performance.now()}
    }
    const onEvent = event => events.push({event:event.type,...state()})
    document.addEventListener('visibilitychange',onEvent)
    window.addEventListener('focus',onEvent)
    window.addEventListener('blur',onEvent)
    let previous, start, startPlan, id, frames, maxMs, over100, over1000
    window.visibilityQa = {state,events,visits,
      start() {
        previous = start = performance.now()
        startPlan = state().pose.elapsed
        frames = maxMs = over100 = over1000 = 0
        function frame() {
          const now = performance.now()
          const delta = now - previous
          previous = now
          frames++
          maxMs = Math.max(maxMs, delta)
          if (delta >= 100) over100++
          if (delta >= 1000) over1000++
          id = requestAnimationFrame(frame)
        }
        id = requestAnimationFrame(frame)
      },
      finish() {
        cancelAnimationFrame(id)
        const tailMs = performance.now() - previous
        const wallMs = performance.now() - start
        return {wallMs, frames, fps:frames*1000/wallMs, maxMs:frames ? maxMs : null, over100, over1000, tailMs,
          planSeconds:state().pose.elapsed-startPlan}
      },
    }
  })
  const state = () => page.evaluate(() => window.visibilityQa.state())
  const events = () => page.evaluate(() => window.visibilityQa.events)
  const waitState = (accepts, name) => until(state,accepts,name)
  const playing = '재생 중', manual = '일시정지', hidden = '화면 숨김 · 일시정지'
  report.environment = await page.evaluate(() => ({width:window.innerWidth,height:window.innerHeight,
    dpr:window.devicePixelRatio,buffer:[document.querySelector('canvas').width,document.querySelector('canvas').height]}))
  report.chrome = browser.version()
  // All deadlines are driven from Node. Hidden pages are allowed to deliver zero callbacks.
  async function measure(name, duration, work = () => delay(duration)) {
    await page.evaluate(() => window.visibilityQa.start())
    await work()
    const row = {name,...await page.evaluate(() => window.visibilityQa.finish()), end:await state()}
    report.phases.push(row)
    assert.ok(row.end.originalCanvas)
    return row
  }
  let lastPlaying = 0
  async function resume(name) {
    const before = await state()
    assert.ok(before.visibility === 'visible' && [hidden,manual].includes(before.status), name + ' resume precondition')
    await button('재개').click()
    lastPlaying = (await waitState(s => s.visibility === 'visible' && s.status === playing, 'explicit resume')).time
    const row = await measure(name,2400)
    const delta = row.end.pose.elapsed - before.pose.elapsed
    assert.ok(delta > 0 && delta <= (row.end.time-before.time)/1000+0.35, name + ' jumped at 1x')
  }
  async function requirePlaying(name) {
    let current = await state()
    if (current.visibility !== 'visible') {
      await page.bringToFront()
      pin()
      current = await waitState(s => s.visibility === 'visible', name + ' exposure')
    }
    if (current.status === hidden) {
      const evidence = (await events()).findLast(e => e.time >= lastPlaying &&
        e.event === 'visibilitychange' && e.visibility === 'hidden')
      assert.ok(evidence, name + ' paused without a recorded hidden transition')
      report.interruptions.push({name,evidence,current})
      await button('재개').click()
    }
    const ready = await waitState(s => s.visibility === 'visible' && s.status === playing, name + ' visible and playing')
    lastPlaying = ready.time
    return ready
  }
  async function hiddenReturn(name, hide, show, expected = hidden) {
    const before = expected === manual ? await state() : await requirePlaying(name)
    assert.equal(before.visibility,'visible')
    assert.equal(before.status,expected === manual ? manual : playing)
    await hide()
    const atHide = await waitState(s => s.visibility === 'hidden' && s.status === expected, name + ' hidden pause')
    assert.ok((await events()).some(e => e.time >= before.time &&
      e.event === 'visibilitychange' && e.visibility === 'hidden'), name + ' missing real hidden event')
    const row = await measure(name + '-hidden',2300)
    await show()
    pin()
    const returned = await waitState(s => s.visibility === 'visible' && s.status === expected, name + ' visible')
    await delay(450)
    const held = await state()
    report.cases[name] = {before,atHide,returned,held}
    assert.deepEqual(row.end.pose, atHide.pose)
    assert.deepEqual(held.pose, atHide.pose)
    await resume(name + '-resumed')
  }
  await button('재생').click()
  await waitState(s => s.status === playing && s.pose.elapsed > 0, 'route advancing')
  report.foregroundHost = await host()
  await requirePlaying('foreground')
  const exposed = await measure('foreground',3200)
  assert.ok(exposed.frames > 0 && exposed.end.visibility === 'visible' && exposed.end.status === playing, 'foreground trial interrupted')
  await hiddenReturn('tab',() => otherTab.bringToFront(),() => page.bringToFront())
  await hiddenReturn('minimize',() => move('minimize'),() => { move('restore'); focus(chrome.pid) })
  await requirePlaying('manual pause')
  await button('일시정지').click()
  await hiddenReturn('manual',() => otherTab.bringToFront(),() => page.bringToFront(),manual)
  for (const size of ['partial','full']) {
    await requirePlaying(size + ' cover')
    move('unpin')
    await coverWindow(size)
    const firstHost = await host()
    assert.equal(firstHost.foreground,false, size + ' cover failed to gain focus')
    if (size === 'full') assert.equal(firstHost.exposedPointsOfNine,0)
    else assert.ok(firstHost.exposedPointsOfNine > 0)
    const before = await state()
    const covered = await measure(size + '-cover',size === 'full' ? 6500 : 3200)
    const lastHost = await host()
    closeCover()
    pin()
    const returned = await waitState(s => s.visibility === 'visible', size + ' uncovered')
    report.cases[size] = {firstHost,lastHost,before,returned}
    assert.equal(lastHost.foreground,false)
    if (size === 'full') assert.equal(lastHost.exposedPointsOfNine,0)
    else {
      assert.ok(lastHost.exposedPointsOfNine > 0)
      assert.equal(before.visibility,'visible')
      assert.equal(before.focus,false)
    }
    if (covered.end.visibility === 'hidden') {
      assert.equal(covered.end.status,hidden)
      assert.deepEqual(covered.end.pose,returned.pose)
      await resume(size + '-resumed')
    } else {
      assert.equal(covered.end.status,playing)
      assert.equal(returned.status,playing)
      if (size === 'partial') assert.ok(covered.planSeconds > 0)
      await measure(size + '-uncovered',2200)
    }
  }
  // Isolate a known long update gap without changing the real visibility API.
  await requirePlaying('explicit gap')
  await cdp.send('Debugger.enable')
  const beforeGap = await state()
  const eventCount = await page.evaluate(() => window.visibilityQa.events.length)
  const gap = await measure('visible-injected-debugger-gap',0,async () => {
    const stopped = once(cdp,'Debugger.paused')
    await cdp.send('Debugger.pause')
    try {
      await stopped
      await delay(2300)
    } finally { await cdp.send('Debugger.resume') }
    await delay(650)
  })
  await cdp.send('Debugger.disable')
  const allEvents = await events()
  const visits = await page.evaluate(() => window.visibilityQa.visits)
  report.events = allEvents
  report.visits = visits
  assert.ok(!allEvents.slice(eventCount).some(e => e.event === 'visibilitychange'))
  assert.equal(gap.end.status, playing)
  assert.ok(gap.maxMs >= 2000 && gap.planSeconds < (gap.wallMs - 1800)/1000 + 0.35)
  assert.ok(gap.end.pose.elapsed >= beforeGap.pose.elapsed)
  assert.ok(visits.length >= 2 && visits.every((v,i) => !i || v === visits[i-1] + 1), 'checkpoint sequence')
  assert.equal(report.errors,0)
  report.complete = true
} catch (error) {
  report.failure = String(error.message).replace(/https?:\/\/\S+/g,'[URL]').slice(0,800)
  throw error
} finally {
  closeCover()
  if (page && !page.isClosed()) {
    const trace = await page.evaluate(() => window.visibilityQa && ({
      events:window.visibilityQa.events, visits:window.visibilityQa.visits, finalState:window.visibilityQa.state(),
    })).catch(() => null)
    if (trace) Object.assign(report,trace)
  }
  await writeFile(join(output,'visibility.json'),JSON.stringify(report,null,2))
  if (browser?.isConnected()) {
    const session = await browser.newBrowserCDPSession()
    await session.send('Browser.close').catch(() => {})
    await browser.close()
    for (let i = 0; i < 20 && chrome.exitCode === null; i++) await delay(150)
  }
  if (chrome.exitCode === null) chrome.kill()
  assert.equal(dirname(resolve(profile)), resolve(tmpdir()))
  assert.match(basename(profile),/^vfr-visibility-[A-Za-z0-9]+$/)
  await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:300})
}
