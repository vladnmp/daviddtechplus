// Fees (1.4.9): each coin's and market's own Hyperliquid fee by default, /lab-fee to set the member's own, and tests,
// across and the Swarm on markets (Hyperliquid's own candles and funding; no deep, no open interest words there).
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { FEE_DEFAULT } from '../hooks/honest'
import { parseMarket } from '../hooks/data'
import { HL_FEE_PCT, feeTimesOf, feeWords, marketFeePct } from '../hooks/markets'
import { SWARM_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { BAND, NOW, XYZ_FIXTURE, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const D = 24 * H

/** $.store, readable by the test. */
function world(on: On, start: Record<string, unknown> = {}) {
  const store = new Map(Object.entries(start))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('fs.write', () => ({ value: undefined }))
  return { store }
}

/** Hourly funding rows from `start` to NOW, 500 a page, for any coin or market. */
const funding = (coin: string, start: number) => {
  const rows: Record<string, unknown>[] = []
  for (let t = Math.ceil(start / H) * H; t < NOW && rows.length < 500; t += H) rows.push({ coin, fundingRate: '0.0000125', premium: '0', time: t })
  return rows
}

/** The ledger's words for one coin and interval: what the luck check runs again. */
const ledgerWords = (store: Map<string, unknown>, where: string) => ((store.get('ledger') as Record<string, { w: string }[]> | undefined)?.[where] ?? []).map(r => r.w)

const settle = async ($: Engine) => {
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
}

test('the fee rule: a market\'s factor from its row, the tier fee times it, and Hyperliquid\'s base fee is the test default', () => {
  expect(HL_FEE_PCT / 100).toBe(FEE_DEFAULT)
  expect(feeTimesOf({ deployerFeeScale: '1.0' })).toBe(2)
  expect(feeTimesOf({ deployerFeeScale: '0.5' })).toBe(1.5)
  expect(feeTimesOf({ deployerFeeScale: 1, growthMode: 'enabled' })).toBe(0.2)
  expect(feeTimesOf({ deployerFeeScale: '1.0', growthMode: 'disabled' })).toBe(2)
  // A fee is never guessed: no scale, a bad one or none at all is no factor.
  expect(feeTimesOf({})).toBe(null)
  expect(feeTimesOf({ deployerFeeScale: '' })).toBe(null)
  expect(feeTimesOf({ deployerFeeScale: '-1' })).toBe(null)
  expect(feeTimesOf(null)).toBe(null)
  expect(marketFeePct('BTC', undefined)).toBe(0.045)
  expect(marketFeePct('BTC', undefined, 0.035)).toBe(0.035)
  expect(marketFeePct('xyz:GOLD', { feeTimes: 2 })).toBe(0.09)
  expect(marketFeePct('xyz:NVDA', { feeTimes: 0.2 })).toBe(0.009)
  expect(marketFeePct('xyz:GOLD', { feeTimes: 2 }, 0.035)).toBe(0.07)
  expect(marketFeePct('xyz:GOLD', undefined)).toBe(null)
  expect(marketFeePct('xyz:GOLD', {})).toBe(null)
  expect([feeWords(0.045), feeWords(0.09), feeWords(0.009), feeWords(0.05)]).toEqual(['0.045%', '0.09%', '0.009%', '0.05%'])
  // The markets read keeps each market's factor; crypto coins have none.
  const m = parseMarket([{ universe: [{ name: 'BTC', szDecimals: 5 }] }, [{ markPx: '1', prevDayPx: '1', funding: '0', openInterest: '1', dayNtlVlm: '1' }]], NOW)
  expect(m?.coins.BTC?.feeTimes).toBe(undefined)
  const x = parseMarket(XYZ_FIXTURE, NOW)
  expect(x?.coins['xyz:GOLD']?.feeTimes).toBe(2)
  expect(x?.coins['xyz:SP500']?.feeTimes).toBe(0.2)
  expect(x?.coins.PLAIN?.feeTimes).toBe(undefined)
})

test('/lab-fee in its four forms: the fees used, 0.035 sets yours, gold 0.05 one market\'s, reset goes back', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run(typed('lab-fee', args))).text ?? ''
  expect(await run('')).toBe(
    [
      "Fees the tests use, a side (Hyperliquid's own; you have set none):",
      '· Crypto coins: 0.045%',
      '· Markets, each by its own rule: Gold 0.09%, S&P 500 0.009%',
      '· Other brokers: Kraken 0.8%, Coinbase 0.9%, Binance 0.05%, Bybit 0.055%; what a new account pays, unless yours',
      "A fee in the ask (fee 0.02) wins over these; deep runs pay Binance's 0.05%.",
      'Next: /lab-fee 0.035 sets your own, if Hyperliquid charges you less.',
    ].join('\n'),
  )
  expect(await run('0.035')).toBe("Your fee is set: 0.035% a side on crypto coins. Markets scale it by their own rule: Gold 0.07%, S&P 500 0.007%. Tests, the Swarm and the Workshop use it from now on, kept by the desk on this PC; runs on years of Binance candles (the Workshop's usual on crypto) pay Binance's 0.05%.\nNext: /lab-test rsi < 40 hold 10 runs a test with it.")
  expect(store.get('fees')).toEqual({ tier: 0.035, coins: {} })
  expect(await run('gold 0.05')).toBe("Gold's fee is set: 0.05% a side for every test on Gold. Other coins and markets keep theirs.\nNext: /lab-fee shows the fees the tests use.")
  expect(store.get('fees')).toEqual({ tier: 0.035, coins: { 'xyz:GOLD': 0.05 } })
  expect(await run('')).toBe(
    [
      "Fees the tests use, a side (yours where set, else Hyperliquid's):",
      '· Crypto coins: 0.035% (yours)',
      "· Markets, your fee scaled by each one's rule: S&P 500 0.007%, EUR/USD 0.007%",
      '· Other brokers: Kraken 0.8%, Coinbase 0.9%, Binance 0.05%, Bybit 0.055%; what a new account pays, unless yours',
      '· Set one by one: Gold 0.05%',
      "A fee in the ask (fee 0.02) wins over these; deep runs pay Binance's 0.05%.",
      "/lab-fee reset goes back to Hyperliquid's fees.",
      'Next: /lab-test rsi < 40 hold 10 runs a test with yours.',
    ].join('\n'),
  )
  await run('sp500 0.01')
  const both = await run('')
  expect(both).toContain("· Markets, your fee scaled by each one's rule: EUR/USD 0.007%, NVDA 0.007%")
  expect(both).toContain('· Set one by one: Gold 0.05%, S&P 500 0.01%')
  expect(both).not.toContain('could not be had')
  // On a market's chart, that market is the one named.
  await $.command.run(typed('lab-chart', 'nvda 1h'))
  expect(await run('')).toContain("· Markets, your fee scaled by each one's rule: NVDA 0.007%\n")
  expect(await run('reset')).toBe("Back to Hyperliquid's fees: 0.045% a side on crypto coins, and each market by its own rule (NVDA 0.009%). Your own fees are gone.\nNext: /lab-fee shows them.")
  expect(store.has('fees')).toBe(false)
  expect(await run('reset')).toBe("Back to Hyperliquid's fees: 0.045% a side on crypto coins, and each market by its own rule (NVDA 0.009%). You had set none.\nNext: /lab-fee shows them.")
  // The help names it.
  expect((await $.command.run(typed('lab', 'help all'))).text ?? '').toContain('/lab-fee: the fees the tests use')
})

test('/lab-fee takes "%", a name before or after the fee and names of several words; out of range or unknown is one line, nothing saved', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run(typed('lab-fee', args))).text ?? ''
  expect(await run('5')).toBe("A fee a side is between 0 and 1%, so 5% can't be right.\nNext: /lab-fee 0.035 sets yours to 0.035% a side.")
  expect(await run('gold 1%')).toBe("A fee a side is between 0 and 1%, so 1% can't be right.\nNext: /lab-fee gold shows its fee now.")
  expect(await run('-0.01')).toBe("A fee a side is between 0 and 1%, so -0.01% can't be right.\nNext: /lab-fee 0.035 sets yours to 0.035% a side.")
  expect(await run('NOPE 0.02')).toBe('No Hyperliquid perp or market named NOPE.\nNext: /lab-fee shows the fees the tests use.')
  expect(store.has('fees')).toBe(false)
  expect(await run('0.03%')).toContain('Your fee is set: 0.03% a side on crypto coins.')
  expect(await run('0.05 gold')).toContain("Gold's fee is set: 0.05% a side")
  expect(await run('s&p 500 0.01%')).toContain("S&P 500's fee is set: 0.01% a side")
  expect(await run('eth 0')).toContain("ETH's fee is set: 0% a side")
  expect(store.get('fees')).toEqual({ tier: 0.03, coins: { 'xyz:GOLD': 0.05, 'xyz:SP500': 0.01, ETH: 0 } })
  expect(await run('0.035')).toContain('Fees you set one by one stay: Gold 0.05%, S&P 500 0.01%, ETH 0%.')
  expect(await run('gold')).toBe('Tests on Gold pay 0.05% a side (your fee for Gold, set with /lab-fee). /lab-fee gold reset removes your own.\nNext: /lab-fee shows the fees the tests use.')
  expect(await run('gold reset')).toBe("Gold's own fee is gone. Tests on Gold pay 0.07% a side (your fee set with /lab-fee, scaled by Gold's own rule).\nNext: /lab-fee shows the fees the tests use.")
  expect(await run('nvda')).toBe("Tests on NVDA pay 0.007% a side (your fee set with /lab-fee, scaled by NVDA's own rule).\nNext: /lab-fee shows the fees the tests use.")
  expect(await run('btc')).toBe('Tests on BTC pay 0.035% a side (your fee, set with /lab-fee).\nNext: /lab-fee shows the fees the tests use.')
  expect(store.get('fees')).toEqual({ tier: 0.035, coins: { 'xyz:SP500': 0.01, ETH: 0 } })
  // A fee saved by hand out of range is not used.
  store.set('fees', { tier: 5, coins: { BTC: 'x', SOL: 0.02 } })
  expect(await run('btc')).toBe("Tests on BTC pay 0.045% a side (Hyperliquid's fee for BTC).\nNext: /lab-fee shows the fees the tests use.")
  expect(await run('sol')).toContain('Tests on SOL pay 0.02% a side (your fee for SOL, set with /lab-fee).')
})

test('/lab-fee with the markets read down: a market\'s fee waits and nothing is saved; a crypto coin\'s still sets', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run(typed('lab-fee', args))).text ?? ''
  expect(await run('gold 0.05')).toBe("The markets read could not be had just now, so Gold's fee can't be set. Try again in a minute.\nNext: /lab-fee gold 0.05")
  expect(await run('s&p 500')).toBe("The markets read could not be had just now, so S&P 500's fee can't be shown. Try again in a minute.\nNext: /lab-fee s&p 500")
  expect(store.has('fees')).toBe(false)
  expect(await run('')).toContain('· Markets: The markets read could not be had just now, so their fees show in a minute.')
  expect(await run('btc 0.03')).toContain("BTC's fee is set: 0.03% a side")
  expect(store.get('fees')).toEqual({ coins: { BTC: 0.03 } })
})

test('fee order on a test: asked, then your own for that coin, then your fee, then Hyperliquid\'s; the Next line keeps a fee only when asked', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const test1 = async (enter: string, fee?: number) => String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'ETH', interval: '1h', enter, exit: 'rsi > 55', mark: false, ...(fee !== undefined ? { fee } : {}) } as never)).result ?? '')
  const hl = await test1('rsi < 50')
  expect(hl).toMatch(/^Test: ETH 1h on Hyperliquid, .*\. Fee 0\.045% a side \(Hyperliquid's fee for ETH\), funding/)
  await $.command.run(typed('lab-fee', '0.07'))
  const tier = await test1('rsi < 45')
  expect(tier).toContain("Fee 0.07% a side (your fee, set with /lab-fee), funding")
  expect(tier).not.toMatch(/^Next: .*fee 0\.07/m)
  await $.command.run(typed('lab-fee', 'eth 0.02'))
  const own = await test1('rsi < 40')
  expect(own).toContain('Fee 0.02% a side (your fee for ETH, set with /lab-fee), funding')
  const asked = await test1('rsi < 35', 0.01)
  expect(asked).toContain('Fee 0.01% a side (as asked), funding')
  // Asked as a word with "%", the fee said is the fee paid: the same costs as the number.
  const word = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'ETH', interval: '1h', enter: 'rsi < 35', exit: 'rsi > 55', fee: '0.01%', mark: false } as never)).result ?? '')
  expect(word).toContain('Fee 0.01% a side (as asked), funding')
  expect(word.match(/^Unseen costs: .*$/m)?.[0]).toBe(asked.match(/^Unseen costs: .*$/m)?.[0])
  // A fee of 1% or more in the ask is not a fee a test takes: it is said back, and nothing runs in its place.
  expect(await test1('rsi < 30', 2)).toMatch(/^Test: a fee a side is between 0 and 1%, so 2% can't be right\. Nothing ran, so no try is counted\./)
  // The ledger keeps each try with the fee it paid, so the luck check runs it again the same; the refused one is no try.
  expect(ledgerWords(store, 'ETH 1h')).toEqual(['rsi < 50 exit rsi > 55 fee 0.045', 'rsi < 45 exit rsi > 55 fee 0.07', 'rsi < 40 exit rsi > 55 fee 0.02', 'rsi < 35 exit rsi > 55 fee 0.01'])
  await settle($)
})

test('a saved fee reaches the test exactly as the same fee typed', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ask = async (fee?: number) => String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'SOL', interval: '1h', enter: 'rsi < 48', exit: 'rsi > 56', mark: false, ...(fee !== undefined ? { fee } : {}) } as never)).result ?? '')
  await $.command.run(typed('lab-fee', 'sol 0.03'))
  const saved = await ask()
  const typedFee = await ask(0.03)
  const body = (t: string) => t.split('\nNext:')[0] ?? ''
  expect(body(saved)).toContain('Fee 0.03% a side (your fee for SOL, set with /lab-fee)')
  expect(body(saved).replace('(your fee for SOL, set with /lab-fee)', '(as asked)')).toBe(body(typedFee))
  await settle($)
})

/** Binance's klines and funding, a steady made-up walk up to NOW. */
function binance(url: string): { status: number; text: string } | undefined {
  const q = new URL(url)
  const start = Number(q.searchParams.get('startTime') ?? 0)
  if (q.pathname.endsWith('/klines')) {
    const rows: unknown[] = []
    for (let t = Math.max(Math.ceil(start / H) * H, NOW - 3000 * H); t < NOW && rows.length < 1500; t += H) {
      const k = t / H
      const o = 30_000 + 2_000 * Math.sin(k / 50) + 300 * Math.sin(k / 3)
      const c = o + 120 * Math.sin(k * 1.7)
      rows.push([t, String(o), String(Math.max(o, c) + 50), String(Math.min(o, c) - 50), String(c), '10', t + H - 1])
    }
    return { status: 200, text: JSON.stringify(rows) }
  }
  if (q.pathname.endsWith('/fundingRate')) {
    const rows: unknown[] = []
    for (let t = Math.max(Math.ceil(start / (8 * H)) * 8 * H, NOW - 3000 * H); t < NOW && rows.length < 1000; t += 8 * H) rows.push({ symbol: 'BTCUSDT', fundingTime: t, fundingRate: '0.0001' })
    return { status: 200, text: JSON.stringify(rows) }
  }
  return undefined
}

test('deep keeps Binance\'s 0.05% over a fee you set, unless the ask gives one', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { get: binance })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-fee', '0.03'))
  await $.command.run(typed('lab-fee', 'btc 0.02'))
  const deep = (await $.command.run(typed('lab-test', 'rsi < 30 exit rsi > 50 on 1h deep'))).text ?? ''
  expect(deep).toMatch(/^Test: BTC 1h on Binance, .*\. Fee 0\.05% a side \(Binance's fee\)/)
  const asked = (await $.command.run(typed('lab-test', 'rsi < 32 exit rsi > 50 fee 0.01 on 1h deep'))).text ?? ''
  expect(asked).toContain("Fee 0.01% a side (as asked)")
  const swarm = String((await $.tool.call({ tool: SWARM_TOOL_NAME, coin: 'BTC', interval: '1h', deep: true, rules: ['rsi < 34 hold 8', 'rsi > 66 hold 8 short'], mark: false } as never)).result ?? '')
  expect(swarm.split('\n')[1]).toBe("Fee: 0.05% a side (Binance's fee).")
  await settle($)
})

test('a test on Gold runs on Hyperliquid\'s own candles and funding, pays Gold\'s fee and never says xyz:', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { markets: true, candles: () => candlesFixture(400), funding })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const t = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'gold', interval: '1h', enter: 'rsi < 50 and funding > 0', exit: 'rsi > 55', mark: false } as never)).result ?? '')
  expect(t).toMatch(/^Test: Gold 1h on Hyperliquid, long, .*\. Fee 0\.09% a side \(Hyperliquid's fee for Gold\), funding from \d{4}-\d\d-\d\d on\./)
  expect(t).toMatch(/^Next: /m)
  expect(t).not.toMatch(/xyz:|\bdeep\b|Binance/)
  expect(w.requests.some(b => b.includes('fundingHistory') && b.includes('"coin":"xyz:GOLD"'))).toBe(true)
  // Kept by the exact name, so a later test on Gold counts it.
  expect(ledgerWords(store, 'xyz:GOLD 1h')).toEqual(['rsi < 50 and funding > 0 exit rsi > 55 fee 0.09'])
  const again = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'Gold', interval: '1h', enter: 'rsi < 45', exit: 'rsi > 55', mark: false } as never)).result ?? '')
  expect(again).toMatch(/2 tries on Gold 1h so far/)
  await settle($)
})

test('deep and open interest words on a market are refused in one line before anything is read or counted', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { markets: true, candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const deep = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'gold', enter: 'rsi < 30', hold: 6, deep: true, mark: false } as never)).result ?? '')
  expect(deep).toBe('Gold has no years of history: Binance, where they come from, has no such market.\nNext: ask Claude "the same on Gold without deep"')
  const oi = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'S&P 500', enter: 'oi change 24 > 10', hold: 6, mark: false } as never)).result ?? '')
  expect(oi).toBe("Open interest words are for crypto coins, so a test on S&P 500 can't read them.\nNext: ask Claude \"the same rule on S&P 500 without the open interest part\"")
  const swarm = String((await $.tool.call({ tool: SWARM_TOOL_NAME, coin: 'nvda', deep: true, rules: ['rsi < 30 hold 10', 'rsi > 70 hold 6 short'], mark: false } as never)).result ?? '')
  expect(swarm).toBe('NVDA has no years of history: Binance, where they come from, has no such market.\nNext: ask Claude "the same on NVDA without deep"')
  // Only open interest rules: too few to run, said with what works there.
  const oiSwarm = String((await $.tool.call({ tool: SWARM_TOOL_NAME, coin: 'nvda', interval: '1h', rules: ['oi change 24 > 10 hold 12 short', 'rsi < 30 hold 10'], mark: false } as never)).result ?? '')
  expect(oiSwarm).toBe('Swarm: only 1 rule on NVDA 1h, 2 needed. Left out on NVDA (open interest words are for crypto coins): oi change 24 > 10 hold 12 short.\nNext: ask Claude "a swarm on NVDA 1h with rules on price and indicators"')
  expect(w.requests.some(b => b.includes('candleSnapshot'))).toBe(false)
  expect([...store.keys()].filter(k => /tries|ledger/i.test(k))).toEqual([])
})

test('the Swarm on a market: its fee under the first line, open interest rules left out and said, no deep in the hints', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(400), funding })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const rules = ['rsi < 30 hold 10', 'ema 20 crosses above ema 50 hold 24', 'oi change 24 > 10 hold 12 short', 'rsi > 70 hold 6 short fee 0.02', 'funding > 0 hold 8']
  const s = String((await $.tool.call({ tool: SWARM_TOOL_NAME, coin: 'S&P 500', interval: '1h', rules, mark: false } as never)).result ?? '')
  const lines = s.split('\n')
  expect(lines[0]).toMatch(/^Swarm: 4 rules on S&P 500 1h on Hyperliquid/)
  expect(lines[1]).toBe("Fee: 0.009% a side (Hyperliquid's fee for S&P 500), unless a rule gives its own.")
  expect(s).toContain('Left out on S&P 500 (open interest words are for crypto coins): oi change 24 > 10 hold 12 short.')
  expect(s).not.toMatch(/xyz:|\bdeep\b|Binance/)
  // Each rule kept with the fee it paid: the market's own, or the one it gave.
  const kept = ledgerWords(store, 'xyz:SP500 1h')
  expect(kept).toContain('rsi < 30 hold 10 fee 0.009')
  expect(kept).toContain('rsi > 70 hold 6 short fee 0.02')
  // With your fee set, the Swarm says so; with every rule giving one, it says that.
  await $.command.run(typed('lab-fee', '0.05'))
  const mine = String((await $.tool.call({ tool: SWARM_TOOL_NAME, coin: 'S&P 500', interval: '1h', rules: ['rsi < 31 hold 10', 'rsi > 69 hold 6 short'], mark: false } as never)).result ?? '')
  expect(mine.split('\n')[1]).toBe("Fee: 0.01% a side (your fee set with /lab-fee, scaled by S&P 500's own rule).")
  const given = String((await $.tool.call({ tool: SWARM_TOOL_NAME, coin: 'S&P 500', interval: '1h', fee: 0.02, rules: ['rsi < 32 hold 10', 'rsi > 68 hold 6 short'], mark: false } as never)).result ?? '')
  expect(given.split('\n')[1]).toBe('Fee: as each rule gives it.')
  await settle($)
})

test('across mixes coins and markets, each paying its own fee, said in the first line', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(400), funding, get: binance })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const across = async (enter: string, extra: Record<string, unknown> = {}) => String((await $.tool.call({ tool: TEST_TOOL_NAME, coins: ['HYPE', 'gold', 'nope'], interval: '4h', enter, exit: 'rsi > 55', ...extra } as never)).result ?? '')
  const hl = await across('rsi < 50')
  expect(hl).toMatch(/^Test across 3 coins on 4h: long, enter when rsi < 50, exit when rsi > 55\. Each coin's own fee a side \(HYPE 0\.045%, Gold 0\.09%: Hyperliquid's\) and its real funding\./)
  expect(hl).toMatch(/^· HYPE: /m)
  expect(hl).toMatch(/^· Gold: /m)
  expect(hl).toMatch(/^· NOPE: no Hyperliquid perp by that name\.$/m)
  // No chart open: a typed test would run on BTC, so the Next line asks for a coin that was tested.
  expect(hl).toContain('Next: ask Claude "test rsi < 50 exit rsi > 55 on HYPE 4h"')
  expect(hl).not.toMatch(/xyz:/)
  expect(ledgerWords(store, 'HYPE 4h')).toEqual(['rsi < 50 exit rsi > 55 fee 0.045'])
  expect(ledgerWords(store, 'xyz:GOLD 4h')).toEqual(['rsi < 50 exit rsi > 55 fee 0.09'])
  await $.command.run(typed('lab-fee', '0.035'))
  await $.command.run(typed('lab-fee', 'hype 0.01'))
  expect(await across('rsi < 45')).toContain("Each coin's own fee a side (HYPE 0.01%, Gold 0.07%: yours, set with /lab-fee) and its real funding.")
  await $.command.run(typed('lab-fee', 'hype reset'))
  await $.command.run(typed('lab-fee', 'reset'))
  await $.command.run(typed('lab-fee', 'gold 0.06'))
  expect(await across('rsi < 42')).toContain("Each coin's own fee a side (HYPE 0.045%, Gold 0.06%: yours from /lab-fee where set, else Hyperliquid's) and its real funding.")
  const asked = await across('rsi < 40', { fee: 0.02 })
  expect(asked).toContain("Fee 0.02% a side (as asked) and each coin's real funding.")
  expect(asked).toContain('Next: ask Claude "test rsi < 40 exit rsi > 55 fee 0.02 on HYPE 4h"')
  // Deep on a market chart: the market's row says why, and the Next line opens a coin first.
  await $.command.run(typed('lab-chart', 'gold 4h'))
  const deep = String((await $.tool.call({ tool: TEST_TOOL_NAME, coins: ['HYPE', 'gold'], interval: '4h', enter: 'rsi < 38', exit: 'rsi > 55', deep: true } as never)).result ?? '')
  expect(deep).toMatch(/^· Gold: no years of history: Binance has no such market\.$/m)
  expect(deep).toContain('open it, then /lab-test rsi < 38 exit rsi > 55 fee 0.05 on 4h deep.\nNext: /lab-chart HYPE 4h')
  // Open interest words: the market's row says why, the coin still runs.
  const oi = await across('oi change 24 > 10', { hold: 6, exit: undefined })
  expect(oi).toMatch(/^· Gold: open interest words are for crypto coins\.$/m)
  await settle($)
})

test('with the markets read down a market waits: a test on a market chart, across and a fee that can\'t be read; nothing is counted', { timeoutMs: 20000 }, async ($, on) => {
  const opts: { markets: boolean; isXyzDown: boolean; candles: () => Record<string, unknown>[]; xyzBody?: () => string | undefined } = { markets: true, isXyzDown: false, candles: () => candlesFixture(400) }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-chart', 'gold 15m'))).text).toContain('Gold 15m chart open')
  opts.isXyzDown = true
  await clock.advance(70_000)
  const t = (await $.command.run(typed('lab-test', 'rsi < 30 hold 6'))).text ?? ''
  expect(t).toBe("The markets read could not be had just now, so Gold can't be tested yet. Try again in a minute.\nNext: /lab-test rsi < 30 hold 6")
  const s = (await $.command.run(typed('lab-swarm', 'rsi < 30 hold 10; rsi > 70 hold 6 short'))).text ?? ''
  expect(s).toBe("The markets read could not be had just now, so Gold can't be tested yet. Try again in a minute.\nNext: ask Claude \"try that again\"")
  const a = String((await $.tool.call({ tool: TEST_TOOL_NAME, coins: ['SOL', 'gold'], interval: '15m', enter: 'rsi < 50', exit: 'rsi > 55' } as never)).result ?? '')
  expect(a).toMatch(/^· Gold: the markets read could not be had just now; ask again in a minute\.$/m)
  expect(a).toMatch(/^· SOL: /m)
  expect(Object.keys((store.get('ledger') as Record<string, unknown> | undefined) ?? {})).toEqual(['SOL 15m'])
  // Back up, but Gold's row has no fee scale: its fee is never guessed.
  opts.isXyzDown = false
  opts.xyzBody = () => JSON.stringify([{ ...XYZ_FIXTURE[0], universe: XYZ_FIXTURE[0].universe.map(u => (u.name === 'xyz:GOLD' ? { name: 'xyz:GOLD', szDecimals: 4 } : u)) }, XYZ_FIXTURE[1]])
  await clock.advance(70_000)
  const f = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'gold', interval: '15m', enter: 'rsi < 30', hold: 6 } as never)).result ?? '')
  expect(f).toBe("Hyperliquid's fee for Gold could not be read just now, so Gold can't be tested yet. Try again in a minute.\nNext: ask Claude \"try that again\"")
  expect(Object.keys((store.get('ledger') as Record<string, unknown> | undefined) ?? {})).toEqual(['SOL 15m'])
  // A fee in the ask runs: the fee is the member's, not guessed.
  const asked = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'gold', interval: '15m', enter: 'rsi < 30', hold: 6, fee: 0.02, mark: false } as never)).result ?? '')
  expect(asked).toContain('Fee 0.02% a side (as asked)')
  expect(Object.keys((store.get('ledger') as Record<string, unknown> | undefined) ?? {})).toEqual(['SOL 15m', 'xyz:GOLD 15m'])
  await settle($)
})

test('Gold on 1d with about 350 candles reads sensibly: a shorter interval, never "deep"', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(350) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const t = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'gold', interval: '1d', enter: 'rsi < 40', exit: 'rsi > 60', mark: false } as never)).result ?? '')
  expect(t).toMatch(/^Test: Gold 1d on Hyperliquid/)
  expect(t).toContain("Fee 0.09% a side (Hyperliquid's fee for Gold)")
  expect(t).not.toMatch(/\bdeep\b|Binance|xyz:/)
  expect(t).toMatch(/^Shorter candles give more trades \(each change counts as a try\)\.\nNext: ask Claude "test rsi < 40 exit rsi > 60 on Gold 4h"$/m)
  const s = String((await $.tool.call({ tool: SWARM_TOOL_NAME, coin: 'gold', interval: '1d', rules: ['rsi < 30 hold 5', 'rsi > 70 hold 5 short', 'ema 20 crosses above ema 50 hold 10'], mark: false } as never)).result ?? '')
  const slow = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'gold', interval: '1d', enter: 'close > ema 200', hold: 5, mark: false } as never)).result ?? '')
  expect(slow).toMatch(/^Test: Gold 1d on Hyperliquid, long, enter when close > ema 200, exit after 5 candles\.\nNot run: its averages take \d+ candles to settle, so this test needs at least \d+ candles and \d+ were read\. A shorter average needs fewer; a shorter interval reads more candles\.\nNothing ran, so no try is counted\.$/)
  const slowAcross = String((await $.tool.call({ tool: TEST_TOOL_NAME, coins: ['gold', 'sp500'], interval: '1d', enter: 'close > ema 200', hold: 5 } as never)).result ?? '')
  expect(slowAcross).toMatch(/^· Gold: not run, its averages take \d+ candles to settle/m)
  expect(`${slow}${slowAcross}`).not.toMatch(/\bdeep\b|Binance|xyz:/)
  // The slow averages need more 1d candles than Gold has: left out and said, the rest run.
  expect(s).toMatch(/^Swarm: 2 rules on Gold 1d on Hyperliquid/)
  expect(s).toContain('Left out, needs more history: ema 20 crosses above ema 50 hold 10')
  expect(s).not.toMatch(/\bdeep\b|Binance|xyz:/)
  await settle($)
})

/** Deribit's DVOL and FRED's VIX: a day each over the last 40 days, high on even days. */
function gauges(url: string): { status: number; text: string } | undefined {
  const days = Array.from({ length: 40 }, (_, i) => Math.floor(NOW / D) * D - (40 - i) * D)
  if (url.includes('deribit.com')) return { status: 200, text: JSON.stringify({ result: { data: days.map((t, i) => [t, 60, 80, 55, i % 2 === 0 ? 75 : 62]), continuation: null } }) }
  if (url.includes('fred.stlouisfed.org')) return { status: 200, text: ['DATE,VIXCLS', ...days.map((t, i) => `${new Date(t).toISOString().slice(0, 10)},${i % 2 === 0 ? 24 : 15}`)].join('\n') }
  return undefined
}

test('vix, dvol and funding words run on a market end to end', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { markets: true, candles: () => candlesFixture(400), funding, get: gauges })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const vix = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'eur/usd', interval: '1h', enter: 'vix > 20', hold: 6, mark: false } as never)).result ?? '')
  expect(vix).toMatch(/^Test: EUR\/USD 1h on Hyperliquid, long, enter when vix > 20, .*Fee 0\.009% a side \(Hyperliquid's fee for EUR\/USD\)/)
  expect(vix).toMatch(/Read: VIX from \d{4}-\d\d-\d\d/)
  expect(vix).toContain('Market data: Hyperliquid public API, FRED (VIX)')
  const dvol = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'eur/usd', interval: '1h', enter: 'dvol > 70', hold: 6, mark: false } as never)).result ?? '')
  expect(dvol).toMatch(/Read: DVOL from \d{4}-\d\d-\d\d \(BTC's, the crypto-wide gauge\)/)
  expect(dvol).toContain('Deribit (DVOL)')
  const fund = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'eur/usd', interval: '1h', enter: 'funding > 5', hold: 6, mark: false } as never)).result ?? '')
  expect(fund).toMatch(/funding from \d{4}-\d\d-\d\d on/)
  expect(w.requests.some(b => b.includes('fundingHistory') && b.includes('"coin":"xyz:EUR"'))).toBe(true)
  expect(`${vix}${dvol}${fund}`).not.toMatch(/xyz:|\bdeep\b|open interest/)
  await settle($)
})
