// The backtest and luck-check fixes: earlier looks at the unseen part, long warm-ups, the chance a verdict stands on,
// running totals past -100%, coins with numbers, cases with no numbers, one "held" rule, short rules on the bench,
// a fee left empty, and DVOL top-ups that keep every day.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { FEE_DEFAULT, acrossText, candlesNeeded, coinHeld, feeGiven, honestTest, needsLine, parseTest, partResult, runTest, runningTotal, seededRandom, seenFits, specWarmup, stepChances, testText } from '../hooks/honest'
import type { CoinRow, TestResult, TestSpec } from '../hooks/honest'
import { runSwarm, swarmText } from '../hooks/swarm'
import type { SwarmResult } from '../hooks/swarm'
import { spaTest } from '../hooks/spa'
import { afterStudy, afterText, likeText, parseCondition } from '../hooks/history'
import type { LikeNow } from '../hooks/history'
import { cardText, forwardLine, homeHeld, nextLine, otherHeld, othersOf, verdictLine, verdictOf } from '../hooks/workshop'
import type { Run } from '../hooks/workshop'
import { parseTestWords } from '../hooks/register'
import { mergeByTime, packPoints, readDvol, unpackPoints } from '../hooks/deep'

const H = 3_600_000
const D = 86_400_000
const BANNED = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i

function walk(n: number, seed: number, sd = 0.01, step = H): Candle[] {
  const rand = seededRandom(seed)
  const out: Candle[] = []
  let p = 100
  for (let i = 0; i < n; i++) {
    const o = p
    const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
    p *= 1 + sd * z
    out.push({ t: Date.UTC(2024, 0, 1) + i * step, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 1 })
  }
  return out
}

function words(w: string): TestSpec {
  const t = parseTestWords(w)
  const s = t ? parseTest(t) : null
  if (!s || 'error' in s) throw new Error(w)
  return s
}

/** Noise where a candle that closed over 0.5% up is followed by a 0.4% rise on average (as in swarm.test.tsx). */
function planted(n: number, seed: number): Candle[] {
  const rand = seededRandom(seed)
  const out: Candle[] = []
  let p = 100
  let last = 0
  for (let i = 0; i < n; i++) {
    const o = p
    const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
    const r = 0.008 * z + (last > 0.005 ? 0.004 : 0)
    p *= 1 + r
    last = r
    out.push({ t: i * H, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 1 })
  }
  return out
}

const PLANT = 'ta.roc(close, 1) > 0.5 hold 1'
const NOISE = ['rsi < 30 hold 6', 'rsi < 40 hold 12', 'rsi > 70 hold 6 short', 'rsi > 60 hold 12 short', 'ema 20 crosses above ema 50 hold 24', 'close > ema 200 hold 6', 'close < ema 50 hold 6 short', 'rsi < 35 exit rsi > 55']

const part = (n: number, total: number, avg = total / Math.max(1, n)) => ({ trades: [], n, winShare: 0.6, avg, total, maxDrawdown: -0.05, hold: 0, tStat: 0 })

test('a rule listed again in a swarm still counts its earlier look at the unseen part', () => {
  const c = planted(4000, 11)
  const prior = NOISE.map(w => ({ spec: words(w), sawUnseen: true }))
  // The same 8 earlier looks in both runs; only the first also lists them as rules.
  const again = runSwarm([PLANT, ...NOISE].map(words), c, [], 199, prior)
  const fresh = runSwarm([PLANT, 'rsi < 22 hold 3'].map(words), c, [], 199, prior)
  expect(fresh.unseenP?.earlier).toBe(8)
  expect(again.unseenP?.earlier).toBe(8)
  expect(swarmText(again, 'BTC', '1h', 'Hyperliquid', [])).toMatch(/^Luck check on the unseen part, across those 1 and the 8 earlier tries that saw it:/m)
  // An opened rule is in once, not again as its own earlier look.
  const opened = runSwarm([PLANT, ...NOISE].map(words), c, [], 199, [...prior, { spec: words(PLANT), sawUnseen: true }])
  expect(opened.unseenP?.earlier).toBe(8)
})

test('a rule whose averages need more history than the swarm has is left out and named, the rest still run', () => {
  const c = walk(700, 3, 0.03, D) // about 2 years of 1d candles: the seal at 490, ema 200 settles at 800
  const x = runSwarm(['close > ema 200 hold 10', 'rsi < 30 hold 10'].map(words), c, [], 199)
  expect(x.rows.map(r => r.words)).toEqual(['rsi < 30 hold 10 fee 0.045'])
  expect(x.left).toEqual([{ words: 'close > ema 200 hold 10 fee 0.045', needs: candlesNeeded(800) }])
  const text = swarmText(x, 'HYPE', '1d', 'Hyperliquid', [])
  expect(text).toMatch(/^Swarm: 1 rule on HYPE 1d on Hyperliquid/)
  expect(text).toMatch(/^Left out, needs more history: close > ema 200 hold 10 fee 0\.045 \(needs 1229 candles or more, for its averages to settle with room left for trades\)\.$/m)
  expect(text).not.toMatch(BANNED)
})

test('a swarm where no rule fits the history says so plainly, judges nothing, and the Workshop says why', () => {
  const c = walk(700, 3, 0.03, D)
  const x = runSwarm(['close > ema 200 hold 10', 'close > ema 300 hold 10'].map(words), c, [], 199)
  expect(x.rows).toEqual([])
  expect(x.unseenP).toBe(null)
  const text = swarmText(x, 'HYPE', '1d', 'Hyperliquid', ['nonsense'])
  expect(text).toMatch(/^Swarm on HYPE 1d on Hyperliquid: no rule could run/)
  expect(text).toMatch(/^Left out, needs more history: close > ema 200 hold 10 fee 0\.045 \(needs 1229 candles or more, for its averages to settle with room left for trades\) · close > ema 300/m)
  expect(text).toMatch(/^Left out, not understood: nonsense\.$/m)
  expect(text).not.toMatch(/^Luck check/m)
  const verdict = verdictOf(x, null)
  expect(verdict.kind).toBe('history')
  expect(verdict.needs).toBe(1229)
  const run = { name: 'trend', rule: 'close > ema 200 hold 10', coin: 'HYPE', interval: '1d', side: 'long', venue: 'Hyperliquid', fee: FEE_DEFAULT, from: 0, to: 0, versions: 2, few: 0, verdict, isRule: true, luck: [], mood: null, cases: 0, pinned: 0, marker: null, aid: '', since: 0, tries: { total: 2, resets: 0 }, version: '', judging: '', folder: 'workshop/trend' } as Run
  expect(verdictLine(run)).toBe('Not judged: none of the 2 versions could run, as their averages need 1229 candles or more to settle with room left for trades, and HYPE 1d on Hyperliquid has fewer.')
  expect(nextLine(run, '/lab-workshop check')).toMatch(/^Next: the same idea with shorter averages, or on a shorter interval/)
  expect(nextLine({ ...run, moreHistory: true }, '/lab-workshop check')).toMatch(/years of Binance history/)
})

test('a test whose averages need more history than was read says how many candles it needs and stops', () => {
  const c = walk(1000, 4, 0.03, D)
  const s = words('close > ema 300 hold 10')
  expect(specWarmup(s)).toBe(1000)
  const r = honestTest(s, { enter: 'close > ema 300' }, c, [], 1, 199)
  // A test needs its averages settled before the unseen part starts: its seal past candle 1000.
  const need = candlesNeeded(1000, 1)
  expect(need).toBe(1431)
  expect(seenFits(1000, need, 1)).toBe(true)
  expect(seenFits(1000, need - 1, 1)).toBe(false)
  expect(r.needs).toEqual({ warm: 1000, candles: need, read: 1000 })
  expect(r.seen.n + r.unseen.n).toBe(0)
  expect(r.luck).toBe(null)
  const text = testText(r, 'HYPE', '1d', 0)
  expect(text).not.toMatch(/1970-01-01/)
  expect(text).toBe(`Test: HYPE 1d on Hyperliquid, long, enter when close > ema 300, exit after 10 candles.\nNot run: its averages take 1000 candles to settle, so this test needs at least ${need} candles and 1000 were read. A shorter average needs fewer; "deep" reads years of candles.`)
  expect(testText({ ...r, venue: 'Binance' }, 'HYPE', '1d', 0)).toMatch(/a shorter interval reads more candles\.$/)
  // Across coins, a coin that could not run is said and is no chance for luck.
  const across = acrossText([{ coin: 'HYPE', r }], '1d')
  expect(across).toMatch(new RegExp(`^· HYPE: not run, its averages take 1000 candles to settle, so it needs at least ${need} candles and 1000 were read\\.$`, 'm'))
  expect(across).not.toMatch(/Made money/)
  expect(othersOf([{ coin: 'HYPE', r }])[0]?.note).toBe(`needs ${need} candles, 1000 read`)
  // Settled before the unseen part starts, even just: the test runs as before, its seen part from where they settled.
  const ok = honestTest(words('close > ema 50 hold 10'), { enter: 'close > ema 50' }, c, [], 1, 199)
  expect(ok.needs).toBe(undefined)
  expect(ok.from).toBe((c[200] as Candle).t)
  const just = honestTest(words('close > ema 170 hold 10'), { enter: 'close > ema 170' }, c, [], 1, 199)
  expect(just.needs).toBe(undefined)
  expect(just.from).toBe((c[680] as Candle).t)
  expect(just.unseen.n).toBeGreaterThan(0)
})

test('a running total ends at nothing when a trade loses more than all of it, and the deepest drop stops at -100%', () => {
  // Flat, then about 4x, back to flat, then 4x again: a short held through each rally loses about 296%.
  const closes: number[] = []
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < 30; i++) closes.push(100)
    closes.push(101, 150, 200, 250, 300, 350, 400, 100)
  }
  for (let i = 0; i < 30; i++) closes.push(100)
  const c = closes.map((x, i) => ({ t: i * H, o: x, h: x, l: x, c: x, v: 1 }))
  const trades = runTest(words('close crosses above 100.5 hold 6 short fee 0'), c, [])
  expect(trades.length).toBe(2)
  expect(trades.every(t => t.ret < -1)).toBe(true)
  const r = partResult(trades, c, 0, c.length, 'short')
  expect(r.total).toBe(-1)
  expect(r.maxDrawdown).toBe(-1)
  expect(runningTotal(1, -2.5)).toBe(0)
  expect(runningTotal(0, 0.5)).toBe(0)
  expect(runningTotal(2, 0.5)).toBe(3)
  const bench = { name: 'fade', words: 'rsi > 70 hold 6 short', coin: 'SOL', interval: '1h', deep: false, since: 0 }
  expect(forwardLine(bench, [-1.5, ...Array.from({ length: 29 }, () => 0.01)], 0)).toMatch(/all together -100\.0%/)
})

test('a rule named as beating luck never reads a luck chance over 5%, and one that did not never reads 5% or under', () => {
  const T = 2000
  const rand = seededRandom(9)
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
  const rows: Float64Array[] = []
  const moderate = new Float64Array(T)
  for (let q = 0; q < T; q++) moderate[q] = normal() + 0.055
  rows.push(moderate)
  for (let k = 0; k < 100; k++) {
    const r = new Float64Array(T)
    for (let q = 0; q < T; q++) r[q] = normal() + 0.5
    rows.push(r)
  }
  const opts = { block: 5, draws: 999, seed: 3 }
  const x = spaTest(rows, opts)
  // The case found: the moderate rule beats luck at a later step, while the one-step chance said about 71%.
  expect(x.survivors.includes(0)).toBe(true)
  expect(x.adjusted[0]).toBeGreaterThan(0.05)
  const all = stepChances(rows, opts, x, rows.map((_, k) => k))
  rows.forEach((_, k) => expect((all[k] as number) <= 0.05).toBe(x.survivors.includes(k)))
  // Asking for one rule gives the same chance for it.
  expect(stepChances(rows, opts, x, [0])[0]).toBe(all[0])
  // With nothing beating luck the chances are the one-step ones, unchanged.
  const noise = Array.from({ length: 12 }, (_, k) => {
    const r = new Float64Array(T)
    const g = seededRandom(100 + k)
    for (let q = 0; q < T; q++) r[q] = Math.sqrt(-2 * Math.log(1 - g())) * Math.cos(2 * Math.PI * g())
    return r
  })
  const n = spaTest(noise, opts)
  expect(n.survivors).toEqual([])
  expect(stepChances(noise, opts, n)).toEqual(n.adjusted)
  // The swarm's rows read the same way.
  const sw = runSwarm([PLANT, ...NOISE].map(words), planted(4000, 11), [], 199)
  expect(sw.rows.some(r => r.survives)).toBe(true)
  for (const r of sw.rows) if (r.seen.n >= 30) expect(r.p <= 0.05).toBe(r.survives || r.lostAnyway === true)
})

test('under 10 cases the history lists the case times only, no move for each', () => {
  const closes = Array.from({ length: 60 }, (_, i) => (i % 12 < 3 ? 110 : 90))
  const c = closes.map((x, i) => ({ t: i * H, o: x, h: x * 1.01, l: x * 0.99, c: x, v: 1 }))
  const cond = parseCondition('close > 100')
  if ('error' in cond) throw new Error(cond.error)
  const a = afterStudy(cond, c, 2)
  expect(a.stats).toBe(null)
  const text = afterText(cond, 'BTC', '1h', 2, a, 0)
  expect(text).toMatch(/^Latest cases: 1970-01-01 12:00 · 1970-01-02 00:00 · 1970-01-02 12:00 · 1970-01-03 00:00\.$/m)
  expect(text).not.toMatch(/[+-]\d+\.\d%/)
  const base = { n: 100, median: 0, p25: -0.01, p75: 0.01, up: 0.5, upLo: 0.4, upHi: 0.6, mean: 0 }
  const like: LikeNow = { matches: [{ t: 0, i: 30, likeness: 0.9, path: [0.01, 0.02] }, { t: 10 * H, i: 40, likeness: 0.8, path: [-0.01, -0.03] }] as unknown as LikeNow['matches'], stats: null, base, window: 20, ahead: 2, median: [] }
  expect(likeText('BTC', '1h', like, 0)).toMatch(/Dates: 1970-01-01 00:00 · 1970-01-01 10:00\.$/m)
  // With numbers, each case keeps its move.
  expect(likeText('BTC', '1h', { ...like, stats: base }, 0)).toMatch(/Dates: 1970-01-01 00:00 \+2\.0% · 1970-01-01 10:00 -3\.0%\./)
})

test('"made money on N of M coins" counts only coins with 10 unseen trades or more', () => {
  const s = words('rsi < 30 hold 10')
  const r = (n: number, total: number) => ({ spec: s, unseen: part(n, total), seen: part(0, 0), luck: null, tries: 1 }) as unknown as TestResult
  const mixed = acrossText([{ coin: 'ETH', r: r(1, 0.05) }, { coin: 'SOL', r: r(2, 0.03) }, { coin: 'XRP', r: r(40, -0.1) }], '1h')
  expect(mixed).toMatch(/^Made money on the unseen part on 0 of the 1 coin with 10 unseen trades or more\.$/m)
  const all = acrossText([{ coin: 'ETH', r: r(12, 0.05) }, { coin: 'XRP', r: r(40, -0.1) }], '1h')
  expect(all).toMatch(/^Made money on the unseen part on 1 of 2 coins\.$/m)
  expect(acrossText([{ coin: 'ETH', r: r(3, 0.05) }], '1h')).toMatch(/^No coin had 10 unseen trades or more, so none counts as making money or not\.$/m)
})

test('a coin held only when it made money all together, beat luck and had enough trades, the same for the card and the across line', () => {
  const s = words('rsi < 30 hold 10')
  const luck = { p: 0.01, survives: true, family: 1, draws: 999, block: 5, isLowPower: false }
  const r = (n: number, total: number, avg: number) => ({ spec: s, unseen: part(n, total, avg), seen: part(0, 0), luck, tries: 1 }) as unknown as TestResult
  // On average up, all together down (a few big losses compounded): not held anywhere.
  const down = r(40, -0.2, 0.002)
  expect(coinHeld(down)).toBe(false)
  expect(otherHeld({ coin: 'ETH', r: down })).toBe(false)
  expect(othersOf([{ coin: 'ETH', r: down }])[0]?.note).toBe('lost on the unseen part')
  expect(acrossText([{ coin: 'ETH', r: down }], '1h')).toMatch(/^Luck check: no coin passed it on its own/m)
  const up = r(40, 0.2, 0.005)
  expect(coinHeld(up)).toBe(true)
  expect(otherHeld({ coin: 'ETH', r: up })).toBe(true)
  expect(acrossText([{ coin: 'ETH', r: up }], '1h')).toMatch(/^Luck check: 1 of 1 coin passed it/m)
  // The home coin by the same rule.
  const home = (total: number) => ({ rows: [], unseenP: { p: 0.01, held: true, best: 'x', n: 40, avg: 0.002, total, earlier: 0 } }) as unknown as SwarmResult
  expect(homeHeld(home(0.1))).toBe(true)
  expect(homeHeld(home(-0.1))).toBe(false)
})

test('a short rule on the bench is set against staying short, a long one against holding', () => {
  const rets = Array.from({ length: 30 }, () => 0.01)
  const row = { name: 'fade', words: 'rsi > 70 hold 6 short', coin: 'SOL', interval: '1h', deep: false, since: 0 }
  expect(forwardLine(row, rets, 0.2)).toMatch(/\(just staying short: -20\.0%\)\.$/)
  expect(forwardLine({ ...row, words: 'rsi > 70 hold 6 short fee 0.02' }, rets, 0.2)).toMatch(/\(just staying short: -20\.0%\)\.$/)
  expect(forwardLine({ ...row, words: 'rsi < 30 hold 6' }, rets, 0.2)).toMatch(/\(just holding: \+20\.0%\)\.$/)
  expect(forwardLine({ ...row, words: 'rsi < 30 hold 6' }, rets, 0.2, 'short')).toMatch(/just staying short/)
})

test('a fee left empty or null is not given, so the default fee, never 0%', () => {
  for (const fee of [null, undefined, '', '  ', '%']) {
    expect(feeGiven(fee)).toBe(false)
    const s = parseTest({ enter: 'rsi < 30', hold: 10, fee })
    if ('error' in s) throw new Error(s.error)
    expect(s.fee).toBe(FEE_DEFAULT)
  }
  for (const fee of [0, '0', '0.02', '0.02%']) expect(feeGiven(fee)).toBe(true)
  const zero = parseTest({ enter: 'rsi < 30', hold: 10, fee: 0 })
  if ('error' in zero) throw new Error(zero.error)
  expect(zero.fee).toBe(0)
})

/** A Deribit-like DVOL answer: 1D bars stamped at their start, those starting inside [start_timestamp, end_timestamp]. */
function deribit(t0: number, value: (s: number) => number) {
  return async (url: string) => {
    const q = new URL(url).searchParams
    const a = Number(q.get('start_timestamp'))
    const b = Number(q.get('end_timestamp'))
    const data: number[][] = []
    for (let s = t0; s <= b; s += D) if (s >= a) data.push([s, 50, 60, 40, value(s)])
    return JSON.stringify({ result: { data, continuation: null } })
  }
}

test('a DVOL top-up from the last day kept reads the day that starts there', async () => {
  const T0 = Date.UTC(2026, 0, 1)
  const get = deribit(T0, s => 50 + (s - T0) / D)
  // First session at day 10 noon: everything closed (a point is its bar's start plus a day, kept when closed).
  const now1 = T0 + 10 * D + D / 2
  const first = (await readDvol(get, 'BTC', T0, now1)) as { t: number; v: number }[]
  const kept = first.filter(x => x.t <= now1)
  const last = kept.at(-1) as { t: number }
  // Two days on, the top-up asks from just past the last point (as deepSeries does) and merges by time.
  const now2 = now1 + 2 * D
  const more = (await readDvol(get, 'BTC', last.t + 1, now2)) as { t: number; v: number }[]
  const all = mergeByTime(kept, more.filter(x => x.t <= now2))
  const want: number[] = []
  for (let s = T0; s + D <= now2; s += D) want.push(s + D)
  expect(all.map(x => x.t)).toEqual(want)
  // Each point keeps its own day's value.
  expect(all.every(x => x.v === 50 + (x.t - D - T0) / D)).toBe(true)
})

test('DVOL read once a day keeps every day', async () => {
  const T0 = Date.UTC(2026, 0, 1)
  const get = deribit(T0, () => 50)
  let rows: { t: number; v: number }[] = []
  for (let day = 10; day <= 30; day++) {
    const now = T0 + day * D + D / 2
    const last = rows.at(-1)
    const got = (await readDvol(get, 'BTC', last ? last.t + 1 : T0, now)) as { t: number; v: number }[]
    rows = mergeByTime(rows, got.filter(x => x.t <= now))
  }
  expect(rows.filter(x => x.t > T0 + 10 * D).length).toBe(20)
})

test('a DVOL file as 1.4.6 left it still reads, tops up without a new hole, and keeps its old holes', async () => {
  const T0 = Date.UTC(2026, 0, 1)
  const get = deribit(T0, s => 50 + (s - T0) / D)
  const at = (k: number) => T0 + k * D
  // As 1.4.6 kept it on the PC: days 1 to 10, then every other day lost by its top-ups (11, 13 and 15 missing).
  const old = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16].map(k => ({ t: at(k), v: 50 + k - 1 }))
  const kept = unpackPoints(packPoints(old))
  expect(kept).toEqual(old)
  // The next session, day 18 at noon, tops up from just past the last point and merges by time, as deepSeries does.
  const now = at(18) + D / 2
  const more = (await readDvol(get, 'BTC', (kept.at(-1) as { t: number }).t + 1, now)) as { t: number; v: number }[]
  const rows = mergeByTime(kept, more.filter(x => x.t <= now))
  expect(rows.map(x => (x.t - T0) / D)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 17, 18])
  expect(rows.every(x => x.v === 50 + (x.t - T0) / D - 1)).toBe(true)
})

test('a cross-coin row with too few trades has no numbers and no luck verdict', () => {
  // Kept as it was: the coin rows still say why there are no numbers.
  const s = words('rsi < 30 hold 10')
  const rows: CoinRow[] = [{ coin: 'ETH', r: { spec: s, unseen: part(4, 0.02), seen: part(0, 0), luck: null, tries: 2 } as unknown as TestResult }]
  expect(acrossText(rows, '1h')).toMatch(/^· ETH: 4 trades: under 10, no numbers \(2 tries\)\.$/m)
})

test('"Not run" points where more candles are: deep on Hyperliquid, a shorter interval on 1w or on Binance', () => {
  const needs = { warm: 800, candles: 1145, read: 379 }
  expect(needsLine(needs, 'Hyperliquid', '1d')).toMatch(/A shorter average needs fewer; "deep" reads years of candles\.$/)
  expect(needsLine(needs, 'Hyperliquid', '1w')).toMatch(/A shorter average needs fewer; a shorter interval reads more candles\.$/)
  expect(needsLine(needs, 'Binance', '1d')).toMatch(/a shorter interval reads more candles\.$/)
  expect(needsLine(needs, 'your file spy.csv', '1w')).toMatch(/a longer export has more\.$/)
})

test('the Workshop card counts the versions that ran, names the ones left out, and a run with nothing run stays off the bench', () => {
  const base = { name: 'trend', rule: 'rsi 20 < 30 hold 5', coin: 'HYPE', interval: '1h', side: 'long', venue: 'Hyperliquid', fee: FEE_DEFAULT, from: 0, to: 0, isRule: true, mood: null, cases: 3, pinned: 0, marker: null, aid: '', since: 0, tries: { total: 35, resets: 0 }, version: '', judging: '', folder: 'workshop/trend' }
  const left = 'Left out, needs more history: rsi 40 < 30 hold 5 fee 0.045 (needs 1200 candles or more, for its averages to settle with room left for trades).'
  const few = { ...base, versions: 40, ran: 35, few: 35, verdict: { kind: 'few', best: null, others: [], held: 0 }, luck: [left] } as unknown as Run
  const card = cardText(few, '/lab-workshop check')
  expect(card).toMatch(/^Workshop: trend, built and tested \(HYPE 1h, long\)\.$/m)
  expect(card).toMatch(/^Tested: 35 of the 40 versions of your idea/m)
  expect(card).toMatch(/^Not judged: none of the 35 versions had 30 trades on the seen part\.$/m)
  expect(card).toContain(`\n${left}\n`)
  const none = { ...base, versions: 2, ran: 0, few: 0, verdict: { kind: 'history', best: null, others: [], held: 0, needs: 1229 }, luck: [left] } as unknown as Run
  const empty = cardText(none, '/lab-workshop check')
  expect(empty).toMatch(/^Workshop: trend, built, not run \(HYPE 1h, long\)\.$/m)
  expect(empty).not.toMatch(/On the bench|^Tested:/m)
  expect(empty).toMatch(/^Not judged: none of the 2 versions could run/m)
})
