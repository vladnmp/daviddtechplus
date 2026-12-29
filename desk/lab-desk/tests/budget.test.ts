// 1.5.6 B8: the request meter, pure. The weight table is written out here from the study (Hyperliquid's info weights as
// recorded in ws156), not imported, so the meter's count is checked against an outside table and not only against itself.

import { expect, test } from 'claude-code/testing'

import { HeldBack, IP_LIMIT, Meter, PEAK_MS, SET_CAP, SOFT_CAP, WINDOW_MS, backoffTicks, baseWeight, capOf, isBeatStale, isTooMany, itemWeight, itemsOf, loadLine, typeOf, weightOf } from '../hooks/budget'

/** Request type -> [weight with an empty answer, rows in an answer, weight with that answer]. */
const TABLE: Record<string, [number, number, number]> = {
  clearinghouseState: [2, 0, 2],
  orderStatus: [2, 0, 2],
  l2Book: [2, 0, 2],
  exchangeStatus: [2, 0, 2],
  allMids: [2, 0, 2],
  metaAndAssetCtxs: [20, 2, 20],
  frontendOpenOrders: [20, 40, 20],
  candleSnapshot: [20, 5000, 20 + 84],
  fundingHistory: [20, 500, 20 + 25],
  userFills: [20, 2000, 20 + 100],
  userFillsByTime: [20, 41, 20 + 3],
  spotMetaAndAssetCtxs: [20, 2, 20],
}

const BANNED = /\b(buy|sell|signals?|targets?|edge)\b|expected move/i

test('the weight of each request type, empty and with rows, as the study lists it', () => {
  for (const [type, [empty, rows, full]] of Object.entries(TABLE)) {
    expect({ type, empty: weightOf(type), full: weightOf(type, rows) }).toEqual({ type, empty, full })
    expect(baseWeight(type) + itemWeight(type, rows)).toBe(full)
  }
  // Candles: 1 for every 60 started; funding and fills 1 for every 20 started.
  expect([itemWeight('candleSnapshot', 1), itemWeight('candleSnapshot', 60), itemWeight('candleSnapshot', 61)]).toEqual([1, 1, 2])
  expect([itemWeight('fundingHistory', 20), itemWeight('fundingHistory', 21), itemWeight('userFills', -3)]).toEqual([1, 2, 0])
  expect(itemWeight('metaAndAssetCtxs', 5000)).toBe(0)
})

test('a body is read for its type and an answer for its rows', () => {
  expect(typeOf(JSON.stringify({ type: 'candleSnapshot', req: { coin: 'BTC' } }))).toBe('candleSnapshot')
  expect([typeOf('not json'), typeOf('null'), typeOf('{"type":5}')]).toEqual(['', '', ''])
  expect([itemsOf([1, 2, 3]), itemsOf({ a: 1 }), itemsOf(null)]).toEqual([3, 0, 0])
})

test('the meter sums the last minute and keeps the busiest minute of the last ten', () => {
  const m = new Meter()
  const t0 = 1_000_000
  m.add(300, t0)
  m.add(350, t0 + 30_000)
  expect(m.used(t0 + 30_000)).toBe(650)
  // The first leaves the window a minute after it was sent.
  expect([m.used(t0 + WINDOW_MS - 1), m.used(t0 + WINDOW_MS)]).toEqual([650, 350])
  expect(m.used(t0 + 30_000 + WINDOW_MS)).toBe(0)
  expect(m.peak(t0 + 5 * 60_000)).toBe(650)
  m.add(10, t0 + 9 * 60_000)
  expect(m.peak(t0 + 9 * 60_000)).toBe(650)
  // Ten minutes after the busiest add, it is forgotten.
  expect(m.peak(t0 + 30_000 + PEAK_MS)).toBe(10)
  m.add(0, t0)
  m.add(-5, t0)
  expect(m.used(t0 + 9 * 60_000)).toBe(10)
})

test('who waits where: background reads at 600, set reads at 1,000, asked reads never', () => {
  expect([SOFT_CAP, SET_CAP, IP_LIMIT]).toEqual([600, 1000, 1200])
  expect([capOf('wait'), capOf('set'), capOf('asked')]).toEqual([600, 1000, Infinity])
  const held = new HeldBack('wait')
  expect(held instanceof Error && held instanceof HeldBack).toBe(true)
  expect(held.tier).toBe('wait')
})

test('a beat is stale after more than 3 of its periods; a 429 skips 1, 2, then 4 checks, at most 2 minutes', () => {
  expect([isBeatStale(0, 90_000, 30_000), isBeatStale(0, 90_001, 30_000)]).toEqual([false, true])
  expect([1, 2, 3, 4, 9].map(n => backoffTicks(n, 30_000))).toEqual([1, 2, 4, 4, 4])
  expect([backoffTicks(0, 30_000), backoffTicks(3, 15_000), backoffTicks(5, 15_000), backoffTicks(2, 200_000)]).toEqual([0, 4, 8, 1])
  expect([isTooMany(new Error('Hyperliquid answered 429')), isTooMany(new Error('Hyperliquid answered 503')), isTooMany('429')]).toEqual([true, false, false])
})

test('the load line for the AI shows only past 600 or after a wait, in plain words', () => {
  expect(loadLine(310, 600, false)).toBe('')
  const both = loadLine(310, 650, true)
  expect(both).toBe("Desk reads: 310 of Hyperliquid's 1,200 a minute for this PC (top 650 in the last 10 min); background reads waited above 600.")
  expect(loadLine(1234, 1500, false)).toMatch(/^Desk reads: 1,234 this minute, over the 1,200 a minute .*\(top 1,500 in the last 10 min\)\.$/)
  expect(loadLine(20, 120, true)).toBe("Desk reads: 20 of Hyperliquid's 1,200 a minute for this PC (top 120 in the last 10 min); background reads waited above 600.")
  for (const line of [both, new HeldBack('set').message]) expect(line).not.toMatch(BANNED)
})
