// How a plan went, said once and never made up: a plan older than the candles held says so in the same words
// everywhere, the candle that reached the entry counts when the order inside it is certain, and "not known" when not.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, Mark } from '../types'
import { deskCells } from '../hooks/cells'
import { markFrom, markText, planOutcome, planOutcomeText, planSide, planWords } from '../hooks/marks'
import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { deskSvg } from '../hooks/svg'
import { NOW, candlesFixture, engine, typed } from './fixtures'

const HOUR = 3_600_000
const T0 = Date.UTC(2026, 9, 1)
const BANNED = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i
type Row = [number, number, number, number]
/** Candles from T0, one a `step`: [o, h, l, c] each. */
const series = (rows: Row[], step = HOUR, from = T0): Candle[] => rows.map(([o, h, l, c], i) => ({ t: from + i * step, o, h, l, c, v: 1 }))
/** A plan drawn at the moment T0 (the first candle and all after it count). */
const drawn = (price: number, stop: number, take: number): Mark => ({ coin: 'BTC', kind: 'plan', price, stop, take, t: T0, at: T0, label: 'plan' })
/** A plan given a time: from the candle that holds it. */
const timed = (price: number, stop: number, take: number, t = T0): Mark => ({ coin: 'BTC', kind: 'plan', price, stop, take, t, label: 'plan' })
const said = (m: Mark, c: readonly Candle[]) => planOutcomeText(planOutcome(m, c), c)
/** The words of the picture, a wrapped legend row joined again. */
const words = (m: Mark, c: readonly Candle[]) => [...deskSvg({ candles: c, cursor: 0, fan: null, marks: [m] }, '1h', 'BTC', null).matchAll(/>([^<]+)</g)].map(x => x[1]).join(' ')

/** 500 hours: 100, down through 97 in the first day, flat at 98, then up through 104 near the end. */
const long500 = series(
  Array.from({ length: 500 }, (_, i): Row => {
    const at = (k: number) => (k < 5 ? 100 : k < 20 ? 95 : k < 400 ? 98 : 100 + (k - 400) * 0.1)
    const [o, c] = [at(i), at(i + 1)]
    return [o, Math.max(o, c) + 0.3, Math.min(o, c) - 0.3, c]
  }),
)

test('a plan older than the candles held is not judged again from the first one left: the words of the chart\'s legend, in the list too', () => {
  for (const m of [timed(100, 97, 104), drawn(100, 97, 104)]) {
    // All candles held: it was stopped on the first day.
    expect(said(m, long500)).toBe('Price reached the stop first (1 Oct 04:00)')
    // The same plan once only the later candles are held.
    const held = long500.slice(300)
    expect(planOutcome(m, held)).toEqual({ kind: 'old', see: '4h' })
    expect(said(m, held)).toBe('started before these candles; see it on 4h')
    expect(markText(m, undefined, held)).toBe('plan (a drawing only) long from 100, stop 97, take profit 104, from 2026-10-01 00:00: started before these candles; see it on 4h')
    expect(words(m, held)).toContain(`Plan from 100 · ${said(m, held)}`)
    // Time passing never turns a stop into "Entry not reached yet".
    expect(said(m, long500.slice(30, 330))).toBe('started before these candles; see it on 4h')
  }
  // The same moment on two intervals: never two different winners.
  const m5 = series(Array.from({ length: 300 }, (): Row => [98, 98.2, 97.8, 98]), 300_000, T0 + 475 * HOUR)
  expect(said(drawn(100, 97, 104), m5)).toMatch(/^started before these candles; see it on \w+$/)
  // No longer interval reaches back: the words alone.
  const weeks = series([[98, 99, 97, 98], [98, 99, 97, 98]], 7 * 86_400_000, T0)
  expect(said(timed(100, 97, 104, T0 - 900 * 86_400_000), weeks)).toBe('started before these candles')
})

test('an old plan draws no made-up end, on the desktop and in a terminal', () => {
  const m = timed(100, 97, 104)
  const held = long500.slice(300)
  // Its two zones run from the left edge to the newest candle: not cut at a candle it did not end on.
  const wide = [...deskSvg({ candles: held, cursor: 0, fan: null, marks: [m] }, '1h', 'BTC', null).matchAll(/<rect x="0" y="[\d.]+" width="([\d.]+)" height="[\d.]+" fill="#\w+" fill-opacity="\.16"\/>/g)].map(x => Number(x[1]))
  expect(wide).toHaveLength(2)
  expect(wide.every(w => w > 600)).toBe(true)
  // The same for its lines in a terminal.
  const cols = 100
  const cells = deskCells({ candles: held, cursor: 0, fan: null, marks: [m] }, cols, 24)
  const rows = Array.from({ length: 24 }, (_, y) => cells.slice(y * cols, (y + 1) * cols).map(x => String.fromCodePoint(x[0])).join(''))
  expect(rows.find(r => r.includes('Take profit 104'))).toMatch(/Take profit 104 · \+4\.0% ─{25,}/)
})

test('the candle that reached the entry counts the stop when the order is certain: it opened over the entry and fell through both', () => {
  const m = drawn(100, 97, 104)
  // Over the entry, through the entry and the stop, back up; the take profit only on the next candle.
  const c = series([[103, 103.5, 102, 102.5], [102.5, 102.8, 95, 101], [101, 105, 100.5, 104.8]])
  expect(said(m, c)).toBe('Price reached the stop first (1 Oct 01:00)')
  // The same hour on 15m candles says the same side.
  const q = series([[102.5, 102.8, 100.6, 100.7], [100.7, 100.8, 99.5, 99.6], [99.6, 99.7, 95, 96], [96, 101, 96, 101], [101, 105, 100.5, 104.8]], HOUR / 4)
  expect(said(m, q)).toBe('Price reached the stop first (1 Oct 00:30)')
  // A short, mirrored.
  expect(said(drawn(100, 103, 96), series([[97.5, 98, 97, 97.8], [97.8, 104, 97.5, 99], [99, 99.5, 95, 95.5]]))).toBe('Price reached the stop first (1 Oct 01:00)')
  // The same for the take profit: opened on the stop's side, up through the entry and the take profit.
  expect(said(m, series([[99, 105, 98.5, 103], [103, 103, 96, 96.5]]))).toBe('Price reached the take profit first (1 Oct 00:00)')
  // Opened under the entry, but it closed at the stop after it had touched the entry: the stop came after.
  expect(said(m, series([[98, 100.4, 96, 96.5], [96.5, 105, 96, 104.5]]))).toBe('Price reached the stop first (1 Oct 00:00)')
  // Opened over the entry, touched it, and closed past the take profit: that came after the entry too.
  expect(said(m, series([[100.4, 106, 99.9, 105], [105, 105, 96, 96.5]]))).toBe('Price reached the take profit first (1 Oct 00:00)')
  // Neither inside the entry's candle: read on from the next one, as before.
  expect(said(m, series([[101, 102, 99.5, 101], [101, 104.5, 100, 104]]))).toBe('Price reached the take profit first (1 Oct 01:00)')
  expect(planWords(m, 'BTC', c)).toContain('Price reached the stop first (1 Oct 01:00).')
})

test('when the order inside the entry\'s candle is not certain it says so, and names no winner later', () => {
  const m = drawn(100, 97, 104)
  const later: Row = [101, 105, 100.5, 104.8]
  // Opened under the entry, touched the stop and the entry: the stop may have come before the entry.
  const stop = series([[98.5, 100.6, 96.5, 100.2], later])
  expect(said(m, stop)).toBe('Entry and stop inside one candle (1 Oct 00:00): which came first is not known')
  // Opened over the entry, up through the take profit and down to the entry: which way round is not known.
  const take = series([[100.4, 106, 99.9, 103], [103, 103, 96, 96.5]])
  expect(said(m, take)).toBe('Entry and take profit inside one candle (1 Oct 00:00): which came first is not known')
  // All three.
  const all = series([[100.4, 106, 95, 101], later])
  expect(said(m, all)).toBe('Entry, stop and take profit inside one candle (1 Oct 00:00): which came first is not known')
  for (const c of [stop, take, all]) {
    expect(markText(m, undefined, c)).toContain(`: ${said(m, c)}`)
    expect(words(m, c)).toContain(`Plan, a drawing only · ${said(m, c)}`)
    expect(deskSvg({ candles: c, cursor: 0, fan: null, marks: [m] }, '1h', 'BTC', null)).not.toMatch(/r="2\.6"/)
    expect(said(m, c)).not.toMatch(BANNED)
  }
})

test('a plan given a time counts from that moment: what its candle did before it is not told apart', () => {
  const c = series([[103, 103.2, 96.5, 101], [101, 105, 100.5, 104.8]])
  const at = (time: string) => markFrom('BTC', { kind: 'plan', price: 100, stop: 97, take: 104, time }, c) as Mark
  // From the candle's open: over the entry, through it, through the stop.
  expect(said(at('2026-10-01T00:00'), c)).toBe('Price reached the stop first (1 Oct 00:00)')
  // From 20 minutes in: the stop inside that hour may be from before the plan.
  const mid = at('2026-10-01T00:20')
  expect(mid.t).toBe(T0)
  expect(said(mid, c)).toBe('Entry and stop inside one candle (1 Oct 00:00): which came first is not known')
  expect(markText(mid, undefined, c)).toContain(', from 2026-10-01 00:20: Entry and stop inside one candle')
  // On 5m the fall was over by 00:20, and the candles from then on say how it went.
  const m5 = series([[103, 103.2, 99, 99], [99, 99, 96.5, 97], [97, 100.5, 97, 100.4], [100.4, 100.6, 100.2, 100.3], [100.3, 100.5, 99.8, 100.2], [100.2, 105, 100.1, 104.5]], 300_000)
  expect(said(mid, m5)).toBe('Price reached the take profit first (1 Oct 00:25)')
  // A later candle that reaches the entry is whole.
  expect(said(mid, series([[103, 103.5, 102, 102.5], [102.5, 102.8, 95, 101]]))).toBe('Price reached the stop first (1 Oct 01:00)')
  // Given on 1h at 01:00 and seen on 4h: the 4h candle began before it.
  expect(said(timed(100, 97, 104, T0 + HOUR), series([[103, 103.2, 96.5, 101], [101, 105, 100.5, 104.8]], 4 * HOUR))).toBe('Entry and stop inside one candle (1 Oct 00:00): which came first is not known')
})

test('a plan that starts inside a candle that touched its entry: before the start or after it is not known, unless both ways end the same', () => {
  // Down to 99.9 at 02:05, over the entry from 02:30 on, then up through the take profit. Candles from 00:00.
  const near: Row = [101, 101.2, 100.6, 101]
  const own: Row = [101, 101.6, 99.9, 101.5]
  const up: Row[] = [[101.5, 103, 101.4, 102.9], [102.9, 105, 102.8, 104.8]]
  const h1 = series([near, near, own, ...up])
  const made = markFrom('BTC', { kind: 'plan', price: 100, stop: 97, take: 104, time: '2026-10-01T02:30' }, h1) as Mark
  // Made on 1h, or on a shorter chart whose candle opened at 02:30: the hour cannot tell either way.
  const unsure = "Entry reached in its first candle (1 Oct 02:00): before or after the plan's start is not known"
  for (const m of [made, timed(100, 97, 104, T0 + 2.5 * HOUR)]) {
    for (const c of [h1, h1.slice(0, 3), h1.slice(0, 4)]) expect(said(m, c)).toBe(unsure)
    expect(planOutcome(m, h1)).toEqual({ kind: 'unsure', t: T0 + 2 * HOUR })
    // On 15m, whose candle opened at 02:30, it never came back to the entry.
    const q = series([[101.2, 101.6, 101.1, 101.5], [101.5, 101.6, 101.4, 101.5], [101.5, 105, 101.4, 104.8]], HOUR / 4, T0 + 2.5 * HOUR)
    expect(said(m, [{ ...(q[0] as Candle), t: T0 + 2.25 * HOUR, l: 99.9 }, ...q])).toBe('Entry not reached yet')
  }
  // The same words in the list, the reply and the picture, which draws no end.
  expect(markText(made, undefined, h1)).toContain(`, from 2026-10-01 02:30: ${unsure}`)
  expect(planWords(made, 'BTC', h1)).toContain(` ${unsure}. A drawing only`)
  expect(words(made, h1).replace(/&#39;|&apos;/g, "'")).toContain(`Plan, a drawing only · ${unsure}`)
  expect(deskSvg({ candles: h1, cursor: 0, fan: null, marks: [made] }, '1h', 'BTC', null)).not.toMatch(/r="2\.6"/)
  expect(unsure).not.toMatch(BANNED)
  const then = (...rows: Row[]) => said(made, series([near, near, ...rows]))
  // Back at the entry in a later candle: in by then either way, so what comes after it counts.
  const back: Row = [101.5, 102, 99.5, 100.5]
  expect(then(own, back)).toBe('Neither reached yet')
  expect(then(own, back, [100.5, 101, 96, 96.5])).toBe('Price reached the stop first (1 Oct 04:00)')
  // A stop inside that later candle, opened over the entry: after the entry either way.
  expect(then(own, [101.5, 102, 96, 98])).toBe('Price reached the stop first (1 Oct 03:00)')
  // Through the entry in the gap to the next candle, or closed right on it: in either way.
  expect(then(own, [99, 99.5, 98, 99], [99, 99, 96, 96.5])).toBe('Price reached the stop first (1 Oct 04:00)')
  expect(then([101, 101.6, 99.9, 100], ...up)).toBe('Price reached the take profit first (1 Oct 04:00)')
  // The take profit both ways, but on two different candles: no candle is named.
  expect(then(own, ...up, [103.9, 103.9, 99.8, 100.2], [100.2, 105, 100.1, 104.5])).toBe(unsure)
  // A short, mirrored.
  const short = { ...made, stop: 103, take: 96 }
  expect(said(short, series([near, near, [99, 100.1, 98.4, 98.5], [98.5, 98.6, 95, 95.2]]))).toBe(unsure)
  // A candle that did not touch the entry says nothing about it: read on as before.
  expect(then([101, 101.6, 100.4, 101.5], ...up)).toBe('Entry not reached yet')
})

test('a time after the last candle has ended: the plan sits on the last candle and counts from the next one, never from a candle that was over', () => {
  // The last candle fell through the entry and the stop, and ended at 03:00.
  const c = series([[103, 103.5, 102, 102.5], [102.5, 103, 102, 102.5], [102.5, 102.8, 95, 101]])
  const END = T0 + 3 * HOUR
  const at = (time: number, now?: number) => markFrom('BTC', { kind: 'plan', price: 100, stop: 97, take: 104, time }, c, now) as Mark
  const terminal = (m: Mark, k: readonly Candle[]) => deskCells({ candles: k, cursor: 0, fan: null, marks: [m] }, 100, 24).map(x => String.fromCodePoint(x[0])).join('')
  for (const time of [END, END + 600_000, END + 5 * HOUR, END + 7 * 24 * HOUR]) {
    for (const now of [undefined, END + 60_000]) {
      const m = at(time, now)
      expect(m.t).toBe(T0 + 2 * HOUR)
      expect(m.given).toBeUndefined()
      expect(words(m, c)).toMatch(/Entry 100/)
      expect(terminal(m, c)).toMatch(/Entry 100/)
      expect(said(m, c)).toBe('Counts from the next candle')
    }
  }
  // Never later than now (in bar replay: the point shown), so the candles that come next count.
  const next = [...c, ...series([[101, 101.5, 99.5, 101], [101, 104.5, 100.5, 104.2]], HOUR, END)]
  expect(at(END + 5 * HOUR, END).at).toBe(END)
  expect(said(at(END + 5 * HOUR, END), next)).toBe('Price reached the take profit first (1 Oct 04:00)')
  expect(at(END + 600_000, END + 1_200_000).at).toBe(END + 600_000)
  // The same for a time still to come inside the last candle: what that candle did so far was before the plan.
  expect(at(END - 60_000, END - HOUR / 2)).toMatchObject({ t: T0 + 2 * HOUR, at: END - HOUR / 2 })
  expect(said(at(END - 60_000, END - HOUR / 2), c)).toBe('Counts from the next candle')
  // Inside the last candle and already past it keeps its own moment; in a hole between two candles too, and the next one counts.
  expect(at(END - 1)).toMatchObject({ t: T0 + 2 * HOUR, given: END - 1 })
  expect(at(END - HOUR / 2, END - 60_000)).toMatchObject({ t: T0 + 2 * HOUR, given: END - HOUR / 2 })
  const hole = [...c.slice(0, 2), { ...(c[1] as Candle), t: T0 + 10 * HOUR, l: 99 }]
  const inHole = markFrom('BTC', { kind: 'plan', price: 100, stop: 97, take: 104, time: T0 + 5 * HOUR }, hole) as Mark
  expect(inHole).toMatchObject({ t: T0 + HOUR, given: T0 + 5 * HOUR })
  expect(said(inHole, hole)).toBe('Neither reached yet')
})

test('a plan given a time is drawn from that time too, on every interval: drawn and counted from the same candle', () => {
  const m5 = series([[103, 103.2, 99, 99], [99, 99, 96.5, 97], [97, 100.5, 97, 100.4], [100.4, 100.6, 100.2, 100.3], ...Array.from({ length: 40 }, (): Row => [100.3, 100.5, 99.8, 100.2])], 300_000)
  const mid = markFrom('BTC', { kind: 'plan', price: 100, stop: 97, take: 104, time: '2026-10-01T00:20' }, series([[103, 103.2, 96.5, 101], [101, 105, 100.5, 104.8]])) as Mark
  const own = timed(100, 97, 104, T0 + 20 * 60_000)
  const svg = (m: Mark, c: readonly Candle[]) => deskSvg({ candles: c, cursor: 0, fan: null, marks: [m] }, '5m', 'BTC', null)
  const cells = (m: Mark, c: readonly Candle[]) => deskCells({ candles: c, cursor: 0, fan: null, marks: [m] }, 100, 24)
  expect(svg(mid, m5)).toBe(svg(own, m5))
  expect(cells(mid, m5)).toEqual(cells(own, m5))
  // On the chart it was given on, from the candle that holds it, as before.
  const h1 = series(Array.from({ length: 44 }, (): Row => [101, 102, 100.5, 101]))
  expect(svg(mid, h1)).toBe(svg(timed(100, 97, 104), h1))
  expect(cells(mid, h1)).toEqual(cells(timed(100, 97, 104), h1))
})

test('prices that meet: the entry at the open, a low or a close exactly on the stop, a stop on the entry', () => {
  const m = drawn(100, 97, 104)
  // Opened on the entry: in from the open, so its stop counts whatever the close.
  expect(said(m, series([[100, 101, 96, 100.5]]))).toBe('Price reached the stop first (1 Oct 00:00)')
  // A low exactly on the stop reaches it; a hair above does not.
  expect(said(m, series([[101, 102, 97, 101]]))).toBe('Price reached the stop first (1 Oct 00:00)')
  expect(said(m, series([[101, 102, 97.01, 101]]))).toBe('Neither reached yet')
  // Opened under the entry and closed exactly on the stop: the stop came after the entry.
  expect(said(m, series([[98, 100, 97, 97]]))).toBe('Price reached the stop first (1 Oct 00:00)')
  // The side is where the stop sits, and no plan is made with the stop or the take profit on the entry, or both on one side.
  const c = series([[100, 101, 99, 100]])
  const made = (stop: number, take: number) => markFrom('BTC', { kind: 'plan', price: 100, stop, take }, c)
  expect([planSide(made(97, 104) as Mark), planSide(made(103, 96) as Mark)]).toEqual(['long', 'short'])
  expect([made(100, 104), made(97, 100), made(97, 98), made(103, 104)]).toEqual([null, null, null, null])
})

test('a gap through the entry: that candle counts from its open', () => {
  const m = drawn(100, 97, 104)
  // Closed at 101, opened at 95: through the entry and the stop at once.
  expect(said(m, series([[102, 102, 101, 101], [95, 96, 94, 95.5], [96, 105, 96, 104.5]]))).toBe('Price reached the stop first (1 Oct 01:00)')
  // Opened between the entry and the stop, then the stop.
  expect(said(m, series([[102, 102, 101, 101], [99, 99.5, 96, 98], [98, 105, 98, 104.5]]))).toBe('Price reached the stop first (1 Oct 01:00)')
  // Opened between, then both: the test's own rule for one candle, said as that.
  expect(said(m, series([[102, 102, 101, 101], [99, 105, 96, 98]]))).toBe("Both inside one candle (1 Oct 01:00): counted as the stop, the side nearer that candle's open")
})

test('a candle that opened through one side reached that side first: never "both inside one candle"', () => {
  const m = drawn(100, 97, 104)
  const wait: Row = [100, 101, 99.5, 100.5]
  expect(planOutcome(m, series([wait, [96, 105, 95, 104.5]]))).toEqual({ kind: 'stop', t: T0 + HOUR })
  expect(said(m, series([wait, [105, 106, 96, 97]]))).toBe('Price reached the take profit first (1 Oct 01:00)')
  // Inside the two at the open: both, as before.
  expect(said(m, series([wait, [100, 105, 95, 99]]))).toMatch(/^Both inside one candle/)
})

test('a plan that starts after the candles shown (bar replay before it) has not reached its entry', () => {
  const c = series([[101, 102, 99.5, 101], [101, 102, 99.5, 101], [101, 102, 99.5, 101]])
  expect(said(timed(100, 97, 104, T0 + 30 * HOUR), c)).toBe('Entry not reached yet')
  // On the last candle itself it is.
  expect(said(timed(100, 97, 104, T0 + 2 * HOUR), c)).toBe('Neither reached yet')
  // A missing candle: from the next one there is, not from the one before.
  const gap = [c[0], { ...(c[2] as Candle), t: T0 + 5 * HOUR, l: 100.6 }, { ...(c[2] as Candle), t: T0 + 6 * HOUR, l: 100.6 }] as Candle[]
  expect(said(timed(100, 97, 104, T0 + 3 * HOUR), gap)).toBe('Entry not reached yet')
})

test('an hourly candle is said with its hour, also when a day is missing after the first one', () => {
  const [a, b] = series([[100.5, 101, 99.5, 100.5], [100.5, 101, 100, 100.5]]) as [Candle, Candle]
  const c = [a, { ...b, t: T0 + 30 * HOUR }, { ...b, t: T0 + 31 * HOUR, l: 96 }]
  expect(said(drawn(100, 97, 104), c)).toBe('Price reached the stop first (2 Oct 07:00)')
  // On daily candles the day alone, as before.
  expect(said(drawn(100, 97, 104), c.map((x, i) => ({ ...x, t: T0 + i * 24 * HOUR })))).toBe('Price reached the stop first (3 Oct)')
})

test('against the price path inside the candles, no side is ever named wrongly', () => {
  let seed = 11
  const rnd = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647
  const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd())
  const count: Record<string, number> = {}
  for (let r = 0; r < 600; r++) {
    // Long or short, price on either side of the entry, a stop about one candle's move away, now and then a gap.
    const s = r % 2 ? 1 : -1
    const m = drawn(100, 100 - s, 100 + 2 * s)
    let x = 100 + (rnd() - 0.5) * 3
    let isIn = false
    let truth: string | null = null
    const rows: Row[] = []
    const seen = (was: number) => {
      if (!isIn && (was - 100) * (x - 100) <= 0) isIn = true
      if (isIn && truth === null) truth = s * (x - (100 - s)) <= 0 ? 'stop' : s * (x - (100 + 2 * s)) >= 0 ? 'take' : null
    }
    for (let i = 0; i < 40; i++) {
      if (i > 0 && rnd() < 0.1) {
        const was = x
        x *= 1 + 0.008 * gauss()
        seen(was)
      }
      const o = x
      let [h, l] = [x, x]
      for (let k = 0; k < 40; k++) {
        const was = x
        x *= 1 + (0.01 / Math.sqrt(40)) * gauss()
        h = Math.max(h, x)
        l = Math.min(l, x)
        seen(was)
      }
      rows.push([o, h, l, x])
    }
    const out = planOutcome(m, series(rows))
    const key = out.isBoth ? 'both' : out.kind
    count[key] = (count[key] ?? 0) + 1
    if (key === 'both' || key === 'unsure') continue
    expect(`${r} ${key}`).toBe(`${r} ${!isIn ? 'wait' : (truth ?? 'open')}`)
  }
  // It still names a side most of the time.
  expect((count.stop ?? 0) + (count.take ?? 0)).toBeGreaterThan(400)
  expect(count.unsure ?? 0).toBeLessThan(120)
})

test('against the price path, a plan that starts inside a candle never names a wrong side, a wrong candle or a wrong state', { timeoutMs: 20000 }, () => {
  let seed = 23
  const rnd = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647
  const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd())
  const count: Record<string, number> = {}
  for (let r = 0; r < 1200; r++) {
    // Long or short, a time inside one of the first candles; made on this chart (`given`) or on a shorter one (`t`).
    const s = r % 2 ? 1 : -1
    const own = r % 3
    const begin = 1 + Math.floor(rnd() * 38)
    const time = T0 + own * HOUR + (begin * HOUR) / 40
    const m: Mark = r % 4 < 2 ? { ...timed(100, 100 - s, 100 + 2 * s, T0 + own * HOUR), given: time } : timed(100, 100 - s, 100 + 2 * s, time)
    let x = 100 + (rnd() - 0.5) * 3
    let isIn = false
    let truth: string | null = null
    const rows: Row[] = []
    const seen = (was: number, i: number) => {
      if (!isIn && (was - 100) * (x - 100) <= 0) isIn = true
      if (isIn && truth === null) truth = s * (x - (100 - s)) <= 0 ? `stop ${i}` : s * (x - (100 + 2 * s)) >= 0 ? `take ${i}` : null
    }
    for (let i = 0; i < 40; i++) {
      if (i > 0 && rnd() < 0.1) {
        const was = x
        x *= 1 + 0.008 * gauss()
        if (i > own) seen(was, i)
      }
      const o = x
      let [h, l] = [x, x]
      for (let k = 0; k < 40; k++) {
        const was = x
        x *= 1 + (0.01 / Math.sqrt(40)) * gauss()
        h = Math.max(h, x)
        l = Math.min(l, x)
        if (i > own || (i === own && k >= begin)) seen(was, i)
      }
      rows.push([o, h, l, x])
    }
    const out = planOutcome(m, series(rows))
    const key = out.isBoth ? 'both' : out.kind
    count[key] = (count[key] ?? 0) + 1
    if (key === 'both' || key === 'unsure') continue
    expect(`${r} ${key}${out.t === undefined ? '' : ` ${(out.t - T0) / HOUR}`}`).toBe(`${r} ${!isIn ? 'wait' : (truth ?? 'open')}`)
  }
  // It still names a side most of the time.
  expect((count.stop ?? 0) + (count.take ?? 0)).toBeGreaterThan(550)
  expect(count.unsure ?? 0).toBeLessThan(480)
})

/** 60 closed 1h candles at 98 before NOW, all after a plan stopped three days ago. */
const flat = () =>
  Array.from({ length: 60 }, (_, k) => {
    const t = NOW - (60 - k) * HOUR
    return { t, T: t + HOUR - 1, s: 'BTC', i: '1h', o: '98.0', c: '98.0', h: '98.5', l: '97.5', v: '1.0', n: 10 }
  })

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

test('one old plan, one set of words: /lab-mark, the chart tool, chart_read and the saved picture', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: flat })
  mock.clock(on, { now: NOW })
  const files: string[] = []
  on('fs.write', (_, e) => {
    files.push(e.text)
    return { value: undefined }
  })
  const store = memStore(on)
  store.set('marks', [{ coin: 'BTC', kind: 'plan', price: 100, stop: 97, take: 104, t: NOW - 72 * HOUR, at: NOW - 71.5 * HOUR, label: 'plan' }])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const how = 'started before these candles; see it on 4h'
  const list = (await $.command.run(typed('lab-mark', ''))).text ?? ''
  const chart = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', add: ['ema 20'] })).result ?? '')
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })).result ?? '')
  for (const t of [list, chart, read]) {
    expect(t).toContain(`plan (a drawing only) long from 100, stop 97, take profit 104, from 2026-11-13 12:30: ${how}.`)
    expect(t).not.toMatch(/Entry not reached yet|Neither reached yet|Price reached/)
  }
  await $.command.run(typed('lab-chart', 'save'))
  const pictures = files.filter(f => f.startsWith('<svg'))
  expect(pictures).toHaveLength(2)
  for (const p of pictures) expect(p).toContain(`Plan from 100 · ${how}`)
})

test('the chart tool with a time after the last candle, live and in bar replay: the pictures show the plan, and it counts on from there', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const files: string[] = []
  on('fs.write', (_, e) => {
    files.push(e.text)
    return { value: undefined }
  })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const rows = candlesFixture(400).map(k => Number(k.c))
  const draw = async (time: number, price: number, more: Record<string, unknown> = {}) => {
    files.length = 0
    await $.tool.call({ tool: CHART_TOOL_NAME, clear_marks: true, ...more } as never)
    const text = String((await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ kind: 'plan', price, stop: price * 0.999, take: price * 1.04, time: new Date(time).toISOString() }], save: true } as never)).result ?? '')
    const pictures = files.filter(f => f.startsWith('<svg'))
    expect(pictures).toHaveLength(2)
    for (const p of pictures) expect(p).toMatch(/>Entry /)
    return text
  }
  const live = Math.round(rows.at(-1) as number)
  for (const time of [NOW, NOW + 2 * HOUR]) expect(await draw(time, live)).toContain(', from 2026-11-16 12:00: Counts from the next candle.')
  // 100 candles back, asked for "now": from the point shown, and the candles walked on to count.
  const then = await draw(NOW, Math.round(rows[299] as number), { replay: '100' })
  expect(then).toMatch(/, from 2026-11-12 08:00: Counts from the next candle\./)
  await $.tool.call({ tool: CHART_TOOL_NAME, replay: 'next 5' } as never)
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
  expect(read).toMatch(/, from 2026-11-12 08:00: Price reached the stop first \(12 Nov \d\d:00\)\./)
})
