/* global document, window, performance, requestAnimationFrame, Blob */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { endurancePlan } from './endurance-plan.mjs'

// This probe uses only ordinary page APIs. Chrome starts without a debugging port or automation switches.
async function measureInPage() {
  const results = { runs:[], automation:window.navigator.webdriver }
  const button = name => [...document.querySelectorAll('button')].find(el=>el.textContent.trim()===name)
  const wait = ms => new Promise(done=>window.setTimeout(done,ms))
  try {
    const start = performance.now()
    while (!button('재생') || button('재생').disabled) {
      button('지도 확인 후 계속')?.click()
      if (performance.now()-start > 45000) throw new Error('Initial map not ready')
      await wait(200)
    }
    results.preparationMs = Math.round(performance.now()-start)
    button('진단').click()
    const canvas = document.querySelector('.cesium-host canvas')
    results.viewport = [window.innerWidth,window.innerHeight,window.devicePixelRatio,canvas.width,canvas.height]
    for (let trial=0; trial<3; trial++) {
      button('초기화').click()
      const deadline = performance.now() + 30000
      while (!button('재생') || button('재생').disabled || Number(document.querySelector('#pilot-time').value) !== 0) {
        button('지도 확인 후 계속')?.click()
        if (performance.now() > deadline) throw new Error('Reset did not restore playback')
        await wait(100)
      }
      button('재생').click()
      const intervals = []
      const t0 = performance.now()
      let last=t0
      await new Promise(done=>{
        function frame() {
          const now=performance.now()
          intervals.push(now-last)
          last=now
          if (now-t0>=10000) done()
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      })
      const end=Number(document.querySelector('#pilot-time').value)
      if (!(end > 0)) throw new Error('Playback clock did not advance')
      results.runs.push({fps:+(intervals.length*1000/(last-t0)).toFixed(2),maxMs:+Math.max(...intervals).toFixed(1),
        over100:intervals.filter(ms=>ms>=100).length,over1000:intervals.filter(ms=>ms>=1000).length,elapsed:end})
    }
  } catch (error) { results.failure = error.message }
  const link = document.createElement('a')
  link.href = window.URL.createObjectURL(new Blob([JSON.stringify(results)],{type:'application/json'}))
  link.download = 'direct.json'
  link.click()
}
const output = resolve('test-results/s14-p',new Date().toISOString().replace(/[:.]/g,'-')+'-final-direct')
await mkdir(output,{recursive:true})
const profile = await mkdtemp(join(tmpdir(),'vfr-direct-'))
const name = 'qa-direct-'+randomUUID()+'.html'
const html = resolve('dist',name)
let browser, monitor
try {
  await mkdir(join(profile,'Default'))
  await writeFile(join(profile,'Default','Preferences'),JSON.stringify({download:{default_directory:output,prompt_for_download:false}}))
  const index = await readFile('dist/index.html','utf8')
  const plan = JSON.stringify(await endurancePlan(true)).replaceAll('<','\\u003c')
  await writeFile(html,index.replace('</head>',`<script>sessionStorage.setItem('vfr-applied-plan-v1',JSON.stringify(${plan}));window.addEventListener('load',${measureInPage.toString()});</script></head>`))
  browser = spawn(join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'),
    ['--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--start-maximized','http://localhost:4173/'+name+'?mode=pilot&plan=custom'],{stdio:'ignore'})
  await delay(1500)
  execFileSync('powershell.exe',['-NoProfile','-File','scripts/Send-ResponsiveTestKey.ps1',String(browser.pid),'focus'],{windowsHide:true})
  monitor = spawn('powershell.exe',['-NoProfile','-File','scripts/Measure-PlaybackHost.ps1',String(browser.pid),join(output,'host.jsonl')],{windowsHide:true,stdio:'ignore'})
  const deadline = Date.now()+110000
  let result
  while (Date.now()<deadline && !result) {
    const data = await readFile(join(output,'direct.json'),'utf8').catch(()=>null)
    if (data) result=JSON.parse(data)
    else await delay(500)
  }
  assert.ok(result && !result.failure && result.runs.length===3, 'Independent Chrome probe did not finish successfully')
} catch (error) {
  await writeFile(join(output,'failure.json'),JSON.stringify({message:error.message}))
  throw error
} finally {
  monitor?.kill()
  if (browser && browser.exitCode===null) {
    execFileSync('powershell.exe',['-NoProfile','-Command',
      '[void](Get-Process -Id '+Number(browser.pid)+').CloseMainWindow()'],{windowsHide:true})
    for (let i=0;i<20 && browser.exitCode===null;i++) await delay(250)
    if (browser.exitCode===null) browser.kill()
  }
  await rm(html,{force:true})
  assert.equal(dirname(resolve(profile)),resolve(tmpdir()))
  assert.match(basename(profile),/^vfr-direct-[A-Za-z0-9]+$/)
  await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:250})
}
