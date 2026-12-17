// Review 2b, second round: each claim on its own test, so one failed expect never hides the next.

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
  on('config.set', (_, e) => (log.config.push(e.key), { value: e.value }))
  return { m, log }
}
const call = async ($: Engine, tool: string, fields: Record<string, unknown> = {}): Promise<string> => String((await $.tool.call({ tool, ...fields } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string): Promise<string> => String((await $.command.run(typed(command, args) as never)).text ?? '')
const first = (s: string) => s.split('\n')[0] ?? ''
const WALLET = '0x' + 'ab'.repeat(20)
const READS = [{}, { trades: true }, { candles: 5 }, { learn: 'rsi' }, { scan: 'oversold' }, { export: 'pine' }, { export: 'python' }, { watchlist: true }]

async function deskAt($: Engine, on: On, start: Record<string, unknown>) {
  const w = engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const s = memStore(on, start)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  return { w, ...s }
}

test('B1. read-only tools on the live chart, tour off, a wallet kept, a test on the chart: no store, file, config or MCP write', { timeoutMs: 120_000 }, async ($, on) => {
  const { w, m, log } = await deskAt($, on, { tourStep: 0, tvWallet: WALLET })
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-watch', 'BTC ETH')
  await run($, 'lab-ind', 'rsi')
  expect(await run($, 'lab-test', 'rsi < 35 hold 24')).toMatch(/^Test: BTC 1h/)
  const before = JSON.stringify([...m.entries()])
  for (const k of ['sets', 'deletes', 'writes', 'config'] as const) log[k].length = 0
  const mcp = w.mcpCalls.length
  for (const f of READS) await call($, READ_TOOL_NAME, f)
  await call($, LOOK_TOOL_NAME, { idea: 'long BTC here' })
  expect(log).toEqual({ sets: [], deletes: [], writes: [], config: [] })
  expect(JSON.stringify([...m.entries()])).toBe(before)
  expect(w.mcpCalls.length).toBe(mcp)
})

test('B2. the same in practice: nothing written', { timeoutMs: 120_000 }, async ($, on) => {
  const { w, m, log } = await deskAt($, on, { tourStep: 0, tvWallet: WALLET })
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-ind', 'rsi')
  await run($, 'lab-chart', 'practice 50')
  const before = JSON.stringify([...m.entries()])
  for (const k of ['sets', 'deletes', 'writes', 'config'] as const) log[k].length = 0
  const mcp = w.mcpCalls.length
  for (const f of READS) await call($, READ_TOOL_NAME, f)
  await call($, LOOK_TOOL_NAME, { idea: 'long BTC here' })
  expect(log).toEqual({ sets: [], deletes: [], writes: [], config: [] })
  expect(JSON.stringify([...m.entries()])).toBe(before)
  expect(w.mcpCalls.length).toBe(mcp)
})

test('R1. in practice, chart_read learn says the indicator at the replay candle, not the live one', { timeoutMs: 120_000 }, async ($, on) => {
  await deskAt($, on, { tourStep: 0 })
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-ind', 'rsi')
  const nowOf = (t: string) => /\bnow: ([\d.]+)/.exec(t)?.[1]
  const live = nowOf(await call($, READ_TOOL_NAME, { learn: 'rsi' }))
  await run($, 'lab-chart', 'practice 50')
  const learn = await call($, READ_TOOL_NAME, { learn: 'rsi' })
  expect(live).toBeDefined()
  expect(nowOf(learn)).toBeDefined()
  // Not the live value: the number is worked out on the candles shown (the fixture's RSI differs 50 candles back).
  expect(nowOf(learn)).not.toBe(live)
})

test('S1. replay "next" that walks into the live candle says the score in the reply, as guess and replay "off" do', { timeoutMs: 120_000 }, async ($, on) => {
  await deskAt($, on, { tourStep: 0 })
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'practice 5')
  expect(await call($, CHART_TOOL_NAME, { guess: 'higher' })).toMatch(/closed (higher|lower)|same price/)
  const end = await call($, CHART_TOOL_NAME, { replay: 'next 50' })
  expect(first(end)).toMatch(/reached the live candle/)
  expect(end).toMatch(/Practice done: \d of 1 right/)
})

test('G2. step 3 in practice with a guess made: the test call that ends practice says the score', { timeoutMs: 120_000 }, async ($, on) => {
  await deskAt($, on, { tourStep: 3 })
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'practice 20')
  await call($, CHART_TOOL_NAME, { guess: 'higher' })
  await warmSettled()
  const ran = await call($, TEST_TOOL_NAME, { enter: 'rsi < 35', hold: 24, coin: 'BTC', interval: '1h' })
  expect(ran).toMatch(/^Practice ended first/)
  expect(ran).toMatch(/Practice done: \d of 1 right/)
})

test('D1. tour "off" with no chart open opens none', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on)
  await call($, CHART_TOOL_NAME, { tour: 'off' })
  expect(w.opens).toEqual([])
})

test('D2. undo with no chart open opens none', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on)
  await call($, CHART_TOOL_NAME, { undo: true })
  expect(w.opens).toEqual([])
})

test('M1. settings forecast off: "forecast range"', { timeoutMs: 60_000 }, async ($, on) => {
  const { log } = await deskAt($, on, { tourStep: 0 })
  await run($, 'lab-chart', 'BTC 1h')
  const said = first(await call($, CHART_TOOL_NAME, { settings: { forecast: 'off' } }))
  expect(log.config).toEqual(['lab-desk.forecast'])
  expect(said).not.toMatch(/keeps that one/)
  expect(said).not.toMatch(/DaviddTech\+ range/)
})

test('M2. show_range with the forecast off: "forecast range"', { timeoutMs: 60_000 }, async ($, on) => {
  await deskAt($, on, { tourStep: 0 })
  await run($, 'lab-chart', 'BTC 1h')
  await call($, CHART_TOOL_NAME, { settings: { forecast: 'off' } })
  expect(first(await call($, CHART_TOOL_NAME, { show_range: true }))).not.toMatch(/DaviddTech\+ range/)
})

test('M3. show_range in practice: "forecast range"', { timeoutMs: 60_000 }, async ($, on) => {
  await deskAt($, on, { tourStep: 0 })
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'practice 20')
  expect(first(await call($, CHART_TOOL_NAME, { show_range: true }))).not.toMatch(/DaviddTech\+ range/)
})

test('N2. a test with no chart ever opened does not make /lab say "BTC 1 hour, where you left it"', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400), markets: true })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await run($, 'lab-test', 'gold rsi < 35 hold 24')).toMatch(/^Test: Gold 1h/)
  expect(first(await run($, 'lab', ''))).not.toMatch(/where you left it/)
})
