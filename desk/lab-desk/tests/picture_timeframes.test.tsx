// The chart picture on every timeframe (1.5.4): a Lab layer made on one interval and shown on another is drawn where
// its own candles put it. On a longer chart a trade in and out inside one candle is one upright stroke, a layer's
// arrows on one candle merge into one ("x2"), and the hover still finds the trade; a plan drawn now starts where it
// was drawn; a plan older than the candles held says so; a trend line keeps to its candles across a gap. On the
// layer's own interval the picture is byte for byte as before.

import { expect, test } from 'claude-code/testing'

import type { Candle, Layer, Mark } from '../types'
import { deskCells } from '../hooks/cells'
import { candleIndexAt } from '../hooks/draw'
import { addLayers, layerMarks } from '../hooks/layers'
import { fmtMark, markFrom } from '../hooks/marks'
import { autoPitch, deskSvg } from '../hooks/svg'
import { NOW, TF, timeframes, tradeItems } from './fixtures'

const { m15, h1, h4, d1 } = timeframes(96)
const H = (i: number): Candle => h1[i] as Candle
const INK = '#8bc34a'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const when = (t: number) => `${new Date(t).getUTCDate()} ${MONTHS[new Date(t).getUTCMonth()]} ${new Date(t).toISOString().slice(11, 16)}`

/** A test made on 1h, kept as 1.5.4 keeps it; `legs` are [entry, exit] hours. */
function testLayer(legs: readonly (readonly [number, number])[], made: Record<string, unknown> = { step: TF.h1, anchor: 'close' }): Layer[] {
  return addLayers([], 'BTC', { name: 'test', color: INK, ...made, ...tradeItems(h1, legs) }, h1, NOW).next
}
/** What the desk gives the chart for a 1h test: its marks on these candles, and its legend entry as namedLayers makes it. */
function shown(legs: readonly (readonly [number, number])[], cs: readonly Candle[], named = true) {
  const marks = layerMarks(testLayer(legs), 'BTC', cs)
  return { marks, named: named ? [{ name: 'Past test trades', ink: INK, marks, of: legs.length, step: TF.h1, lab: 'trades' as const }] : [] }
}
const svgOf = (cs: readonly Candle[], iv: string, x: { marks: readonly Mark[]; named: unknown[] }, width = 1100, pitch = autoPitch(width)) =>
  deskSvg({ candles: cs, cursor: 0, fan: null, marks: x.marks, named: x.named as never, bare: true, fluid: true, width, pitch }, iv, 'BTC', null)

/** The candles' x positions on the chart, left to right (from the two wick paths). */
function candleXs(svg: string): number[] {
  const m = /<path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/><path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/>/i.exec(svg)
  return [...`${m?.[1] ?? ''}${m?.[2] ?? ''}`.matchAll(/M([\d.-]+) [\d.-]+V/g)].map(x => Number(x[1])).sort((a, b) => a - b)
}
function candleUnder(svg: string, candles: readonly Candle[], x: number): Candle | undefined {
  const xs = candleXs(svg)
  return candles.slice(-xs.length)[xs.findIndex(v => Math.abs(v - x) < 0.11)]
}
const ENTRY_DOT = /<circle cx="([\d.-]+)" cy="([\d.-]+)" r="3" fill="#16181c" stroke="#d1d4dc" stroke-width="1\.3"\/>/g
const STROKE = /<line x1="([\d.-]+)" y1="([\d.-]+)" x2="\1" y2="([\d.-]+)" stroke="(#[0-9a-f]{6})" stroke-width="1\.5"\/><circle cx="\1" cy="\3" r="3" fill="\4"\/>/g
/** The layer's arrows: a trade's own in the neutral ink (1.5.5), any other pin in the layer's colour. */
const arrows = (svg: string) => [...svg.matchAll(new RegExp(`<path d="M([\\d.-]+) [\\d.-]+l4 6h-8Z" fill="(?:${INK}|#9198a1)"/>`, 'g'))].map(m => Number(m[1]))
const label = (svg: string, s: string) => svg.split(`>${s}<`).length - 1
/** The hover of the candle `k` back from the last one shown: its group, then the readouts of the trades it names (q0…). */
const hoverAt = (svg: string, k: number) => {
  const groups = svg.slice(svg.indexOf('<g class="c">'), svg.indexOf('<g class="def">')).split('<g class="c">').slice(1)
  const group = groups[groups.length - 1 - k] ?? ''
  const named = (/<g class="h([^"]*)"/.exec(group)?.[1] ?? '').split(' ').filter(c => /^q\d+$/.test(c))
  return group + named.map(q => svg.split(new RegExp(`<g class="r r${q.slice(1)}[" ]`))[1]?.split('<g class="r ')[0] ?? '').join('')
}
const texts = (svg: string) => [...svg.matchAll(/>([^<>]+)</g)].map(m => m[1]).join(' ')
/** The column of the first cell holding `cp` in a terminal chart `columns` wide, or -1. */
const columnOf = (cells: readonly (readonly number[])[], cp: number, columns: number) => {
  const i = cells.findIndex(c => c[0] === cp)
  return i < 0 ? -1 : i % columns
}

test('own interval: knowing the layer\'s interval changes nothing, byte for byte', () => {
  const legs = [[60, 62], [70, 71], [80, 84], [88, 90]] as const
  for (const width of [400, 720, 1100, 1400]) {
    const known = shown(legs, h1)
    const plain = { marks: known.marks, named: [{ name: 'Past test trades', ink: INK, marks: known.marks, of: legs.length }] }
    expect([width, svgOf(h1, '1h', known, width) === svgOf(h1, '1h', plain, width)]).toEqual([width, true])
  }
  // Two of a layer's arrows on one candle of its own interval stay two (the member's own fills, say).
  const pins = addLayers([], 'BTC', { name: 'trades', color: INK, step: TF.h1, pins: [0, 1].map(k => ({ time: H(90).t + k * 60_000, dir: 'up', label: `F${k}` })) }, h1, NOW).next
  const marks = layerMarks(pins, 'BTC', h1)
  const svg = svgOf(h1, '1h', { marks, named: [{ name: 'Your trades', ink: INK, marks, step: TF.h1 }] })
  expect(svg).toBe(svgOf(h1, '1h', { marks, named: [{ name: 'Your trades', ink: INK, marks }] }))
  expect(arrows(svg).length).toBe(2)
})

test('a 1h trade in and out inside one 4h candle is one upright stroke with its exit dot: no zone, no level, no hollow dot', () => {
  // Hours 40 and 41 are both in the 4h candle of hour 40; hours 44 to 49 run over two 4h candles.
  const x = shown([[40, 41], [44, 49]], h4)
  const svg = svgOf(h4, '4h', x)
  const strokes = [...svg.matchAll(STROKE)]
  expect(strokes.length).toBe(1)
  const s = strokes[0] as RegExpMatchArray
  expect(candleUnder(svg, h4, Number(s[1]))?.t).toBe(H(40).t)
  // From the entry close to the exit close, in the result's colour.
  const info = x.marks.find(m => m.kind === 'span' && m.info?.no === 1)?.info
  expect(Number(s[2]) !== Number(s[3])).toBe(true)
  expect(info?.ret !== undefined && (info.ret > 0) === (Number(s[3]) < Number(s[2]))).toBe(true)
  // The other trade keeps the usual look: one hollow entry dot, on its own 4h candle.
  const dots = [...svg.matchAll(ENTRY_DOT)]
  expect(dots.length).toBe(1)
  expect(candleUnder(svg, h4, Number(dots[0]?.[1]))?.t).toBe(H(44).t)
  // No box or level line starts at the stroke.
  expect(svg).not.toMatch(new RegExp(`<rect x="${s[1]}" y="[\\d.-]+" width="[\\d.]+" height="[\\d.]+" fill="#[0-9a-f]{6}" fill-opacity="\\.1[26]"/>`))
  expect(svg).not.toMatch(new RegExp(`<line x1="${s[1]}" x2="[\\d.-]+" y1="([\\d.-]+)" y2="\\1"`))
  // On the test's own 1h chart the same trade is drawn as before: a dashed line between two dots.
  const own = svgOf(h1, '1h', shown([[40, 41], [44, 49]], h1))
  expect([...own.matchAll(STROKE)].length).toBe(0)
  expect([...own.matchAll(ENTRY_DOT)].length).toBe(2)
})

test('two trades in one 1d candle draw one arrow x2; the terminal shows one glyph; the legend still counts both', () => {
  // Hours 26 and 32 enter on one day; hour 74 two days on (wide candles, so no label crowds another out).
  const legs = [[26, 28], [32, 33], [74, 76]] as const
  const x = shown(legs, d1)
  expect(candleIndexAt(d1, H(26).t)).toBe(candleIndexAt(d1, H(32).t))
  expect(candleIndexAt(d1, H(74).t) - candleIndexAt(d1, H(32).t) >= 2).toBe(true)
  const svg = svgOf(d1, '1d', x, 1100, 40)
  expect(arrows(svg).length).toBe(2)
  expect(label(svg, 'x2')).toBe(1)
  expect(label(svg, 'R0') + label(svg, 'R1')).toBe(0)
  expect(label(svg, 'R2')).toBe(1)
  // The merged arrow sits on the day both entered.
  const day = d1[candleIndexAt(d1, H(26).t)] as Candle
  expect(arrows(svg).some(ax => candleUnder(svg, d1, ax)?.t === day.t)).toBe(true)
  expect(svg).toMatch(new RegExp(`fill="${INK}"/><text class="t" x="[\\d.]+" y="\\d+">Past test trades · 1h · 3 of 3 in view</text>`))
  // The marks are not merged: each is still a trade (the count, the Trades menu, the pinned line read them).
  expect(x.marks.filter(m => m.kind === 'pin').length).toBe(3)
  // Without the layer's interval (as a chart drew it before) both arrows are drawn, one over the other.
  expect(arrows(svgOf(d1, '1d', shown(legs, d1, false), 1100, 40)).length).toBe(3)
  // The terminal draws one glyph a cell: one arrow on that day, one on the next.
  const cols = 100
  const cells = deskCells({ candles: d1, cursor: 0, fan: null, marks: x.marks }, cols, 24)
  expect(cells.filter(c => c[0] === 0x25b2).length).toBe(2)
})

test('the hover finds a 1h trade under a 4h or 1d candle and says which 1h candle; on 1h it reads as before', () => {
  const legs = [[40, 41], [44, 49]] as const
  const svg = svgOf(h4, '4h', shown(legs, h4))
  // The 4h candle of hours 40 to 43 is the 14th from the end of 24.
  const k = h4.length - 1 - candleIndexAt(h4, H(40).t)
  expect(hoverAt(svg, k)).toContain(`Trade 1 on 1h · in ${when(H(40).t)} at `)
  expect(hoverAt(svg, k)).not.toContain('Trade 2')
  // Trade 2 runs over the next two 4h candles.
  expect(hoverAt(svg, k - 1)).toContain(`Trade 2 on 1h · in ${when(H(44).t)} at `)
  expect(hoverAt(svg, k - 2)).toContain('Trade 2 on 1h · ')
  // On a daily chart the hour still shows: it is the 1h candle's.
  const day = svgOf(d1, '1d', shown(legs, d1))
  expect(day).toContain(`Trade 1 on 1h · in ${when(H(40).t)} at `)
  // A narrow chart: the short form names the candle too; too wide for one line, the result goes on the next (1.5.5).
  const narrow = svgOf(h4, '4h', shown(legs, h4), 400)
  expect(narrow).toContain(`>Trade 1 · 1h candle of ${when(H(40).t)}</text>`)
  expect(narrow).toMatch(/>(Won|Lost) [\d.]+%<\/tspan> · closed after/)
  // On the test's own interval: no interval words.
  const own = svgOf(h1, '1h', shown(legs, h1))
  expect(own).toContain(`Trade 1 · in ${when(H(40).t)} at `)
  expect(own).not.toContain('candle of')
  expect(own).not.toContain(' on 1h')
})

test('a 1h trade on 15m cells sits on the hh:45 column, the candle that closed at its entry', () => {
  const cols = 120
  const x = shown([[90, 92]], m15)
  const at = (t: number) => {
    const pin: Mark = { coin: 'BTC', kind: 'pin', price: 0, t, dir: 'up', label: '', ink: INK }
    return columnOf(deskCells({ candles: m15, cursor: 0, fan: null, marks: [pin] }, cols, 30), 0x25b2, cols)
  }
  const col = columnOf(deskCells({ candles: m15, cursor: 0, fan: null, marks: x.marks }, cols, 30), 0x25b2, cols)
  expect(col).toBeGreaterThan(0)
  expect(col).toBe(at(H(90).t + 45 * 60_000))
  // 1.5.3 drew it three quarters early, on the hour's first quarter.
  expect(at(H(90).t)).toBe(col - 3)
})

test('a plan drawn now on 4h starts, on 15m, where it was drawn, not at the 4h candle open; the terminal too', () => {
  const drawnAt = (h4.at(-1) as Candle).t + 3 * TF.h1 + 5 * 60_000
  const cut = m15.filter(k => k.t <= drawnAt)
  const last = cut.at(-1) as Candle
  const m = markFrom('BTC', { kind: 'plan', price: last.c, stop: last.c * 0.94, take: last.c * 1.06 }, h4.filter(k => k.t <= drawnAt), drawnAt)
  expect(m?.kind).toBe('plan')
  expect(m?.t).toBe((h4.at(-1) as Candle).t)
  const svg = deskSvg({ candles: cut, cursor: 0, fan: null, marks: m ? [m] : [] }, '15m', 'BTC', null)
  const dot = [...svg.matchAll(ENTRY_DOT)][0]
  expect(dot ? candleUnder(svg, cut, Number(dot[1]))?.t : null).toBe(last.t)
  // Five quarters on, in the terminal (quiet candles, so the entry's row is free): the row starts on the quarter it was
  // drawn in, not 12 quarters before at the 4h candle's open.
  const quiet = m15.filter(k => k.t <= drawnAt + 5 * TF.m15).slice(-60).map((k, i) => ({ ...k, o: 50_000, c: 50_000, h: i === 0 ? 51_000 : 50_000, l: i === 0 ? 49_000 : 50_000 }))
  const plan: Mark = { ...(m as Mark), price: 50_500, stop: 49_300, take: 50_900 }
  const cols = 120
  const pin: Mark = { coin: 'BTC', kind: 'pin', price: 0, t: drawnAt, dir: 'up', label: '' }
  const drawnCol = columnOf(deskCells({ candles: quiet, cursor: 0, fan: null, marks: [pin] }, cols, 30), 0x25b2, cols)
  const cells = deskCells({ candles: quiet, cursor: 0, fan: null, marks: [plan] }, cols, 30)
  const rows = Array.from({ length: 30 }, (_, y) => cells.slice(y * cols, (y + 1) * cols))
  const entry = rows.find(r => r.map(c => String.fromCodePoint(c[0] as number)).join('').includes('Entry'))
  expect(entry).toBeDefined()
  expect(drawnCol).toBeGreaterThan(20)
  expect((entry ?? []).findIndex(c => c[0] === 0x2500)).toBe(drawnCol)
  // On the 4h chart it was drawn on, the same plan starts on that 4h candle, as before.
  const own = deskSvg({ candles: h4, cursor: 0, fan: null, marks: m ? [m] : [] }, '4h', 'BTC', null)
  const ownDot = [...own.matchAll(ENTRY_DOT)][0]
  expect(ownDot ? candleUnder(own, h4, Number(ownDot[1]))?.t : null).toBe((h4.at(-1) as Candle).t)
})

test('a plan that started before the candles held says so and names an interval that reaches it, never a made-up outcome', () => {
  const price = H(0).c
  const plan = (t: number, at?: number): Mark => ({ coin: 'BTC', kind: 'plan', price, stop: price * 0.97, take: price * 1.03, t, ...(at !== undefined ? { at } : {}), label: 'plan' })
  const words = `Plan from ${fmtMark(price)} · started before these candles; see it on 4h`
  // Five hours before the first of 96 1h candles: 96 4h candles reach back to it.
  expect(texts(deskSvg({ candles: h1, cursor: 0, fan: null, marks: [plan(H(0).t - 5 * TF.h1)] }, '1h', 'BTC', null))).toContain(words)
  // Drawn at a moment before them: the same.
  expect(texts(deskSvg({ candles: h1, cursor: 0, fan: null, marks: [plan(H(0).t - 5 * TF.h1, H(0).t - 5 * TF.h1 + 600_000)] }, '1h', 'BTC', null))).toContain(words)
  // On 15m (384 candles) 1h is the first that reaches back.
  expect(texts(deskSvg({ candles: m15, cursor: 0, fan: null, marks: [plan(H(0).t - 5 * TF.h1)] }, '15m', 'BTC', null))).toContain('started before these candles; see it on 1h')
  // Inside the candles held it says how it went, as before.
  const inside = texts(deskSvg({ candles: h1, cursor: 0, fan: null, marks: [plan(H(10).t)] }, '1h', 'BTC', null))
  expect(inside).toContain('Plan, a drawing only · ')
  expect(inside).not.toContain('started before')
  // No interval reaches back that far: the words alone.
  const weeks = [0, 1, 2].map(k => ({ ...H(0), t: H(0).t + k * 7 * TF.d1 }))
  const far = texts(deskSvg({ candles: weeks, cursor: 0, fan: null, marks: [plan(H(0).t - 300 * TF.d1)] }, '1w', 'BTC', null))
  expect(far).toContain(`Plan from ${fmtMark(price)} · started before these candles`)
  expect(far).not.toContain('see it on')
  expect(far).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
})

test('a trend line keeps to its candles across a gap in them', () => {
  // Ten hours missing (a market closed): the candles after the gap sit ten places left of where time alone puts them.
  const gapped = h1.filter((_, i) => i < 50 || i >= 60)
  const a = gapped[70] as Candle
  const b = gapped[80] as Candle
  const trend: Mark = { coin: 'BTC', kind: 'trend', price: a.c, price2: b.c, t: a.t, t2: b.t, label: '' }
  const svg = deskSvg({ candles: gapped, cursor: 0, fan: null, marks: [trend], pitch: 8, width: 1100 }, '1h', 'BTC', null)
  expect(candleXs(svg).length).toBe(gapped.length)
  const points = [...svg.matchAll(/<circle cx="([\d.-]+)" cy="[\d.-]+" r="2\.5" fill="#d1d4dc"\/>/g)].map(m => Number(m[1]))
  expect(points.length).toBe(2)
  expect(points.map(x => candleUnder(svg, gapped, x)?.t)).toEqual([a.t, b.t])
  // Without a gap it is drawn as before: on its candles too.
  const whole = deskSvg({ candles: h1, cursor: 0, fan: null, marks: [{ ...trend, t: H(70).t, t2: H(80).t }], pitch: 8, width: 1100 }, '1h', 'BTC', null)
  const wholePoints = [...whole.matchAll(/<circle cx="([\d.-]+)" cy="[\d.-]+" r="2\.5" fill="#d1d4dc"\/>/g)].map(m => Number(m[1]))
  expect(wholePoints.map(x => candleUnder(whole, h1, x)?.t)).toEqual([H(70).t, H(80).t])
})
