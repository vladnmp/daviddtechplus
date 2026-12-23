// Fix 2b, the last pass: the tour's test in practice ends practice only where the test is known to run (review 5),
// tour off right after a reset stays off (review 9), and the reset list's old rules copy (render audit 7).

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { NOW, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}
const call = async ($: Engine, tool: string, fields: Record<string, unknown> = {}): Promise<string> => String((await $.tool.call({ tool, ...fields } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string): Promise<string> => String((await $.command.run(typed(command, args) as never)).text ?? '')
const isPractice = async ($: Engine) => /Bar replay is on/.test(await call($, READ_TOOL_NAME))

test('step 3 in practice: a test held by a busy funding read leaves practice on; once it runs, practice ends first and says the score', { timeoutMs: 120_000 }, async ($, on) => {
  let isBusy = true
  engine(on, { candles: () => candlesFixture(400), funding: () => (isBusy ? null : []) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 3 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-chart', 'practice 20')).toMatch(/^Practice \(Replay\) from the /)
  expect(await call($, CHART_TOOL_NAME, { guess: 'higher' })).toMatch(/right|wrong|Higher/i)
  // The busy page is asked once more after a short wait on the clock: it moves while the test runs.
  let done = false
  const asked = call($, TEST_TOOL_NAME, { enter: 'rsi < 35', hold: 24 }).then(r => ((done = true), r))
  for (let k = 0; k < 50 && !done; k++) await clock.advance(100)
  const held = await asked
  expect(held).toMatch(/busy partway through BTC's funding/)
  expect(held).not.toMatch(/Practice ended first/)
  // Nothing ran, so practice and its hidden candles are still on.
  expect(await isPractice($)).toBe(true)
  isBusy = false
  const ran = await call($, TEST_TOOL_NAME, { enter: 'rsi < 35', hold: 24 })
  expect(ran).toMatch(/^Practice ended first, so the test reads live candles\. Practice done: [01] of 1 right\. The chart is live again\.\n/)
  expect(ran).toMatch(/\nTest: BTC 1h on Hyperliquid, long, enter when rsi < 35/)
  expect(await isPractice($)).toBe(false)
})

test('step 3 in practice: a history read that fails leaves practice on', { timeoutMs: 120_000 }, async ($, on) => {
  let isDown = false
  engine(on, { candles: () => candlesFixture(400), candleStatus: coin => (isDown && coin === 'ETH' ? 429 : undefined) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 3 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'ETH 1h')
  expect(await run($, 'lab-chart', 'practice 20')).toMatch(/^Practice \(Replay\) from the /)
  isDown = true
  const held = await call($, TEST_TOOL_NAME, { enter: 'rsi < 35', hold: 24, coin: 'ETH', interval: '1h' })
  expect(held).toMatch(/Could not read ETH 1h history from Hyperliquid just now/)
  expect(held).not.toMatch(/Practice ended first/)
  isDown = false
  expect(await isPractice($)).toBe(true)
})

test('right after reset everything, tour off through the chart tool keeps the tour off for the next session, as /lab tour off does', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const m = memStore(on, { tourStep: 0, guideDone: true, watch: ['BTC'] })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await run($, 'lab-chart', 'reset everything')).toMatch(/^Desk reset: /)
  expect([...m.keys()]).toEqual([])
  // The rule of review 9: a reset member is a new member next session, whatever is typed after the wipe...
  await run($, 'lab-chart', 'BTC 1h')
  expect(m.get('tourStep')).toBe(1)
  // ...unless they turn the tour off: then it stays off.
  expect(await call($, CHART_TOOL_NAME, { tour: 'off' })).toMatch(/The tour is off already/)
  expect(m.get('tourStep')).toBe(0)
})

test('the reset list calls the saved rules copy an old copy when the rules file is kept, never "your rules" twice', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0, myRules: '- old rule', studies: ['rsi 14'] })
  const files = new Map<string, string>([['/data/lab-desk/my-trading-rules.md', '- never more than 1% a trade\n']])
  const key = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.read', (_, e, next) => (files.has(key(e.path)) ? { value: files.get(key(e.path)) as string } : next(e)))
  on('fs.stat', (_, e, next) => (files.has(key(e.path)) ? { value: { kind: 'file' as const, isLink: false, size: 10, mtimeMs: NOW } } : next(e)))
  on('fs.list', () => ({ value: [] }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ask = await run($, 'lab-chart', 'reset')
  expect(ask).toMatch(/· wipes 3 saved items: .*an old copy of your rules/)
  expect(ask).toMatch(/\nIt keeps: your rules \(.*my-trading-rules\.md\)\.\n/)
  expect(ask.match(/your rules/g)?.length).toBe(2)
})

test('chart_read says its tour line and its return lines before the candles\' CSV, never after it; the data line stays last', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, {})
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab', '')
  const rows = (await call($, READ_TOOL_NAME)).split('\n')
  const csvAt = rows.findIndex(l => /^Last 30 candles:$/.test(l))
  expect(rows[csvAt - 1]).toMatch(/^Tour: step 1 of 3 \(Explain\) is open for the member: /)
  expect(rows.at(-1)).toMatch(/^Market data: /)
})

test('chart_read after the tour: the since and New-in lines before the CSV', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0, lastVisit: { at: NOW - 30 * 3_600_000, coin: 'BTC', tf: '1h', test: 'rsi < 35 hold 24', testOn: 'BTC 1h' }, triesTotal: { 'BTC 1h': 2 } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const rows = (await call($, READ_TOOL_NAME)).split('\n')
  const csvAt = rows.findIndex(l => /^Last 30 candles:$/.test(l))
  expect(rows.slice(csvAt - 2, csvAt)).toEqual([
    'Since yesterday: last test BTC 1h: rsi < 35 hold 24 (2 tries there so far).',
    'New in 1.5.6: your plan checked against your real position and resting orders, a notice when an open position has no stop, and fill live, a test priced from the order book now (/lab-trades check). More: /lab new',
  ])
  expect(rows.at(-1)).toMatch(/^Market data: /)
})

test('step 3 in practice, typed: /lab-test ends practice first, says the score, reads the live candles and ends the tour', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const m = memStore(on, { tourStep: 3 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-chart', 'practice 20')).toMatch(/^Practice \(Replay\) from the /)
  const ran = await run($, 'lab-test', 'rsi < 35 hold 24')
  // No guess was made, so there is no score to say.
  expect(ran).toMatch(/^Practice ended first, so the test reads live candles\.\nTest: BTC 1h on Hyperliquid, long, enter when rsi < 35/)
  expect(await isPractice($)).toBe(false)
  expect(m.get('tourStep')).toBe(0)
  // The same test again, live: the same candles, so the same span (practice's cut is not in the first one).
  const span = (text: string) => /\. (\d{4}-\d\d-\d\d \d\d:\d\d to \d{4}-\d\d-\d\d \d\d:\d\d UTC);/.exec(text)?.[1] ?? null
  const live = await run($, 'lab-test', 'rsi < 35 hold 24')
  expect(span(live)).not.toBeNull()
  expect(span(ran)).toBe(span(live))
})

test('with no data folder the rules live in the saved notes: the reset list keeps them and never calls them an old copy', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0, myRules: '- never more than 1% a trade', studies: ['rsi 14'] })
  on('process.hookEnv', () => ({ value: {} }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ask = await run($, 'lab-chart', 'reset')
  expect(ask).not.toMatch(/old copy/)
  expect(ask).toMatch(/· wipes 2 saved items: /)
  expect(ask).toMatch(/\nIt keeps: your rules \(\/lab-rules\)\.\n/)
})
