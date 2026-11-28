import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'
import { URL } from 'node:url'
import { chromium } from 'playwright-core'
import { permitPlayback, verifyIntegration } from './test-pilot-integration.mjs'

const host = new URL(process.argv[2] ?? 'http://localhost:4173')
const s14 = process.argv.includes('--s14')
const outputRoot = process.argv.includes('--stability') ? 'test-results/s14-p/' + new Date().toISOString().replace(/[:.]/g, '-') :
  process.argv.includes('--responsive') ? 'test-results/s14-r' : 'test-results'
const output = s14 ? outputRoot + '/s14-integration' : process.argv.includes('--s13') ? outputRoot + '/s13-integration' : outputRoot
// Keep the fixed CSS viewport visible on a high-DPI desktop during integration tests.
const browser = await chromium.launch({
  channel: 'chrome', headless: false, args: ['--start-maximized', '--force-device-scale-factor=1'],
})
try {
  const viewport = { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1, acceptDownloads: true })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await mkdir(output, { recursive: true })
  const screenshot = label => page.screenshot({ path: output + '/s09-' + host.port + '-' + label + '.png' })
  const button = name => page.getByRole('button', { name, exact: true })
  const input = name => page.getByLabel(name, { exact: true })
  const selection = (label, name, data) => input(label).setInputFiles({
    name, buffer: Buffer.from(data), mimeType: 'application/octet-stream',
  })
  const editorName = input('계획 명칭')
  const preview = page.getByRole('heading', { name: '가져오기 미리보기' })
  const kml = () => input('KML 가져오기').setInputFiles('public/samples/import-demo.kml')
  const nav = () => input('NAV LOG 가져오기').setInputFiles('public/samples/import-demo-navlog.json')
  const group = (prefix, i) => page.getByRole('group', { name: new RegExp('^' + prefix + ' ' + i + '( ·|$)') })
  const save = async () => {
    const downloading = page.waitForEvent('download', { timeout: 10000 })
    await button('JSON 저장').click()
    return readFile(await (await downloading).path(), 'utf8')
  }
  await page.goto(new URL('/?mode=editor', host).href)
  const editorLoad = await page.evaluate(() => {
    /* global performance */
    const navigation = performance.getEntriesByType('navigation')[0]
    const scripts = performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname.endsWith('.js'))
    return { domMs: Math.round(navigation.domContentLoadedEventEnd), loadMs: Math.round(navigation.loadEventEnd),
      scriptBytes: scripts.reduce((bytes, entry) => bytes + entry.decodedBodySize, 0) }
  })
  await button('샘플 불러오기').click()
  await page.getByRole('status').filter({ hasText: '편집기에 계획을 불러왔습니다' }).waitFor()
  if (process.argv.includes('--release')) {
    const original = JSON.parse(await save())
    const destination = original.waypoints.findIndex(p => p.type === 'destination') + 1
    await page.getByRole('combobox',{name:/^추가할 지점 유형/}).selectOption('via')
    await button('지점 추가').click()
    const newPoint = group('지점', destination)
    assert.equal(await newPoint.getByLabel('지점 유형', {exact:true}).inputValue(), 'via')
    await newPoint.getByLabel('지점 명칭', {exact:true}).fill('가상 이동 시험')
    await button('지점 ' + destination + ' 위로').click()
    assert.equal(await group('지점', destination - 1).getByLabel('지점 명칭').inputValue(), '가상 이동 시험')
    await button('지점 ' + (destination - 1) + ' 삭제').click()
    assert.deepEqual(JSON.parse(await save()), original)
    const first = group('구간', 1)
    for (const [label, value] of [['계획 지상속도','35'], ['원본 계획 거리','2'],
      ['시작 계획 고도','950'], ['종료 계획 고도','1000'], ['계획 소요시간','45']]) {
      await first.getByLabel(label, {exact:true}).fill(value)
    }
    // The sample's next leg originally starts at 1100 ft AMSL.
    await button('계획 검증').click()
    const nextAltitude = group('구간',2).getByLabel('시작 계획 고도',{exact:true})
    await group('구간',2).getByText(/이전 종료 고도와 현재 시작 고도가 다릅니다/).waitFor()
    await nextAltitude.fill('1000')
    const edited = JSON.parse(await save()).legs[0]
    assert.deepEqual([edited.plannedGroundSpeed.value,edited.plannedDistance.value,edited.startAltitude.value,
      edited.endAltitude.value,edited.plannedDuration.value],[35,2,950,1000,45])
    await button('샘플 불러오기').click()
    await page.getByRole('status').filter({ hasText: '편집기에 계획을 불러왔습니다' }).waitFor()
  }
  await editorName.fill('S09 가상 공원 발표')
  await input('이륙 방향').selectOption('manual')
  await input('이륙 헤딩 (°)').fill('359')
  await input('착륙 방향').selectOption('manual')
  await input('착륙 헤딩 (°)').fill('270')
  if (s14) {
    await page.getByLabel('체크포인트 기본 표시').selectOption('focus')
    await input('이륙 연출').check()
    await input('착륙 연출').check()
    await page.getByLabel('이륙 길이').selectOption('2')
    await page.getByLabel('착륙 길이').selectOption('2')
  }
  const before = await save()
  await kml()
  await preview.waitFor()
  await button('가져오기 취소').click()
  assert.deepEqual(JSON.parse(await save()), JSON.parse(before))
  await selection('KML 가져오기', 'bad.kml', '<kml><Folder></kml>')
  await page.getByRole('alert').waitFor()
  await selection('KML 가져오기', 'bad.kmz', 'PK')
  await page.getByRole('alert').filter({ hasText: 'KMZ' }).waitFor()
  await kml()
  await selection('NAV LOG 가져오기', 'bad.json', '{')
  await page.getByRole('alert').filter({ hasText: '문법' }).waitFor()
  assert.equal(await button('편집기에 적용').isDisabled(), true)
  assert.deepEqual(JSON.parse(await save()), JSON.parse(before))

  // The only HTML passed to Chrome here is a synthetic local attachment.
  const html = '<script>\nconst DATA = {"legs":[{"sub":[{"a":"가상 출발","b":"가상 도착","alt0":900,"alt1":900,"ete":1}]}]};'
    + '\ndocument.title="unexpected";</script><img src="https://unused.invalid/source">'
  const external = []
  page.on('request', r => { if (r.url().includes('unused.invalid')) external.push(r.url()) })
  await selection('NAV LOG 가져오기', 'synthetic.html', html)
  await page.getByText('synthetic.html', { exact: true }).first().waitFor()
  assert.notEqual(await page.title(), 'unexpected')
  assert.deepEqual(external, [])
  await nav()
  const mapping = input('KML 연결 중앙 CP')
  await mapping.waitFor()
  assert.equal(await mapping.inputValue(), '')
  await mapping.selectOption('import-point-3')
  const route = page.getByRole('table', { name: '구간 미리보기' })
  assert.match(await route.innerText(), /가상 출발 → 가상 공원선 · 좌표 2 → 가상 중앙/)
  await page.evaluate(() => { /* global window */ window.scrollTo(0, 0) })
  await screenshot('preview')
  await button('편집기에 적용').click()
  await preview.waitFor({ state: 'hidden' })
  assert.equal(await input('이륙 헤딩 (°)').inputValue(), '359')
  assert.equal(await input('착륙 헤딩 (°)').inputValue(), '270')
  await group('구간', 1).getByLabel('계획 소요시간', { exact: true }).fill('0.75')
  const saved = await save()
  const plan = JSON.parse(saved)
  if (s14) {
    assert.equal(plan.playbackSettings.checkpointMode, 'focus')
    assert.deepEqual(plan.playbackSettings.presentation, {
      departure: true, arrival: true, departureSeconds: 2, arrivalSeconds: 2, groundAglMeters: 2.5,
    })
  }
  assert.equal(plan.importRecords.find(r => r.section === 'legs[0]').fields.durationMin, 0.5)
  assert.deepEqual(plan.legs[0].plannedDuration, { unit: 'min', value: 0.75 })
  assert.equal(plan.waypoints.length, 4)
  assert.equal(plan.legs.length, 2)
  await button('새 계획').click()
  await selection('JSON 불러오기', 'saved.json', saved)
  await page.getByRole('status').filter({ hasText: '편집기에 계획을 불러왔습니다' }).waitFor()
  assert.deepEqual(JSON.parse(await save()), plan)
  plan.playbackSettings.speedMultiplier = 1.25
  await button('새 계획').click()
  await selection('JSON 불러오기', 'custom-rate.json', JSON.stringify(plan))
  await page.getByRole('status').filter({ hasText: '편집기에 계획을 불러왔습니다' }).waitFor()
  assert.deepEqual(JSON.parse(await save()), plan)
  await button('검증 후 재생').click()
  await page.waitForURL('**/?mode=pilot&plan=custom')
  const field = (name, value) => page.getByText(name, { exact: true }).locator('..').locator('dd').filter({ hasText: value })
  await field('현재 지점', '가상 출발').waitFor()
  await button('설정').click()
  if (s14) {
    assert.equal(await page.getByLabel('이륙 연출').isChecked(), true)
    assert.equal(await page.getByLabel('착륙 길이').inputValue(), '2')
    assert.equal(await page.getByLabel('지도 지점').inputValue(), 'focus')
    await page.getByLabel('지도 지점').selectOption('major')
  }
  await page.getByLabel('이륙 연출').check()
  await page.getByLabel('착륙 연출').check()
  await page.getByLabel('이륙 길이').selectOption('2')
  await page.getByLabel('착륙 길이').selectOption('2')
  await button('패널 닫기').click()
  await field('시각적 단계', '출발 지상').waitFor()
  await button('진단').click()
  await field('방위 / 피치', '359.0°').waitFor()
  await button('패널 닫기').click()
  const rate = page.getByRole('combobox', { name: /^배속/ })
  assert.equal(await rate.inputValue(), '1.25')
  await rate.selectOption('10')
  const preparation = await permitPlayback(page)
  await button('발표 모드').click()
  if (s14) await screenshot('departure')
  await button('재생').click()
  await field('현재 지점', '가상 중앙').waitFor({ timeout: 25000 })
  await screenshot('playback')
  await field('상태', '완료').waitFor({ timeout: 20000 })
  await field('현재 지점', '가상 도착').waitFor()
  await field('시각적 단계', '도착 지상').waitFor()
  if (s14) await screenshot('arrival')
  await button('일반 재생').click()
  await button('진단').click()
  await field('방위 / 피치', '270.0°').waitFor()
  const integration = process.argv.includes('--integration') &&
    await verifyIntegration({ page, browser, host, plan, preparation, output })
  if (s14) {
    await page.goto(new URL('/?mode=editor', host).href)
    assert.equal(await page.getByLabel('체크포인트 기본 표시').inputValue(), 'major')
    const after = JSON.parse(await save())
    assert.deepEqual(after.playbackSettings.presentation, plan.playbackSettings.presentation)
    assert.deepEqual(after.importRecords, plan.importRecords)
  }
  assert.deepEqual(errors, [])
  if (integration && (s14 || process.argv.includes('--s13'))) {
    await writeFile(output + '/integration.json', JSON.stringify(integration, null, 2))
  }
  console.log(JSON.stringify({ chrome: browser.version(), editorLoad, viewport, points: plan.waypoints.length, legs: plan.legs.length,
    originalRows: plan.importRecords.length, cancelledWithoutChange: true, roundTrip: true, completed: true, preparation, pageErrors: errors.length }))
} finally {
  await browser.close()
}
