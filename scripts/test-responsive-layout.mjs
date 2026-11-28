/* global document, window, screen, getComputedStyle, sessionStorage, requestAnimationFrame, XMLSerializer, Image */
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { enterFullscreen, measureFrames, permitPlayback } from './test-pilot-integration.mjs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { URL } from 'node:url'

const stage = process.argv[2] ?? 'after'
const suite = process.argv[3] ?? 'matrix'
const host = new URL(process.argv[4] ?? 'http://localhost:4173')
assert.equal(host.hostname, 'localhost')
assert.ok(['before', 'after'].includes(stage), 'Use before or after')
assert.ok(['matrix', 'native', 'dpi', 'performance'].includes(suite), 'Unknown responsive test suite')
const check = stage === 'after'
const original = 'test-results/s14-r/' + host.port + '-' + stage + '-' + suite
const out = existsSync(original + '/measurements.json') ? original + '/runs/' + new Date().toISOString().replace(/[:.]/g, '-') : original
await mkdir(out, { recursive: true })
const sizes = [[800,500],[960,600],[1024,600],[1280,640],[1280,720],[1280,800],[1440,800],[1440,900],[1536,864],[1600,1000],[1920,1080],[1920,1200],[2560,1440],[2880,1800]]
const plan = JSON.parse(await readFile('public/samples/synthetic-inland.json', 'utf8'))
const first = plan.waypoints[0]
const leg = plan.legs[0]
plan.name = '가상 호숫가 교육 발표 · 반응형 검증'
plan.waypoints = Array.from({ length: 34 }, (_, i) => ({ ...first, id: 'p' + i,
  name: '가상 호숫가 산책로 북쪽 전망대와 작은 다리 ' + (i+1), latitude: first.latitude + i * .0003,
  type: i === 0 ? 'departure' : i === 33 ? 'destination' : 'checkpoint' }))
plan.legs = plan.waypoints.slice(1).map((p,i) => ({ ...leg, id: 'l'+i, fromWaypointId:'p'+i, toWaypointId:p.id, viaWaypointIds:[] }))
plan.playbackSettings.takeoffHeadingDegrees = 359
const compareWindow = process.argv.includes('--compare-window')
if (compareWindow) assert.equal(suite,'native')
const profile = compareWindow ? await mkdtemp(join(tmpdir(),'vfr-review-')) : undefined
// Use stock Chrome switches for the native comparison. Only this disposable profile
// accepts the debugging pipe; leave the user's profile and zoom preferences alone.
const nativeContext = profile && await chromium.launchPersistentContext(profile, {
  channel:'chrome',headless:false,viewport:null,ignoreDefaultArgs:true,
  args:['--user-data-dir='+profile,'--remote-debugging-pipe','--no-first-run','--no-default-browser-check','about:blank'],
})
const browser = nativeContext ? nativeContext.browser() : await chromium.launch({ channel:'chrome', headless:false })
const report = { chrome:browser.version(), measurements:[], failures:[] }
const save = () => writeFile(out+'/measurements.json',JSON.stringify(report,null,2))
function verify(test, label) { if (!test) report.failures.push(label) }
const frame = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
async function record(page, label, shot = false) {
  await frame(page)
  const m = await page.evaluate(() => {
    const doc = document.documentElement
    const bounds = e => {
      const {x,y,width,height,right,bottom} = e.getBoundingClientRect()
      return {x,y,width,height,right,bottom}
    }
    const areas = {}
    for (const sel of ['#root','main','.cesium-host','.cesium-host canvas','.cockpit-frame','.pilot-header','.pilot-hud','.pilot-summary','.pilot-next','.pilot-minimap','.pilot-map-loading','.pilot-panel','.pilot-console','.editor-toolbar','.editor-grid','.editor-point','.import-scroll','.workspace']) {
      const el = document.querySelector(sel)
      if (el) areas[sel] = bounds(el)
    }
    const canvas = document.querySelector('.cesium-host canvas')
    const svg = document.querySelector('.cockpit-frame')
    const matrix = svg?.getScreenCTM()
    const actions = [...document.querySelectorAll('.pilot-header a, .pilot-header button, .pilot-transport button, .pilot-transport select, #pilot-time')].map(el => {
      const b=bounds(el)
      const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)
      return { name:el.textContent.trim() || el.id, box:b, hittable:el.contains(hit) }
    })
    const overflowingFacts=[...document.querySelectorAll('.pilot-summary dd')].filter(el =>
      el.getBoundingClientRect().right > el.closest('.pilot-summary').getBoundingClientRect().right + 1).length
    const outside = [...document.querySelectorAll('button, input, select, a, legend, label, .editor-field')].filter(el => {
      const b = el.getBoundingClientRect()
      return b.width && !el.closest('.import-scroll,.cesium-widget') && (b.x < -1 || b.right > doc.clientWidth + 1)
    }).slice(0,12).map(el => ({element:el.id || el.className || el.tagName,box:bounds(el),min:getComputedStyle(el).minWidth}))
    return { inner:[window.innerWidth,window.innerHeight], outer:[window.outerWidth,window.outerHeight],
      client:[doc.clientWidth,doc.clientHeight], scroll:[doc.scrollWidth,doc.scrollHeight],
      visual:[window.visualViewport.width,window.visualViewport.height,window.visualViewport.scale],
      dpr:window.devicePixelRatio,screen:[screen.width,screen.height,screen.availWidth,screen.availHeight],
      areas, outside, actions, overflowingFacts, buffer:canvas && [canvas.width,canvas.height],
      artwork:matrix && [matrix.a,matrix.d,matrix.e,matrix.f] }
  })
  m.label = label
  report.measurements.push(m)
  const bar = m.areas['.pilot-console'], map = m.areas['.cesium-host']
  verify(m.scroll[0] === m.client[0] && !m.outside.length,label+': horizontal overflow')
  if (bar) {
    verify(m.scroll[1] === m.client[1],label+': vertical overflow')
    verify(Math.abs(bar.x+bar.width/2-map.x-map.width/2)<=1 && bar.bottom<=m.client[1]+1,label+': transport')
    const svg = m.areas['.cockpit-frame']
    if (svg) {
      verify(svg.width===map.width && svg.height===map.height,label+': artwork extent')
      const [sx,sy,x,y]=m.artwork
      verify(Math.abs(sx-sy)<.001 && x>=-1 && x+1600*sx<=map.right+1 &&
        y>=-1 && Math.abs(y+900*sy-map.bottom)<=1,label+': cropped cabin')
    }
    verify(!m.overflowingFacts,label+': overflowing readout')
    const notice = m.areas['.pilot-map-loading']
    const hud = m.areas['.pilot-hud']
    if (notice && hud && m.inner[1] <= 440) {
      verify(hud.bottom <= notice.y + 1, label + ': map notice covers HUD')
    }
    verify(m.actions.every(a=>a.hittable),label+': header or transport hit test')
    for (const k of ['.pilot-summary','.pilot-next','.pilot-minimap','.pilot-panel']) {
      const b=m.areas[k]
      if (b && b.height) verify(b.y>=0 && b.bottom<=bar.y+1 && b.right<=m.client[0]+1,label+': '+k)
    }
  }
  if (shot && suite === 'native') {
    // A CSS-pixel clip sent to Chrome at desktop zoom can crop the physical surface.
    const session = await page.context().newCDPSession(page)
    try {
      const { data } = await session.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
      const png = Buffer.from(data, 'base64')
      m.capturePixels = [png.readUInt32BE(16), png.readUInt32BE(20)]
      if (!label.startsWith('fixed-')) {
        assert.ok(Math.abs(m.capturePixels[0] - m.inner[0] * m.dpr) < 6, label + ': screenshot width')
      }
      await writeFile(out + '/' + label + '.png', png)
    } finally { await session.detach() }
  } else if (shot) await page.screenshot({path:out+'/'+label+'.png'})
  return m
}
const button=(p,name)=>p.getByRole('button',{name,exact:true})
async function checkSill(page) {
  return page.locator('.cockpit-frame').evaluate(async svg => {
    const copy=svg.cloneNode(true)
    const {width,height}=svg.getBoundingClientRect()
    copy.setAttribute('width',String(width))
    copy.setAttribute('height',String(height))
    const image=new Image()
    image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(copy))
    await image.decode()
    const c=document.createElement('canvas')
    c.width=width
    c.height=height
    const g=c.getContext('2d')
    g.drawImage(image,0,0)
    const row=g.getImageData(0,c.height-2,c.width,1).data
    for(let i=3;i<row.length;i+=4) if(row[i]<250) return false
    return true
  })
}
async function open(page,mode) {
  await page.goto(new URL('/?mode='+mode+(mode==='pilot'?'&plan=custom':''),host).href)
  if(mode==='pilot') {
    await page.locator('.mini-position').waitFor()
    await permitPlayback(page)
  }
  if(mode==='editor') await page.locator('.editor-point').nth(33).waitFor()
}
try {
  const ctx = nativeContext ?? await browser.newContext({viewport:null})
  await ctx.addInitScript(data => sessionStorage.setItem('vfr-applied-plan-v1',JSON.stringify(data)),plan)
  const page=await ctx.newPage()
  page.setDefaultTimeout(18000)
  const cdp=await ctx.newCDPSession(page)
  const bc=await browser.newBrowserCDPSession()
  const {windowId}=await cdp.send('Browser.getWindowForTarget')
  const setBounds=bounds=>cdp.send('Browser.setWindowBounds',{windowId,bounds})
  const processInfo = await bc.send('SystemInfo.getProcessInfo')
  const pid = processInfo.processInfo.find(p => p.type === 'browser').id
  const activate = action => execFileSync('powershell.exe', [
    '-NoProfile', '-File', 'scripts/Send-ResponsiveTestKey.ps1', String(pid), action,
  ], { windowsHide: true })
  // Compare an archived build at the same authorized origin and asset URLs.
  const baseline = compareWindow ? undefined : process.argv[5]
  if (baseline) {
    assert.equal(stage, 'before')
    await page.route(host.origin + '/?mode=*', route =>
      route.fulfill({ path: baseline + '/index.html', contentType: 'text/html' }))
    await page.route(host.origin + '/assets/index-*', route => {
      const pathname = new URL(route.request().url()).pathname
      return route.fulfill({ path: baseline + pathname,
        contentType: pathname.endsWith('.css') ? 'text/css' : 'text/javascript' })
    })
  }
  if (suite === 'performance') {
    await page.setViewportSize({width:1920,height:1080})
    await page.goto(new URL('/?mode=pilot',host).href)
    await enterFullscreen(page)
    report.preparation=await permitPlayback(page)
    await button(page,'발표 모드').click()
    for(const speed of [1,20]) {
      await page.getByRole('combobox',{name:/^배속/}).selectOption(String(speed))
      await button(page,'재생').click()
      await page.waitForTimeout(4000)
      await button(page,'초기화').click()
      const rate = page.getByRole('combobox', { name: /^배속/ })
      await rate.selectOption(String(speed))
      assert.equal(await rate.inputValue(), String(speed))
      await page.bringToFront()
      activate('focus')
      await button(page,'재생').click()
      const visibility = () => page.evaluate(() => ({ visible: document.visibilityState, focus: document.hasFocus() }))
      report['start'+speed] = await visibility()
      report['frames'+speed]=await measureFrames(page,10000)
      report['end'+speed] = await visibility()
      await button(page,'초기화').click()
    }
    report.gpu=(await bc.send('SystemInfo.getInfo')).gpu.auxAttributes?.glRenderer
  } else if (suite === 'dpi') {
    for(const dpr of [1,1.25,1.5,1.75,2]) {
      const trial=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:dpr})
      const tab=await trial.newPage()
      await tab.goto(new URL('/?mode=pilot',host).href)
      await tab.locator('.mini-position').waitFor()
      for(const id of ['balanced','performance','quality']) {
        await button(tab,'설정').click()
        await tab.getByLabel('그래픽 품질').selectOption(id)
        await button(tab,'패널 닫기').click()
        const width=Math.round(1280*({balanced:1,performance:.85,quality:1.15}[id]))
        await tab.waitForFunction(w=>document.querySelector('.cesium-host canvas').width===w,width)
        const m=await record(tab,'dpr-'+dpr+'-'+id)
        assert.equal(m.areas['.cockpit-frame'].width,1280)
      }
      await trial.close()
    }
  } else if(suite==='native') {
    const key=async action=>{
      for (let attempt = 0; ; attempt++) {
        await page.bringToFront()
        try {
          activate(action)
          break
        } catch (error) {
          // The helper explicitly refuses to send a key when another app holds focus.
          if (attempt >= 2 || !error.stderr?.includes('QA Chrome is not the foreground window')) throw error
          await page.waitForTimeout(600)
        }
      }
      await page.waitForTimeout(250)
    }
    await open(page,'editor')
    const { targetInfo } = await cdp.send('Target.getTargetInfo')
    await bc.send('Browser.setPermission',{ permission:{name:'window-management'}, setting:'granted', origin:host.origin, browserContextId:targetInfo.browserContextId })
    report.displays=await page.evaluate(async()=> (await window.getScreenDetails()).screens.map(s=>({
      internal:s.isInternal,primary:s.isPrimary,left:s.availLeft,top:s.availTop,width:s.width,height:s.height,dpr:s.devicePixelRatio
    })))
    for(const mode of ['editor','pilot']) {
      await open(page,mode)
      await setBounds({windowState:'maximized'})
      await key('reset')
      const normal=report.displays.find(s=>s.primary).dpr
      for(const [percent,action] of [[90,'out'],[80,'out'],[100,'reset'],[110,'in'],[125,'in'],[150,'in'],[175,'in'],[200,'in']]) {
        await key(action)
        for(let retry=0;retry<2;retry++) {
          const actual=await page.evaluate(()=>window.devicePixelRatio)
          if(Math.abs(actual/normal-percent/100)<.015) break
          await page.waitForTimeout(700)
          const current=await page.evaluate(()=>window.devicePixelRatio)
          if(Math.abs(current/normal-percent/100)>=.015) await key(percent===100?'reset':current/normal<percent/100?'in':'out')
        }
        const m=await record(page,mode+'-zoom-'+percent,[80,100,200].includes(percent))
        assert.ok(Math.abs(m.dpr/normal-percent/100)<.015,'Native zoom did not reach '+percent)
      }
      await key('reset')
      await key('fullscreen')
      await record(page,mode+'-F11',true)
      await key('fullscreen')
      await setBounds({windowState:'normal'})
      await setBounds({width:950,height:700})
      await page.waitForTimeout(500)
      await record(page,mode+'-window',true)
      for(const [i,s] of report.displays.entries()) {
        await setBounds({left:s.left+20,top:s.top+20,width:850,height:610})
        await setBounds({windowState:'maximized'})
        await page.waitForTimeout(350)
        await record(page,mode+'-screen-'+i,true)
        await setBounds({windowState:'normal'})
      }
    }
    if (compareWindow) {
      // Hold the actual browser window, origin, profile and scene constant.
      await key('reset')
      await setBounds({width:950,height:650})
      await page.waitForTimeout(400)
      const original = await record(page,'natural-review-window',true)
      const {bounds} = await cdp.send('Browser.getWindowBounds',{windowId})
      const metrics = {width:1920,height:1080,deviceScaleFactor:1,mobile:false}
      try {
        await cdp.send('Emulation.setDeviceMetricsOverride',metrics)
        await page.waitForFunction(() => document.querySelector('.cesium-host canvas').width===1920)
        const fixed = await record(page,'fixed-fhd-review-window',true)
        assert.deepEqual(fixed.inner,[1920,1080])
        assert.deepEqual(fixed.buffer,fixed.inner)
        assert.ok(fixed.inner[0] > original.inner[0] && fixed.inner[1] > original.inner[1])
        assert.deepEqual((await cdp.send('Browser.getWindowBounds',{windowId})).bounds,bounds)
        report.reviewComparison = {bounds, bundle:await page.locator('script[type=module][src]').getAttribute('src')}
      } finally {
        await cdp.send('Emulation.clearDeviceMetricsOverride')
      }
      await page.waitForFunction(w => document.querySelector('.cesium-host canvas').width===w,original.buffer[0])
      const restored = await record(page,'restored-review-window')
      assert.deepEqual(restored.inner,original.inner)
    } else if (!check) {
      await page.setViewportSize({width:1600,height:900})
      await setBounds({width:950,height:650})
      await page.waitForTimeout(500)
      await record(page,'fixed-review-window',true)
    }
  } else {
    for(const mode of ['editor','pilot','map']) {
      await open(page,mode)
      if(mode==='pilot') await page.getByRole('slider').press('ArrowRight')
      const held=mode==='pilot'?await page.getByRole('slider').inputValue():null
      for(const [w,h] of sizes) {
        await page.setViewportSize({width:w,height:h})
        if(mode==='editor') await page.getByLabel('이륙 헤딩 (°)',{exact:true}).scrollIntoViewIfNeeded()
        await record(page,mode+'-'+w+'x'+h, [800,1280,1920].includes(w) && h!==720)
        if(mode==='pilot') {
          assert.equal(await page.getByRole('slider').inputValue(),held)
          if(check) assert.ok(await checkSill(page),'cockpit floor at '+w+'x'+h)
        }
      }
      if(mode==='editor') {
        await page.setViewportSize({width:800,height:500})
        const heading=page.getByLabel('이륙 헤딩 (°)',{exact:true})
        await heading.fill('271')
        for(const label of ['지점 2 위로','지점 2 아래로','지점 2 삭제','구간 2 위로','구간 2 삭제']) await button(page,label).click({trial:true})
        const lat=page.getByLabel('위도 (WGS84 °)',{exact:true}).last()
        await lat.fill('')
        await button(page,'계획 검증').click()
        await page.getByRole('list',{name:'검증 결과'}).waitFor()
        await page.getByLabel('KML 가져오기').setInputFiles('public/samples/import-demo.kml')
        await page.getByLabel('NAV LOG 가져오기').setInputFiles('public/samples/import-demo-navlog.json')
        const mapping=page.getByLabel('KML 연결 중앙 CP')
        await mapping.selectOption('import-point-3')
        await page.setViewportSize({width:960,height:600})
        assert.equal(await heading.inputValue(),'271')
        assert.equal(await lat.inputValue(),'')
        assert.equal(await mapping.inputValue(),'import-point-3')
        await button(page,'편집기에 적용').click({trial:true})
        await record(page,'editor-preview',true)
      }
      if(mode==='pilot') {
        await page.setViewportSize({width:800,height:500})
        for(const menu of ['설정','진단']) {
          await button(page,menu).click()
          const close=button(page,'패널 닫기')
          await page.locator('.pilot-panel').evaluate(el => { el.scrollTop = el.scrollHeight })
          await close.click({trial:true})
          await record(page,menu==='설정'?'settings':'diagnostics',true)
          await close.click()
        }
        for(const name of ['발표 모드','조종석 창틀','미니맵','전체화면','전체화면','조종석 창틀','미니맵','일반 재생']) {
          await button(page,name).click()
          await record(page,'toggle-'+name)
        }
        if (check) {
          const rate = page.getByRole('combobox', { name: /^배속/ })
          await button(page, '초기화').click()
          await rate.selectOption('10')
          await button(page, '재생').click()
          const slider = page.getByRole('slider')
          await page.waitForFunction(() => Number(document.querySelector('#pilot-time').value) > 1)
          const beforeResize = Number(await slider.inputValue())
          await page.setViewportSize({ width: 1440, height: 900 })
          await page.waitForFunction(t => Number(document.querySelector('#pilot-time').value) > t, beforeResize)
          await button(page, '일시정지').click()
          const paused = () => page.evaluate(() => ({
            elapsed: document.querySelector('#pilot-time').value,
            heading: document.querySelector('.mini-position').dataset.heading,
            visit: document.querySelector('.pilot-minimap [data-state=current]').dataset.visit,
          }))
          const snapshot = await paused()
          const canvas = await page.locator('.cesium-host canvas').elementHandle()
          await page.setViewportSize({ width: 960, height: 600 })
          await frame(page)
          assert.deepEqual(await paused(), snapshot)
          assert.equal(await rate.inputValue(), '10')
          assert.ok(await canvas.evaluate(el => el === document.querySelector('.cesium-host canvas')))
          await button(page, '재개').click()
          await button(page, '초기화').click()
          report.resizePlayback = { beforeResize, paused: snapshot, resumed: true }
        }
      }
    }
  }
  await save()
  if(check) assert.deepEqual(report.failures,[])
} finally {
  await save()
  await browser.close()
  if (profile) {
    assert.equal(dirname(resolve(profile)),resolve(tmpdir()))
    assert.match(basename(profile),/^vfr-review-[A-Za-z0-9]+$/)
    await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:250})
  }
}
