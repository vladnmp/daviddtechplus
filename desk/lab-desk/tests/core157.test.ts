// Four promises of the honest test that no other test held: broken on purpose, the whole suite stayed green.
// 1. The luck check takes the market's own drift off. 2. "Nearby settings" never sees the unseen part. 3. A Swarm's
// unseen part starts where its search ends. 4. Open interest is asked from Bybit's USDT perps. Made-up candles, pure.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { readOi } from '../hooks/deep'
import { honestTest, luckLine, parseTest, seededRandom, testText } from '../hooks/honest'
import type { TestResult, TestSpec } from '../hooks/honest'
import { runSwarm, swarmText } from '../hooks/swarm'

const H = 3_600_000

/** A made-up market: each candle moves by `drift(i)` and noise of `sd`. Every 12th candle has a big volume, and the one after it gains `after`. */
function market(n: number, seed: number, sd: number, drift: (i: number) => number, after = 0): Candle[] {
  const rand = seededRandom(seed)
  const out: Candle[] = []
  let p = 100
  for (let i = 0; i < n; i++) {
    const o = p
    const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
    p *= 1 + drift(i) + sd * z + (i % 12 === 6 ? after : 0)
    out.push({ t: i * H, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: i % 12 === 5 ? 10 : 1 })
  }
  return out
}

function spec(enter: string, hold: number): TestSpec {
  const s = parseTest({ enter, hold, fee: 0.045 })
  if ('error' in s) throw new Error(s.error)
  return s
}

const ask = (enter: string, hold: number, c: Candle[]): TestResult => honestTest(spec(enter, hold), { enter }, c, [], 1, { draws: 299 })

test("a rule that only rides a rising market does not beat luck; one that picks its candles there does", () => {
  const rising = market(3000, 9, 0.004, () => 0.0015, 0.01)
  // Always in: it made good money on the unseen part, and all of it is the market's own.
  const rides = ask('close > 0', 5, rising)
  expect(rides.unseen.n).toBeGreaterThan(100)
  expect(rides.unseen.total).toBeGreaterThan(0.5)
  expect(luckLine(rides, 'BTC 1h')).toMatch(/so it does not stand out from luck/)
  expect(luckLine(rides, 'BTC 1h')).not.toMatch(/beats luck/)
  expect(rides.luck?.p ?? 0).toBeGreaterThan(0.5)
  // The check is not deaf: a rule that is in only before the good candles stands out on the same candles.
  const picks = ask('volume > 5', 1, rising)
  expect(luckLine(picks, 'BTC 1h')).toMatch(/so it beats luck/)
})

test('the nearby settings are read on the seen part only: what the unseen part does changes nothing in them', () => {
  const N = 2000
  const cut = 1400
  // The same seen part, falling; then one unseen part that goes nowhere and one that shoots up.
  const flat = market(N, 5, 0.004, i => (i < cut ? -0.002 : 0))
  const up = market(N, 5, 0.004, i => (i < cut ? -0.002 : 0.006))
  const a = ask('close > open', 10, flat)
  const b = ask('close > open', 10, up)
  expect(a.cut).toBe(cut)
  expect(b.unseen.total).toBeGreaterThan(a.unseen.total + 1)
  expect(b.near).toEqual(a.near)
  expect(b.near.tried).toBeGreaterThan(2)
  expect(b.near.positive).toBe(0)
  const said = (r: TestResult) => testText(r, 'BTC', '1h', 0).split('\n').find(l => /^Nearby settings/.test(l)) ?? 'not said'
  expect(said(b)).toBe(said(a))
  expect(said(b)).toContain(`0 of ${b.near.tried}`)
})

test("a Swarm's unseen part starts where its search ended", () => {
  const c = market(4000, 11, 0.006, () => 0, 0.02)
  const x = runSwarm([spec('volume > 5', 1), spec('rsi < 30', 6), spec('rsi > 70', 6)], c, [], 199)
  const best = x.rows[0]
  expect(best?.survives).toBe(true)
  const seen = best?.seen.trades ?? []
  const unseen = best?.unseen?.trades ?? []
  expect(seen.length).toBeGreaterThan(100)
  // The search never looked past the seal, and the unseen part holds no trade from before it.
  expect(Math.max(...seen.map(t => t.j))).toBeLessThan(x.cut)
  expect(Math.min(...unseen.map(t => t.i))).toBeGreaterThanOrEqual(x.cut)
  expect(Math.min(...unseen.map(t => t.t))).toBeGreaterThanOrEqual(x.cutT)
  // One trade every 12 candles: the number the member reads is that of the last 30%.
  expect(Math.abs(unseen.length - (c.length - x.cut) / 12)).toBeLessThanOrEqual(1)
  const line = swarmText(x, 'BTC', '1h', 'Hyperliquid', []).split('\n').find(l => l.startsWith('· volume > 5'))
  expect(line).toContain(`: ${unseen.length} trades`)
})

test('open interest is asked from Bybit as a USDT perp, the only kind it knows BTCUSDT as', async () => {
  const asked: URL[] = []
  // Bybit's own way: another category is refused in words, with a 200.
  const bybit = async (url: string) => {
    const u = new URL(url)
    asked.push(u)
    const [category, symbol, startTime] = ['category', 'symbol', 'startTime'].map(k => u.searchParams.get(k))
    if (category !== 'linear' && category !== 'inverse') return JSON.stringify({ retCode: 10001, retMsg: 'Illegal category', result: {} })
    if (category !== 'linear' || symbol !== 'BTCUSDT') return JSON.stringify({ retCode: 10001, retMsg: 'params error: symbol invalid', result: {} })
    return JSON.stringify({ retCode: 0, retMsg: 'OK', result: { category, symbol, list: [{ openInterest: '51000', timestamp: startTime }], nextPageCursor: '' } })
  }
  // Six slices side by side, each one answered; one side of each contract is counted.
  const rows = await readOi(bybit, 'BTCUSDT', '1h', 0, 600 * H)
  expect(rows).toEqual([0, 100, 200, 300, 400, 500].map(h => ({ t: h * H, v: 25_500 })))
  for (const u of asked) {
    expect(`${u.origin}${u.pathname}`).toBe('https://api.bybit.com/v5/market/open-interest')
    expect(u.searchParams.get('category')).toBe('linear')
    expect(u.searchParams.get('intervalTime')).toBe('1h')
  }
})
