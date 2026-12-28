// Notes on every timeframe (1.5.4): a note keeps the candle it was put on (`t`) and, from Claude's chart tool, that
// chart's candle length (`step`). On a shorter chart it sits on the candle inside that longer one whose low to high
// holds its price, else on the one with the highest high; on the same or a longer chart, or with no known step, it is
// drawn as 1.5.3 drew it, byte for byte. markFrom's output is unchanged (marks.test.tsx), and only notes are stamped,
// never plans (plan.test.tsx).
//
// The market is the fixtures' one: a 5m price path rolled up to 15m, 1h and 1d. A climbing hour makes its high in its
// last quarter, so a note on it sits at hh:45 on 15m, where 1.5.3 put it at hh:00.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, Mark } from '../types'
import { deskCells } from '../hooks/cells'
import { candleIndexAt } from '../hooks/draw'
import { markFrom, noteAt, parsePlan } from '../hooks/marks'
import { CHART_TOOL_NAME } from '../hooks/register'
import { deskSvg } from '../hooks/svg'
import { NOW, PANE, TF, candlesFixture, engine, rollUp, timeframes, typed, rowsIn } from './fixtures'

const MIN = 60_000
const { m5, m15, h1, h4 } = timeframes(96)
const H = (i: number): Candle => h1[i] as Candle
const at = (cs: readonly Candle[], t: number): Candle => cs[candleIndexAt(cs, t)] as Candle
const isoOf = (t: number) => new Date(t).toISOString()

/** A note as Claude's chart tool puts it on the chart of `cs`, stamped with that chart's candle length. */
function toolNote(raw: Record<string, unknown>, cs: readonly Candle[], step: number): Mark {
  const m = markFrom('BTC', { label: 'here', ...raw }, cs)
  if (!m || m.kind !== 'note') throw new Error('no note')
  return { ...m, step }
}
/** The same note put straight on the candle opening at `t`, as a note with no step is drawn. */
const placed = (m: Mark, t: number): Mark => {
  const { step: _step, ...rest } = m
  return { ...rest, t }
}
const unstamped = (m: Mark): Mark => {
  const { step: _step, ...rest } = m
  return rest
}
const svgOf = (cs: readonly Candle[], marks: readonly Mark[], interval: string, width = 1400) => deskSvg({ candles: cs, cursor: 0, fan: null, marks, width }, interval, 'BTC', null)
const cellsOf = (cs: readonly Candle[], marks: readonly Mark[]) => JSON.stringify(deskCells({ candles: cs, cursor: 0, fan: null, studies: [], marks }, 120, 30))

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

/** The candles' x positions on the chart, left to right (from the two wick paths). */
function candleXs(svg: string): number[] {
  const m = /<path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/><path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/>/i.exec(svg)
  return [...`${m?.[1] ?? ''}${m?.[2] ?? ''}`.matchAll(/M([\d.-]+) [\d.-]+V/g)].map(x => Number(x[1])).sort((a, b) => a - b)
}
/** The candle each note's arrow points at, over or under it. */
function notedCandles(svg: string, candles: readonly Candle[]): (Candle | undefined)[] {
  const xs = candleXs(svg)
  const shown = candles.slice(-xs.length)
  return [...svg.matchAll(/<path d="M([\d.-]+) [\d.-]+h8l-4 -?6Z" fill="#[0-9a-f]{6}"\/>/g)].map(a => {
    const x = Number(a[1]) + 4
    return shown[xs.findIndex(v => Math.abs(v - x) < 0.2)]
  })
}

/** The fixture's market with a spike in the 14:15 quarter of 15 Nov: that day's high is made in its 14:00 hour. */
function spiked(): { c15: Candle[]; c1h: Candle[]; c1d: Candle[]; day: number } {
  const day = Date.UTC(2026, 10, 15)
  const base = timeframes(96).m15
  const top = Math.max(...base.map(k => k.h))
  const c15 = base.map(k => (k.t === day + 14 * 60 * MIN + 15 * MIN ? { ...k, h: top * 1.01 } : { ...k }))
  return { c15, c1h: rollUp(c15, TF.h1), c1d: rollUp(c15, TF.d1), day }
}

test('note on 15m sits on the sub-candle holding its price', () => {
  // A climbing hour: its high is its last quarter's.
  const hour = H(90)
  expect(hour.c > hour.o).toBe(true)
  const note = toolNote({ time: isoOf(hour.t + 20 * MIN) }, h1, TF.h1)
  expect(note.t).toBe(hour.t)
  expect(note.price).toBe(hour.h)
  expect(noteAt(note, m15, TF.m15)).toBe(hour.t + 45 * MIN)
  expect(at(m15, hour.t + 45 * MIN).h).toBe(hour.h)
  expect(noteAt(note, m5, TF.m5)).toBe(hour.t + 55 * MIN)
  // As 1.5.3 put it: the hour's first quarter.
  expect(noteAt(unstamped(note), m15, TF.m15)).toBe(hour.t)
  // A price given: the first quarter whose low to high holds it.
  const q30 = at(m15, hour.t + 30 * MIN)
  const mid = (q30.o + q30.c) / 2
  expect(m15.filter(k => k.t >= hour.t && k.t < q30.t).some(k => k.l <= mid && mid <= k.h)).toBe(false)
  expect(noteAt(toolNote({ time: isoOf(hour.t), price: mid }, h1, TF.h1), m15, TF.m15)).toBe(q30.t)
  // Held by the 15 and the 30 quarter (one's close is the other's open): the first one.
  const q15 = at(m15, hour.t + 15 * MIN)
  expect(q15.l <= q30.o && q30.o <= q15.h && q30.l <= q30.o).toBe(true)
  expect(noteAt(toolNote({ time: isoOf(hour.t), price: q30.o }, h1, TF.h1), m15, TF.m15)).toBe(q15.t)
  // The picture and the terminal chart draw it there: the same as the note put straight on that quarter, and not
  // where its stored time alone would put it.
  const there = placed(note, hour.t + 45 * MIN)
  for (const width of [720, 1400]) {
    expect(svgOf(m15, [note], '15m', width)).toBe(svgOf(m15, [there], '15m', width))
    expect(svgOf(m15, [note], '15m', width)).not.toBe(svgOf(m15, [unstamped(note)], '15m', width))
  }
  expect(notedCandles(svgOf(m15, [note], '15m'), m15).map(k => k?.t)).toEqual([hour.t + 45 * MIN])
  expect(cellsOf(m15, [note])).toBe(cellsOf(m15, [there]))
  expect(cellsOf(m15, [note])).not.toBe(cellsOf(m15, [unstamped(note)]))
})

test('fallback highest high: no candle inside holds the price', () => {
  const hour = H(90)
  const quarters = m15.filter(k => k.t >= hour.t && k.t < hour.t + TF.h1)
  expect(quarters.length).toBe(4)
  const top = quarters.reduce((a, b) => (b.h > a.h ? b : a))
  expect(top.t).toBe(hour.t + 45 * MIN)
  // A price under the hour's low and one over its high: neither is held, so the note goes on the highest quarter.
  for (const price of [hour.l * 0.97, hour.h * 1.03]) {
    const note = toolNote({ time: isoOf(hour.t), price }, h1, TF.h1)
    expect(quarters.some(k => k.l <= price && price <= k.h)).toBe(false)
    expect(noteAt(note, m15, TF.m15)).toBe(top.t)
    expect(svgOf(m15, [note], '15m')).toBe(svgOf(m15, [placed(note, top.t)], '15m'))
    expect(cellsOf(m15, [note])).toBe(cellsOf(m15, [placed(note, top.t)]))
  }
  // A falling hour makes its high first: there it stays on the first quarter.
  const down = H(91)
  expect(down.c < down.o).toBe(true)
  expect(noteAt(toolNote({ time: isoOf(down.t), price: down.l * 0.97 }, h1, TF.h1), m15, TF.m15)).toBe(down.t)
})

test('the same or a longer chart, or no known step: drawn as 1.5.3, byte for byte', () => {
  const note = toolNote({ time: isoOf(H(90).t + 20 * MIN) }, h1, TF.h1)
  const plain = unstamped(note)
  // Its own interval and a longer one.
  for (const [cs, iv, ms] of [[h1, '1h', TF.h1], [h4, '4h', TF.h4], [h1.slice(0, 92), '1h', TF.h1]] as const) {
    expect(noteAt(note, cs, ms)).toBe(note.t)
    for (const width of [720, 1400]) expect(svgOf(cs, [note], iv, width)).toBe(svgOf(cs, [plain], iv, width))
    expect(cellsOf(cs, [note])).toBe(cellsOf(cs, [plain]))
  }
  // A step read back that is not a known candle length (or not a number) is not used.
  for (const step of [12_345, Number.NaN, -TF.h1, Number.POSITIVE_INFINITY, '1h', null]) {
    const odd = { ...plain, step } as unknown as Mark
    expect(noteAt(odd, m15, TF.m15)).toBe(note.t)
    expect(svgOf(m15, [odd], '15m')).toBe(svgOf(m15, [plain], '15m'))
    expect(cellsOf(m15, [odd])).toBe(cellsOf(m15, [plain]))
  }
  // Only a note moves; a note with no time stays without one.
  expect(noteAt({ coin: 'BTC', kind: 'level', price: H(90).h, t: H(90).t, step: TF.h1, label: '' }, m15, TF.m15)).toBe(H(90).t)
  expect(noteAt({ ...note, t: undefined }, m15, TF.m15)).toBeUndefined()
})

test('plans carry no step: the chart tool stamps notes only, with the chart\'s candle length; markFrom is unchanged', { timeoutMs: 20000 }, async ($, on) => {
  // markFrom and the typed plan give what they gave in 1.5.3: no step on any of them.
  const k = H(60)
  const raw = markFrom('BTC', { time: isoOf(k.t + 20 * MIN), label: 'breakout' }, h1)
  expect(raw).toEqual({ coin: 'BTC', kind: 'note', price: k.h, t: k.t, label: 'breakout' })
  expect(Object.keys(raw ?? {})).not.toContain('step')
  const typedPlan = parsePlan('BTC', '47120 stop 45235 take 49005', h1, NOW)
  expect(Object.keys(typedPlan)).not.toContain('step')

  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const when = isoOf(NOW - 5 * TF.h1)
  const r = await $.tool.call({
    tool: CHART_TOOL_NAME,
    marks: [
      { time: when, label: 'news' },
      { kind: 'plan', price: 100, stop: 95, take: 110 },
      { kind: 'plan', price: 100, stop: 95, take: 110, time: when },
      { price: 101, label: 'level' },
      { price: 99, to: 101, label: 'zone' },
      { kind: 'fib', price: 95, to: 105 },
      { kind: 'trend', time: isoOf(NOW - 20 * TF.h1), price: 98, time2: when, to: 102 },
    ],
  })
  expect(String(r.result)).not.toMatch(/skipped/)
  const kept = rowsIn<Mark>(store.get('marks'))
  expect(kept.map(m => m.kind)).toEqual(['note', 'plan', 'plan', 'level', 'zone', 'fib', 'trend'])
  expect(kept.filter(m => 'step' in m).map(m => [m.kind, m.step])).toEqual([['note', TF.h1]])
  // On 15m the note is stamped with 15m.
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ time: isoOf(NOW - 2 * TF.h1), label: 'later' }] })
  expect((store.get('marks') as Mark[]).filter(m => m.kind === 'note').map(m => [m.label, m.step])).toEqual([['news', TF.h1], ['later', TF.m15]])
})

test('BUG 7: a note put on the 1d chart sits, on 1h, on the hour that holds its price, not the day\'s first hour', () => {
  // A day that made its high at 14:15; the note is given 14:00 on the day chart, with no price: the day's high.
  const { c15, c1h, c1d, day } = spiked()
  const note = toolNote({ time: isoOf(day + 14 * 60 * MIN), label: 'news' }, c1d, TF.d1)
  expect(note.t).toBe(day)
  expect(note.price).toBe((c1d[candleIndexAt(c1d, day)] as Candle).h)
  // 1.5.3 drew it over the day's first hour; now over the 14:00 hour, and over the 14:15 quarter on 15m.
  expect(noteAt(unstamped(note), c1h, TF.h1)).toBe(day)
  expect(noteAt(note, c1h, TF.h1)).toBe(day + 14 * 60 * MIN)
  expect(noteAt(note, c15, TF.m15)).toBe(day + 14 * 60 * MIN + 15 * MIN)
  const svg = svgOf(c1h, [note], '1h')
  expect(notedCandles(svg, c1h).map(k => (k ? isoOf(k.t) : null))).toEqual([isoOf(day + 14 * 60 * MIN)])
  expect(cellsOf(c1h, [note])).toBe(cellsOf(c1h, [placed(note, day + 14 * 60 * MIN)]))
  // On the day chart it is where it was.
  expect(svgOf(c1d, [note], '1d')).toBe(svgOf(c1d, [unstamped(note)], '1d'))
})

test('bar replay and held candles: only the candles given are read', () => {
  const { c1h, c1d, day } = spiked()
  const note = toolNote({ time: isoOf(day + 14 * 60 * MIN) }, c1d, TF.d1)
  // Practice cut at 10:00: the 14:00 hour is hidden, so the note sits on the highest hour shown that day.
  const cut = c1h.filter(k => k.t <= day + 10 * 60 * MIN)
  const shown = cut.filter(k => k.t >= day)
  const top = shown.reduce((a, b) => (b.h > a.h ? b : a))
  expect(noteAt(note, cut, TF.h1)).toBe(top.t)
  expect(top.t).toBeLessThan(day + 14 * 60 * MIN)
  // The held candles start inside the day: the hour holding the price is found when it is held ...
  expect(noteAt(note, c1h.filter(k => k.t >= day + 3 * 60 * MIN), TF.h1)).toBe(day + 14 * 60 * MIN)
  // ... and when it is not, the note keeps its 1.5.3 place, before the first candle: not drawn.
  const late = c1h.filter(k => k.t >= day + 15 * 60 * MIN)
  expect(noteAt(note, late, TF.h1)).toBe(day)
  expect(candleIndexAt(late, day)).toBe(-1)
  expect(svgOf(late, [note], '1h')).toBe(svgOf(late, [], '1h'))
})

test('E2E: a note put on 1h, then the Timeframe set to 15m: its arrow is over the quarter that holds its price', { timeoutMs: 20000 }, async ($, on) => {
  const { m15: c15, h1: c1h } = timeframes(600)
  const rowsOf = (cs: readonly Candle[], iv: string, ms: number) =>
    cs.map(c => ({ t: c.t, T: c.t + ms - 1, s: 'BTC', i: iv, o: c.o.toFixed(2), c: c.c.toFixed(2), h: c.h.toFixed(2), l: c.l.toFixed(2), v: c.v.toFixed(5), n: 100 }))
  const parsed = (rows: Record<string, unknown>[]): Candle[] => rows.map(r => ({ t: r.t as number, o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: Number(r.v) }))
  const rows: Record<string, Record<string, unknown>[]> = { '15m': rowsOf(c15, '15m', TF.m15), '1h': rowsOf(c1h, '1h', TF.h1) }
  let asked = '1h'
  engine(on, { candleStatus: (_coin, iv) => void (asked = iv), candles: () => rows[asked] ?? rows['1h'] ?? [] })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  // A climbing hour six hours back; the note is given 20 minutes into it, with no price: the hour's high.
  const hour = c1h[c1h.length - 6] as Candle
  expect(hour.c > hour.o).toBe(true)
  const r = await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ time: isoOf(hour.t + 20 * MIN), label: 'news' }] })
  expect(String(r.result)).not.toMatch(/skipped/)
  expect(rowsIn<Mark>(store.get('marks')).map(m => [m.kind, m.t, m.step])).toEqual([['note', hour.t, TF.h1]])

  // Control: on 1h the arrow is over that hour.
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg1h = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  expect(notedCandles(svg1h, parsed(rows['1h'] ?? [])).map(k => k?.t)).toEqual([hour.t])
  await pane.unmount()

  // The member picks 15m: the arrow is over the hh:45 quarter, the one that made the hour's high.
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const pane15 = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg15 = String((await pane15.find({ type: 'Svg' }))?.props?.source ?? '')
  await pane15.unmount()
  expect(notedCandles(svg15, parsed(rows['15m'] ?? [])).map(k => (k ? isoOf(k.t) : null))).toEqual([isoOf(hour.t + 45 * MIN)])
  // The stored note is the one put on 1h.
  expect(rowsIn<Mark>(store.get('marks')).map(m => [m.t, m.step])).toEqual([[hour.t, TF.h1]])
})
