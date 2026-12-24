// The luck check over a coin's other timeframes (1.5.7), on made-up prices with nothing in them and with a known lead:
// what is added, how, and that worthless rules tried on five timeframes no longer beat luck more often than they may.

import { expect, test } from 'claude-code/testing'

import type { Elsewhere, TestResult, TestSpec } from '../hooks/honest'
import { ONE_BY_ONE, addElsewhere, chanceElsewhere, luckAcross, parseTest, partResult, runTest, sealIndex, testElsewhere } from '../hooks/honest'
import { SPA_ALPHA, spaTest } from '../hooks/spa'
import type { Frame } from './fixtures-tries'
import { FRAMES, madeUpMarket } from './fixtures-tries'

const spec = (enter: string, hold: number): TestSpec => {
  const s = parseTest({ enter, hold, side: 'long', fee: 0 })
  if ('error' in s) throw new Error(s.error)
  return s
}
const RULE = spec('rsi 7 < 40', 4)
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9

/** A rule judged on one timeframe as the desk judges it, its first try there; null when the unseen part gives nothing to judge. */
function judged(rows: ReturnType<typeof madeUpMarket>, iv: Frame, s = RULE) {
  const candles = rows[iv]
  const cut = sealIndex(candles.length)
  const trades = runTest(s, candles, [], cut)
  const unseen = partResult(trades, candles, cut, candles.length, s.side)
  if (unseen.n < 30 || !(unseen.avg > 0) || !(unseen.total > 0)) return null
  return { r: { spec: s, unseen, cut, luck: luckAcross(s, [], candles, [], cut, 2000, trades) } as unknown as TestResult, candles }
}
const four: Elsewhere[] = ['1m', '5m', '15m', '4h'].map(interval => ({ interval, n: 1, left: 0 }))

test('chance(x): the chance luck gives the best of the rules a strength of x, falling as x grows; nothing to judge gives none', () => {
  const rows = [Float64Array.from({ length: 400 }, (_, i) => Math.sin(i * 1.7) / 100 + 0.0002), Float64Array.from({ length: 400 }, (_, i) => Math.cos(i * 2.3) / 100)]
  const got = spaTest(rows, { block: 5, seed: 3 })
  const best = Math.max(...got.t)
  expect(near(got.chance(best), got.p)).toBe(true)
  expect(got.chance(0.1)).toBeGreaterThan(got.chance(2))
  expect(got.chance(2)).toBeGreaterThan(got.chance(4))
  expect(got.chance(50)).toBeLessThan(0.001)
  const none = spaTest([], { block: 5, seed: 3 })
  expect([none.chance(1), none.chance(0)]).toEqual([0, 1])
})

test('up to ten tries on a timeframe each add the rule\'s own chance; a family of near-copies costs far less than one by one', () => {
  const rows = madeUpMarket(9)
  const x = judged(rows, '1h')
  expect(x).not.toBeNull()
  if (!x) return
  const rule = { spec: x.r.spec, trades: x.r.unseen.trades, candles: x.candles, cut: x.r.cut }
  const one = chanceElsewhere(rule, [{ interval: '5m', n: 1, left: 0 }])
  expect(near(chanceElsewhere(rule, [{ interval: '5m', n: 7, left: 0 }]), 7 * one)).toBe(true)
  expect(near(chanceElsewhere(rule, four), 4 * one)).toBe(true)
  const copies = Array.from({ length: 60 }, (_, i) => spec(`rsi 7 < ${30 + (i % 20)}`, 3 + (i % 3)))
  const family = chanceElsewhere(rule, [{ interval: '5m', n: 60, left: 0, family: { specs: copies, candles: rows['5m'] } }])
  expect(family).toBeGreaterThan(one)
  expect(family).toBeLessThan(30 * one)
  // Tries there that can't be in the family count one by one beside it.
  const mixed = chanceElsewhere(rule, [{ interval: '5m', n: 63, left: 0, family: { specs: copies, candles: rows['5m'] } }])
  expect(near(mixed, family + 3 * one)).toBe(true)
  // Nothing there: nothing added.
  expect(chanceElsewhere(rule, [])).toBe(0)
  expect(ONE_BY_ONE).toBe(10)
})

test('a verdict only ever gets harder; what could not be run again changes no number and is kept to be said', () => {
  const x = judged(madeUpMarket(9), '1h')
  if (!x) throw new Error('nothing to judge')
  const rule = { spec: x.r.spec, trades: x.r.unseen.trades, candles: x.candles, cut: x.r.cut }
  const l = x.r.luck
  if (!l) throw new Error('no luck')
  expect(l.survives).toBe(true)
  const all = addElsewhere(l.p, l.survives, rule, four)
  expect(all).toMatchObject({ survives: false, away: 4, own: l.p })
  expect(all.p).toBeGreaterThan(SPA_ALPHA)
  expect(addElsewhere(0.4, false, rule, four).survives).toBe(false)
  expect(addElsewhere(l.p, l.survives, rule, [{ interval: '5m', n: 0, left: 20 }])).toEqual({ p: l.p, survives: true, left: [{ interval: '5m', n: 20 }] })
  expect(addElsewhere(l.p, l.survives, rule, [])).toEqual({ p: l.p, survives: true })
})

test('noise: one worthless rule tried on five timeframes beats luck on one of them in under 5% of the markets (alone: far more)', { timeoutMs: 120_000 }, () => {
  // The first 60 markets, as they come; scripts of the build ran 2,000 of them with the same outcome.
  const ROUNDS = 60
  let alone = 0
  let all = 0
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const rows = madeUpMarket(seed)
    const got = FRAMES.map(f => judged(rows, f.iv))
    if (got.some(x => x?.r.luck?.survives)) alone++
    if (got.some(x => x?.r.luck?.survives && testElsewhere(x.r, x.candles, four).luck?.survives)) all++
  }
  // Judged timeframe by timeframe, as before 1.5.7: many times the 5% that luck may have.
  expect(alone / ROUNDS).toBeGreaterThan(0.1)
  expect(all / ROUNDS).toBeLessThan(0.05)
})

test('a true lead still passes: a clear one beats luck with four tries elsewhere in the check', { timeoutMs: 60_000 }, () => {
  let n = 0
  for (let seed = 5001; seed <= 5010; seed++) {
    const x = judged(madeUpMarket(seed, { iv: '1h', over: 0.5, size: 0.3 }), '1h', spec('ta.roc(close, 1) > 0.3', 1))
    if (x && testElsewhere(x.r, x.candles, four).luck?.survives) n++
  }
  expect(n).toBeGreaterThanOrEqual(8)
})
