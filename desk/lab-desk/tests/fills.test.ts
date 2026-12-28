// Your trades on the chart: Hyperliquid fills into round trips, pins, and habits next to the alerts. Pure.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { alertHabits, clampDays, daysOf, habitsText, keepFills, moveAfter, parseFills, roundTrips, shortWallet, tripList, tripPins, tripsIn, tripsText, walletOf, windowText } from '../hooks/fills'
import type { Fill, Trip } from '../hooks/fills'
import type { TvAlert } from '../hooks/live'

const H = 3_600_000
const T0 = Date.UTC(2026, 9, 1)
const W = '0x' + 'ab'.repeat(20)
const banned = /\b(buy|buying|sell|selling|signals?|targets?|edge|expected move)\b/i

/** One fill as Hyperliquid sends it (strings for numbers). */
function raw(coin: string, side: 'B' | 'A', sz: number, px: number, at: number, start: number, closedPnl = 0, fee = 0.1): Record<string, unknown> {
  return { coin, px: String(px), sz: String(sz), side, time: at, startPosition: String(start), dir: 'x', closedPnl: String(closedPnl), fee: String(fee), hash: '0x', oid: 1, tid: 1, crossed: true, feeToken: 'USDC' }
}

test('a wallet address is read from text; anything else is not one', () => {
  expect(walletOf(`mine: ${W.toUpperCase().replace('0X', '0x')}`)).toBe(W)
  expect(walletOf('0x1234')).toBeNull()
  expect(shortWallet(W)).toBe('0xabab…abab')
})

test('perp fills only; spot and junk are left out; oldest first', () => {
  const fills = parseFills([raw('BTC', 'B', 1, 100, 3, 0), raw('@107', 'B', 1, 1, 1, 0), raw('PURR/USDC', 'B', 1, 1, 1, 0), raw('ETH', 'A', 0, 1, 2, 0), raw('SOL', 'A', 2, 50, 1, 0), { coin: 'BTC' }])
  expect(fills.map(f => f.coin)).toEqual(['SOL', 'BTC'])
  expect(parseFills('nope')).toEqual([])
  expect(keepFills(fills, fills)).toHaveLength(2)
})

test('a trip opens off zero and ends back at zero; adds average the entry; net is closed PnL after fees', () => {
  const fills = parseFills([raw('BTC', 'B', 1, 100, T0, 0), raw('BTC', 'B', 1, 110, T0 + H, 1), raw('BTC', 'A', 2, 120, T0 + 2 * H, 2, 30)])
  const trips = roundTrips(fills)
  expect(trips).toHaveLength(1)
  const t = trips[0] as Trip
  expect(t.side).toBe('long')
  expect(t.size).toBe(2)
  expect(Math.abs((t.entry ?? NaN) - (105)) < 1e-9).toBe(true)
  expect(t.exit).toBe(120)
  expect(Math.abs((t.net ?? NaN) - (30 - 0.3)) < 1e-9).toBe(true)
  expect(t.close).toBe(T0 + 2 * H)
})

test('a fill that flips the position ends one trip and opens the next, its fee split by size', () => {
  const fills = parseFills([raw('BTC', 'B', 1, 100, T0, 0, 0, 0.1), raw('BTC', 'A', 3, 90, T0 + H, 1, -10, 0.3)])
  const trips = roundTrips(fills)
  expect(trips.map(t => t.side)).toEqual(['long', 'short'])
  expect(Math.abs((trips[0]?.net ?? NaN) - (-10 - 0.1 - 0.1)) < 1e-9).toBe(true)
  expect(trips[1]?.size).toBe(2)
  expect(trips[1]?.close).toBeNull()
  expect(Math.abs((trips[1]?.fees ?? NaN) - (0.2)) < 1e-9).toBe(true)
})

test('a position opened before the window read is left out until it is flat again', () => {
  const fills = parseFills([raw('ETH', 'A', 2, 50, T0, 2), raw('ETH', 'A', 1, 50, T0 + H, 0), raw('ETH', 'B', 1, 45, T0 + 2 * H, -1, 5)])
  const trips = roundTrips(fills)
  expect(trips).toHaveLength(1)
  expect(trips[0]?.side).toBe('short')
  expect(Math.abs((trips[0]?.net ?? NaN) - (5 - 0.2)) < 1e-9).toBe(true)
})

function trips(n: number, coin = 'BTC'): Fill[] {
  const out: Record<string, unknown>[] = []
  for (let i = 0; i < n; i++) {
    out.push(raw(coin, 'B', 1, 100, T0 + i * 10 * H, 0))
    out.push(raw(coin, 'A', 1, i % 3 ? 105 : 95, T0 + i * 10 * H + 2 * H, 1, i % 3 ? 5 : -5))
  }
  return parseFills(out)
}

test('the trips in words: no numbers under 10; from 10 on, net, the share that made money and how long', () => {
  const few = tripsText(roundTrips(trips(9)), W, 90)
  expect(few).toMatch(/9 finished round trips/)
  expect(few).toMatch(/Under 10 finished trips: no numbers yet\./)
  const many = tripsText(roundTrips(trips(12)), W, 90)
  expect(many).toMatch(/Made money 67% of the time \[\d+%–\d+%\]/)
  expect(many).toMatch(/Median time in a trade 2\.0 hours/)
  expect(many).toMatch(/- BTC: 12 trips, net \+\$\d+, made money 67%/)
  expect(many).not.toMatch(banned)
  expect(tripList(roundTrips(trips(3)))).toMatch(/BTC long 1\.00 at 100\.00 → /)
})

test('pins: an opening up or down, a close as a dot at its price', () => {
  const pins = tripPins(roundTrips(trips(2)), 'BTC')
  expect(pins.map(p => p.dir)).toEqual(['up', 'dot', 'up', 'dot'])
  expect(pins[1]?.price).toBe(95)
  expect(pins[1]?.label).toBe('-$5')
  expect(tripPins(roundTrips(trips(2)), 'ETH')).toEqual([])
})

test('alerts taken or skipped: a trip its way within 3 of its candles', () => {
  const t = roundTrips(trips(3))
  const a = (i: number, side: 'long' | 'short', dt: number): TvAlert => ({ id: String(i), at: T0 + i * 10 * H - dt, coin: 'BTC', interval: '1h', side, name: 'x' })
  const h = alertHabits([a(0, 'long', 30 * 60_000), a(1, 'long', 5 * H), a(2, 'short', 0), { id: '9', at: T0, coin: 'SOL', side: 'long' }], t, x => x.coin ?? null)
  expect(h.map(x => !!x.trip)).toEqual([true, false, false])
  expect(h[0]?.lagMs).toBe(30 * 60_000)
  const text = habitsText(h, () => 0.01)
  expect(text).toMatch(/^Of 3 long or short alerts on coins you trade, you took 1 and skipped 2/)
  expect(text).toMatch(/1 taken and 2 skipped graded so far; each side needs 10, so no numbers yet\./)
  expect(habitsText([], () => null)).toMatch(/^No long or short/)
})

test('the move after an alert, in its direction', () => {
  const c: Candle[] = Array.from({ length: 30 }, (_, i) => ({ t: T0 + i * H, o: 100 + i, h: 101 + i, l: 99 + i, c: 101 + i, v: 1 }))
  // Two minutes into a candle: from the next one. In a candle's first minute with the price of the close just before, it was sent at that close: from that candle.
  const a: TvAlert = { id: '1', at: T0 + 120_000, side: 'short' }
  expect(Math.abs((moveAfter(a, c, 5) ?? NaN) - (-(106 / 101 - 1))) < 1e-9).toBe(true)
  // Candle 5 opens at 105; the one before closed at 105. From candle 5: 105 -> 110; from candle 6: 106 -> 111.
  const from5 = -(110 / 105 - 1), from6 = -(111 / 106 - 1)
  const move = (late: number, price?: number) => moveAfter({ ...a, at: T0 + 5 * H + late, ...(price === undefined ? {} : { price }) }, c, 5) ?? NaN
  for (const late of [0, 1, 2_000, 60_000]) expect(Math.abs(move(late, 105) - from5) < 1e-9).toBe(true)
  expect(Math.abs(move(2_000, 105.1) - from5) < 1e-9).toBe(true)
  for (const [late, price] of [[60_001, 105], [2_000, 105.2], [2_000, 104], [2_000, undefined]] as const) expect(Math.abs(move(late, price) - from6) < 1e-9).toBe(true)
  expect(moveAfter({ ...a, at: T0 + 28 * H }, c, 5)).toBeNull()
})

test('the exit is the size-weighted price of the closing fills, like the entry; a flip closes at its share', () => {
  // Close 1 at 120, then 1 at 130: the exit is 125, not the last fill's 130.
  const two = roundTrips(parseFills([raw('BTC', 'B', 2, 100, T0, 0), raw('BTC', 'A', 1, 120, T0 + H, 2), raw('BTC', 'A', 1, 130, T0 + 2 * H, 1)]))
  expect(two).toHaveLength(1)
  expect(Math.abs((two[0]?.exit ?? NaN) - 125) < 1e-9).toBe(true)
  // A partial close at 120, then a flip at 90 (1 closes, 1 opens short): the long's exit is 105.
  const flip = roundTrips(parseFills([raw('BTC', 'B', 2, 100, T0, 0), raw('BTC', 'A', 1, 120, T0 + H, 2), raw('BTC', 'A', 2, 90, T0 + 2 * H, 1)]))
  expect(flip).toHaveLength(2)
  expect(Math.abs((flip[0]?.exit ?? NaN) - 105) < 1e-9).toBe(true)
  expect(flip[1]?.side).toBe('short')
  expect(flip[1]?.entry).toBe(90)
})

// Your week: the trips closed in a window, by close time. T0 is Thu 1 Oct 2026 00:00 UTC.
const D = 86_400_000
const at = (d: number, h: number) => T0 + d * D + h * H
/** A long (or short) round trip with $1 fees each side: net = closed PnL - 2. */
function trip(coin: string, open: number, close: number, pnl: number, side: 'long' | 'short' = 'long'): Record<string, unknown>[] {
  return side === 'long' ? [raw(coin, 'B', 1, 100, open, 0, 0, 1), raw(coin, 'A', 1, 101, close, 1, pnl, 1)] : [raw(coin, 'A', 1, 100, open, 0, 0, 1), raw(coin, 'B', 1, 99, close, -1, pnl, 1)]
}
/** Up to Thu 8 Oct 12:00: 6 trips closed in the 7 days (one opened before them), one older, one after the end, ETH still open. */
const WEEK_END = at(7, 12)
const week = roundTrips(
  parseFills([
    ...trip('BTC', at(-6, 0), at(-5, 0), 502),
    ...trip('HYPE', at(-2, 10), at(1, 10), -28),
    ...trip('BTC', at(2, 8), at(2, 10), 9),
    ...trip('SOL', at(4, 8), at(4, 10), -18),
    ...trip('SOL', at(5, 8), at(5, 10), 97),
    ...trip('SOL', at(6, 8), at(6, 10), -12, 'short'),
    ...trip('HYPE', at(7, 2), at(7, 8), -178, 'short'),
    ...trip('BTC', at(7, 13), at(7, 14), 1000),
    raw('ETH', 'B', 1, 3000, at(1, 9), 0, 0, 1),
  ]),
)

test('the trips in a window are picked by close time; open ones are left out', () => {
  const inWeek = tripsIn(week, WEEK_END - 7 * D, WEEK_END)
  expect(inWeek.map(t => t.coin)).toEqual(['HYPE', 'BTC', 'SOL', 'SOL', 'SOL', 'HYPE'])
  expect(inWeek.some(t => t.close === null)).toBe(false)
})

test('your week: 6 trips give the sums, best and worst, per coin, no share, and what is still open', () => {
  const text = windowText(week, W, 7, WEEK_END)
  expect(text).toBe(
    [
      'Trades of 0xabab…abab closed in the last 7 days: 6 round trips, net -$142 after fees (fees -$12); funding not counted.',
      'Best: SOL long +$95 (Tue). Worst: HYPE short -$180 (Thu).',
      'By coin: SOL 3 trips +$61 · HYPE 2 trips -$210 · BTC 1 trip +$7.',
      'Under 10 trips in this window, so no made-money share yet.',
      'Still open: long ETH since Fri 09:00 UTC.',
    ].join('\n'),
  )
  expect(text).not.toMatch(banned)
  // Older than the 7 calendar days up to the end, a weekday alone would be unclear: the date instead.
  const month = windowText(week, W, 30, WEEK_END)
  expect(month).toMatch(/^Trades of 0xabab…abab closed in the last 30 days: 7 round trips, net \+\$358 after fees \(fees -\$14\);/)
  expect(month).toMatch(/^Best: BTC long \+\$500 \(2026-09-26\)\. Worst: HYPE short -\$180 \(Thu\)\.$/m)
  expect(month).toMatch(/^By coin: SOL 3 trips \+\$61 · BTC 2 trips \+\$507 · HYPE 2 trips -\$210\.$/m)
  // A read that does not reach back to the window's start says from when.
  expect(windowText(week, W, 30, WEEK_END, '2026-09-28')).toMatch(/^Trades of 0xabab…abab closed since 2026-09-28: /)
})

test('your week: from 10 trips the made-money share; one trip; none at all', () => {
  const many = windowText(roundTrips(trips(12)), W, 7, T0 + 5 * D)
  expect(many).toMatch(/^Trades of 0xabab…abab closed in the last 7 days: 12 round trips, net \+\$18 after fees/)
  expect(many).toMatch(/^Made money: 8 of 12 trips \(67%\)\.$/m)
  expect(many).not.toMatch(/Under 10/)
  // One coin: no By coin line.
  expect(many).not.toMatch(/By coin/)
  const one = windowText(week, W, 1, WEEK_END)
  expect(one).toMatch(/^Trades of 0xabab…abab closed in the last day: 1 round trip, net -\$180 after fees \(fees -\$2\); funding not counted\.\nOnly trip: HYPE short -\$180 \(Thu\)\.\n/)
  expect(windowText(roundTrips(trips(3)), W, 7, T0 + 30 * D)).toBe('No trades closed in the last 7 days.')
  expect(windowText(week, W, 1, at(20, 0))).toBe('No trades closed in the last day.\nStill open: long ETH since 2026-10-02 09:00 UTC.')
})

test('your week: past 6 coins the rest are summed, so the nets still add up', () => {
  const fills = parseFills(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'].flatMap((c, i) => trip(c, at(1, i), at(1, i) + H, 3 + i)))
  const text = windowText(roundTrips(fills), W, 7, WEEK_END)
  expect(text).toMatch(/net \+\$36 after fees/)
  expect(text).toMatch(/^By coin: A1 1 trip \+\$1 · A2 1 trip \+\$2 · A3 1 trip \+\$3 · A4 1 trip \+\$4 · A5 1 trip \+\$5 · A6 1 trip \+\$6 · 2 other coins 2 trips \+\$15\.$/m)
})

test('the window typed after /lab-trades, and days kept from 1 to 90', () => {
  expect(['week', 'Month', '3 days', '3d', '1 day', '120 days', '0d'].map(daysOf)).toEqual([7, 30, 3, 3, 1, 90, 1])
  expect(['', 'review', 'off', 'weeks', '3', `0x${'3d'.repeat(20)}`, 'last', 'last review'].map(daysOf)).toEqual([null, null, null, null, null, null, null, null])
  // Plain words for the same windows.
  expect(['last week', 'This week', 'past month', 'the last 3 days', 'today', 'the past day'].map(daysOf)).toEqual([7, 7, 30, 3, 1, 1])
  expect([120, 7.4, 0, -3, '30', 'x', undefined, Number.NaN].map(clampDays)).toEqual([90, 7, 1, 1, 30, null, null, null])
})
