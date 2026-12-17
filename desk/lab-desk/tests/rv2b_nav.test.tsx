// Review 2b: probes on the tour state, the read-only tools, parity with the pane, and the reply's last lines.
// Each test states the behaviour a member (or the owner rules) should get; a failing one is a finding.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME, LOOK_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME, warmSettled } from '../hooks/register'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import { rangeDesk } from './fixtures-c'

type Log = { sets: string[]; deletes: string[]; writes: string[]; config: string[] }
function memStore(on: On, start: Record<string, unknown> = {}): { m: Map<string, unknown>; log: Log } {
  const m = new Map<string, unknown>(Object.entries(start))
  const log: Log = { sets: [], deletes: [], writes: [], config: [] }
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (log.sets.push(e.key), m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (log.deletes.push(e.key), m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  on('fs.write', (_, e) => (log.writes.push(e.path), { value: undefined }))
  return { m, log }
}

const call = async ($: Engine, tool: string, fields: Record<string, unknown> = {}): Promise<string> => String((await $.tool.call({ tool, ...fields } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string): Promise<string> => String((await $.command.run(typed(command, args) as never)).text ?? '')

test('A. chart_read with no chart open does not move the tour: step 1 is still open after it', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await call($, READ_TOOL_NAME)).toMatch(/^No chart is open\./)
  // Nothing was explained (there is no chart): the member's first /lab must still say step 1.
  expect(await run($, 'lab', '')).toMatch(/\nTour 1 of 3: /)
})

test('B. the two tools marked isReadOnly write nothing (store, files), yet chart_read moves the tour card in the pane (it must stay)', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const { m, log } = memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab', '')
  await run($, 'lab-watch', 'BTC ETH')
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const title = async () => (await pane.findAll({ type: 'Text' })).map(x => String(x.text ?? '')).find(x => /^Tour · /.test(x)) ?? ''
  expect(await title()).toBe('Tour · 1 of 3 · Explain')
  const before = JSON.stringify([...m.entries()])
  log.sets.length = 0
  log.deletes.length = 0
  log.writes.length = 0
  for (const f of [{}, { trades: true }, { candles: 5 }, { learn: 'rsi' }, { scan: 'oversold' }, { export: 'pine' }, { watchlist: true }]) await call($, READ_TOOL_NAME, f)
  await call($, LOOK_TOOL_NAME, { idea: 'long BTC here' })
  expect(log.sets).toEqual([])
  expect(log.deletes).toEqual([])
  expect(log.writes).toEqual([])
  expect(JSON.stringify([...m.entries()])).toBe(before)
  // A read-only tool leaves the pane as it was: the member did nothing, so the card still says step 1.
  expect(await title()).toBe('Tour · 1 of 3 · Explain')
  await pane.unmount()
})

test('D. tour "off" and undo with no chart open open none, as /lab tour off and the card\'s Skip open none', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on)
  const off = await call($, CHART_TOOL_NAME, { tour: 'off' })
  expect(off).toMatch(/Tour off for good|The tour is off already/)
  expect(w.opens).toEqual([])
  expect(w.reads.length).toBe(0)
  await call($, CHART_TOOL_NAME, { undo: true })
  expect(w.opens).toEqual([])
  expect(w.reads.length).toBe(0)
})

test('F. a tool reply that ends the tour keeps its Source line last', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 3 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab', '')
  await warmSettled()
  const ran = await call($, TEST_TOOL_NAME, { enter: 'rsi < 35', hold: 24, stop: 2, take: 3, coin: 'BTC', interval: '1h' })
  expect(ran).toMatch(/^Test: BTC 1h/)
  expect(ran).toMatch(/Tour: done/)
  expect(ran.trimEnd().split('\n').at(-1)).toMatch(/^(Source|Market data): /)
})

test('G. step 3 in practice: a test that cannot run (a rule it cannot read) leaves practice on', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 3 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-chart', 'practice 20')).toMatch(/^Practice \(Replay\) from the /)
  await warmSettled()
  const ran = await call($, TEST_TOOL_NAME, { enter: 'the moon is full' })
  expect(ran).not.toMatch(/^Test: BTC 1h on Hyperliquid/)
  // Nothing ran, so practice (and its hidden candles) must still be on.
  expect(await call($, READ_TOOL_NAME)).toMatch(/Bar replay is on|Practice \(Replay\) is on/)
})

test('H. the Next line the trade field gives runs as typed', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const said = await call($, CHART_TOOL_NAME, { trade: 'newest' })
  const next = /Next: \/(lab-test) ([^\n]+)/.exec(said)
  expect(next).not.toBeNull()
  const ran = await run($, 'lab-test', next?.[2] ?? '')
  expect(ran).toMatch(/^Test: BTC 1h on Hyperliquid, long, enter when rsi < 30/)
})

test('I. after reset everything and its own Next line, a new session is the same kind of member as right after the wipe', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const { m } = memStore(on, { tourStep: 0, guideDone: true, watch: ['BTC'] })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await run($, 'lab-chart', 'reset everything')).toMatch(/^Desk reset: /)
  // What a new session would decide right after the wipe (an empty store: a new member, step 1)...
  const afterWipe = [...m.keys()].some(k => !['tourStep', 'lastVisit', 'context', 'newSeen', 'tips'].includes(k)) ? 0 : 1
  // ...and after the member follows the wipe's own Next line and paints one indicator.
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-ind', 'rsi')
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.unmount()
  const afterUse = m.has('tourStep') ? m.get('tourStep') : [...m.keys()].some(k => !['tourStep', 'lastVisit', 'context', 'newSeen', 'tips'].includes(k)) ? 0 : 1
  expect(afterUse).toBe(afterWipe)
})

test('K. /lab after the tour opens the market the member left (Gold 4h), not BTC', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400), markets: true })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0, lastVisit: { at: NOW - 3_600_000, coin: 'xyz:GOLD', tf: '4h' } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await run($, 'lab', '')).toMatch(/^Lab desk is open: Gold 4 hours, where you left it, /)
})
