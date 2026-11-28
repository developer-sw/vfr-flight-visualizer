import assert from 'node:assert/strict'
import console from 'node:console'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'

// Cross-check the long run against native window samples taken independently of Chrome.
const dir = process.argv[2]
assert.ok(dir, 'Pass the result directory from a --release-foreground run')
const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'))
assert.ok(report.completed && report.suite === 'long' && report.runs.length === 1)
const run = report.runs[0]
const start = Date.parse(run.startedAt)
const end = start + run.wallMs
const rows = (await readFile(join(dir, 'host.jsonl.focus'), 'utf8')).trim().split(/\r?\n/)
  .map(line => JSON.parse(line.trim())).filter(row => Date.parse(row.utc) >= start && Date.parse(row.utc) <= end)
const times = [start, ...rows.map(row => Date.parse(row.utc)), end]
const maximumGapMs = Math.max(...times.slice(1).map((time,i) => time - times[i]))
const browserSeconds = run.seconds.filter(second => second.visible !== undefined)
const result = {
  samples:rows.length, foregroundAndExposed:rows.filter(r => r.foreground && r.exposed === 9).length,
  maximumGapMs, browserSeconds:browserSeconds.length,
  visibleAndFocused:browserSeconds.filter(s => s.visible === 'visible' && s.focus).length,
  focusOrVisibilityEvents:run.events.length, wallMs:run.wallMs,
  planSeconds:run.timelineEnd-run.timelineStart, fps:run.fps, maxFrameMs:run.maxMs,
  tailMs:run.tailMs, over100:run.over100, over1000:run.over1000, contextLosses:run.contextsLost,
}
console.log(JSON.stringify(result,null,2))
assert.ok(run.wallMs >= 599990 && run.wallMs < 601000 && rows.length > 0)
// Reject holes longer than a second in the nominal 250 ms native sampling.
assert.ok(maximumGapMs < 1000 && result.foregroundAndExposed === rows.length, 'Unverified Windows foreground')
assert.ok(browserSeconds.length >= 600 && result.visibleAndFocused === browserSeconds.length && !run.events.length,
  'Unverified document focus or visibility')
assert.ok(run.fps >= 30 && run.over1000 === 0 && run.tailMs < 1000 && run.contextsLost === 0,
  'Foreground playback did not meet the release target')
