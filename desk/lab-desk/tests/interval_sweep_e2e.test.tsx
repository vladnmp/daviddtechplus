// Interval sweep, end to end (1.5.4): the member's own steps through the plugin. Each failed on 1.5.3.
// The fixture answers candleSnapshot by the interval asked (captured through candleStatus, which the fixture calls
// just before it reads the candles), so 15m and 1h are the same market.
//
// Not here: the terminal's Prev trade readout on 15m. Its cursor is set by stepTrade inside the Pane hook, which the
// pane stream (D) owns; D's "1h trade on 15m cells sits on the hh:45 column" covers it.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle } from '../types'
import { HISTORY_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { NOW, PANE, TF, engine, rollUp, timeframes, typed } from './fixtures'

const M15 = TF.m15
const H1 = TF.h1

const rowsOf = (cs: readonly Candle[], iv: string, ms: number) =>
  cs.map(c => ({ t: c.t, T: c.t + ms - 1, s: 'BTC', i: iv, o: c.o.toFixed(2), c: c.c.toFixed(2), h: c.h.toFixed(2), l: c.l.toFixed(2), v: c.v.toFixed(5), n: 100 }))
const parsed = (rows: Record<string, unknown>[]): Candle[] => rows.map(r => ({ t: r.t as number, o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: Number(r.v) }))

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

function candleXs(svg: string): number[] {
  const m = /<path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/><path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/>/i.exec(svg)
  return [...`${m?.[1] ?? ''}${m?.[2] ?? ''}`.matchAll(/M([\d.-]+) [\d.-]+V/g)].map(x => Number(x[1])).sort((a, b) => a - b)
}
const ENTRY_DOT = /<circle cx="([\d.-]+)" cy="([\d.-]+)" r="3" fill="#16181c" stroke="#d1d4dc" stroke-width="1\.3"\/>/g
const iso = (t: number) => new Date(t).toISOString().slice(5, 16)

/** Each entry dot on the chart, with the candle under it and the 1h trade it belongs to (the one whose entry hour holds it). */
function entryCheck(svg: string, candles: readonly Candle[], trades: { from: number; entry: number }[]): string[] {
  const xs = candleXs(svg)
  const shown = candles.slice(-xs.length)
  const wrong: string[] = []
  for (const m of svg.matchAll(ENTRY_DOT)) {
    const k = shown[xs.findIndex(v => Math.abs(v - Number(m[1])) < 0.11)]
    if (!k) continue
    const tr = trades.find(x => x.from <= k.t && k.t < x.from + H1)
    if (!tr || Math.abs(k.c - tr.entry) > 0.006) wrong.push(`entry dot on the ${iso(k.t)} candle, close ${k.c.toFixed(2)}; the trade entered at ${tr?.entry.toFixed(2)} (the ${tr ? iso(tr.from) : '?'} hour's close)`)
  }
  return wrong
}

test('E2E BUG 1: a 1h test, then the Timeframe set to 15m: each entry dot sits on the candle that closed at its entry', { timeoutMs: 20000 }, async ($, on) => {
  const { m15: c15, h1: c1h } = timeframes(600)
  const rows: Record<string, Record<string, unknown>[]> = { '15m': rowsOf(c15, '15m', M15), '1h': rowsOf(c1h, '1h', H1) }
  let asked = '1h'
  engine(on, { candleStatus: (_coin, iv) => void (asked = iv), candles: () => rows[asked] ?? rows['1h'] ?? [] })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const r = await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 1 })
  expect(String(r.result)).toMatch(/on the chart/i)
  const layer = [...store.values()].flatMap(v => (Array.isArray(v) ? v : [])).find(l => l && typeof l === 'object' && (l as { name?: string }).name === 'test') as
    | { step?: number; anchor?: string; spans: { t: number; info: { entry: number; no: number } }[] }
    | undefined
  // The layer says the interval it was made on, and that its times are candle opens of things at the close.
  expect(layer?.step).toBe(H1)
  expect(layer?.anchor).toBe('close')
  const trades = (layer?.spans ?? []).map(s => ({ from: s.t, entry: s.info.entry, no: s.info.no }))
  expect(trades.length).toBeGreaterThan(3)

  // Control: on the test's own 1h chart every dot is on its entry candle.
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg1h = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  expect([...svg1h.matchAll(ENTRY_DOT)].length).toBeGreaterThan(0)
  expect(entryCheck(svg1h, parsed(rows['1h'] ?? []), trades)).toEqual([])
  await pane.unmount()

  // The member picks 15m.
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const pane15 = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg15 = String((await pane15.find({ type: 'Svg' }))?.props?.source ?? '')
  expect([...svg15.matchAll(ENTRY_DOT)].length).toBeGreaterThan(0)
  const wrong = entryCheck(svg15, parsed(rows['15m'] ?? []), trades)
  await pane15.unmount()
  expect(wrong).toEqual([])
})

test('E2E BUG 4: cases pinned live never tell, in practice, what came after the replay point (same 1h chart)', { timeoutMs: 20000 }, async ($, on) => {
  // 600 hours; the last 12 candles trade at 3 times the price, so a case whose 10 candles ahead reach them reads +1xx% or more.
  const base = rollUp(timeframes(600).m15, H1)
  const J = base.length - 12
  const c1h = base.map((k, i) => (i >= J ? { ...k, o: k.o * 3, h: k.h * 3, l: k.l * 3, c: k.c * 3 } : k))
  engine(on, { candles: () => rowsOf(c1h, '1h', H1) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const r = await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', when: 'close > open' })
  expect(String(r.result)).toMatch(/pinned on the chart/)
  const BIG = />\+\d{3}\.\d%</
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Control: live, the cases next to the jump say +2xx%.
  expect(String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')).toMatch(BIG)
  // Practice from the candle before the jump: the 12 jump candles are hidden.
  expect((await $.command.run(typed('lab-chart', 'replay 12'))).text).toMatch(/12 later candles hidden/)
  const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  await pane.unmount()
  // On 1.5.3 the case 3-10 candles before the replay point still said the move up to the hidden candles: +2xx%.
  expect(svg.match(BIG)?.[0] ?? null).toBeNull()
})
