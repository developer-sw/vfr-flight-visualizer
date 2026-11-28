/* global document, sessionStorage, performance, window */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { closeSync, openSync, writeSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { chromium } from 'playwright-core'
import { endurancePlan } from './endurance-plan.mjs'
import { enterFullscreen, permitPlayback } from './test-pilot-integration.mjs'
import { readSnapshot, compareGraphs, readViewerCounts } from './compare-playback-heaps.mjs'

// Same production page for every pass. All observations are taken after arrival.
const nativeDetails=process.argv.includes('--native-details')
const rounds=nativeDetails?2:5
const output = join('test-results','s14-p2',new Date().toISOString().replace(/[:.]/g,'-')+(nativeDetails?'-native-memory':'-memory'))
await mkdir(output,{recursive:true})
const headless=process.argv.includes('--headless')
const browser = await chromium.launch({channel:'chrome',headless})
const first = join(output,'first.heapsnapshot')
const last = join(output,'last.heapsnapshot')
const result = {chrome:browser.version(),headless,nativeDetails,runs:[]}
let currentPhase='initializing', currentRun=0, readFailureState
const save = () => writeFile(join(output,'report.json'),JSON.stringify(result,null,2))
try {
  const page = await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1})
  await page.addInitScript(plan=>sessionStorage.setItem('vfr-applied-plan-v1',JSON.stringify(plan)),await endurancePlan(false))
  await page.goto('http://localhost:4173/?mode=pilot&plan=custom')
  if (!headless) await enterFullscreen(page)
  await page.bringToFront()
  const button = name => page.getByRole('button',{name,exact:true})
  await permitPlayback(page)
  await button('설정').click()
  const quality=await page.getByLabel('그래픽 품질').inputValue()
  assert.equal(quality,'balanced')
  await page.getByLabel('이륙 연출').check()
  await page.getByLabel('착륙 연출').check()
  await button('패널 닫기').click()
  await permitPlayback(page)
  await button('진단').click()
  const cdp = await page.context().newCDPSession(page)
  const system = await browser.newBrowserCDPSession()
  const {processInfo} = await system.send('SystemInfo.getProcessInfo')
  const browserPid = processInfo.find(item=>item.type==='browser').id
  const {gpu}=await system.send('SystemInfo.getInfo')
  result.environment=await page.evaluate(()=>{
    const canvas=document.querySelector('.cesium-host canvas')
    return {viewport:[window.innerWidth,window.innerHeight],buffer:[canvas.width,canvas.height],dpr:window.devicePixelRatio,
      visibility:document.visibilityState,cockpit:!!document.querySelector('.cockpit-frame'),minimap:!!document.querySelector('.pilot-minimap')}
  })
  Object.assign(result.environment,{quality,renderer:gpu.auxAttributes.glRenderer})
  assert.deepEqual(result.environment.buffer,[1920,1080])
  assert.deepEqual(result.environment.viewport,[1920,1080])
  await save()
  await system.detach()
  await cdp.send('HeapProfiler.enable')
  async function snapshot(path) {
    const file = openSync(path,'wx')
    const append = ({chunk}) => writeSync(file,chunk)
    cdp.on('HeapProfiler.addHeapSnapshotChunk',append)
    try { await cdp.send('HeapProfiler.takeHeapSnapshot',{reportProgress:false}) }
    finally { cdp.off('HeapProfiler.addHeapSnapshotChunk',append); closeSync(file) }
  }
  const arrival = page.getByRole('region',{name:'도착 지도 준비'})
  async function endState() {
    return page.evaluate(()=>{
      const fields = new Map([...document.querySelectorAll('dt')].map(dt=>[dt.textContent,dt.nextElementSibling?.textContent]))
      return {state:fields.get('상태'), phase:fields.get('시각적 단계'), visits:fields.get('도달·통과 / 전체'),
        elapsed:Number(document.querySelector('#pilot-time').value), queues:fields.get('지형·영상 / 건물 대기'),
        mapState:document.querySelector('[aria-label="도착 지도 준비"]')?.getAttribute('data-map-state'),
        buildingMemory:fields.get('건물 타일 메모리'), canvases:document.querySelectorAll('.cesium-host canvas').length,
        documentTimeOrigin:performance.timeOrigin,visibility:document.visibilityState}
    })
  }
  readFailureState=endState
  async function settledArrival() {
    const deadline=Date.now()+60000
    let quietSince=null
    while (Date.now()<deadline) {
      const state=await endState()
      if (state.queues==='0 / 0' && state.mapState==='ready') {
        quietSince??=Date.now()
        if (Date.now()-quietSince>=5000) return state
      } else quietSince=null
      await page.waitForTimeout(1000)
    }
    throw new Error('Arrival did not stay ready with empty tile queues for five seconds')
  }
  let baseline
  for (let run=1;run<=rounds;run++) {
    currentRun=run
    currentPhase='start'
    if (!headless) {
      await page.bringToFront()
      execFileSync('powershell.exe',['-NoProfile','-File','scripts/Send-ResponsiveTestKey.ps1',String(browserPid),'focus'],{windowsHide:true})
    }
    await button('초기화').click()
    await page.getByRole('combobox',{name:/^배속/}).selectOption('60')
    await button('재생').click()
    await page.locator('.pilot-console-status dd').filter({hasText:'재생 중'}).waitFor()
    currentPhase='waiting for ready arrival'
    await arrival.locator('xpath=self::*[@data-map-state="ready"]').waitFor({timeout:225000})
    currentPhase='checking settled queues'
    const state = await settledArrival()
    assert.equal(state.state,'완료')
    assert.equal(state.phase,'도착 지상')
    assert.equal(state.visits,'31 / 31')
    assert.equal(state.elapsed,3600)
    assert.equal(state.queues,'0 / 0')
    assert.equal(state.canvases,1)
    if (run>1) assert.equal(state.documentTimeOrigin,result.runs[0].documentTimeOrigin)
    await cdp.send('HeapProfiler.collectGarbage')
    currentPhase='reading heap'
    const {usedSize,backingStorageSize,embedderHeapUsedSize} = await cdp.send('Runtime.getHeapUsage')
    result.runs.push({run,...state,heapMiB: +(usedSize/1048576).toFixed(2),
      backingStorageSize,embedderHeapUsedSize,...await cdp.send('Memory.getDOMCounters')})
    await save()
    if (run===1 || run===rounds) {
      const path = run===1 ? first : last
      await snapshot(path)
      const graph = readSnapshot(path,baseline,nativeDetails)
      await rm(path)
      if (run===1) baseline=graph
      else result.heapComparison=compareGraphs(baseline,graph)
    }
    result.runs.at(-1).viewer = await readViewerCounts(cdp,baseline.viewerId)
    await save()
  }
  if (nativeDetails) {
    // Only after both comparable terminal measurements. These counters do not
    // control Playwright's separate Network session or flush the map tile cache.
    const resourceCount=()=>page.evaluate(()=>performance.getEntriesByType('resource').length)
    const resourceEntriesBefore=await resourceCount()
    await cdp.send('Runtime.discardConsoleEntries')
    await page.evaluate(()=>performance.clearResourceTimings())
    await page.waitForTimeout(5000)
    await cdp.send('HeapProfiler.collectGarbage')
    result.afterInspectorCleanup={resourceEntriesBefore,resourceEntriesAfter:await resourceCount(),
      state:await endState(),heap:await cdp.send('Runtime.getHeapUsage'),dom:await cdp.send('Memory.getDOMCounters')}
  }
  result.completed = true
} catch (error) {
  result.failure={run:currentRun,phase:currentPhase,kind:error.name,
    lastState:readFailureState ? await readFailureState().catch(()=>null) : null}
  throw error
} finally {
  try { await browser.close() }
  finally {
    await Promise.all([rm(first,{force:true}),rm(last,{force:true})])
    await save()
  }
}
