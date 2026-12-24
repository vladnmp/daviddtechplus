// 1.5.7 stream F: a trade's mark never floats. Whatever exchange a fill came from, on whatever timeframe, its mark sits
// on a candle, inside that candle's high to low; the number beside it is the true one. Read off the picture itself:
// every dot must lie on a wick that is drawn.
import { expect, test } from 'claude-code/testing'

import { deskCells } from '../hooks/cells'
import { PALETTES } from '../hooks/draw'
import { ALERT_INK } from '../hooks/live'
import { TRADE_INK, tripPins } from '../hooks/fills'
import type { Trip } from '../hooks/fills'
import { layerMarks } from '../hooks/layers'
import { LIVE_INK, drawLive, fillPrice, openLevels, readState, withProgram } from '../hooks/livefeed'
import { lookOf } from '../hooks/position'
import { deskSvg, entryLines } from '../hooks/svg'
import type { DeskInput } from '../hooks/svg'
import { textWidth } from '../hooks/tester'
import type { Candle, Fan, LiveState, Mark, OpenOrder } from '../types'
import { MIN, T0, rawState } from './fixtures-live'

const TF = { '1m': MIN, '5m': 5 * MIN, '1h': 60 * MIN, '1d': 1_440 * MIN } as const
type Tf = keyof typeof TF

/** Made-up ETH candles near 1,520: 1m ones, the last the minute T0 is in. */
const base: Candle[] = (() => {
  let seed = 11
  const rnd = () => ((seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647)
  const last = Math.floor(T0 / MIN) * MIN
  let p = 1_520
  return Array.from({ length: 6_000 }, (_, i) => {
    const o = p
    p = Math.round((1_520 + (p - 1_520) * 0.98 + (rnd() - 0.5) * 2.4) * 10) / 10
    const c = p
    return { t: last - (5_999 - i) * MIN, o, h: Math.round((Math.max(o, c) + rnd() * 0.6) * 10) / 10, l: Math.round((Math.min(o, c) - rnd() * 0.6) * 10) / 10, c, v: 20 + rnd() * 80 }
  })
})()
/** The same minutes as candles of a longer timeframe. */
function on(tf: Tf): Candle[] {
  if (tf === '1m') return base.slice(-400)
  const by = new Map<number, Candle>()
  for (const k of base) {
    const t = Math.floor(k.t / TF[tf]) * TF[tf]
    const was = by.get(t)
    by.set(t, was ? { ...was, h: Math.max(was.h, k.h), l: Math.min(was.l, k.l), c: k.c, v: was.v + k.v } : { ...k, t })
  }
  return [...by.values()]
}
const minute = (back: number) => base[base.length - 1 - back] as Candle

type Raw = Record<string, unknown>
/** A trade of the program as its file has it: judged on the candle before, filled 640 ms into the candle `into` minutes back. */
function trade(n: number, into: number, px: number, out?: { back: number; px: number; pct?: number }, side: 'long' | 'short' = 'long'): Raw {
  const t = minute(into).t
  const row: Raw = { n, side, sz: 0.0329, t: t - MIN, at: t + 640, px, fee: 0.02, by: 'rule', oid: `made up ${n}` }
  if (!out) return row
  const t2 = minute(out.back).t
  const pct = out.pct ?? ((side === 'long' ? 1 : -1) * (out.px - px) * 100) / px
  return { ...row, t2: t2 - MIN, at2: t2 + 700, px2: out.px, fee2: 0.02, why2: 'hold', net_pct: pct, net_usd: pct / 2 }
}
const TESTNET = { venue: 'testnet', exchange: 'Binance test exchange', on_chart: true }
const state = (trades: Raw[], over: Raw = {}): LiveState => readState(JSON.stringify(rawState(T0, { ...TESTNET, trades, ...over }))) as LiveState

function picture(s: LiveState | null, tf: Tf, over: Partial<DeskInput> & { candles?: readonly Candle[] } = {}, others: readonly Mark[] = []): string {
  const candles = over.candles ?? on(tf)
  const d = drawLive(s, 'ETH', tf, candles, true)
  return deskSvg({ candles, cursor: 0, fan: null, palette: PALETTES.classic, compare: null, studies: [], marks: withProgram(others, d.marks), named: d.named, theme: 'dark', live: true, width: 1000, priceH: 460, bare: true, fluid: true, position: d.open, pickedKey: null, ...over, }, tf, 'ETH', null)
}

/** The candles drawn, left to right: where each wick stands, from its high to its low. */
function wicks(svg: string): { x: number; top: number; low: number }[] {
  const out: { x: number; top: number; low: number }[] = []
  for (const m of svg.matchAll(/<path d="((?:M[\d.-]+ [\d.-]+V[\d.-]+)+)" stroke="#[0-9a-f]{6}" fill="none"\/>/g))
    for (const k of (m[1] as string).matchAll(/M([\d.-]+) ([\d.-]+)V([\d.-]+)/g)) out.push({ x: Number(k[1]), top: Number(k[2]), low: Number(k[3]) })
  return out.sort((a, b) => a.x - b.x)
}
/** The dots of trades (entry, exit, a close of the member's own): not the live pulse, which stands outside the pane's clip. */
const dots = (svg: string) =>
  [...svg.replace(/<g pointer-events="none"><circle class="lp".*?<\/g>/s, '').matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)" r="3" fill="(#[0-9a-f]{6})"/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]), fill: m[3] as string }))
/** The upright strokes of trades that went in and out inside one candle. */
const strokes = (svg: string) => [...svg.matchAll(/<line x1="([\d.-]+)" y1="([\d.-]+)" x2="\1" y2="([\d.-]+)" stroke="#[0-9a-f]{6}" stroke-width="1.5"\/>/g)].map(m => ({ x: Number(m[1]), ys: [Number(m[2]), Number(m[3])] }))
/** Arrows in the program's colour. */
const arrows = (svg: string) => [...svg.matchAll(new RegExp(`<path d="M([\\d.-]+) [\\d.-]+l4 -?6h-8Z" fill="${LIVE_INK}"/>`, 'g'))].map(m => Number(m[1]))
/** What stands beside the pins, as read. */
const labels = (svg: string) => [...svg.matchAll(/<text[^>]*paint-order="stroke">(.*?)<\/text>/g)].map(m => (m[1] as string).replace(/<[^>]+>/g, ''))
const legend = (svg: string) => [...svg.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="10" height="10" rx="2" fill="#c98a0[01]"\/><text class="t"[^>]*>([^<]+)<\/text>/g)].map(m => m[1])
const words = (svg: string) => [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map(m => (m[1] as string).replace(/<[^>]+>/g, '')).join('\n')

/** Every dot and stroke on a wick, inside it; gives back how many there were. */
function allOnCandles(svg: string): number {
  const ws = wicks(svg)
  expect(ws.length).toBeGreaterThan(0)
  const at = (x: number) => ws.find(w => Math.abs(w.x - x) < 0.11)
  const loose = [...dots(svg).map(d => ({ x: d.x, ys: [d.y] })), ...strokes(svg)].filter(d => {
    const w = at(d.x)
    return !w || d.ys.some(y => y < w.top - 0.11 || y > w.low + 0.11)
  })
  expect(loose).toEqual([])
  return dots(svg).length + strokes(svg).length
}

// ---- a play fill of another exchange -------------------------------------------------------------------------------

test('a play fill 8 above its candle’s high: the mark sits inside the candle it was filled in, the label says the true price', () => {
  const into = minute(20)
  const out = minute(14)
  const s = state([trade(1, 20, into.h + 8, { back: 14, px: out.l - 8 })])
  const svg = picture(s, '1m')
  expect(allOnCandles(svg)).toBe(2)
  // On the candle that holds the fill's own time, not the one before it, on which the rule was judged.
  const ws = wicks(svg)
  expect(arrows(svg)).toEqual([(ws.at(-21) as { x: number }).x])
  expect(dots(svg).map(d => d.x)).toEqual([(ws.at(-21) as { x: number }).x, (ws.at(-15) as { x: number }).x])
  // Outside: on the candle's nearest end. The numbers are never moved.
  expect(Math.abs((dots(svg)[0]?.y ?? 0) - (ws.at(-21) as { top: number }).top)).toBeLessThan(0.5)
  expect(Math.abs((dots(svg)[1]?.y ?? 0) - (ws.at(-15) as { low: number }).low)).toBeLessThan(0.5)
  const cents = (p: number) => p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  expect(labels(svg).join('\n')).toContain(`${cents(into.h + 8)} → ${cents(out.l - 8)}`)
  expect(words(svg)).toContain(`at ${cents(into.h + 8)} · out`)
  // Picked: no zone and no entry line at a height that is neither its price nor beside its candles.
  const span = drawLive(s, 'ETH', '1m', on('1m'), true).marks.find(m => m.info) as Mark
  const chosen = picture(s, '1m', { pickedKey: `${span.t}:${span.t2}:1` })
  expect(allOnCandles(chosen)).toBe(2)
  expect(chosen).toContain('>Play trade 1<')
  expect(chosen).not.toMatch(/<line x1="[\d.]+" x2="[\d.]+" y1="([\d.-]+)" y2="\1" stroke="#d1d4dc" stroke-width="1"\/>/)
})

test('the same on 1m, 5m, 1h and 1d, and with the prices under the candles: every mark on a candle, every price true', () => {
  for (const by of [8, -8])
    for (const tf of ['1m', '5m', '1h', '1d'] as const) {
      const [a, b] = [minute(20).c + by, minute(14).c + by]
      const svg = picture(state([trade(1, 20, a, { back: 14, px: b })]), tf)
      expect([tf, allOnCandles(svg) > 0]).toEqual([tf, true])
      expect([tf, arrows(svg).length]).toEqual([tf, 1])
      expect(words(svg)).toContain(a.toFixed(2).replace(/^1/, '1,'))
    }
})

test('a fill inside its candle stays at its price: nothing is moved that does not float', () => {
  const [a, b] = [minute(20), minute(14)]
  const px = (k: Candle, part: number) => Math.round((k.l + (k.h - k.l) * part) * 100) / 100
  const svg = picture(state([trade(1, 20, px(a, 0.25), { back: 14, px: px(b, 0.75) })]), '1m')
  const ws = wicks(svg)
  const yOf = (w: { top: number; low: number }, k: Candle, p: number) => w.top + ((k.h - p) / (k.h - k.l)) * (w.low - w.top)
  expect(Math.abs((dots(svg)[0]?.y ?? 0) - yOf(ws.at(-21) as never, a, px(a, 0.25)))).toBeLessThan(0.3)
  expect(Math.abs((dots(svg)[1]?.y ?? 0) - yOf(ws.at(-15) as never, b, px(b, 0.75)))).toBeLessThan(0.3)
})

test('trades on both sides of the chart’s left edge, looking back too: no mark in the margin or beside a candle', () => {
  const rows = Array.from({ length: 65 }, (_, i) => trade(i + 1, 390 - i * 6, minute(390 - i * 6).h + 3, { back: 387 - i * 6, px: minute(387 - i * 6).l - 3 }))
  for (const back of [0, 7, 40, 41, 42, 43, 150])
    for (const width of [320, 700, 1100]) {
      const svg = picture(state(rows), '1m', { back, width })
      expect(allOnCandles(svg)).toBeGreaterThan(0)
    }
})

// ---- the candle is not there ---------------------------------------------------------------------------------------

test('a way out in a candle the chart does not hold yet waits for it: nothing is drawn past the last candle, over the range', () => {
  const s = state([trade(1, 12, minute(12).c, { back: 0, px: minute(0).c })])
  const held = on('1m').slice(0, -1)
  const fan: Fan = { symbol: 'ETH', steps: 24, unit: 'hours', asOf: null, referencePrice: null, points: [{ step: 12, p10: -0.003, p25: -0.001, p50: 0, p75: 0.001, p90: 0.003 }, { step: 24, p10: -0.004, p25: -0.002, p50: 0.001, p75: 0.003, p90: 0.005 }] }
  for (const range of [null, fan]) {
    const svg = picture(s, '1m', { candles: held, fan: range })
    const last = (wicks(svg).at(-1) as { x: number }).x
    expect(dots(svg).filter(d => d.x > last + 1)).toEqual([])
    allOnCandles(svg)
    // Its way in is there; no result is told before its candle is, and nothing says it is still open.
    expect(arrows(svg).length).toBe(1)
    expect(labels(svg)).toEqual([])
  }
  // The candle comes: both marks on their candles.
  expect(allOnCandles(picture(s, '1m'))).toBe(2)
})

test('a fill in the candle still open moves with it: inside what the candle has reached so far', () => {
  const k = minute(0)
  const s = state([trade(1, 5, minute(5).c, { back: 0, px: k.h + 0.4 })])
  for (const h of [Math.max(k.o, k.c), k.h, k.h + 0.4, k.h + 2]) {
    const svg = picture(s, '1m', { candles: [...on('1m').slice(0, -1), { ...k, h }] })
    expect(allOnCandles(svg)).toBe(2)
  }
})

test('a gap in the candles: a fill in the missing minutes sits on the candle before them, inside it', () => {
  const held = on('1m').filter(k => k.t < minute(24).t || k.t > minute(15).t)
  const s = state([trade(1, 20, minute(20).h + 6, { back: 10, px: minute(10).l - 6 })])
  const svg = picture(s, '1m', { candles: held })
  expect(allOnCandles(svg)).toBe(2)
  const before = held.findIndex(k => k.t > minute(15).t) - 1
  expect(arrows(svg)).toEqual([(wicks(svg).at(before - held.length) as { x: number }).x])
})

test('trades older than the candles held are not drawn, and the legend says so: Earlier would never reach them', () => {
  const s = state([trade(1, 390, minute(390).c, { back: 380, px: minute(380).c })])
  const svg = picture(s, '1m', { candles: on('1m').slice(-200) })
  expect(dots(svg)).toEqual([])
  expect(arrows(svg)).toEqual([])
  expect(legend(svg).join('\n')).toContain('older than these candles')
  expect(words(svg)).not.toContain('press Earlier')
})

test('a chart with few candles: an older trade leaves nothing in the empty space beside them, one that ends on them runs in from the first', () => {
  // The program's, and a Lab test's: its way in and out as a dashed line, its zones, its entry line.
  const few = on('1m').slice(-9)
  const ways = (svg: string) => [...svg.matchAll(/<line x1="([\d.-]+)" y1="[\d.-]+" x2="([\d.-]+)" y2="[\d.-]+" stroke="#[0-9a-f]{6}" stroke-width="1.5" stroke-dasharray="4 3"\/>/g)].map(m => [Number(m[1]), Number(m[2])])
  const zones = (svg: string) => [...svg.matchAll(/<rect x="([\d.-]+)" y="[\d.-]+" width="[\d.]+" height="[\d.]+" fill="#[0-9a-f]{6}" fill-opacity="\.\d+"\/>/g)].map(m => Number(m[1]))
  const tested = (a: Candle, b: Candle) => layerMarks([{ coin: 'ETH', name: 'test', pane: 'price' as const, ink: '#42a5f5', at: T0, step: MIN, anchor: 'close' as const, spans: [{ t: a.t, t2: b.t, trade: 'won' as const, info: { no: 1, of: 1, side: 'long' as const, entry: a.c, exit: b.c, ret: 0.002, how: 'closed by the rule' } }] }], 'ETH', few)
  const left = (svg: string) => (wicks(svg)[0] as { x: number }).x - 4.5
  for (const [a, b] of [[60, 50], [30, 5]] as const) {
    const svgs = [picture(state([trade(1, a, minute(a).c, { back: b, px: minute(b).c })]), '1m', { candles: few }), picture(null, '1m', { candles: few }, tested(minute(a), minute(b)))]
    for (const svg of svgs) {
      expect([a, ways(svg).length]).toEqual([a, b < 9 ? 1 : 0])
      expect([...ways(svg).flat(), ...zones(svg)].filter(x => x < left(svg))).toEqual([])
      allOnCandles(svg)
    }
  }
})

test('the timeframe changed while the candles are still the old ones: the marks go by the candles drawn', () => {
  const s = state([trade(1, 20, minute(20).h + 8, { back: 14, px: minute(14).l - 8 })])
  for (const [name, held] of [['1h', on('1m')], ['1m', on('1h')], ['5m', on('1d')]] as const) {
    const d = drawLive(s, 'ETH', name, held, true)
    const svg = deskSvg({ candles: held, cursor: 0, fan: null, marks: d.marks, named: d.named, width: 1000, bare: true, fluid: true, position: d.open }, name, 'ETH', null)
    expect(allOnCandles(svg)).toBeGreaterThan(0)
  }
})

test('one end of a trade has no candle on the chart: the way there runs level with the candles, never off towards the other exchange’s price', () => {
  /** The dashed ways from entry to exit: the heights of their two ends. */
  const ways = (svg: string) => [...svg.matchAll(/<line x1="[\d.-]+" y1="([\d.-]+)" x2="[\d.-]+" y2="([\d.-]+)" stroke="#[0-9a-f]{6}" stroke-width="1.5" stroke-dasharray="4 3"\/>/g)].flatMap(m => [Number(m[1]), Number(m[2])])
  for (const by of [9, -9]) {
    const s = state([trade(1, 40, minute(40).c + by, { back: 12, px: minute(12).c + by })])
    // Looking back past its way out; then on a chart whose first candle came after its way in.
    for (const [what, over] of [['back', { back: 25 }], ['back 320', { back: 25, width: 320 }], ['few', { candles: on('1m').slice(-30) }]] as const) {
      const svg = picture(s, '1m', over)
      const [top, low] = [Math.min(...wicks(svg).map(w => w.top)), Math.max(...wicks(svg).map(w => w.low))]
      expect([what, by, ways(svg).length]).toEqual([what, by, 2])
      expect([what, by, ways(svg).filter(y => y < top - 0.2 || y > low + 0.2)]).toEqual([what, by, []])
    }
  }
})

// ---- another coin --------------------------------------------------------------------------------------------------

test('marks of another coin: none on another coin’s chart, none of an older coin of the same list, not even by one end', () => {
  const mine = trade(2, 20, minute(20).c, { back: 14, px: minute(14).c })
  expect(drawLive(state([mine]), 'BTC', '1m', on('1m'), true).marks).toEqual([])
  // A BTC trade still in the list: its way in is before the candles held, its way out among them.
  const other = trade(1, 230, 97_000, { back: 190, px: 97_100 })
  const svg = picture(state([other, mine]), '1m', { candles: on('1m').slice(-200) })
  expect(words(svg)).not.toMatch(/97,\d{3}/)
  expect(allOnCandles(svg)).toBe(2)
  // And with both ends in a gap of the candles.
  const holes = on('1m').filter(k => k.t < minute(60).t || k.t > minute(40).t)
  expect(words(picture(state([trade(1, 50, 97_000, { back: 45, px: 97_100 }), mine]), '1m', { candles: holes }))).not.toMatch(/97,\d{3}/)
})

// ---- the member's own trades ---------------------------------------------------------------------------------------

test('the member’s own trade closed in parts: its average way out is outside the last candle, the mark is not', () => {
  const held = on('1m')
  const k = minute(30)
  const trip: Trip = { coin: 'ETH', side: 'long', open: minute(60).t + 5_000, close: k.t + 9_000, entry: minute(60).c, exit: k.h + 9, size: 1, net: 12, fees: 0.4, fills: 5 }
  const marks = layerMarks([{ coin: 'ETH', name: 'trades', pane: 'price', ink: TRADE_INK, at: T0, step: MIN, pins: tripPins([trip], 'ETH') }], 'ETH', held)
  const svg = deskSvg({ candles: held, cursor: 0, fan: null, marks, width: 1000, bare: true, fluid: true }, '1m', 'ETH', null)
  expect(allOnCandles(svg)).toBe(1)
  expect(labels(svg)).toContain('+$12')
})

test('a TradingView close alert at another exchange’s price sits on its candle; a dot the AI put at a price of its own stays there', () => {
  const held = on('1m')
  const k = minute(30)
  const dot = (ink: string) => layerMarks([{ coin: 'ETH', name: 'x', pane: 'price', ink, at: T0, step: MIN, pins: [{ t: k.t, dir: 'dot', price: k.h + 1.5, label: 'way out' }] }], 'ETH', held)
  const draw = (marks: Mark[]) => deskSvg({ candles: held, cursor: 0, fan: null, marks, width: 1000, bare: true, fluid: true }, '1m', 'ETH', null)
  expect(allOnCandles(draw(dot(ALERT_INK)))).toBe(1)
  const free = draw(dot('#9c27b0'))
  expect(dots(free)[0]?.y).toBeLessThan((wicks(free).at(-31) as { top: number }).top - 5)
})

test('the open position after more was added: the average entry is outside the candle it opened on, its dot is not', () => {
  const held = on('1m')
  const from = minute(40)
  const p = { coin: 'ETH', side: 'long' as const, size: 2, entry: from.h + 1.2, liquidation: null, pnl: null, stops: [from.l - 1], takes: [] }
  const svg = deskSvg({ candles: held, cursor: 0, fan: null, width: 1000, bare: true, fluid: true, position: lookOf(p, from.t + 3_000) }, '1m', 'ETH', null)
  expect(allOnCandles(svg)).toBe(1)
  // Its line and its words stay at the true price.
  expect(svg).toContain(`Entry ${p.entry.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`)
})

test('a test run on another exchange’s candles, drawn on these: its trades sit on these candles', () => {
  const held = on('1m')
  const [a, b] = [minute(50), minute(42)]
  const layer = { coin: 'ETH', name: 'test', pane: 'price' as const, ink: '#42a5f5', at: T0, step: MIN, anchor: 'close' as const, spans: [{ t: a.t, t2: b.t, trade: 'won' as const, info: { no: 1, of: 1, side: 'long' as const, entry: a.h + 4, exit: b.h + 6, ret: 0.002, how: 'closed by the rule' } }] }
  const svg = deskSvg({ candles: held, cursor: 0, fan: null, marks: layerMarks([layer], 'ETH', held), width: 1000, bare: true, fluid: true }, '1m', 'ETH', null)
  expect(allOnCandles(svg)).toBe(2)
})

// ---- calmer: labels, one legend line, the word play ----------------------------------------------------------------

test('a result stands beside the newest three trades in view and the picked one; the others keep their arrow and their hover', () => {
  const rows = [90, 75, 60, 45, 30, 12].map((back, i) => trade(i + 1, back, minute(back).c, { back: back - 6, px: minute(back - 6).c, pct: 1.1 + i / 10 }))
  const s = state(rows)
  const svg = picture(s, '1m')
  expect(arrows(svg).length).toBe(6)
  const said = (x: string) => labels(x).map(l => Number(/([\d.]+)%$/.exec(l)?.[1] ?? NaN)).filter(Number.isFinite).sort((a, b) => a - b)
  expect(said(svg)).toEqual([1.4, 1.5, 1.6])
  for (const n of [1, 2, 3, 4, 5, 6]) expect(words(svg)).toContain(`lay trade ${n} `)
  const span = drawLive(s, 'ETH', '1m', on('1m'), true).marks.find(m => m.info?.no === 1) as Mark
  expect(said(picture(s, '1m', { pickedKey: `${span.t}:${span.t2}:1` }))).toEqual([1.1, 1.4, 1.5, 1.6])
  // Looking back, the newest three of those in view (the fourth went in five candles before the last one shown).
  expect(said(picture(s, '1m', { back: 40 }))).toEqual([1.2, 1.3, 1.4])
  // An open trade says its own fill besides: it takes none of the three.
  const held = minute(3)
  const open = { side: 'long', sz: 0.03, entry: held.c, t: held.t - MIN, at: held.t + 640, stop: held.c - 3, take: held.c + 5, stop_resting: true, take_resting: true }
  const both = picture(state([...rows, trade(7, 3, held.c)], { position: open }), '1m')
  expect(said(both)).toEqual([1.4, 1.5, 1.6])
  expect(labels(both).filter(x => x.startsWith('Play · long from')).length).toBe(1)
})

type Box = { x0: number; x1: number; y0: number; y1: number }
/** Where a piece of text stands: its own size, centred or from its left. */
function boxOf(svg: string, text: string): Box | null {
  const m = [...svg.matchAll(/<text([^>]*)>(.*?)<\/text>/g)].find(x => (x[2] as string).replace(/<[^>]+>/g, '') === text)
  if (!m) return null
  const at = (k: string) => Number(new RegExp(` ${k}="([\\d.-]+)"`).exec(m[1] as string)?.[1])
  const w = textWidth(text, at('font-size'), /font-weight/.test(m[1] as string))
  const x0 = (m[1] as string).includes('text-anchor="middle"') ? at('x') - w / 2 : at('x')
  return { x0, x1: x0 + w, y0: at('y') - 9, y1: at('y') + 2 }
}
const meet = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

test('the picked trade’s tag never covers what stands beside a trade: every fill said can be read', () => {
  const rows = [70, 58, 46, 34, 28, 16].map((back, i) => trade(i + 1, back, minute(back).c + 9, { back: back - 4, px: minute(back - 4).c + 9 - i }))
  const s = state(rows)
  let seen = 0
  for (const no of [1, 2, 3, 4, 5, 6])
    for (const width of [320, 480, 700, 1000]) {
      const span = drawLive(s, 'ETH', '1m', on('1m'), true).marks.find(m => m.info?.no === no) as Mark
      const svg = picture(s, '1m', { width, pickedKey: `${span.t}:${span.t2}:${no}` })
      const tag = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="16" rx="8"/g)].map(m => ({ x0: Number(m[1]), x1: Number(m[1]) + Number(m[3]), y0: Number(m[2]), y1: Number(m[2]) + 16 }))[0]
      if (!tag) continue
      seen++
      const covered = labels(svg).filter(l => meet(boxOf(svg, l) as Box, tag))
      expect([no, width, covered]).toEqual([no, width, []])
    }
  expect(seen).toBeGreaterThan(10)
})

test('the open trade’s words do not run through its own lines or over candles when its entry tag says the price already', () => {
  let short = 0
  for (const tf of ['1m', '5m', '1h'] as const)
    for (const width of [320, 400, 700, 1000])
      for (const into of [3, 9, 20]) {
        const k = minute(into)
        const open = { side: 'long', sz: 0.03, entry: k.c + 1, t: k.t - MIN, at: k.t + 640, stop: k.c - 0.4, take: k.c + 3, stop_resting: true, take_resting: true }
        const svg = picture(state([trade(1, into, k.c + 1)], { position: open }), tf, { width })
        // Its price is on the chart, in the entry's tag; beside the arrow it is said again only where there is clear room.
        expect(words(svg)).toContain(`Play entry ${fillPrice(k.c + 1)}`)
        const said = labels(svg).filter(l => l.startsWith('Play'))
        expect(said.length).toBeLessThan(2)
        if (said[0] === 'Play long') short++
        if (!said[0]?.includes(' from ')) continue
        const box = boxOf(svg, said[0]) as Box
        const lines = [...svg.matchAll(/<line x1="[\d.-]+" x2="[\d.]+" y1="([\d.]+)" y2="\1" stroke="#[0-9a-f]{6}" stroke-width="1(?:\.5)?"\/>/g)].map(m => Number(m[1]))
        expect([tf, width, into, lines.filter(y => y > box.y0 + 1 && y < box.y1 - 1)]).toEqual([tf, width, into, []])
        expect([tf, width, into, wicks(svg).filter(w => w.x > box.x0 && w.x < box.x1 && w.top < box.y1 - 1 && w.low > box.y0 + 1)]).toEqual([tf, width, into, []])
      }
  expect(short).toBeGreaterThan(0)
  // With no lines of its own (its exchange's prices are not the chart's) the arrow is the only place that says the fill.
  const k = minute(9)
  const far = picture(state([trade(1, 9, k.c + 1)], { on_chart: false, position: { side: 'long', sz: 0.03, entry: k.c + 1, t: k.t - MIN, at: k.t + 640, stop: null, take: null, stop_resting: false, take_resting: false } }), '5m', { width: 320 })
  expect(labels(far)).toContain(`Play · long from ${fillPrice(k.c + 1)}`)
})

test('the words beside a play trade never hide the mark of another one', () => {
  // Quiet candles, and one long one at the left that keeps the scale; the one next to a trade's words reaches a little
  // higher each time, with another trade's mark on its end.
  const quiet = on('1m').slice(-120).map((k, i) => ({ ...k, o: 1_520, h: i === 40 ? 1_540 : 1_520.5, l: i === 40 ? 1_500 : 1_519.5, c: 1_520 }))
  const [mine, other] = [quiet.length - 40, quiet.length - 37]
  const s = state([trade(1, 119 - mine, 1_529, { back: 119 - mine - 9, px: 1_529 }, 'short'), trade(2, 119 - other, 1_528, { back: 119 - other - 1, px: 1_528 })])
  let near = 0
  for (let up = 0; up < 4; up += 0.05) {
    const svg = picture(s, '1m', { candles: quiet.map((k, i) => (i === other ? { ...k, h: k.h + up } : k)) })
    const said = labels(svg).filter(l => l.includes('→')).map(l => boxOf(svg, l) as Box)
    expect(said.length).toBeGreaterThan(0)
    const hidden = dots(svg).filter(d => said.some(b => meet(b, { x0: d.x - 3, x1: d.x + 3, y0: d.y - 3, y1: d.y + 3 })))
    expect([up.toFixed(2), hidden]).toEqual([up.toFixed(2), []])
    near += dots(svg).filter(d => said.some(b => meet(b, { x0: d.x - 3, x1: d.x + 3, y0: d.y - 9, y1: d.y + 9 }))).length
  }
  expect(near).toBeGreaterThan(0)
})

test('one legend line for the play trades: whose, and that the candles are Hyperliquid’s; shorter in a narrow pane, whole words only', () => {
  const s = state([trade(1, 40, minute(40).c, { back: 30, px: minute(30).c }), trade(2, 9, minute(9).c)], { position: { side: 'long', sz: 0.03, entry: minute(9).c, t: minute(10).t, at: minute(9).t + 640, stop: minute(9).c - 3, take: minute(9).c + 5, stop_resting: true, take_resting: true } })
  const at = (width: number) => legend(picture(s, '1m', { width }))
  expect(at(1000)).toEqual(['Play trades on Binance test · candles: Hyperliquid, prices in the labels'])
  expect(at(560)).toEqual(['Play trades · candles: Hyperliquid, prices in the labels'])
  expect(at(400)).toEqual(['Play · candles: Hyperliquid'])
  expect(at(320)).toEqual(['Play · candles: Hyperliquid'])
  // On the practice account the fills are at Hyperliquid's own prices: nothing to explain.
  const own = state([trade(1, 40, minute(40).c, { back: 30, px: minute(30).c })], { venue: 'practice', exchange: null })
  expect(legend(picture(own, '1m'))).toEqual(['Play trades · 1 of 1 in view'])
  // None of them in view: the way to them, not a line about candles.
  expect(legend(picture(s, '1m', { back: 200 })).join('\n')).not.toContain('prices in the labels')
})

test('every word the chart draws for the program’s money says play, on both of its places, in the light and in the terminal', () => {
  const open = { side: 'long', sz: 0.03, entry: 1_519.31, t: minute(10).t, at: minute(9).t + 640, stop: 1_516.27, take: 1_525.39, stop_resting: true, take_resting: true }
  for (const venue of ['practice', 'testnet'] as const) {
    const s = state([trade(1, 40, minute(40).c, { back: 30, px: minute(30).c }), { ...trade(2, 9, 1_519.31) }], { venue, position: open })
    for (const width of [1000, 380]) {
      const said = words(picture(s, '1m', { width, theme: 'light' }))
      expect(said).not.toMatch(/\b(Demo|Test (stop|take|long|short|exchange)|Practice account|Your)\b/)
      if (width === 1000) for (const x of ['Play entry 1,519.31', 'Play stop 1,516.27', 'Play take profit 1,525.39', 'Play long']) expect(said).toContain(x)
      else expect(said).toMatch(/Play long · stop 1,516\.27 · take\n?.*profit 1,525\.39/s)
    }
    const d = drawLive(s, 'ETH', '1m', on('1m'), true)
    const cells = deskCells({ candles: on('1m'), cursor: 0, fan: null, marks: d.marks, named: d.named, position: d.open }, 100, 26)
    const text = Array.from({ length: 26 }, (_, y) => String.fromCodePoint(...cells.slice(y * 100, y * 100 + 100).map(c => c[0]))).join('\n')
    expect(text).toContain('Play stop 1,516.27')
    expect(text).not.toMatch(/Your|Demo|Test stop/)
    if (venue === 'testnet') expect(text).toContain('Play trades on Hyperliquid candles')
    else expect(text).not.toContain('Hyperliquid')
  }
})

// ---- the terminal --------------------------------------------------------------------------------------------------

test('the terminal: the way out of a trade is a diamond on its own candle, on 1m and on 1h', () => {
  for (const tf of ['1m', '1h'] as const) {
    const held = on(tf)
    // In before the candles a narrow terminal shows, out among them, 9 over the candle's high.
    const step = TF[tf] / MIN
    const s = state([trade(1, 60 * step, minute(60 * step).c, { back: 10 * step, px: minute(10 * step).h + 9 })])
    const d = drawLive(s, 'ETH', tf, held, true)
    const [cols, rows] = [50, 30]
    const cells = deskCells({ candles: held, cursor: 0, fan: null, marks: d.marks, named: d.named, position: null }, cols, rows)
    const at = cells.findIndex(c => c[0] === 0x25c6)
    expect([tf, at >= 0]).toEqual([tf, true])
    // Its own column has a candle right over it or right under it: the diamond took one of the candle's cells.
    const isCandle = (i: number) => [0x2502, 0x2503, 0x2588, 0x2580, 0x2584].includes(cells[i]?.[0] ?? 0) || ((cells[i]?.[0] ?? 0) >= 0x2575 && (cells[i]?.[0] ?? 0) <= 0x257f)
    expect([tf, isCandle(at - cols) || isCandle(at + cols)]).toEqual([tf, true])
  }
})

// ---- resting orders ------------------------------------------------------------------------------------------------

const resting = (over: Partial<OpenOrder>): OpenOrder => ({ oid: 1, coin: 'ETH', side: 'B', kind: 'entry', trigger: null, limit: 1_517.4, size: 1, isWhole: false, isReduceOnly: false, isStopLimit: false, isTrigger: false, ...over })

test('resting orders: those that open a trade, one line for the same price and side; none of another coin, none that only closes', () => {
  const list = [resting({}), resting({ oid: 2 }), resting({ oid: 3, side: 'A', limit: 1_523.1 }), resting({ oid: 4, coin: 'BTC' }), resting({ oid: 5, isReduceOnly: true }), resting({ oid: 6, side: null }), resting({ oid: 7, limit: null }), resting({ oid: 8, kind: 'stop', trigger: 1_510, isTrigger: true })]
  expect(entryLines(list, 'ETH', true)).toEqual([{ side: 'long', price: 1_517.4, count: 2 }, { side: 'short', price: 1_523.1, count: 1 }])
  expect(entryLines([], 'ETH', false)).toEqual([])
})

test('a resting order is one thin dashed line in the colour of the member’s own trades, said in words; never a word of play, never in practice', () => {
  const orders = entryLines([resting({}), resting({ oid: 3, side: 'A', limit: 1_523.1 }), resting({ oid: 9, limit: 900 })], 'ETH', false)
  const dashed = (svg: string) => [...svg.matchAll(new RegExp(`<line x1="0" x2="([\\d.]+)" y1="([\\d.]+)" y2="\\2" stroke="${TRADE_INK}" stroke-width="1" stroke-dasharray="4 3"/>`, 'g'))].length
  for (const theme of ['dark', 'light'] as const) {
    const svg = picture(null, '1m', { orders, theme })
    // The one at 900 is far off the scale: it is left to the list, and does not squeeze the candles.
    expect(dashed(svg)).toBe(2)
    for (const x of ['Your long order 1,517.4', 'Your short order 1,523.1']) expect(words(svg)).toContain(x)
    expect(words(svg)).not.toMatch(/900|Play/)
    expect(allOnCandles(svg)).toBe(0)
  }
  const narrow = picture(null, '1m', { orders: orders.slice(0, 1), width: 400 })
  expect(dashed(narrow)).toBe(1)
  expect(words(narrow)).toContain('Your long order 1,517.4')
  expect(words(picture(null, '1m', { orders, reveal: { mark: 'right' } as never }))).not.toContain('order')
  const cells = deskCells({ candles: on('1m'), cursor: 0, fan: null, orders }, 90, 28)
  const rows = Array.from({ length: 28 }, (_, y) => String.fromCodePoint(...cells.slice(y * 90, y * 90 + 90).map(c => c[0])))
  expect(rows.filter(r => /Your long order 1,517\.4 ╌╌/.test(r)).length).toBe(1)
  expect(rows.join('\n')).not.toMatch(/900/)
})

// ---- size ----------------------------------------------------------------------------------------------------------

test('200 trades, one every second minute, on every timeframe and width: the picture stays under the frame’s 131,000 characters, every mark on a candle', () => {
  const rows = Array.from({ length: 200 }, (_, i) => trade(i + 1, 399 - 2 * i, minute(399 - 2 * i).h + 2, { back: 398 - 2 * i < 0 ? 0 : 398 - 2 * i, px: minute(Math.max(0, 398 - 2 * i)).l - 2 }))
  const s = state(rows)
  for (const tf of ['1m', '5m', '1h', '1d'] as const)
    for (const width of [400, 1400, 1900]) {
      const svg = picture(s, tf, { width, priceH: 600 })
      expect([tf, width, svg.length < 131_000]).toEqual([tf, width, true])
      expect(allOnCandles(svg)).toBeGreaterThanOrEqual(0)
      expect(arrows(svg).length).toBeGreaterThan(0)
    }
})

test('beside the member’s own position the play trade’s lines say its prices to the cent, on the desktop and in the terminal', () => {
  // A coin of five digits: a line drawn as a level was said to five figures, "97,291" for a fill at 97,291.28.
  const f = (v: number) => Math.round(v * 64 * 100) / 100 + 0.07
  const held = on('1m').map(k => ({ ...k, o: f(k.o), h: f(k.h), l: f(k.l), c: f(k.c) }))
  const now = held.at(-1) as Candle
  const p = { side: 'long', sz: 0.001, entry: now.c + 12.34, t: now.t - 5 * MIN, at: now.t - 4 * MIN, stop: now.c - 40.12, take: now.c + 70.56, stop_resting: true, take_resting: true }
  const s = state([], { position: p, status: 'in_trade' })
  const own = lookOf({ coin: 'ETH', side: 'long', size: 2, entry: now.c - 90, liquidation: 0, pnl: null, stops: [], takes: [] } as never, null)
  const d = drawLive(s, 'ETH', '1m', held, true)
  const marks = withProgram([], [...d.marks, ...openLevels(s)])
  const cells = deskCells({ candles: held, cursor: 0, fan: null, marks, named: d.named, position: own }, 110, 40)
  const term = String.fromCodePoint(...cells.map(c => c[0] || 32))
  const svg = deskSvg({ candles: held, cursor: 0, fan: null, palette: PALETTES.classic, compare: null, studies: [], marks, named: d.named, theme: 'dark', live: true, width: 900, bare: true, fluid: true, position: own } as unknown as DeskInput, '1m', 'ETH', null)
  for (const [name, price] of [['Play long entry', p.entry], ['Play stop', p.stop], ['Play take profit', p.take]] as const) {
    expect(fillPrice(price)).toMatch(/^\d\d,\d{3}\.\d\d$/)
    expect(term).toContain(`${name} ${fillPrice(price)} `)
    // The desktop has the name on the line and the price on the scale.
    expect(words(svg)).toContain(name)
    expect(words(svg)).toContain(fillPrice(price))
  }
})
