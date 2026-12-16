// Interval sweep (1.5.4): things made on one interval, drawn after the member switches the chart's interval or
// replays it. Each test states the outcome a member expects; each failed on 1.5.3.
//
// The market is the fixtures' one: a 5m price path rolled up to 15m, 1h and 4h, so every interval is the same market
// and an hour's close is never inside the range of its earlier quarters.
//
// Not here: a note given a time on a longer chart (BUG 7) belongs to the notes patch (A2); a plan drawn now on a
// longer chart (BUG 8) is drawn by svg.ts and cells.ts, with the picture fixes (B1) and the pane (D).

import { expect, test } from 'claude-code/testing'

import type { Candle, Layer } from '../types'
import { candleIndexAt } from '../hooks/draw'
import { addLayers, layerGhost, layerMarks, layerStudies, layersFromStore, madeOn } from '../hooks/layers'
import { deskSvg } from '../hooks/svg'
import { NOW, TF, timeframes, tradeItems } from './fixtures'

const M15 = TF.m15
const H1 = TF.h1
/** What pinLayer() stamps on a Lab layer made on the 1h chart. */
const MADE_1H = { step: H1, anchor: 'close' }

/** The candles' x positions on the chart, left to right (from the two wick paths). */
function candleXs(svg: string): number[] {
  const m = /<path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/><path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/>/i.exec(svg)
  return [...`${m?.[1] ?? ''}${m?.[2] ?? ''}`.matchAll(/M([\d.-]+) [\d.-]+V/g)].map(x => Number(x[1])).sort((a, b) => a - b)
}
function candleUnder(svg: string, candles: readonly Candle[], x: number): Candle | undefined {
  const xs = candleXs(svg)
  const shown = candles.slice(-xs.length)
  return shown[xs.findIndex(v => Math.abs(v - x) < 0.11)]
}
const ENTRY_DOT = /<circle cx="([\d.-]+)" cy="([\d.-]+)" r="3" fill="#16181c" stroke="#d1d4dc" stroke-width="1\.3"\/>/g
const EXIT_DOT = /<circle cx="([\d.-]+)" cy="([\d.-]+)" r="3" fill="(#[0-9a-f]{6})"\/>/g
const iso = (t: number) => new Date(t).toISOString().slice(5, 16)

const { m15: c15, h1: c1h, h4: c4h } = timeframes(48)

// ---------------------------------------------------------------------------------------------------------------
// 1. A 1h test's trades drawn on 15m sat at the hour's FIRST quarter, priced at the hour's close.
// ---------------------------------------------------------------------------------------------------------------
test('BUG 1: a 1h trade drawn on 15m sits on the candle that closes at its entry (and exit) price', () => {
  const legs: [number, number][] = [[38, 40], [42, 44], [45, 46]]
  const { next } = addLayers([], 'BTC', { name: 'test', color: '#8bc34a', ...MADE_1H, ...tradeItems(c1h, legs) }, c1h, NOW)
  const wrong: string[] = []
  let dots = 0
  for (const [iv, cs] of [['1h', c1h], ['15m', c15]] as const) {
    const marks = layerMarks(next, 'BTC', cs)
    const svg = deskSvg({ candles: cs, cursor: 0, fan: null, marks }, iv, 'BTC', null)
    const entries = legs.map(([i]) => (c1h[i] as Candle).c)
    const exits = legs.map(([, j]) => (c1h[j] as Candle).c)
    for (const m of svg.matchAll(ENTRY_DOT)) {
      dots++
      const k = candleUnder(svg, cs, Number(m[1]))
      if (!k || !entries.some(e => Math.abs(k.c - e) < 1e-6)) wrong.push(`${iv} entry dot on the ${k ? iso(k.t) : '?'} candle (close ${k?.c.toFixed(1)}), entries ${entries.map(e => e.toFixed(1)).join('/')}`)
    }
    for (const m of svg.matchAll(EXIT_DOT)) {
      const k = candleUnder(svg, cs, Number(m[1]))
      if (!k || !exits.some(e => Math.abs(k.c - e) < 1e-6)) wrong.push(`${iv} exit dot on the ${k ? iso(k.t) : '?'} candle (close ${k?.c.toFixed(1)})`)
    }
    // The pin (the arrow under the entry candle) is drawn on the same candle as the entry dot.
    for (const p of marks.filter(q => q.kind === 'pin')) {
      const k = cs[candleIndexAt(cs, (p.drawT ?? p.t) as number)]
      if (!k || !entries.some(e => Math.abs(k.c - e) < 1e-6)) wrong.push(`${iv} pin on the ${k ? iso(k.t) : '?'} candle`)
    }
  }
  expect(dots).toBe(6)
  // On 1.5.3 every 15m dot and pin was 3 candles early (on the hour's first quarter, the 1h close drawn over it).
  expect(wrong).toEqual([])
})

test('BUG 1c: a test layer saved by 1.5.3 is drawn on the right 15m candles when a hold trade tells its interval exactly', () => {
  // What 1.5.3 stored: no interval on the layer. Each trade "closed after 2 candles" and ran two hours: one candle is 1h.
  const legs: [number, number][] = [[38, 40], [42, 44]]
  const { next } = addLayers([], 'BTC', { name: 'test', color: '#8bc34a', ...tradeItems(c1h, legs) }, c1h, NOW)
  const loaded = layersFromStore(JSON.parse(JSON.stringify(next)))
  expect(loaded[0]?.step).toBeUndefined()
  expect(madeOn(loaded[0] as Layer)).toEqual({ step: H1, anchor: 'close' })
  const entries = legs.map(([i]) => (c1h[i] as Candle).c)
  const wrong = layerMarks(loaded, 'BTC', c15)
    .filter(p => p.kind === 'pin')
    .map(p => c15[candleIndexAt(c15, (p.drawT ?? p.t) as number)])
    .filter(k => !k || !entries.some(e => Math.abs(k.c - e) < 1e-6))
    .map(k => (k ? iso(k.t) : '?'))
  expect(wrong).toEqual([])
  // No such evidence (every trade closed by the rule): nothing is guessed, the layer is placed as 1.5.3 placed it.
  const ruled = addLayers([], 'BTC', { name: 'test', ...tradeItems(c1h, legs, undefined, () => 'closed by the rule') }, c1h, NOW).next
  expect(madeOn(ruled[0] as Layer)).toBeNull()
  expect(layerMarks(ruled, 'BTC', c15).filter(p => p.kind === 'pin').map(p => p.drawT ?? p.t)).toEqual(legs.map(([i]) => (c1h[i] as Candle).t))
})

// ---------------------------------------------------------------------------------------------------------------
// 2. A longer interval, live: the newest trades lost their zones (and their result labels) when their exit candle
//    was inside the last (forming) longer candle, because open times were compared.
// ---------------------------------------------------------------------------------------------------------------
test('BUG 2: on 4h, a 1h trade that exited inside the last 4h candle keeps its entry/exit drawing and its result label', () => {
  // The last 4h candle opens at hour 44 of 48; the newest trade exits at hour 46 (closed at 47:00, long before now).
  const legs: [number, number][] = [[30, 32], [38, 40], [45, 46]]
  const { next } = addLayers([], 'BTC', { name: 'test', color: '#8bc34a', ...MADE_1H, ...tradeItems(c1h, legs) }, c1h, NOW)
  const on1h = layerMarks(next, 'BTC', c1h)
  const on4h = layerMarks(next, 'BTC', c4h)
  // Control: every trade drawn as a trade on 1h, every label shown.
  expect(on1h.filter(m => m.kind === 'span' && m.info).length).toBe(3)
  expect(on1h.filter(m => m.kind === 'pin').map(m => m.label)).toEqual(['R0', 'R1', 'R2'])
  // 4h: on 1.5.3 the newest fell back to a plain grey band (so it was also missing from the Trades menu), its label blank.
  expect(on4h.filter(m => m.kind === 'span' && m.info).length).toBe(3)
  expect(on4h.filter(m => m.kind === 'pin').map(m => m.label)).toEqual(['R0', 'R1', 'R2'])
})

// ---------------------------------------------------------------------------------------------------------------
// 3. Replay on a shorter interval with a 1h layer: the result was shown before the 1h exit candle had closed.
// ---------------------------------------------------------------------------------------------------------------
test('BUG 3: bar replay on 15m never shows a 1h trade result before its exit candle has closed', () => {
  const legs: [number, number][] = [[40, 44]]
  const { next } = addLayers([], 'BTC', { name: 'test', color: '#8bc34a', ...MADE_1H, ...tradeItems(c1h, legs, () => 'RESULT+9.9%') }, c1h, NOW)
  const exitOpen = (c1h[44] as Candle).t
  // Replay stopped on the 15m candle that opens with the 1h exit candle: it is 15 minutes into a 60-minute candle.
  const shown = c15.filter(k => k.t <= exitOpen)
  // Control on 1h: replay at the candle before the exit hides the result.
  const shown1h = c1h.filter(k => k.t < exitOpen)
  expect(layerMarks(next, 'BTC', shown1h).filter(m => m.kind === 'pin').map(m => m.label)).toEqual([''])
  const marks = layerMarks(next, 'BTC', shown)
  expect(marks.filter(m => m.kind === 'pin').map(m => m.label)).toEqual([''])
  expect(marks.filter(m => m.kind === 'span' && m.info).length).toBe(0)
  const svg = deskSvg({ candles: shown, cursor: 0, fan: null, marks }, '15m', 'BTC', null)
  expect(svg).not.toContain('RESULT+9.9%')
  // The exit dot would be drawn at the 1h close, a price 45 minutes in the replay's future.
  expect([...svg.matchAll(EXIT_DOT)].length).toBe(0)
})

test('BUG 3b: bar replay on 15m does not show a 1h trade entry arrow before the entry candle has closed', () => {
  const legs: [number, number][] = [[40, 44]]
  const { next } = addLayers([], 'BTC', { name: 'test', color: '#8bc34a', ...MADE_1H, ...tradeItems(c1h, legs) }, c1h, NOW)
  const entryOpen = (c1h[40] as Candle).t
  // 15 minutes into the 1h entry candle: the rule has not fired yet (it fires at that candle's close).
  const shown = c15.filter(k => k.t <= entryOpen)
  expect(layerMarks(next, 'BTC', shown).filter(m => m.kind === 'pin')).toEqual([])
  expect(layerMarks(next, 'BTC', shown)).toEqual([])
})

// ---------------------------------------------------------------------------------------------------------------
// 5. A line painted with `values` (one per candle of the chart then shown) led by one source candle on a shorter
//    interval: each 1h value (known at the hour's close) was drawn from the hour's first 15m candle.
// ---------------------------------------------------------------------------------------------------------------
test('BUG 5: a 1h values line on 15m shows each value from the candle that closes with it, not before', () => {
  const values = c1h.map(k => k.c)
  // As the chart tool keeps it: the values by candle, with the chart's candle length.
  const next = addLayers([], 'BTC', { name: 'close line', values }, c1h, NOW).next.map((l): Layer => ({ ...l, step: H1 }))
  expect(next[0]?.byCandle).toBe(true)
  const line = layerStudies(next, 'BTC', c15)[0]?.series[0]?.values ?? []
  const early: string[] = []
  let seen = 0
  c15.forEach((k, i) => {
    const v = line[i]
    if (v === null || v === undefined) return
    seen++
    // The 1h candle this value belongs to must have closed by this 15m candle's close.
    const src = c1h.find(h => Math.abs(h.c - v) < 1e-9)
    if (src && src.t + H1 > k.t + M15) early.push(`${iso(k.t)} shows the ${iso(src.t)} hour's close (known at ${iso(src.t + H1)})`)
  })
  expect(seen).toBeGreaterThan(100)
  expect(early.slice(0, 4)).toEqual([])
})

// ---------------------------------------------------------------------------------------------------------------
// 6. Paths ahead (moments like now) made on 15m drew on a 1h chart when the 15m anchor time was also a 1h open.
// ---------------------------------------------------------------------------------------------------------------
test('BUG 6: look-alike paths made on 15m are not drawn on the 1h chart (each step is a 15m candle)', () => {
  // A like-now run on 15m at 11:16: its last closed 15m candle opened at 11:00, which is also the 1h forming candle.
  const anchor = (c1h.at(-1) as Candle).t
  const layer: Layer = { coin: 'BTC', name: 'like now', pane: 'price', ink: '#00bcd4', at: NOW, step: M15, anchor: 'close', ahead: { t: anchor, paths: [[0.01, 0.02, 0.03]], median: [0.01, 0.02, 0.03] } }
  // Control: drawn on 15m when its anchor is the last candle or the one before.
  expect(layerGhost([layer], 'BTC', c15.filter(k => k.t <= anchor + M15))).not.toBeNull()
  expect(layerGhost([layer], 'BTC', c1h)).toBeNull()
})
