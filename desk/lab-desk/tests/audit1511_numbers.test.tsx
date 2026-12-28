// Audit of 28 Dec 2026, the numbers: what a rule may know on each candle, what a try costs when it is run again, and
// what is said when a series, funding or an earlier try is not in an answer.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { FUNCS, parseFormula, evalFormula } from '../hooks/formula'
import type { Node } from '../hooks/formula'
import type { Funding } from '../hooks/honest'
import { withFunding } from '../hooks/honest'
import { parseScan } from '../hooks/scan'
import { fundingOn, readsVolume } from '../hooks/register'
import { NOW } from './fixtures'
import { brokers } from './fixtures-brokers'
import { D, H, LATE, LONG, M15, desk, fred, hourly, noisy, outSaid, rowsOf, swing, tried, wave } from './fixtures-nums'
import { BANNED } from './fixtures-t'

const YEAR = 24 * 365 * 100
const HOOK = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/${'0123456789abcdef0123' + 'AbCdEfGhIjKlMnOpQrStUv_-'}`

/** What a candle may know, by hand: the newest payment at or before its close, no older than two hours, in %/yr. */
const byHand = (c: Candle, step: number, rows: readonly Funding[]): number | null => {
  let got: Funding | null = null
  for (const r of rows) if (r.t <= c.t + step && c.t + step - r.t <= 2 * H) got = r
  return got === null ? null : got.rate * YEAR
}

// ---- NUM-1: a rule that reads volume is known by every function that reads it ------------------------------------------

test('NUM-1: every formula function whose value changes with the volume is known as one that reads volume', () => {
  const cs = wave(200, H).map((c, i) => ({ ...c, v: 5 + (i % 7) }))
  const bare = cs.map(c => ({ ...c, v: 0 }))
  let readers = 0
  for (const [fn, args] of Object.entries(FUNCS))
    for (const src of ['close', 'volume']) {
      const text = `${fn}(${args.map(a => (a === 'src' ? src : '5')).join(', ')})`
      const n = parseFormula(text)
      if ('error' in n) throw new Error(`${text}: ${n.error}`)
      const differs = JSON.stringify(evalFormula(n as Node, cs)) !== JSON.stringify(evalFormula(n as Node, bare))
      if (differs) readers++
      if (differs) expect([text, readsVolume([`${text} > 1`])]).toEqual([text, true])
    }
  expect(readers).toBeGreaterThan(10)
  expect(readsVolume(['ta.rsi(close, 14) < 30', undefined])).toBe(false)
})

// ---- NUM-2: funding rules under 1h on Hyperliquid --------------------------------------------------------------------

test('NUM-2: under 1h each candle knows the newest payment at or before its close, by hand; none from after it, none across a gap', () => {
  const t0 = Date.UTC(2026, 10, 1)
  const rate = (h: number) => ((h * 7) % 11) * 1e-6 - 4e-6
  // Paid 40 ms after each hour; hours 9, 10, 11 and 12 were never read.
  const rows: Funding[] = Array.from({ length: 30 }, (_, h) => ({ t: t0 + h * H + LATE, rate: rate(h) })).filter((_, h) => h < 9 || h > 12)
  for (const [iv, step] of [['1m', 60_000], ['5m', 300_000], ['15m', M15]] as const) {
    const cs: Candle[] = Array.from({ length: (28 * H) / step }, (_, i) => ({ t: t0 + i * step, o: 1, h: 1, l: 1, c: 1, v: 1 }))
    const got = fundingOn(cs, { rows }, iv)
    const round = (x: number | null | undefined) => (typeof x === 'number' ? Number(x.toFixed(9)) : null)
    expect(got.map(c => round(c.f))).toEqual(cs.map(c => round(byHand(c, step, rows))))
    // The candle that closes on an hour does not know that hour's payment, 40 ms later; the next one does.
    const per = H / step
    expect([round(got[3 * per - 1]?.f), round(got[3 * per]?.f)]).toEqual([round(rate(2) * YEAR), round(rate(3) * YEAR)])
    // A gap stays unknown once the last payment is two hours old: 08:00 counts until 10:00, and 13:00 is the next.
    expect(got.filter(c => c.f === null).every(c => c.t + step > t0 + 10 * H && c.t + step < t0 + 13 * H + step)).toBe(true)
    expect(got.filter(c => c.f === null).length).toBe(3 * per)
  }
  // At 1h and longer a candle keeps the average of its own hours, as before.
  for (const [iv, step] of [['1h', H], ['4h', 4 * H]] as const) {
    const cs: Candle[] = Array.from({ length: (28 * H) / step }, (_, i) => ({ t: t0 + i * step, o: 1, h: 1, l: 1, c: 1, v: 1 }))
    expect(fundingOn(cs, { rows }, iv)).toEqual(withFunding(cs, rows))
  }
  // Alerts, scans and plots do not read funding at all, so nothing there has this fault.
  expect('error' in parseScan('funding < 0')).toBe(true)
})

const swingRows = (from: number): Funding[] => {
  const out: Funding[] = []
  for (let h = Math.ceil((from - LATE) / H); h * H + LATE < NOW; h++) out.push({ t: h * H + LATE, rate: h % 12 < 6 ? 5e-5 : -1e-5 })
  return out
}

test('NUM-2: /lab-after with a funding cross on 15m finds each cross, the ones hand counting finds', LONG, async ($, on) => {
  const cs = wave(1600, M15)
  const d = await desk($, on, { candles: () => rowsOf(cs, M15), funding: swing })
  const f = cs.map(c => byHand(c, M15, swingRows((cs[0] as Candle).t - 2 * H)))
  let n = 0
  for (let i = 1, next = 0; i + 4 < cs.length; i++) if ((f[i - 1] as number) <= 20 && (f[i] as number) > 20 && i >= next) [n, next] = [n + 1, i + 4]
  expect(n).toBeGreaterThan(30)
  const text = await d.cmd('lab-after', 'btc funding crosses above 20 on 15m ahead 4')
  expect(text).toMatch(new RegExp(`^History: BTC 15m, funding crosses above 20, then 4 candles on\\. ${n} cases from `))
  // Funding is known from the start of the candles, so there is no word on a later start.
  expect(text).not.toMatch(/candles before it don't count/)
})

/** The number of trades in a test's unseen part. */
const unseenOf = (t: string) => Number(/^Unseen \(last 30%[^:]*\): (\d+) trade/m.exec(t)?.[1] ?? NaN)

test('NUM-2: a test on 15m trades a funding rule on every candle, in and out, and pays what it paid', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(wave(1600, M15), M15), funding: swing })
  // Funding is over -100 on every candle, so the second rule is the same rule.
  const plain = await d.cmd('lab-test', 'eth rsi < 45 hold 8 on 15m')
  const known = await d.cmd('lab-test', 'eth rsi < 45 and funding > -100 hold 8 on 15m')
  expect(unseenOf(plain)).toBeGreaterThan(10)
  expect([unseenOf(known), /^Unseen costs: .*$/m.exec(known)?.[0]]).toEqual([unseenOf(plain), /^Unseen costs: .*$/m.exec(plain)?.[0]])
  // A way out on funding too: known on every candle, so it closes at the next one.
  const [byPrice, byFunding] = [await d.cmd('lab-test', 'eth rsi < 45 exit close > 0 on 15m'), await d.cmd('lab-test', 'eth rsi < 45 exit funding > -100 on 15m')]
  expect(unseenOf(byPrice)).toBeGreaterThan(30)
  expect(unseenOf(byFunding)).toBe(unseenOf(byPrice))
})

test('NUM-2: the Swarm on 15m trades a funding rule on every candle', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(wave(1600, M15), M15), funding: swing })
  const swarm = await d.cmd('lab-swarm', 'avax 15m: rsi < 45 hold 8; rsi < 45 and funding > -100 hold 8 fee 0.04')
  const seen = [...swarm.matchAll(/^\d\. rsi < 45(?: and funding > -100)? hold 8[^:]*: (\d+) trades/gm)].map(m => m[1])
  expect(seen.length).toBe(2)
  expect(seen[1]).toBe(seen[0] as string)
})

test('NUM-2: across coins and on the bench a funding rule trades on every candle of 15m too', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(wave(1600, M15), M15), funding: swing })
  const rowOf = async (rule: string) => /^· SUI: (\d+) trades/m.exec(await d.cmd('lab-test', `${rule} across SUI NEAR on 15m`))?.[1]
  const plain = await rowOf('rsi < 45 hold 8')
  expect(Number(plain)).toBeGreaterThan(10)
  expect(await rowOf('rsi < 45 and funding > -100 hold 8')).toBe(plain as string)
  // Two rules on the bench since ten days ago: the same trades, scored on each.
  d.files.set('/data/lab-desk/workshop/bench.json', JSON.stringify(['plain', 'known'].map(name => ({ name, words: `rsi < 45${name === 'known' ? ' and funding > -100' : ''} hold 8 fee 0.045`, coin: 'ARB', interval: '15m', deep: false, since: NOW - 10 * D }))))
  const bench = await d.cmd('lab-workshop', 'check')
  const seen = [...bench.matchAll(/^· (?:plain|known) .*?: (\d+) forward trades/gm)].map(m => m[1])
  expect([seen.length, seen[1]]).toEqual([2, seen[0]])
})

test('NUM-2: the scorecard reads a funding rule on 15m on every candle', LONG, async ($, on) => {
  const alerts = Array.from({ length: 12 }, (_, i) => ({ id: (i + 1).toString(16), at: NOW - 380 * H + i * 25 * H + 30 * 60_000, name: 'Cheap', ticker: 'DOGEUSDT.P', exchange: 'BINANCE', interval: '15m', side: 'long', coin: 'DOGE', symbol: 'DOGE/USD', rule: 'funding crosses above 20' }))
  const d = await desk($, on, { candles: () => rowsOf(wave(1600, M15), M15), funding: swing, feed: () => ({ status: 200, body: { ok: true, alerts } }) })
  await d.cmd('lab-tv', `link ${HOOK}`)
  expect(await d.cmd('lab-tv', 'score cheap')).toMatch(/Backtest of the rule "funding crosses above 20" on the same history, 20 on: median .* over [23]\d cases/)
})

test('NUM-2: a trade under 1h pays each hourly payment it holds through, once', LONG, async ($, on) => {
  const cs = wave(1600, M15)
  const d = await desk($, on, { candles: () => rowsOf(cs, M15), funding: hourly(() => 1e-4) })
  const text = await d.cmd('lab-test', 'sol rsi < 45 hold 8 on 15m')
  const n = unseenOf(text)
  expect(n).toBeGreaterThan(10)
  // Eight quarters are two hours, so two payments of 0.01% a trade.
  expect(text).toMatch(new RegExp(`funding -${(n * 0.02).toFixed(2)}% \\(summed over trades\\)`))
})

// ---- NUM-6: the scorecard's backtest of a rule on VIX, DVOL or open interest -------------------------------------------

/** FRED's daily VIX for the last 90 days: over 25 for three days of every six. */
const alertsOn = (coin: string, interval: string, rule: string, name = 'Fear') => Array.from({ length: 12 }, (_, i) => ({ id: `${[...coin.slice(-4)].map(x => x.charCodeAt(0).toString(16)).join('')}${i.toString(16)}`, at: NOW - 380 * H + i * 25 * H + 30 * 60_000, name, ticker: `${coin}USDT.P`, exchange: 'BINANCE', interval, side: 'long', coin, symbol: `${coin}/USD`, rule }))

test('NUM-6: the scorecard backtests a rule on VIX; with FRED busy it names it and counts no try', LONG, async ($, on) => {
  let isBusy = true
  const get = (url: string) => (url.includes('fred.stlouisfed') ? (isBusy ? { status: 503, text: 'busy' } : { status: 200, text: fred() }) : undefined)
  const d = await desk($, on, { candles: () => rowsOf(wave(1100, H), H), get, feed: () => ({ status: 200, body: { ok: true, alerts: alertsOn('LINK', '1h', 'vix crosses above 25') } }) })
  await d.cmd('lab-tv', `link ${HOOK}`)
  const busy = await d.cmd('lab-tv', 'score fear')
  expect(busy).toMatch(/^ {2}Backtest of the rule "vix crosses above 25": VIX could not be read just now, so nothing is judged yet and no try is counted\.$/m)
  expect(busy).toMatch(/^Next: \/lab-tv score Fear$/m)
  expect(d.store.get('triesTotal')).toBe(undefined)
  expect(busy).not.toMatch(BANNED)
  isBusy = false
  // 1,100 hours are 45 days, so VIX crosses 25 seven or eight times: said as cases, and that is a try.
  const text = await d.cmd('lab-tv', 'score fear')
  expect(text).toMatch(/Backtest of the rule "vix crosses above 25": [78] cases in this history, under 10: no numbers\./)
  expect(text).toMatch(/^Market data: Hyperliquid public API, FRED \(VIX\)$/m)
  expect(d.store.get('triesTotal')).toEqual({ 'LINK 1h': 1 })
  expect(text).not.toMatch(BANNED)
})

test('NUM-6: a rule on open interest where there is none says so, counts no try and points elsewhere', LONG, async ($, on) => {
  const get = (url: string) => (url.includes('bybit') ? { status: 200, text: JSON.stringify({ retCode: 10001, retMsg: 'params error: symbol invalid', result: {} }) } : undefined)
  const d = await desk($, on, { candles: () => rowsOf(wave(1100, H), H), get, feed: () => ({ status: 200, body: { ok: true, alerts: alertsOn('ARB', '1h', 'oi change 24 > 10') } }) })
  await d.cmd('lab-tv', `link ${HOOK}`)
  const text = await d.cmd('lab-tv', 'score fear')
  expect(text).toMatch(/^ {2}Backtest of the rule "oi change 24 > 10" did not run, so no try is counted\. Bybit has no open interest for ARB, so conditions on it find nothing there\.$/m)
  expect(text).toMatch(/^Next: \/lab-tv shows the latest alerts\.$/m)
  expect(d.store.get('triesTotal')).toBe(undefined)
  expect(text).not.toMatch(BANNED)
})

test('NUM-6: a rule on open interest from a 30m chart reads it at the close of each half hour, never ahead', LONG, async ($, on) => {
  const HALF = 1_800_000
  // Bybit: open interest that jumps by half at 00:00 and falls back at 12:00; 200 points a page.
  const oi = (t: number) => (Math.floor(t / (12 * H)) % 2 === 0 ? 150 : 100)
  const get = (url: string) => {
    if (!url.includes('bybit')) return undefined
    const q = new URL(url).searchParams
    const step = { '15min': M15, '30min': HALF, '1h': H }[String(q.get('intervalTime'))] as number
    const [from, to] = [Number(q.get('startTime')), Number(q.get('cursor') || q.get('endTime'))]
    const list: { openInterest: string; timestamp: string }[] = []
    for (let t = Math.floor(Math.min(to, NOW) / step) * step; t >= from && list.length < 200; t -= step) list.push({ openInterest: String(oi(t)), timestamp: String(t) })
    const next = list.length === 200 ? Number(list[199]?.timestamp) - 1 : 0
    return { status: 200, text: JSON.stringify({ retCode: 0, result: { list, nextPageCursor: next >= from && next > 0 ? String(next) : '' } }) }
  }
  // The price jumps in the half hour that ends at 00:00 and falls back in the one that ends at 12:00.
  const rows = Array.from({ length: 800 }, (_, i) => {
    const t = NOW - (800 - i) * HALF
    const at = (x: number) => (Math.floor(x / (12 * H)) % 2 === 0 ? 110 : 100)
    const [o, c] = [at(t), at(t + HALF)]
    return { t, o, h: Math.max(o, c), l: Math.min(o, c), c, v: 10 }
  })
  const d = await desk($, on, { candles: () => rowsOf(rows, HALF), get, feed: () => ({ status: 200, body: { ok: true, alerts: alertsOn('SUI', '30m', 'oi change 1 > 10', 'Jump') } }) })
  await d.cmd('lab-tv', `link ${HOOK}`)
  const text = await d.cmd('lab-tv', 'score jump')
  // Known at the close of 00:00, when the price has jumped already: 0% from there. Known half an hour too early it would
  // have been 10%.
  expect(text).toMatch(/Backtest of the rule "oi change 1 > 10" on the same history, 20 on: median \+?0(?:\.0)?%, up 0% over 1[67] cases/)
})

// ---- NUM-3: Binance's funding kept with a hole in it -----------------------------------------------------------------

const DEEP0 = Date.UTC(2019, 8, 1)
const S8 = 8 * H
const fundName = (coin: string) => `/data/lab-desk/deep/${coin}USDT_funding.json`
/** Binance: daily candles on a slow wave and a settlement of 0.01% every 8 hours but in `off`; `ask` sees each funding page asked. */
const binance = (ask: (start: number) => 'busy' | 'drop' | null = () => null, off: [number, number] = [0, 0]) => (url: string): { status: number; text: string } | undefined => {
  if (!url.includes('fapi.binance.com')) return undefined
  const start = Number(new URL(url).searchParams.get('startTime') ?? 0)
  if (url.includes('/klines')) {
    const rows: unknown[] = []
    for (let t = Math.ceil(start / D) * D; t < NOW && rows.length < 1500; t += D) {
      const at = (x: number) => 100 + 20 * Math.sin(x / D / 25) + 6 * Math.sin(x / D / 4)
      const [o, c] = [at(t), at(t + D)]
      rows.push([t, o.toFixed(3), (Math.max(o, c) + 1).toFixed(3), (Math.min(o, c) - 1).toFixed(3), c.toFixed(3), '10', t + D - 1])
    }
    return { status: 200, text: JSON.stringify(rows) }
  }
  const how = ask(start)
  if (how === 'drop') throw new Error('connection reset')
  if (how === 'busy') return { status: 429, text: '{"code":-1003,"msg":"Too many requests."}' }
  const rows: unknown[] = []
  for (let t = Math.ceil(start / S8) * S8; t < NOW && rows.length < 1000; t += S8) if (t < off[0] || t >= off[1]) rows.push({ symbol: 'X', fundingTime: t, fundingRate: '0.0001' })
  return { status: 200, text: JSON.stringify(rows) }
}
const settledFrom = (from: number, to = NOW) => {
  const out: [number, number][] = []
  for (let t = Math.ceil(from / S8) * S8; t < to; t += S8) out.push([t, 0.0001])
  return out
}
const widest = (text: string | undefined) => {
  const at = (JSON.parse(text ?? '[]') as [number, number][]).map(x => x[0])
  return { from: at[0], hours: Math.max(...at.slice(1).map((t, i) => (t - (at[i] as number)) / H)) }
}
const RULE = 'close < sma 20 exit close > sma 20 on 1d deep'
const costs = (t: string) => /^Unseen costs: .*$/m.exec(t)?.[0] ?? t

test('NUM-3: a funding read back that Binance cuts short leaves no hole: the next ask reads on from there', LONG, async ($, on) => {
  let [pages, how]: [number, 'busy' | 'drop' | null] = [0, 'busy']
  const starts: number[] = []
  // A file from a shorter reach: its settlements begin 400 days ago.
  const kept = { [fundName('XRP')]: JSON.stringify(settledFrom(NOW - 400 * D)), [fundName('NEAR')]: JSON.stringify(settledFrom(NOW - 400 * D)) }
  const d = await desk($, on, { get: binance(start => (starts.push(start), how !== null && ++pages > 2 ? how : null)) }, kept)
  for (const [coin, cut] of [['XRP', 'busy'], ['NEAR', 'drop']] as const) {
    ;[pages, how] = [0, cut]
    const held = await d.cmd('lab-test', `${coin} ${RULE}`)
    expect(held).toMatch(new RegExp(`^Test: Binance was busy partway through ${coin}'s funding, so nothing is judged yet and no try is counted; what came is kept, and the next ask reads on from there\\. Try again in a minute\\.`))
    ;[how, starts.length] = [null, 0]
    const text = await d.cmd('lab-test', `${coin} ${RULE}`)
    // Read on from the end of what came (two pages of 1,000), not from the start again; no hole is left.
    expect([coin, starts[0]]).toEqual([coin, Math.ceil(DEEP0 / S8) * S8 + 1999 * S8 + 1])
    expect([coin, widest(d.files.get(fundName(coin)))]).toEqual([coin, { from: Math.ceil(DEEP0 / S8) * S8, hours: 8 }])
    expect(text).toMatch(/^Unseen \(last 30%/m)
  }
})

test('NUM-3: a file kept with a hole by an older version is filled at the next ask, and the funding is counted', LONG, async ($, on) => {
  const holed = [...settledFrom(DEEP0, DEEP0 + 300 * D), ...settledFrom(NOW - 100 * D)]
  const starts: number[] = []
  const d = await desk($, on, { get: binance(start => (starts.push(start), null)) }, { [fundName('SUI')]: JSON.stringify(holed) })
  const text = await d.cmd('lab-test', `SUI ${RULE}`)
  const whole = await d.cmd('lab-test', `OP ${RULE}`)
  expect(costs(text)).toBe(costs(whole))
  expect(widest(d.files.get(fundName('SUI')))).toEqual({ from: Math.ceil(DEEP0 / S8) * S8, hours: 8 })
  expect(starts[0]).toBeGreaterThan(DEEP0 + 299 * D)
})

test('NUM-3: a gap of Binance\'s own is asked for once a session, not at every ask', LONG, async ($, on) => {
  const gap: [number, number] = [DEEP0 + 500 * D, DEEP0 + 502 * D]
  const starts: number[] = []
  const d = await desk($, on, { get: binance(start => (starts.push(start), null), gap) }, { [fundName('ARB')]: JSON.stringify([...settledFrom(DEEP0, gap[0]), ...settledFrom(gap[1])]) })
  await d.cmd('lab-test', `ARB ${RULE}`)
  expect(starts.length).toBeGreaterThan(0)
  starts.length = 0
  expect(await d.cmd('lab-test', 'ARB close < sma 30 exit close > sma 30 on 1d deep')).toMatch(/^Unseen \(last 30%/m)
  expect(starts).toEqual([])
})

// ---- NUM-4: a try kept at twice a fee of 0.5% or more ----------------------------------------------------------------

const luckOf = (t: string) => /luck alone gives this (.+?) of the time/i.exec(t)?.[1] ?? t

test('NUM-4: a try the Workshop kept at 1.6% is run again at 1.6%, in a test and in the Swarm', LONG, async ($, on) => {
  const d = await desk($, on, { candles: coin => rowsOf(noisy(['SUI', 'NEAR', 'ARB'].includes(coin) ? 0.006 : 0.004), H), funding: hourly(() => 1e-6) })
  const row = (fee: string) => [{ w: `close crosses above ema 4 hold 7 fee ${fee}`, u: 1 }]
  // The same earlier try on three coins with the same candles: at 1.6%, at 0.95% (it loses at both) and at 0.045% (it wins).
  d.store.set('ledger', { 'LINK 1h': row('1.6'), 'XRP 1h': row('0.95'), 'DOGE 1h': row('0.045') })
  const luck = async (coin: string) => luckOf(await d.cmd('lab-test', `${coin} close crosses above sma 6 hold 6 on 1h`))
  const [asKept, loses, wins] = [await luck('LINK'), await luck('XRP'), await luck('DOGE')]
  expect(loses).not.toBe(wins)
  expect(asKept).toBe(loses)
  d.store.set('ledger', { 'SUI 1h': row('1.6'), 'NEAR 1h': row('0.95'), 'ARB 1h': row('0.045') })
  const swarm = async (coin: string) => (await d.cmd('lab-swarm', `${coin} 1h: close crosses above sma 6 hold 6; close crosses above sma 7 hold 6`)).split('\n').filter(l => /^\d\. |luck/i.test(l)).join('\n').replaceAll(coin, 'COIN')
  const [kept, low, cheap] = [await swarm('SUI'), await swarm('NEAR'), await swarm('ARB')]
  expect(low).not.toBe(cheap)
  expect(kept).toBe(low)
  // A fee of 1% or more is still refused where one types it.
  expect(await d.cmd('lab-test', 'LINK rsi < 40 hold 5 fee 1.6 on 1h')).not.toMatch(/^Unseen/m)
})

// ---- NUM-5: a Swarm or Workshop whose older trades run without funding -------------------------------------------------

test('NUM-5: a Swarm and a Workshop card on 1d say from when funding is counted; a stretch it covers says nothing', LONG, async ($, on) => {
  const since = new Date(NOW - 3 * 365 * D).toISOString().slice(0, 10)
  const long = wave(2400, D)
  const short = wave(900, D)
  const d = await desk($, on, { candles: coin => rowsOf(coin === 'LINK' ? short : long, D), funding: hourly(() => 1e-5) })
  const line = `Funding is counted from ${since} on; older trades run without it.`
  const text = await d.cmd('lab-swarm', 'DOGE 1d: rsi > 50 exit rsi < 45; close > sma 20 exit close < sma 20')
  expect(text).toMatch(/^Swarm: 2 rules on DOGE 1d/)
  expect(text.split('\n')).toContain(line)
  expect(text).not.toMatch(BANNED)
  expect(await d.cmd('lab-swarm', 'LINK 1d: rsi > 50 exit rsi < 45; close > sma 20 exit close < sma 20')).not.toContain('Funding is counted')
  await d.tool('chart_workshop', { action: 'card', name: 'climb', rule: 'rsi > 50 exit rsi < 45', coin: 'XRP', interval: '1d', deep: false })
  const card = await d.tool('chart_workshop', { action: 'run', name: 'climb' })
  expect(card).toMatch(/ and funding\./)
  expect(card.split('\n')).toContain(line)
})

// ---- Also seen: earlier tries that can't trade on the candles of this run --------------------------------------------


test('an earlier funding try and a test on Kraken: no word on funding the rule never asked for, and the try is said to be left out', LONG, async ($, on) => {
  const at = { now: NOW }
  const d = await desk($, on, { get: brokers(() => at.now).get, candles: () => rowsOf(noisy(0.004), H), funding: hourly(() => 1e-6), markets: true }, {}, at)
  d.store.set('ledger', { 'ETH 1h': tried('funding < 5 and rsi < 60 hold 5') })
  const text = await d.cmd('lab-test', 'eth kraken close crosses above sma 6 hold 6 on 1h')
  expect(text).toMatch(/^Unseen \(last 30%/m)
  expect(text).not.toMatch(/No funding could be read/)
  expect(text.split('\n')).toContain(outSaid('ETH/USD Kraken 1h'))
  const swarm = await d.cmd('lab-swarm', 'eth kraken 1h: close crosses above sma 6 hold 7; close crosses above sma 9 hold 6')
  expect(swarm).toMatch(/^Swarm: 2 rules on ETH\/USD Kraken 1h/)
  expect(swarm.split('\n')).toContain(outSaid('ETH/USD Kraken 1h'))
  expect(`${text}${swarm}`).not.toMatch(BANNED)
})

test('an earlier try on open interest Bybit does not have is said to be left out: a test, the Swarm and across coins', LONG, async ($, on) => {
  const get = (url: string) => (url.includes('bybit') ? { status: 200, text: JSON.stringify({ retCode: 10001, retMsg: 'params error: symbol invalid', result: {} }) } : undefined)
  const d = await desk($, on, { candles: () => rowsOf(noisy(0.006), H), funding: hourly(() => 1e-6), get })
  d.store.set('ledger', { 'OP 1h': tried('oi change 24 > 10 hold 5'), 'NEAR 1h': tried('oi change 24 > 10 hold 5'), 'SUI 1h': tried('oi change 24 > 10 hold 5') })
  expect((await d.cmd('lab-test', 'OP close crosses above sma 6 hold 6 on 1h')).split('\n')).toContain(outSaid('OP 1h'))
  expect((await d.cmd('lab-swarm', 'NEAR 1h: close crosses above sma 6 hold 6; close crosses above sma 9 hold 6')).split('\n')).toContain(outSaid('NEAR 1h'))
  const across = await d.cmd('lab-test', 'close crosses above sma 6 hold 6 across SUI ARB on 1h')
  expect(across).toMatch(/^· SUI: .*luck alone gives this/m)
  expect(across.split('\n')).toContain(outSaid('SUI 1h'))
  expect(across).not.toContain('earlier try on ARB')
})

test('the Swarm runs an earlier funding or VIX try again with its series, so it is in the luck check', LONG, async ($, on) => {
  const get = (url: string) => (url.includes('fred.stlouisfed') ? { status: 200, text: ['observation_date,VIXCLS', ...Array.from({ length: 200 }, (_, i) => `${new Date(NOW - (200 - i) * D).toISOString().slice(0, 10)},${i % 6 < 3 ? '31.5' : '18.2'}`)].join('\n') } : undefined)
  const d = await desk($, on, { candles: () => rowsOf(noisy(0.006), H), funding: swing, get })
  d.store.set('ledger', { 'LINK 1h': [...tried('funding crosses above 20 hold 5'), ...tried('vix > 25 and rsi < 45 hold 5')] })
  const text = await d.cmd('lab-swarm', 'LINK 1h: close crosses above sma 6 hold 6; close crosses above sma 9 hold 6')
  expect(/^Luck check across all 2 and the 2 earlier tries on LINK 1h \((\d) traded/m.exec(text)?.[1]).toBe('4')
  // Its own rules read neither, so nothing is said of them.
  expect(text).not.toMatch(/Read: VIX|Funding \(%\/yr\)|could not be run again/)
})

test('an earlier try on volume never trades on older candles that carry none, and that is said', LONG, async ($, on) => {
  const at = { now: NOW }
  const d = await desk($, on, { get: brokers(() => at.now).get, candles: () => rowsOf(noisy(0.004), H), funding: hourly(() => 1e-6), markets: true }, {}, at)
  // Kraken's own 720 candles have a volume of 10; the older ones, Coinbase's, are kept with 0. "volume < 5" holds on those alone.
  d.store.set('ledger', { 'kraken:BTC/USD 1h': tried('volume < 5 hold 5') })
  const swarm = await d.cmd('lab-swarm', 'btc kraken 1h: close crosses above sma 6 hold 7; close crosses above sma 9 hold 6')
  expect(swarm.split('\n')).toContain(outSaid('BTC/USD Kraken 1h'))
  d.store.set('ledger', { 'kraken:SOL/USD 1h': tried('volume < 5 hold 5') })
  const text = await d.cmd('lab-test', 'sol kraken close crosses above sma 6 hold 6 on 1h')
  expect(text).toMatch(/^1 earlier try on SOL\/USD Kraken 1h reads volume, which the older candles don't carry, so the luck check counts it from 17 Oct 2026 on and is a little kinder than it should be\.$/m)
  expect(text).not.toMatch(BANNED)
})

test('NUM-6: a rule on open interest on a market says those words are for crypto coins, and counts no try', LONG, async ($, on) => {
  const asked: string[] = []
  const get = (url: string) => (asked.push(url), undefined)
  const d = await desk($, on, { candles: () => rowsOf(wave(1100, H), H), get, markets: true, feed: () => ({ status: 200, body: { ok: true, alerts: alertsOn('xyz:GOLD', '1h', 'oi change 24 > 10', 'Metal') } }) })
  await d.cmd('lab-tv', `link ${HOOK}`)
  await d.cmd('lab-chart', 'gold 1h')
  const text = await d.cmd('lab-tv', 'score metal')
  expect(text).toMatch(/^ {2}Backtest of the rule "oi change 24 > 10" did not run, so no try is counted\. Open interest words are for crypto coins\.$/m)
  expect(d.store.get('triesTotal')).toBe(undefined)
  expect(asked.filter(u => u.includes('open-interest'))).toEqual([])
})

test('NUM-5: a Swarm on a coin with no funding at all says none is counted; on spot, which has none, nothing is said', LONG, async ($, on) => {
  const at = { now: NOW }
  const d = await desk($, on, { get: brokers(() => at.now).get, candles: () => rowsOf(noisy(0.004), H), funding: () => [], markets: true }, {}, at)
  const rules = '1h: close crosses above sma 6 hold 7; close crosses above sma 9 hold 6'
  expect((await d.cmd('lab-swarm', `XRP ${rules}`)).split('\n')).toContain('No funding is counted: Hyperliquid has none for XRP on these candles.')
  const spot = await d.cmd('lab-swarm', `doge kraken ${rules}`)
  expect(spot).toMatch(/^Swarm: 2 rules on DOGE\/USD Kraken 1h/)
  expect(spot).not.toMatch(/funding is counted/i)
})
