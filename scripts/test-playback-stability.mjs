/* global document, window, sessionStorage, performance, requestAnimationFrame, cancelAnimationFrame, PerformanceObserver */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import process from 'node:process'
import { URL } from 'node:url'
import { chromium } from 'playwright-core'
import { endurancePlan } from './endurance-plan.mjs'
import { enterFullscreen, measureFrames, permitPlayback } from './test-pilot-integration.mjs'

const [suite = 'long', label = 'current', base = 'http://localhost:4173/'] = process.argv.slice(2)
const releaseForeground = suite === 'long' && process.argv.includes('--release-foreground')
assert.ok(['long', 'short', 'rates', 'route', 'profile', 'native', 'window', 'occlusion', 'transient'].includes(suite))
assert.equal(new URL(base).hostname, 'localhost')
assert.match(label, /^[a-z0-9-]+$/i)
const dir = 'test-results/s14-p/' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + label + '-' + suite
await mkdir(dir, { recursive: true })
const result = { label, suite, errors: {}, network: {}, windows: [], runs: [], samples: [] }
let phase = 'startup'
const save = () => writeFile(dir + '/report.json', JSON.stringify(result, null, 2))
// For the native comparison use Chrome's standard launch switches and a dedicated profile.
let profileDir, nativeProcess, hostMonitor, focusMonitor
async function startChrome() {
  if (suite !== 'native') return chromium.launch({ channel: 'chrome', headless: false,
    args: releaseForeground ? ['--force-device-scale-factor=1'] : [] })
  profileDir = await mkdtemp(join(tmpdir(), 'vfr-stability-chrome-'))
  const exe = join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe')
  nativeProcess = spawn(exe, ['--user-data-dir=' + profileDir, '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' })
  for (let i = 0; i < 100; i++) {
    const port = await readFile(join(profileDir, 'DevToolsActivePort'), 'utf8').catch(() => '')
    if (port) return chromium.connectOverCDP('http://127.0.0.1:' + Number(port.split('\n')[0]))
    await delay(150)
  }
  throw new Error('Dedicated Chrome did not start')
}
let browser
const count = name => { result.errors[name] = (result.errors[name] ?? 0) + 1 }
try {
  browser = await startChrome()
  const natural = ['window', 'native'].includes(suite)
  const page = suite === 'native' ? await browser.contexts()[0].newPage() :
    await browser.newPage(natural ? { viewport: null } : { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  page.setDefaultTimeout(25000)
  const cdp = await page.context().newCDPSession(page)
  if (releaseForeground) await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const system = await browser.newBrowserCDPSession()
  const processList = async () => (await system.send('SystemInfo.getProcessInfo')).processInfo
  const pid = (await processList()).find(p => p.type === 'browser').id
  hostMonitor = spawn('powershell.exe', ['-NoProfile','-File','scripts/Measure-PlaybackHost.ps1',
    String(pid), resolve(dir, 'host.jsonl')], { windowsHide:true, stdio:'ignore' })
  if (releaseForeground) {
    focusMonitor = spawn('powershell.exe', ['-NoProfile','-File','scripts/Measure-PlaybackHost.ps1',
      String(pid), resolve(dir,'host.jsonl.focus'), '-TrackFocus'], { windowsHide:true, stdio:'inherit' })
  }
  await cdp.send('Performance.enable')
  const perf = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics
    .filter(m => ['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration','LayoutCount','RecalcStyleCount'].includes(m.name))
    .map(m => [m.name,m.value]))
  const focus = () => execFileSync('powershell.exe', ['-NoProfile','-File','scripts/Send-ResponsiveTestKey.ps1',String(pid),'focus'], { windowsHide:true })
  const gpu = (await system.send('SystemInfo.getInfo')).gpu
  result.environment = { chrome: browser.version(), renderer: gpu.auxAttributes.glRenderer, features: gpu.featureStatus,
    processors: availableParallelism(), testBrowserPid: pid, processes: (await processList()).map(p => p.type) }
  await page.addInitScript(plan => {
    if (window.location.hostname !== 'localhost') return
    if (!sessionStorage.getItem('vfr-applied-plan-v1')) sessionStorage.setItem('vfr-applied-plan-v1', JSON.stringify(plan))
    window.lostContexts = 0
    document.addEventListener('webglcontextlost', () => window.lostContexts++, true)
  }, await endurancePlan(true))
  page.on('pageerror', e => count('JS ' + e.name))
  page.on('requestfailed', req => count(req.failure()?.errorText || 'network'))
  page.on('response', res => { if (res.status() >= 400) count('HTTP ' + res.status()) })
  page.on('requestfinished', req => {
    if (!req.url().startsWith('https://')) return
    const ms = req.timing().responseEnd
    if (ms < 0) return
    const histogram = result.network[phase] ??= { count:0, totalMs:0, maxMs:0, over1000:0 }
    histogram.count++
    histogram.totalMs += Math.round(ms)
    histogram.maxMs = Math.max(histogram.maxMs, Math.round(ms))
    histogram.over1000 += Number(ms >= 1000)
  })
  page.on('console', msg => { if (msg.type() === 'error') count('console error') })
  await page.exposeFunction('checkpointMinute', async row => { result.samples.push(row); await save() })
  await page.goto(new URL('?mode=pilot&plan=custom', base).href)
  const button = name => page.getByRole('button', { name, exact: true })
  const rate = page.getByRole('combobox', { name: /^배속/ })
  await enterFullscreen(page)
  await page.bringToFront()
  focus()
  result.preparation = await permitPlayback(page)
  await button('진단').click()
  result.dimensions = await page.evaluate(() => {
    const canvas = document.querySelector('.cesium-host canvas')
    return { css: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio,
      outer: [window.outerWidth, window.outerHeight], canvasCss: [canvas.clientWidth, canvas.clientHeight],
      bundle: document.querySelector('script[type=module][src]')?.getAttribute('src'),
      buffer: [canvas.width, canvas.height], canvases: document.querySelectorAll('.cesium-host canvas').length }
  })
  result.startView = await page.evaluate(() => {
    const field = key => [...document.querySelectorAll('.camera-reading dt')].find(dt=>dt.textContent===key)?.nextElementSibling?.textContent
    return { location:field('카메라 위도·경도'), orientation:field('방위 / 피치'), height:field('카메라 타원체 높이'),
      mode:document.querySelector('.pilot-screen').dataset.mode, cockpit:!!document.querySelector('.cockpit-frame'),
      minimap:!!document.querySelector('.pilot-minimap') }
  })
  if (!natural) assert.deepEqual(result.dimensions.buffer, [1920,1080])
  const memory = async () => {
    const usage = await cdp.send('Runtime.getHeapUsage')
    return { heapMiB: +(usage.usedSize / 1048576).toFixed(2), ...(await cdp.send('Memory.getDOMCounters')) }
  }
  const collect = async () => {
    const before = await memory()
    await cdp.send('HeapProfiler.collectGarbage')
    return { before, after: await memory() }
  }
  result.initialGC = await collect()
  const nativeKey = action => execFileSync('powershell.exe',
    ['-NoProfile','-File','scripts/Send-ResponsiveTestKey.ps1',String(pid),action], { windowsHide:true })
  const reset = async () => {
    await button('초기화').click()
    await page.waitForFunction(() => Number(document.querySelector('#pilot-time').value) === 0)
  }
  async function sample(name, duration, untilArrival = false) {
    phase = name
    const processes = await processList()
    const initialPerf = await perf()
    const time = Date.now()
    const frames = await page.evaluate(async ({ name, duration, untilArrival }) => {
      const intervals = [], seconds = [], events = [], tasks = []
      const fields = new Map([...document.querySelectorAll('dt')].map(dt => [dt.textContent,dt.nextElementSibling]))
      const field = key => fields.get(key)?.textContent
      const observer = new PerformanceObserver(list => {
        for (const e of list.getEntries()) tasks.push([Math.round(e.startTime), Math.round(e.duration)])
      })
      observer.observe({ type: 'longtask' })
      const event = e => events.push([e.type, Math.round(performance.now()), document.visibilityState, document.hasFocus()])
      const listeners = [[document,'visibilitychange'], [window,'focus'], [window,'blur']]
      for (const [target, type] of listeners) target.addEventListener(type, event)
      const start = performance.now(), slider = document.querySelector('#pilot-time')
      let last = start, lastSecond = -1
      let frameId, timer, finishTime
      const timelineStart = Number(slider.value)
      let pendingSave = Promise.resolve()
      try {
        await new Promise(resolve => {
          function frame(t) {
            t = performance.now()
            const delta = t - last
            intervals.push(delta)
            last = t
            const second = Math.floor((t-start)/1000)
            while (seconds.length <= second) seconds.push({ frames: 0 })
            seconds[second].frames++
            if (lastSecond !== second) {
              lastSecond = second
              Object.assign(seconds[second], { cesiumFps: field('FPS'), queue: field('지형·영상 / 건물 대기'),
                tileMemory: field('건물 타일 메모리'), elapsed: Number(slider.value),
                focus: document.hasFocus(), visible: document.visibilityState })
              if (second > 0 && second % 60 === 0 && duration >= 60000) {
                pendingSave = pendingSave.then(() => window.checkpointMinute({ name, second, elapsed: Number(slider.value),
                  fps: +(intervals.length*1000/(t-start)).toFixed(1), latest: seconds[second] }))
              }
            }
            if (t-start >= duration || (untilArrival && field('상태') === '완료')) resolve()
            else frameId = requestAnimationFrame(frame)
          }
          // A fully hidden document may stop delivering rAF altogether.
          timer = window.setTimeout(resolve,duration)
          frameId = requestAnimationFrame(frame)
        })
        finishTime = performance.now()
        cancelAnimationFrame(frameId)
        window.clearTimeout(timer)
        await pendingSave
      } finally {
        observer.disconnect()
        for (const [target,type] of listeners) target.removeEventListener(type,event)
      }
      const wallMs = finishTime - start
      while (seconds.length < Math.ceil(wallMs/1000)) seconds.push({ frames:0 })
      intervals.sort((a,b) => a-b)
      const percentile = p => intervals.length ? +intervals[Math.ceil(intervals.length*p)-1].toFixed(1) : null
      return { name, wallMs, timelineStart, timelineEnd: Number(slider.value), state: field('상태'),
        visits: field('도달·통과 / 전체'), phase: field('시각적 단계'), fps: +(intervals.length*1000/wallMs).toFixed(2),
        p95: percentile(.95), p99: percentile(.99), maxMs: percentile(1),
        over100: intervals.filter(i=>i>=100).length, over1000: intervals.filter(i=>i>=1000).length,
        tailMs: +(finishTime-last).toFixed(1), seconds, events, tasks, contextsLost: window.lostContexts }
    }, { name, duration, untilArrival })
    const elapsed = (Date.now() - time)/1000
    const cpuSeconds = (await processList()).reduce((sum, p) => {
      const prior = processes.find(old => old.id === p.id)
      return sum + (prior ? Math.max(0, p.cpuTime - prior.cpuTime) : 0)
    }, 0)
    const totals = await perf()
    for (const key of Object.keys(totals)) totals[key] -= initialPerf[key]
    result.runs.push({ ...frames, startedAt: new Date(time).toISOString(), cpuCoreEquivalents: +(cpuSeconds/elapsed).toFixed(3), rendererWork: totals, memory: await memory() })
    await save()
    return frames
  }
  async function play(speed) {
    await reset()
    await rate.selectOption(String(speed))
    focus()
    await button('재생').click()
    await page.getByText('상태', {exact:true}).locator('..').locator('dd').filter({hasText:'재생 중'}).waitFor()
  }
  async function profileSample(name, duration) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', {interval:2000})
    await cdp.send('Profiler.start')
    try { await sample(name, duration) }
    finally {
      const { profile } = await cdp.send('Profiler.stop')
      for (const node of profile.nodes) node.callFrame.url = node.callFrame.url.split('?')[0]
      await writeFile(dir+'/'+name+'.cpuprofile',JSON.stringify(profile))
      await cdp.send('Profiler.disable')
    }
  }
  if (suite === 'long') {
    if (releaseForeground) {
      await button('설정').click()
      assert.equal(await page.getByLabel('그래픽 품질').inputValue(), 'balanced')
      assert.ok(result.startView.cockpit && result.startView.minimap)
      await button('진단').click()
    }
    if (process.argv.includes('--visible')) {
      nativeKey('pin')
      result.pinned = true
    }
    await play(1)
    const run = await sample('1x-10min', 600000)
    result.longCriteria = { average30:run.fps >= 30, average50:run.fps >= 50,
      withoutOneSecondStall:run.over1000 === 0 && run.tailMs < 1000, contextIntact:run.contextsLost === 0 }
  } else if (suite === 'route') {
    const checkRetention = process.argv.includes('--memory')
    const sampleAllocations = process.argv.includes('--allocations')
    const plans = sampleAllocations ? [[31, 2]] : checkRetention ? [[31, 5]] : [[34, 1], [31, 3]]
    for (const [visits, runs] of plans) {
      if (visits === 31) {
        await page.evaluate(plan => sessionStorage.setItem('vfr-applied-plan-v1', JSON.stringify(plan)), await endurancePlan(false))
        await page.reload()
        await enterFullscreen(page)
        await permitPlayback(page)
        await button('진단').click()
      }
      await button('패널 닫기').click()
      await button('설정').click()
      await page.getByLabel('이륙 연출').check()
      await page.getByLabel('착륙 연출').check()
      await button('패널 닫기').click()
      await permitPlayback(page)
      await button('진단').click()
      for (let i = 1; i <= runs; i++) {
        await play(60)
        const m = await sample('route-' + visits + '-' + i, 180000, true)
        const notice = page.getByRole('region',{name:'도착 지도 준비'})
        const arrival = await notice.getAttribute('data-map-state', {timeout:2000}).catch(()=>null)
        if (arrival === 'loading') {
          await notice.locator('xpath=self::*[@data-map-state!="loading"]').waitFor({timeout:18000}).catch(()=>{})
        }
        const complete = m.visits === visits+' / '+visits && m.phase === '도착 지상' && m.timelineEnd === (visits-1)*120
        result.windows.push({ run:i, visits, complete, arrival: await notice.textContent({timeout:1000}).catch(()=>null), gc:await collect() })
        if (sampleAllocations && i === 1) {
          await cdp.send('HeapProfiler.startSampling', {samplingInterval:16384})
        } else if (sampleAllocations && i === 2) {
          const {profile} = await cdp.send('HeapProfiler.stopSampling')
          // Only local bundle names and allocation sites are saved, never heap contents.
          const sites = []
          function visit(node) {
            const frame = node.callFrame
            if (node.selfSize) sites.push({bytes:node.selfSize, line:frame.lineNumber, column:frame.columnNumber,
              bundle:frame.url.startsWith('http://localhost:4173/assets/') ? new URL(frame.url).pathname.split('/').pop() : null,
              name:frame.functionName.slice(0,80)})
            node.children.forEach(visit)
          }
          visit(profile.head)
          result.liveAllocations = sites.sort((a,b) => b.bytes-a.bytes)
        }
        await save()
      }
    }
    assert.ok(result.windows.every(row=>row.complete), 'One or more full routes did not finish')
    if (checkRetention) {
      await page.waitForTimeout(10000)
      result.idleGC = await collect()
      await page.goto('about:blank')
      result.unloadedGC = await collect()
    }
  } else if (suite === 'transient') {
    const terrain = page.locator('.camera-reading dt').filter({hasText:/^지형$/}).locator('..').locator('dd')
    assert.equal(await terrain.innerText(), '연결됨')
    let rejectedTiles = 0
    await page.route(/\.terrain(?:\?|$)/, async route => {
      rejectedTiles++
      await route.abort('failed')
    }, {times:1})
    await play(60)
    await terrain.filter({hasText:'타일 오류'}).waitFor({timeout:45000})
    assert.equal(await page.getByRole('region', {name:'초기 지도 준비'}).count(), 0)
    await button('일시정지').click()
    await button('재개').click()
    const start = Date.now()
    // Leave the camera moving so new tile requests can supply current-view evidence.
    const autoRecovered = await terrain.filter({hasText:'연결됨'}).waitFor({timeout:95000})
      .then(() => true, error => { if (error.name !== 'TimeoutError') throw error; return false })
    result.transient = {rejectedTiles, autoRecovered, resumed:true, observationMs:Date.now()-start, finalLayer:await terrain.innerText()}
    assert.equal(rejectedTiles, 1)
  } else if (suite === 'rates') {
    for (let trial = 2; trial <= 3; trial++) {
      await reset()
      focus()
      await sample('stationary-'+trial,10000)
      for (const speed of [10,20,60]) {
        await play(speed)
        await sample(speed+'x-'+trial,10000)
      }
    }
  } else if (suite === 'profile') {
    await play(1)
    await profileSample('chrome',20000)
  } else if (suite === 'occlusion') {
    // Repeat on the moving route without the CPU profiler to test measurement overhead separately.
    const moving = process.argv.includes('--moving')
    if (moving) await play(1)
    focus()
    await sample('uncovered',12000)
    const coverBrowser = await chromium.launch({ channel: 'chrome', headless: false })
    try {
      const cover = await coverBrowser.newPage({viewport:null})
      await cover.setContent('<body style="background:#24333e;color:white">S14-P · Chrome 가림 시험</body>')
      const coverCdp = await cover.context().newCDPSession(cover)
      const { windowId } = await coverCdp.send('Browser.getWindowForTarget')
      await coverCdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'maximized'}})
      await cover.bringToFront()
      const coverSystem = await coverBrowser.newBrowserCDPSession()
      const coverPid = (await coverSystem.send('SystemInfo.getProcessInfo')).processInfo.find(p=>p.type==='browser').id
      execFileSync('powershell.exe',['-NoProfile','-File','scripts/Send-ResponsiveTestKey.ps1',String(coverPid),'focus'],{windowsHide:true})
      if (moving) await sample('covered',40000)
      else await profileSample('covered',16000)
    } finally { await coverBrowser.close() }
    await page.bringToFront()
    focus()
    await sample('uncovered-again',12000)
    await page.goto('about:blank')
    result.domControl = await measureFrames(page,10000)
  } else {
    for (let trial=1; trial<=3; trial++) {
      await play(1)
      await sample('1x-'+trial,10000)
    }
    if (suite === 'short' && label === 'final') {
      await reset()
      await sample('stationary',10000)
      for (const speed of [10,20,60]) { await play(speed); await sample(speed+'x',10000) }
      for (const name of ['조종석 창틀','미니맵','발표 모드']) {
        await reset()
        await button(name).click()
        await play(1)
        await sample(name,10000)
        await button(name === '발표 모드' ? '일반 재생' : name).click()
      }
      for (const [quality,width] of [['performance',1632],['quality',2208],['balanced',1920]]) {
        await button('설정').click()
        await page.getByLabel('그래픽 품질').selectOption(quality)
        await button('진단').click()
        await page.waitForFunction(w=>document.querySelector('.cesium-host canvas').width===w,width)
        await play(1)
        await sample('quality-'+quality,8000)
      }
      await play(1)
      const beforeZoom = Number(await page.getByRole('slider').inputValue())
      await page.setViewportSize({width:1440,height:900})
      const priorDpr = await page.evaluate(() => window.devicePixelRatio)
      nativeKey('in')
      await page.waitForFunction(dpr=>window.devicePixelRatio!==dpr,priorDpr)
      await page.waitForFunction(t => Number(document.querySelector('#pilot-time').value)>t,beforeZoom)
      result.zoomDuringPlayback = await page.evaluate(() => ({dpr: window.devicePixelRatio,
        elapsed: Number(document.querySelector('#pilot-time').value)}))
      result.zoomDuringPlayback.beforeDpr = priorDpr
      nativeKey('reset')
    }
  }
  result.finalGC = await collect()
  result.completed = true
} catch (e) {
  result.failure = String(e.message).replace(/https?:\/\/[^\s]+/g,'[URL]').slice(0,1200)
  throw e
} finally {
  await save()
  hostMonitor?.kill()
  focusMonitor?.kill()
  if (nativeProcess && browser?.isConnected()) {
    const session = await browser.newBrowserCDPSession()
    await session.send('Browser.close').catch(() => {})
  }
  await browser?.close()
  if (nativeProcess && nativeProcess.exitCode === null) nativeProcess.kill()
  if (profileDir) {
    assert.equal(dirname(resolve(profileDir)),resolve(tmpdir()))
    assert.match(basename(profileDir),/^vfr-stability-chrome-[A-Za-z0-9]+$/)
    await rm(profileDir,{ recursive:true,force:true,maxRetries:8,retryDelay:250 })
  }
}
