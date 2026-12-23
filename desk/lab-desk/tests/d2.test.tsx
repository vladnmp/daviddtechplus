// D2 (1.5.6), the peek note: a history study ("after") of the same entry condition on the same coin and interval that
// read into the unseen part is said once under a later test of it. A note only: never a try, the luck line as it was.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { HISTORY_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { NOW, candlesFixture, engine, typed } from './fixtures'
import { BANNED, binanceDays, memStore } from './fixtures-t'

const NOTE = 'On 16 Nov you studied what came after close > open on BTC 1h, the unseen part included.'

async function desk($: Engine, on: Parameters<typeof engine>[0]) {
  const w = engine(on, { candles: () => candlesFixture(3000), get: binanceDays })
  mock.clock(on, { now: NOW })
  const mem = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  return { w, mem }
}

const test1 = async ($: Engine, args: Record<string, unknown> = {}) => String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 3, interval: '1h', ...args } as never)).result ?? '')
const study = async ($: Engine, args: Record<string, unknown>) => String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', interval: '1h', ...args } as never)).result ?? '')
const luck = (text: string) => text.split('\n').filter(x => x.startsWith('Luck check'))

test('D2-1: a study of the same entry, then its test: one note with the other notes, the luck line and the try as they were', { timeoutMs: 60_000 }, async ($, on) => {
  const { mem } = await desk($, on)
  const before = await test1($)
  expect(before).not.toMatch(/you studied/)
  const s = await study($, { when: 'close > open' })
  expect(s).toMatch(/^History: BTC 1h, close > open/)
  expect(mem.store.get('studied')).toEqual({ 'BTC 1h': [{ c: 'close > open', t: expect.any(Number), at: NOW }] })
  const after = await test1($)
  const lines = after.split('\n')
  expect(lines.filter(x => x === NOTE)).toHaveLength(1)
  // In the notes after the test's own words: after the luck line and the trades on the chart, before the picture.
  const at = lines.indexOf(NOTE)
  expect(at).toBeGreaterThan(lines.findIndex(x => x.startsWith('Luck check')))
  expect(at).toBeLessThan(lines.findIndex(x => x.startsWith('Picture: ')))
  // Not a try: the luck line word for word (still the first try on BTC 1h).
  expect(luck(after)).toEqual(luck(before))
  expect(luck(after)).toHaveLength(1)
  expect(after).not.toMatch(BANNED)
  // The typed /lab-after keeps its study too; the tool's words and the typed words are one condition.
  await $.command.run(typed('lab-after', 'rsi < 40'))
  expect(await test1($, { enter: 'rsi < 40', hold: 3 })).toMatch(/^On 16 Nov you studied what came after rsi < 40 on BTC 1h, the unseen part included\.$/m)
})

test('D2-2: another condition, interval or coin, or moments like now: no note', { timeoutMs: 60_000 }, async ($, on) => {
  await desk($, on)
  await study($, { when: 'rsi < 30' })
  await study($, { when: 'close > open', interval: '4h' })
  await study($, { when: 'close > open', coin: 'ETH' })
  await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'like' } as never)
  const t = await test1($, { coin: 'BTC' })
  expect(t).toMatch(/^Test: BTC 1h/)
  expect(t).not.toMatch(/you studied/)
})

test('D2-3: a study cut by practice before the unseen part, a reset, or a store that cannot keep it: no note, and the test runs', { timeoutMs: 60_000 }, async ($, on) => {
  const { mem } = await desk($, on)
  // Practice 1500 candles back: the study reads only up to there, before the unseen part starts.
  await $.command.run(typed('lab-chart', 'replay 1500'))
  await study($, { when: 'close > open' })
  await $.command.run(typed('lab-chart', 'replay off'))
  expect(await test1($)).not.toMatch(/you studied/)
  // A full study, then reset: the ask names it, everything clears it.
  await study($, { when: 'close > open' })
  expect((await $.command.run(typed('lab-chart', 'reset'))).text).toMatch(/your history studies/)
  await $.command.run(typed('lab-chart', 'reset everything'))
  expect(mem.store.has('studied')).toBe(false)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(await test1($)).not.toMatch(/you studied/)
  // The store refuses the write: the study answers as always, and so does the test, without a note.
  mem.failing.add('studied')
  expect(await study($, { when: 'close > open' })).toMatch(/^History: BTC 1h, close > open/)
  const t = await test1($)
  expect(t).toMatch(/^Luck check/m)
  expect(t).not.toMatch(/you studied/)
})

test('D2-5: a study on years of Binance candles ("deep") is kept too, and a deep test of the same entry says it once', { timeoutMs: 60_000 }, async ($, on) => {
  const { mem } = await desk($, on)
  const before = await test1($, { deep: true, interval: '1d' })
  expect(before).toMatch(/^Test: BTC 1d on Binance/)
  expect(before).not.toMatch(/you studied/)
  expect(await study($, { when: 'close > open', deep: true, interval: '1d' })).toMatch(/^History: BTC 1d/)
  const kept = mem.store.get('studied') as Record<string, { c: string; t: number }[]>
  expect(Object.keys(kept)).toEqual(['BTC 1d'])
  const after = await test1($, { deep: true, interval: '1d' })
  expect(after.split('\n').filter(x => /you studied/.test(x))).toEqual(['On 16 Nov you studied what came after close > open on BTC 1d, the unseen part included.'])
  expect(luck(after)).toEqual(luck(before))
  expect(luck(after)).toHaveLength(1)
})
