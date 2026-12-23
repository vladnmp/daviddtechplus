// L3 (1.5.6): the honest test's rule one candle at a time (hooks/step.ts), held to the test's own runTest: the same
// trades, field for field and bit for bit, on every row but the last, on both of the test's call shapes and the plain
// one; the funding window with and without a lag, on made-up and on real Hyperliquid funding stamps; and every
// condition read on the candles so far only (what a live check sees) equal to the same condition read on all of them.
// No pinned file is touched (gate 4 checks their md5); step.ts itself joins that list as file 8.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { conditionSeries, parseCondition } from '../hooks/history'
import type { Condition } from '../hooks/history'
import { cutIndex, parseTest, runTest, seededRandom, specWarmup, withFunding } from '../hooks/honest'
import type { Funding, TestSpec, Trade } from '../hooks/honest'
import { stepAt, stepFinish, stepLoop } from '../hooks/step'
import type { StepCtx, StepState } from '../hooks/step'
import { candlesFixture } from './fixtures'
import { quietEnd, seriesOf } from './fixtures-c'
import { barsOf } from './fixtures-fix1'

const H = 3_600_000
const T0 = Date.UTC(2025, 0, 1)

function spec(o: Parameters<typeof parseTest>[0]): TestSpec {
  const s = parseTest(o)
  if ('error' in s) throw new Error(s.error)
  return s
}

function cond(words: string): Condition {
  const c = parseCondition(words)
  if ('error' in c) throw new Error(`${words}: ${c.error}`)
  return c
}

/** A seeded 1h walk with wicks; with `jump`, every 23rd candle opens that far from the last close (a gap through a stop or take profit level). */
function walk(seed: number, n: number, jump = 0): Candle[] {
  const rand = seededRandom(seed)
  const out: Candle[] = []
  let p = 100
  for (let i = 0; i < n; i++) {
    const o = jump > 0 && i % 23 === 22 ? p * (1 + (rand() < 0.5 ? -jump : jump)) : p
    const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
    const c = o * (1 + 0.01 * z)
    out.push({ t: T0 + i * H, o, h: Math.max(o, c) * (1 + rand() * 0.006), l: Math.min(o, c) * (1 - rand() * 0.006), c, v: 1 })
    p = c
  }
  return out
}

/** Hourly funding over the candles and two days past them, stamped `offset` ms after the hour as Hyperliquid stamps it; rates both ways. */
function fundingFor(cs: readonly Candle[], seed: number, offset = 30): Funding[] {
  const first = cs[0]
  const last = cs.at(-1)
  if (!first || !last) return []
  const rand = seededRandom(seed)
  const out: Funding[] = []
  for (let t = Math.floor(first.t / H) * H; t <= last.t + 48 * H; t += H) out.push({ t: t + offset, rate: (rand() - 0.45) * 4e-5 })
  return out
}

/** The first place two trade lists part, key order and every value by Object.is (0 and -0 differ); '' when they are the same. */
function parted(got: readonly Trade[], want: readonly Trade[]): string {
  if (got.length !== want.length) return `${got.length} trades against ${want.length}`
  for (let k = 0; k < want.length; k++) {
    const g = got[k] as Record<string, unknown>
    const w = want[k] as Record<string, unknown>
    const gk = Object.keys(g).join(',')
    const wk = Object.keys(w).join(',')
    if (gk !== wk) return `trade ${k}: keys ${gk} against ${wk}`
    for (const key of Object.keys(w)) if (!Object.is(g[key], w[key])) return `trade ${k}: ${key} ${String(g[key])} against ${String(w[key])}`
  }
  return ''
}

/** The rules of the plan (scout_livelink L3), each with no stop, a 2% stop, a 3% take profit and both; long and short; fee 0 and 0.045%. */
const RULES: { enter: string; exit?: string; hold?: number }[] = [
  { enter: 'rsi < 30', exit: 'rsi > 50' },
  { enter: 'ema 20 crosses above ema 50', hold: 24 },
  { enter: 'close > ema 200 and rsi < 45', hold: 8 },
  { enter: 'ta.roc(close, 3) > 1', exit: 'ta.roc(close, 3) < 0', hold: 30 },
]
const STOPS: { stop?: number; take?: number }[] = [{}, { stop: 2 }, { take: 3 }, { stop: 2, take: 3 }]
const specsOf = (rules: typeof RULES, stops: typeof STOPS): { rule: number; s: TestSpec }[] => rules.flatMap((r, rule) => stops.flatMap(st => (['long', 'short'] as const).flatMap(side => [0, 0.045].map(fee => ({ rule, s: spec({ ...r, ...st, side, fee }) })))))
const SPECS = specsOf(RULES, STOPS)
/** The desk's own BTC 1h fixture (tests/fixtures.tsx candlesFixture) climbs too steadily for the plan's rules (none of them trades on it), so it runs with the kind of rules the desk's tests use on it, stop 1% and take profit 2% as in tests/stops.test.tsx. */
const FIXTURE_SPECS = specsOf([{ enter: 'close > open', hold: 3 }, { enter: 'rsi < 55', exit: 'rsi > 65' }, { enter: 'close crosses above ema 9', hold: 12 }, { enter: 'close < open', exit: 'close > open', hold: 6 }], [{}, { stop: 1 }, { take: 2 }, { stop: 1, take: 2 }])

type Tally = { trades: number; stop: number; take: number; open: number; ruleExit: number; holdExit: number; short: number; funded: number; extra: number; nextStop: number; byRule: number[] }
const tally = (): Tally => ({ trades: 0, stop: 0, take: 0, open: 0, ruleExit: 0, holdExit: 0, short: 0, funded: 0, extra: 0, nextStop: 0, byRule: RULES.map(() => 0) })

/**
 * Every spec on one candle set, in the test's three call shapes: the seen part (`runTest(spec, candles.slice(0, cut),
 * funding, warm)`), the unseen part (`runTest(spec, candles, funding, cut)`) and the plain one (start 0). Returns the
 * first difference found ('' when none) and adds the trades to `t`.
 */
function golden(name: string, candles: readonly Candle[], funding: readonly Funding[], t: Tally, specs = SPECS): string {
  const cut = cutIndex(specs[0]?.s as TestSpec, candles.length)
  const seen = candles.slice(0, cut)
  for (const { rule, s } of specs) {
    for (const [shape, cs, start] of [['seen', seen, specWarmup(s)], ['unseen', candles, cut], ['whole', candles, 0]] as const) {
      const want = runTest(s, cs, funding, start)
      const got = stepLoop(s, cs, funding, start, 0)
      const last = cs.length - 1
      const kept = got.filter(x => x.i < last)
      const where = `${name} ${shape} ${s.enter.text}${s.exit ? ` exit ${s.exit.text}` : ''} hold ${s.hold} ${s.side} fee ${s.fee} stop ${s.stop} take ${s.take}`
      const diff = parted(kept, want)
      if (diff !== '') return `${where}: ${diff}`
      expect(kept).toStrictEqual(want)
      // Only an entry on the last candle may be added: runTest has no later candle to close it on.
      const extra = got.slice(kept.length)
      if (extra.length > 1) return `${where}: ${extra.length} extra trades`
      const x = extra[0]
      if (x !== undefined) {
        if (!(x.i === last && x.j === last && x.open === true && x.gross === 0)) return `${where}: the extra trade is not one opened on the last candle`
        t.extra++
      }
      const b = s.exit ? conditionSeries(s.exit, cs) : null
      for (const tr of want) {
        t.trades++
        t.byRule[rule] = (t.byRule[rule] ?? 0) + 1
        if (tr.why === 'stop' && tr.j === tr.i + 1) t.nextStop++
        if (tr.why === 'stop') t.stop++
        else if (tr.why === 'take') t.take++
        else if (tr.open) t.open++
        else if (s.hold !== null && tr.j - tr.i === s.hold && !(b && b[tr.j] === true)) t.holdExit++
        else t.ruleExit++
        if (s.side === 'short') t.short++
        if (tr.funding !== 0) t.funded++
      }
    }
  }
  return ''
}

/** Runs golden() over named sets and checks each set gave trades; the tally comes back for the coverage checks. */
function goldenAll(sets: [string, readonly Candle[]][], seed: number): Tally {
  const t = tally()
  sets.forEach(([name, cs], k) => {
    const before = t.trades
    expect(golden(name, cs, fundingFor(cs, seed + k), t)).toBe('')
    expect(t.trades - before, `${name} gave no trades`).toBeGreaterThan(20)
  })
  return t
}

test('the steps give runTest\'s trades on the shared market, every timeframe and its falling end (seen, unseen and plain)', { timeoutMs: 180_000 }, () => {
  const t = goldenAll([['5m', seriesOf('5m').slice(-6000)], ['15m', seriesOf('15m')], ['1h', seriesOf('1h')], ['4h', seriesOf('4h')], ['1d', seriesOf('1d')], ['quiet 1h', quietEnd('1h')], ['quiet 15m', quietEnd('15m')]], 100)
  expect(t.funded).toBeGreaterThan(0)
  expect(t.trades).toBeGreaterThan(1000)
})

test('the steps give runTest\'s trades on the review market on 5m, 15m, 1h, 4h and 1d (prices to one decimal)', { timeoutMs: 180_000 }, () => {
  const t = goldenAll(['5m', '15m', '1h', '4h', '1d'].map(iv => [`review ${iv}`, barsOf(iv)] as [string, Candle[]]), 200)
  expect(t.funded).toBeGreaterThan(0)
  expect(t.trades).toBeGreaterThan(1000)
})

test('the steps give runTest\'s trades on seeded walks, the desk\'s BTC 1h fixture, a walk with gaps (one between the first two candles) and one that opens through the levels', { timeoutMs: 180_000 }, () => {
  const rand = seededRandom(77)
  const gappy = walk(7, 3000).filter((_, i) => i !== 1 && (i < 2 || rand() > 0.05))
  expect((gappy[1] as Candle).t - (gappy[0] as Candle).t).toBe(2 * H)
  const t = goldenAll([['walk 5', walk(5, 3000)], ['walk 11', walk(11, 3000)], ['walk 23', walk(23, 2000)], ['gaps', gappy], ['jumps', walk(31, 3000, 0.035)]], 300)
  // Every way out is in the matrix: stop, take profit, the exit rule, the hold, still open at the end; long and short; funding paid and got.
  expect(t.stop).toBeGreaterThan(50)
  // A stop reached on the very next candle: the levels count from the candle after the entry (runTest checks from row i + 1).
  expect(t.nextStop).toBeGreaterThan(20)
  expect(t.take).toBeGreaterThan(50)
  expect(t.ruleExit).toBeGreaterThan(50)
  expect(t.holdExit).toBeGreaterThan(50)
  expect(t.open).toBeGreaterThan(0)
  expect(t.short).toBeGreaterThan(50)
  expect(t.funded).toBeGreaterThan(50)
  for (const [k, n] of t.byRule.entries()) expect(n, `rule ${k + 1} gave no trades on the walks`).toBeGreaterThan(20)
  // The desk's BTC 1h fixture, at the 60 candles its tests read and at 3,000.
  for (const n of [60, 3000]) {
    const btc = candlesFixture(n).map(r => ({ t: r.t as number, o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: Number(r.v) }))
    const bt = tally()
    expect(golden(`BTC 1h fixture ${n}`, btc, fundingFor(btc, 400 + n), bt, FIXTURE_SPECS)).toBe('')
    expect(bt.trades, `BTC 1h fixture ${n}`).toBeGreaterThan(20)
    for (const [k, c] of bt.byRule.entries()) expect(c, `fixture rule ${k + 1} gave no trades on ${n} candles`).toBeGreaterThan(0)
  }
  // A candle that opens through a level fills at its open, as runTest fills it.
  const s = spec({ enter: 'close > 0', hold: 5, stop: 2, take: 3, fee: 0.045 })
  const cs = walk(31, 3000, 0.035)
  const atOpen = runTest(s, cs, []).filter(x => x.why !== undefined && x.px === (cs[x.j] as Candle).o)
  expect(atOpen.length).toBeGreaterThan(5)
  expect(parted(stepLoop(s, cs, []).filter(x => x.i < cs.length - 1), runTest(s, cs, []))).toBe('')
})

test('the last candles: an exit on the last row, an entry on it (the one trade a step adds), a trade still open; and 0 to 3 candles', () => {
  const flat = (n: number) => Array.from({ length: n }, (_, i) => ({ t: T0 + i * H, o: 100, h: 100.6, l: 99.4, c: 100 + (i % 3) * 0.1, v: 1 }))
  const s = spec({ enter: 'close > 0', hold: 5, fee: 0.045 })
  const seen = { extra: 0, exitLast: 0, openLast: 0 }
  for (let n = 8; n <= 14; n++) {
    const cs = flat(n)
    const fund = fundingFor(cs, n)
    const want = runTest(s, cs, fund)
    const got = stepLoop(s, cs, fund)
    expect(parted(got.filter(x => x.i < n - 1), want)).toBe('')
    expect(got.length - want.length === 0 || got.length - want.length === 1).toBe(true)
    if (got.length > want.length) {
      expect(got.at(-1)).toEqual({ i: n - 1, j: n - 1, t: (cs[n - 1] as Candle).t, t2: (cs[n - 1] as Candle).t, gross: 0, funding: -0, ret: -2 * s.fee, open: true })
      seen.extra++
    }
    const end = want.at(-1)
    if (end && end.j === n - 1 && !end.open) seen.exitLast++
    if (end?.open) seen.openLast++
  }
  expect(seen.extra).toBeGreaterThan(0)
  expect(seen.exitLast).toBeGreaterThan(0)
  expect(seen.openLast).toBeGreaterThan(0)
  for (let n = 0; n <= 3; n++) {
    const cs = flat(n)
    for (const start of [0, 1, 2]) {
      const want = runTest(s, cs, [], start)
      const got = stepLoop(s, cs, [], start)
      expect(parted(got.filter(x => x.i < n - 1), want)).toBe('')
      expect(got.length - want.length <= 1).toBe(true)
    }
  }
  expect(stepLoop(s, [], [])).toEqual([])
})

test('funding is counted once per trade over (entry close + lag, exit close + lag]: the lag skips the entry hour and counts the exit hour', () => {
  // One trade: in at candle 2's close (the only close over 100.5), out 4 candles on. Rates are whole steps of 2^-20 so every sum is exact.
  const cs = Array.from({ length: 12 }, (_, i) => ({ t: T0 + i * H, o: 100, h: 101.5, l: 99.5, c: i === 2 ? 101 : 100, v: 1 }))
  const fund: Funding[] = Array.from({ length: 16 }, (_, h) => ({ t: T0 + h * H + 30, rate: (h + 1) / 1_048_576 }))
  for (const side of ['long', 'short'] as const) {
    const s = spec({ enter: 'close > 100.5', hold: 4, side, fee: 0.045 })
    const sign = side === 'long' ? 1 : -1
    const want = runTest(s, cs, fund)
    const plain = stepLoop(s, cs, fund, 0, 0)
    const lagged = stepLoop(s, cs, fund, 0, 1000)
    expect(want.length).toBe(1)
    expect(plain).toStrictEqual(want)
    expect(parted(plain, want)).toBe('')
    // Entry close is hour 3, exit close hour 7. No lag: hours 3 to 6 (the row 30 ms after the entry close counts, the one after the exit close does not).
    expect(plain[0]?.funding).toBe((-sign * (4 + 5 + 6 + 7)) / 1_048_576)
    // A lag of 1 s: hours 4 to 7.
    expect(lagged[0]?.funding).toBe((-sign * (5 + 6 + 7 + 8)) / 1_048_576)
    expect(lagged[0]?.ret).toBe((lagged[0]?.gross ?? NaN) + (lagged[0]?.funding ?? NaN) - 2 * s.fee)
    // Everything but the funding (and the result it feeds) is the same with the lag.
    expect({ ...lagged[0], funding: 0, ret: 0 }).toEqual({ ...plain[0], funding: 0, ret: 0 })
  }
})

test('the lag on real Hyperliquid funding stamps (AAVE, 5 to 53 ms after the hour): the window moves past the stamp, never short of it', () => {
  // fundingHistory AAVE as Hyperliquid answered it on 21 Dec 2026 (ws156 samples, R7): time and fundingRate.
  const T = 1_797_861_600_000
  const fund: Funding[] = [
    { t: 1_797_861_600_053, rate: -0.000016205 },
    { t: 1_797_865_200_052, rate: -0.0000123757 },
    { t: 1_797_868_800_005, rate: -0.0000045955 },
    { t: 1_797_872_400_048, rate: -0.0000024168 },
    { t: 1_797_876_000_011, rate: -0.0000061977 },
    { t: 1_797_879_600_035, rate: 0.0000125 },
  ]
  // In at the close of the candle that opens at T (closes at T + 1 h), out 3 candles on (closes at T + 4 h).
  const cs = Array.from({ length: 10 }, (_, k) => ({ t: T + (k - 3) * H, o: 100, h: 101.5, l: 99.5, c: k === 3 ? 101 : 100, v: 1 }))
  const s = spec({ enter: 'close > 100.5', hold: 3, fee: 0.045 })
  const sum = (rows: readonly Funding[]) => rows.reduce((a, r) => a + r.rate, 0)
  const plain = stepLoop(s, cs, fund, 0, 0)
  const lagged = stepLoop(s, cs, fund, 0, 1000)
  expect(parted(plain, runTest(s, cs, fund))).toBe('')
  expect(plain[0]?.i).toBe(3)
  expect(plain[0]?.j).toBe(6)
  // No lag: the stamps at T + 1 h, 2 h and 3 h (the one 11 ms after the exit close is left out).
  expect(plain[0]?.funding).toBe(-sum(fund.slice(1, 4)))
  // 1 s of lag: T + 2 h to T + 4 h (the one 52 ms after the entry close is left out, the exit close's counts).
  expect(lagged[0]?.funding).toBe(-sum(fund.slice(2, 5)))
  // A wrong lag is caught: the lagged steps are not runTest's trades.
  expect(parted(lagged, runTest(s, cs, fund))).not.toBe('')
})

test('a lag against runTest is caught by the golden check (the check can fail)', () => {
  const cs = walk(5, 1500)
  const fund = fundingFor(cs, 9)
  const s = spec({ enter: 'ta.roc(close, 3) > 1', hold: 5, fee: 0.045 })
  const cut = cutIndex(s, cs.length)
  const want = runTest(s, cs, fund, cut)
  expect(want.length).toBeGreaterThan(3)
  expect(parted(stepLoop(s, cs, fund, cut, 0).filter(x => x.i < cs.length - 1), want)).toBe('')
  expect(parted(stepLoop(s, cs, fund, cut, 1000).filter(x => x.i < cs.length - 1), want)).toMatch(/funding/)
})

test('a rule that reads funding steps the same as runTest on the candles with funding attached', { timeoutMs: 60_000 }, () => {
  const raw = walk(13, 2500)
  const fund = fundingFor(raw, 4)
  const cs = withFunding(raw, fund)
  for (const r of [{ enter: 'funding < 0', exit: 'rsi > 55' }, { enter: 'rsi < 40 and funding > 5', hold: 12 }]) {
    for (const side of ['long', 'short'] as const) {
      const s = spec({ ...r, side, stop: 2, fee: 0.045 })
      const cut = cutIndex(s, cs.length)
      const seen = cs.slice(0, cut)
      for (const [arr, start] of [[seen, specWarmup(s)], [cs, cut], [cs, 0]] as const) {
        const want = runTest(s, arr, fund, start)
        expect(want.length).toBeGreaterThan(0)
        expect(parted(stepLoop(s, arr, fund, start).filter(x => x.i < arr.length - 1), want)).toBe('')
      }
    }
  }
})

test('stepAt one row at a time: entries from row 1 and ctx.start, none on the exit row, the levels from the entry close; stepFinish leaves the state as it was', () => {
  const cs = walk(3, 60)
  const s = spec({ enter: 'close > 0', hold: 2, stop: 2, take: 3, fee: 0 })
  const ctx: StepCtx = { spec: s, candles: cs, a: conditionSeries(s.enter, cs), b: null, funding: [], len: H, lag: 0, start: 5 }
  const st: StepState = { open: null, next: 0 }
  const kinds: string[] = []
  for (let q = 0; q < 12; q++) {
    const out = stepAt(st, q, ctx)
    kinds.push(out.kind === 'exit' ? `exit ${out.trade.i}-${out.trade.j}` : out.kind === 'enter' ? `enter ${out.i}` : '-')
    if (out.kind === 'enter') {
      const c = (cs[q] as Candle).c
      expect(out.price).toBe(c)
      expect(out.stop).toBe(c * (1 - 0.02))
      expect(out.take).toBe(c * (1 + 0.03))
      expect(st.open).toEqual({ i: q, t: (cs[q] as Candle).t, c, stop: c * (1 - 0.02), take: c * (1 + 0.03) })
    }
  }
  // Nothing before row 5 (ctx.start); after each exit the next entry waits a row.
  expect(kinds.slice(0, 5)).toEqual(['-', '-', '-', '-', '-'])
  expect(kinds[5]).toBe('enter 5')
  const exits = kinds.filter(k => k.startsWith('exit'))
  expect(exits.length).toBeGreaterThan(1)
  for (const e of exits) {
    const j = Number(e.split('-')[1])
    if (j + 1 < kinds.length) expect(kinds[j + 1]).toBe(`enter ${j + 1}`)
  }
  // A short's stop is above the entry and its take profit below.
  const short = spec({ enter: 'close > 0', hold: 2, stop: 2, take: 3, side: 'short', fee: 0 })
  const sst: StepState = { open: null, next: 0 }
  const got = stepAt(sst, 1, { ...ctx, spec: short, start: 0 })
  const c1 = (cs[1] as Candle).c
  expect(got).toEqual({ kind: 'enter', i: 1, price: c1, stop: c1 * (1 + 0.02), take: c1 * (1 - 0.03) })
  // A row past the candles does nothing; stepFinish values the open trade and leaves the state alone.
  const before = JSON.stringify(sst)
  expect(stepAt(sst, 999, { ...ctx, spec: short })).toEqual({ kind: 'none' })
  const fin = stepFinish(sst, { ...ctx, spec: short })
  expect(fin?.open).toBe(true)
  expect(fin?.j).toBe(cs.length - 1)
  expect(JSON.stringify(sst)).toBe(before)
  expect(stepFinish({ open: null, next: 0 }, ctx)).toBe(null)
  // The entry candle's own low is far under the stop (101 less 2%): it does not stop the trade, the candles after it decide, as in runTest.
  const deep = Array.from({ length: 10 }, (_, i) => ({ t: T0 + i * H, o: 101, h: 101.5, l: i === 2 ? 90 : 100.6, c: i === 2 ? 101 : i < 2 ? 100 : 101, v: 1 }))
  const ds = spec({ enter: 'close > 100.5', hold: 3, stop: 2, fee: 0 })
  const dw = runTest(ds, deep, [])
  expect(dw[0]).toMatchObject({ i: 2, j: 5 })
  expect(dw[0]?.why).toBe(undefined)
  expect(parted(stepLoop(ds, deep, []).filter(x => x.i < deep.length - 1), dw)).toBe('')
})

test('stepped live, with only the candles in hand at each close, the trades are the same as the whole loop', { timeoutMs: 120_000 }, () => {
  const cs = walk(19, 420)
  const fund = fundingFor(cs, 6)
  const live: Parameters<typeof parseTest>[0][] = [{ enter: 'rsi < 30', exit: 'rsi > 50' }, { enter: 'ta.roc(close, 3) > 1', exit: 'ta.roc(close, 3) < 0', hold: 30 }, { enter: 'ema 20 crosses above ema 50', hold: 24, stop: 2, take: 3 }, { enter: 'close > ema 200 and rsi < 45', hold: 8, side: 'short' }]
  let count = 0
  for (const r of live) {
    const s = spec({ ...r, fee: 0.045 })
    const st: StepState = { open: null, next: 0 }
    const got: Trade[] = []
    let ctx: StepCtx | null = null
    for (let q = 0; q < cs.length; q++) {
      const have = cs.slice(0, q + 1)
      ctx = { spec: s, candles: have, a: conditionSeries(s.enter, have), b: s.exit ? conditionSeries(s.exit, have) : null, funding: fund, len: have.length > 1 ? (have[1] as Candle).t - (have[0] as Candle).t : H, lag: 0, start: 0 }
      const out = stepAt(st, q, ctx)
      if (out.kind === 'exit') got.push(out.trade)
    }
    const fin = ctx ? stepFinish(st, ctx) : null
    if (fin) got.push(fin)
    const whole = stepLoop(s, cs, fund)
    expect(whole.length).toBeGreaterThan(0)
    count += whole.length
    expect(parted(got, whole)).toBe('')
    expect(got).toStrictEqual(whole)
  }
  expect(count).toBeGreaterThan(15)
})

test('every condition read on the candles so far gives the same answer as read on all of them (no look ahead)', { timeoutMs: 120_000 }, () => {
  const raw = walk(29, 1600)
  const sets: [string, readonly Candle[]][] = [['walk', withFunding(raw, fundingFor(raw, 2))], ['review 1h', barsOf('1h')], ['shared 4h', seriesOf('4h')]]
  const words = [...new Set(RULES.flatMap(r => [r.enter, ...(r.exit ? [r.exit] : [])]))]
  words.push('macd crosses above macd avg', 'close < bb lower', 'ta.atr(14) > ta.sma(ta.atr(14), 50)', 'ta.highest(high, 20) > ta.lowest(low, 20) * 1.05', 'ta.hma(close, 9) crosses above ta.wma(close, 30)', 'ta.stdev(close, 20) > ta.sma(ta.stdev(close, 20), 30)', 'funding < 0')
  const bad: string[] = []
  const held = new Set<string>()
  for (const [name, cs] of sets) {
    for (const w of words) {
      if (w === 'funding < 0' && name !== 'walk') continue
      const c = cond(w)
      const full = conditionSeries(c, cs)
      const qs = new Set<number>([1, 2, 3, ...Array.from({ length: 25 }, (_, k) => Math.floor(((k + 1) * (cs.length - 1)) / 26)), cs.length - 2, cs.length - 1])
      for (let q = 195; q <= 205; q++) qs.add(q)
      for (const q of qs) if (q >= 0 && q < cs.length && conditionSeries(c, cs.slice(0, q + 1))[q] !== full[q]) bad.push(`${name} ${w} row ${q}`)
      if (full.some(x => x === true)) held.add(w)
    }
  }
  expect(bad).toEqual([])
  // Each condition holds somewhere, so the check above is not of rows that are all false.
  expect(words.filter(w => !held.has(w))).toEqual([])
})
