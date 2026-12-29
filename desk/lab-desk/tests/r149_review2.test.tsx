// Review round 2 for 1.4.9: a try keeps the fee it was judged at; Next lines that run on what was tested; names typed
// with a $, a closing mark or a symbol ("$NVDA", "sol.", "S&P500", "EUR/USD", "S&P") read as the coin or market they
// are everywhere; the desk's own "check in a week"; SPX said as the crypto coin it is; the yen's side; a young market's
// Workshop card. No network.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { LOOK_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME, WORKSHOP_TOOL_NAME } from '../hooks/register'
import { BAND, NOW, XYZ_FIXTURE, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const D = 24 * H

/** $.store and the files written, readable by the test. */
function world(on: On): { store: Map<string, unknown>; files: Map<string, string> } {
  const store = new Map<string, unknown>()
  const files = new Map<string, string>()
  const key = (p: string) => p.replaceAll('\\', '/')
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.write', (_, e) => (files.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => {
    const got = files.get(key(e.path))
    if (got !== undefined) return { value: got }
    if (key(e.path).startsWith('/data/')) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
  on('ui.toast', () => ({ value: undefined }))
  return { store, files }
}

const settle = async ($: Engine) => {
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
}

const call = async ($: Engine, tool: string, input: Record<string, unknown>) => String((await $.tool.call({ tool, ...input } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string) => (await $.command.run(typed(command, args))).text ?? ''

/** The tries ledger's words for one coin and interval. */
const ledgerWords = (store: Map<string, unknown>, where: string) => ((store.get('ledger') as Record<string, { w: string }[]> | undefined)?.[where] ?? []).map(r => r.w)
/** The ledger row of one rule (its words up to the fee). */
const rowOf = (store: Map<string, unknown>, where: string, rule: string) => ledgerWords(store, where).filter(w => w.startsWith(`${rule} fee `) || w === rule)

/** A market's row in the markets read. */
const ctx = (px: string, vol: string) => ({ funding: '0.0000100', openInterest: '1000.0', markPx: px, midPx: px, prevDayPx: px, dayNtlVlm: vol, oraclePx: px })
/** The markets read with USD/JPY next to the fixture's. */
const withYen = () => JSON.stringify([{ universe: [...XYZ_FIXTURE[0].universe, { name: 'xyz:JPY', szDecimals: 3, deployerFeeScale: '1.0', growthMode: 'enabled' }] }, [...XYZ_FIXTURE[1], ctx('155.2', '9000000.0')]])

/** Binance's klines and funding for a deep read, one candle a `step`, up to NOW. */
const binance = (step: number) => (url: string): { status: number; text: string } | undefined => {
  const q = new URL(url)
  const start = Number(q.searchParams.get('startTime') ?? 0)
  if (q.pathname.endsWith('/klines')) {
    const rows: unknown[] = []
    for (let t = Math.ceil(start / step) * step; t + step <= NOW && rows.length < 1500; t += step) {
      const k = t / step
      const o = 100 + 10 * Math.sin(k / 50) + 3 * Math.sin(k / 3)
      const c = o + 1.2 * Math.sin(k * 1.7)
      rows.push([t, String(o), String(Math.max(o, c) + 0.5), String(Math.min(o, c) - 0.5), String(c), '10', t + step - 1])
    }
    return { status: 200, text: JSON.stringify(rows) }
  }
  if (q.pathname.endsWith('/fundingRate')) {
    const rows: unknown[] = []
    for (let t = Math.ceil(start / (8 * H)) * 8 * H; t < NOW && rows.length < 1000; t += 8 * H) rows.push({ symbol: 'BTCUSDT', fundingTime: t, fundingRate: '0.0001' })
    return { status: 200, text: JSON.stringify(rows) }
  }
  return undefined
}

test('#1 a try keeps the fee it was judged at: a deep run, an asked fee, a swarm\'s and a Workshop rule\'s fee leave it; /lab-fee still moves it', { timeoutMs: 180_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600), get: binance(D) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  // Hyperliquid first, then the same rule on years of Binance candles: the try keeps Hyperliquid's fee.
  await call($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1d', enter: 'rsi < 40', exit: 'rsi > 60', mark: false })
  expect(rowOf(store, 'BTC 1d', 'rsi < 40 exit rsi > 60')).toEqual(['rsi < 40 exit rsi > 60 fee 0.045'])
  expect(await call($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1d', enter: 'rsi < 40', exit: 'rsi > 60', deep: true, mark: false })).toMatch(/^Test: BTC 1d on Binance/)
  expect(rowOf(store, 'BTC 1d', 'rsi < 40 exit rsi > 60')).toEqual(['rsi < 40 exit rsi > 60 fee 0.045'])
  // A fee asked as a stress check.
  await call($, TEST_TOOL_NAME, { coin: 'ETH', interval: '1h', enter: 'rsi < 50', exit: 'rsi > 55', mark: false })
  expect(await call($, TEST_TOOL_NAME, { coin: 'ETH', interval: '1h', enter: 'rsi < 50', exit: 'rsi > 55', fee: 0.9, mark: false })).toContain('Fee 0.9% a side (as asked)')
  expect(rowOf(store, 'ETH 1h', 'rsi < 50 exit rsi > 55')).toEqual(['rsi < 50 exit rsi > 55 fee 0.045'])
  // A swarm with a fee for every rule: the earlier try keeps its own; a new rule is kept at the fee it ran at.
  await call($, SWARM_TOOL_NAME, { coin: 'ETH', interval: '1h', fee: 0.03, rules: ['rsi < 50 exit rsi > 55', 'rsi > 70 hold 6 short'], mark: false })
  expect(rowOf(store, 'ETH 1h', 'rsi < 50 exit rsi > 55')).toEqual(['rsi < 50 exit rsi > 55 fee 0.045'])
  expect(rowOf(store, 'ETH 1h', 'rsi > 70 hold 6 short')).toEqual(['rsi > 70 hold 6 short fee 0.03'])
  // A Workshop rule with its own fee.
  await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'feedip', coin: 'ETH', interval: '1h', rule: 'rsi < 50 exit rsi > 55 fee 0.03', deep: false })
  expect(await call($, WORKSHOP_TOOL_NAME, { action: 'run', name: 'feedip' })).toMatch(/fee 0\.03% a side \(as asked\)/)
  expect(rowOf(store, 'ETH 1h', 'rsi < 50 exit rsi > 55')).toEqual(['rsi < 50 exit rsi > 55 fee 0.045'])
  // The desk's own found fee, changed with /lab-fee, is the one the try is run at from then on.
  await run($, 'lab-fee', '0.02')
  await call($, TEST_TOOL_NAME, { coin: 'ETH', interval: '1h', enter: 'rsi < 50', exit: 'rsi > 55', mark: false })
  expect(rowOf(store, 'ETH 1h', 'rsi < 50 exit rsi > 55')).toEqual(['rsi < 50 exit rsi > 55 fee 0.02'])
  await settle($)
})

test('#1 an across with an asked fee, or deep, leaves the fee an earlier try was judged at', { timeoutMs: 180_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600), get: binance(D) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  await call($, TEST_TOOL_NAME, { coin: 'ETH', interval: '1h', enter: 'rsi < 50', exit: 'rsi > 55', mark: false })
  expect(await call($, TEST_TOOL_NAME, { coins: ['ETH', 'SOL'], interval: '1h', enter: 'rsi < 50', exit: 'rsi > 55', fee: 0.9 })).toMatch(/^Test across 2 coins on 1h: /)
  expect(rowOf(store, 'ETH 1h', 'rsi < 50 exit rsi > 55')).toEqual(['rsi < 50 exit rsi > 55 fee 0.045'])
  // A coin with no earlier try keeps the fee it ran at.
  expect(rowOf(store, 'SOL 1h', 'rsi < 50 exit rsi > 55')).toEqual(['rsi < 50 exit rsi > 55 fee 0.9'])
  // Deep across: Binance's fee never replaces the Hyperliquid try's.
  await call($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1d', enter: 'rsi < 40', exit: 'rsi > 60', mark: false })
  expect(await call($, TEST_TOOL_NAME, { coins: ['BTC', 'ETH'], interval: '1d', enter: 'rsi < 40', exit: 'rsi > 60', deep: true })).toMatch(/^Test across 2 coins on 1d/)
  expect(rowOf(store, 'BTC 1d', 'rsi < 40 exit rsi > 60')).toEqual(['rsi < 40 exit rsi > 60 fee 0.045'])
  await settle($)
})

test('#2 #17 after "across", the Next line runs on a coin or market that was tested, never on the chart\'s when it was not', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const m = await run($, 'lab-test', 'rsi < 50 exit rsi > 55 across gold sp500 on 1h')
  expect(m).toMatch(/^Test across 2 markets on 1h: /)
  expect(m).toMatch(/^Next: ask Claude "test rsi < 50 exit rsi > 55 on Gold 1h"$/m)
  expect(Object.keys(store.get('ledger') as Record<string, unknown>)).not.toContain('BTC 1h')
  const c = await run($, 'lab-test', 'rsi < 50 exit rsi > 55 across eth sol on 1h')
  expect(c).toMatch(/^Next: ask Claude "test rsi < 50 exit rsi > 55 on ETH 1h"$/m)
  // With the chart's coin among them, the typed command stays.
  const b = await run($, 'lab-test', 'rsi < 50 exit rsi > 55 across btc eth on 1h')
  expect(b).toMatch(/^One coin on its own pins its unseen trades on the chart\.\nNext: \/lab-test rsi < 50 exit rsi > 55 on 1h$/m)
  // On a Gold chart, an across of two other markets names one of them.
  await run($, 'lab-chart', 'gold 1h')
  const g = await call($, TEST_TOOL_NAME, { coins: ['sp500', 'eurusd'], interval: '1h', enter: 'rsi < 45', exit: 'rsi > 55' })
  expect(g).toMatch(/^Next: ask Claude "test rsi < 45 exit rsi > 55 on S&P 500 1h"$/m)
  expect(ledgerWords(store, 'xyz:GOLD 1h')).not.toContain('rsi < 45 exit rsi > 55 fee 0.09')
  expect(ledgerWords(store, 'xyz:SP500 1h')).toContain('rsi < 45 exit rsi > 55 fee 0.009')
  await settle($)
})

test('#3 /lab-test with a coin or market named first or last tests that one', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-test', 'rsi < 35 exit rsi > 50')).toMatch(/^Test: BTC 1h on Hyperliquid/)
  const gold = await run($, 'lab-test', 'gold rsi < 30 exit rsi > 50')
  expect(gold).toMatch(/^Test: Gold 1h on Hyperliquid/)
  // Its Next never types a bare /lab-test, which would run on the chart's BTC.
  expect(gold).toMatch(/^Next: ask Claude /m)
  expect(gold).not.toMatch(/^Next: \/lab-test/m)
  expect(await run($, 'lab-test', 'rsi < 30 exit rsi > 55 on gold')).toMatch(/^Test: Gold 1h on Hyperliquid/)
  expect(await run($, 'lab-test', 'rsi < 30 exit rsi > 50 on s&p 500 4h')).toMatch(/^Test: S&P 500 4h on Hyperliquid/)
  const eth = await run($, 'lab-test', 'eth 4h rsi < 30 exit rsi > 50')
  expect(eth).toMatch(/^Test: ETH 4h on Hyperliquid/)
  expect(eth).toContain('Next: ask Claude "test rsi < 30 exit rsi > 50 on ETH 4h with deep on"')
  // Nothing was run on the chart's coin but the test that named none.
  expect(ledgerWords(store, 'BTC 1h')).toEqual(['rsi < 35 exit rsi > 50 fee 0.045'])
  // A word that is no coin is still said as before.
  expect(await run($, 'lab-test', 'nope rsi < 30 exit rsi > 50')).toMatch(/"nope" isn't a word it knows/)
  await settle($)
})

test('#4 the Workshop\'s own "check in a week" lines score the bench; an idea that starts with check is still an idea', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const bench = await run($, 'lab-workshop', 'check')
  for (const said of ['check in a week', 'check again in a week', 'check in a few weeks', 'check in a few weeks.', 'Check again in a week']) expect(await run($, 'lab-workshop', said)).toBe(bench)
  expect(await run($, 'lab-workshop', 'check if BTC bounces off 90k')).not.toBe(bench)
})

test('#5 a scan points its Next at a match, never at the chart already open', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'gold 4h')
  const none = await run($, 'lab-scan', 'rsi < 1')
  expect(none).toContain('No matches right now.')
  expect(none).toMatch(/^Next: \/lab-watch$/m)
  // Every coin matches: the first that is not the open chart.
  const all = await run($, 'lab-scan', 'rsi < 101')
  expect(all).toMatch(/^Matches: Gold /m)
  expect(all).not.toContain('/lab-chart gold 4h')
  expect(all).toMatch(/^Next: \/lab-chart \S+ 4h$/m)
})

test('#6 a second look reads one-word market names with & or / whole: S&P500, s&p, USD/JPY', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withYen, mainExtra: [{ name: 'S', markPx: '0.5', prevDayPx: '0.5' }] })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await call($, LOOK_TOOL_NAME, { idea: 'short S&P500' })).toMatch(/^Second look at: short S&P500 \(S&P 500, short\)\./m)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long s&p here' })).toMatch(/\(S&P 500, long\)\./)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long USD/JPY here' })).toMatch(/\(USD\/JPY, long\)\./)
  // Unchanged: a crypto pair, a crypto coin named S.
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long BTC/USDT here' })).toMatch(/\(BTC, long\)\./)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long S here' })).toMatch(/\(S, long\)\./)
  await settle($)
})

test('#6 while the markets read is down, a second look on USD/JPY says it waits, not that no perp has that name', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'SOL 1h')
  opts.isXyzDown = true
  await clock.advance(70_000)
  const t = await call($, LOOK_TOOL_NAME, { idea: 'long USD/JPY' })
  expect(t).toContain("The markets read could not be had just now, so USD/JPY can't be checked")
  expect(t).not.toContain('named USD')
  await settle($)
})

test('#7 #10 /lab-alert takes $NVDA, nvda. and btc, as the coin or market', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'SOL 1h')
  expect(await run($, 'lab-alert', '$NVDA above 200')).toMatch(/^Alert set: NVDA above 200\./)
  expect(await run($, 'lab-alert', 'nvda. above 210')).toMatch(/^Alert set: NVDA above 210\./)
  expect(await run($, 'lab-alert', 'btc, above 100000')).toMatch(/^Alert set: BTC above 100,000\./)
  expect(((store.get('alerts') as { coin: string; note?: string }[] | undefined) ?? []).map(a => [a.coin, a.note ?? ''])).toEqual([['xyz:NVDA', ''], ['xyz:NVDA', ''], ['BTC', '']])
  opts.isXyzDown = true
  await clock.advance(70_000)
  expect(await run($, 'lab-alert', '$NVDA above 220')).toMatch(/^The markets read could not be had just now, so the NVDA alert can't be set\./)
  await settle($)
})

test('#8 /lab-swarm takes a one-word market with a symbol first: EUR/USD, S&P500, $NVDA', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-swarm', 'EUR/USD 4h rsi < 30 hold 6; rsi > 70 hold 6 short')).toMatch(/^Swarm: 2 rules on EUR\/USD 4h on Hyperliquid/)
  expect(await run($, 'lab-swarm', 'S&P500 4h rsi < 30 hold 6; rsi > 70 hold 6 short')).toMatch(/^Swarm: 2 rules on S&P 500 4h on Hyperliquid/)
  expect(await run($, 'lab-swarm', '$NVDA 4h rsi < 30 hold 6; rsi > 70 hold 6 short')).toMatch(/^Swarm: 2 rules on NVDA 4h on Hyperliquid/)
  await settle($)
})

test('#9 "S&P" alone is the S&P 500: chart, alert, fee and second look', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, mainExtra: [{ name: 'S', markPx: '0.5', prevDayPx: '0.5' }] })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-chart', 'S&P 1h')).toContain('S&P 500 1h chart open')
  expect(await run($, 'lab-alert', 'S&P above 9000')).toMatch(/^Alert set: S&P 500 above 9,000\./)
  expect(await run($, 'lab-fee', 'S&P')).toMatch(/^Tests on S&P 500 pay 0\.009% a side/)
  await run($, 'lab-chart', 'BTC 1h')
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long the s&p' })).toMatch(/\(S&P 500, long\)\./)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'short S&P' })).toMatch(/\(S&P 500, short\)\./)
  await settle($)
})

test('#10 a crypto coin typed with $ or a closing mark is that coin, as a market typed so is', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-chart', 'sol.')).toContain('SOL 1h chart open')
  expect(await run($, 'lab-chart', '$sol 4h')).toContain('SOL 4h chart open')
  expect(await run($, 'lab-fee', 'btc.')).toMatch(/^Tests on BTC pay 0\.045% a side/)
  expect(await run($, 'lab-fee', '$BTC 0.04')).toMatch(/^BTC's fee is set: 0\.04% a side/)
  expect(await run($, 'lab-after', 'btc, rsi < 30')).toMatch(/^History: BTC /)
  await settle($)
})

test('#11 /lab-watch keeps $NVDA and names with a closing mark', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-watch', 'btc, S&P 500, EUR/USD, $NVDA, gold.')).toMatch(/^Watchlist above the prompt: BTC, S&P 500, EUR\/USD, NVDA, Gold /)
  expect(await run($, 'lab-watch', 'nvda. sol.')).toMatch(/^Watchlist above the prompt: NVDA, SOL /)
  await settle($)
})

test('#12 "across" takes $tickers and a closing "!", and "and" is no coin', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const nv = await run($, 'lab-test', 'rsi < 30 hold 5 across $NVDA gold')
  expect(nv).toMatch(/^Test across 2 markets on 1h: /)
  expect(nv).toMatch(/^· NVDA: /m)
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across s&p 500, GOLD!')).toMatch(/^Test across 2 markets on 1h: /)
  const and = await run($, 'lab-test', 'rsi < 30 hold 5 across BTC, ETH, and SOL')
  expect(and).toMatch(/^Test across 3 coins on 1h: /)
  expect(and).not.toMatch(/AND/)
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across gold and sp500')).toMatch(/^Test across 2 markets on 1h: /)
  await settle($)
})

test('#13 SPX typed for an alert, a test, what happened after or "across" says it is a crypto coin here, with the S&P 500 way', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, mainExtra: [{ name: 'SPX', markPx: '1.2', prevDayPx: '1.2' }], candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const a = await run($, 'lab-alert', 'spx above 7000')
  expect(a).toMatch(/^Alert set: SPX above 7,000\./)
  expect(a).toContain('SPX here is a crypto coin; the S&P 500 is /lab-alert sp500 above 7000.')
  expect(await run($, 'lab-alert', 'spx rsi < 30')).toContain('SPX here is a crypto coin; the S&P 500 is /lab-alert sp500 rsi < 30.')
  expect(await run($, 'lab-after', 'spx rsi < 30')).toContain('SPX here is a crypto coin; the S&P 500 is /lab-after sp500 rsi < 30.')
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across spx btc')).toContain('SPX here is a crypto coin; the S&P 500 is sp500.')
  const t = await run($, 'lab-test', 'spx rsi < 30 exit rsi > 50')
  expect(t).toMatch(/^Test: SPX 1h on Hyperliquid/)
  expect(t).toContain('SPX here is a crypto coin; the S&P 500 is /lab-test sp500 rsi < 30 exit rsi > 50.')
  // The S&P 500 itself, and BTC, say nothing of it.
  expect(await run($, 'lab-alert', 'sp500 above 7400')).not.toContain('crypto coin')
  expect(await run($, 'lab-alert', 'btc above 100000')).not.toContain('SPX')
  await settle($)
})

test('#14 the test tool takes coin $NVDA with coins [NVDA] as one NVDA test', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await call($, TEST_TOOL_NAME, { coin: '$NVDA', coins: ['NVDA'], enter: 'rsi < 30', hold: 5, mark: false })).toMatch(/^Test: NVDA 1h on Hyperliquid/)
  await settle($)
})

test('#15 a second look: a market in capitals it did not take is said', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const nv = await call($, LOOK_TOOL_NAME, { idea: 'NVDA looks strong' })
  expect(nv).toMatch(/\(BTC\)\./)
  expect(nv).toContain('NVDA in the idea is a market; this brief is on BTC, so ask which they meant')
  // Named on its own it is taken, wherever it stands in the idea.
  expect(await call($, LOOK_TOOL_NAME, { idea: 'NVDA long here' })).toMatch(/\(NVDA, long\)\./)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long NVDA here' })).not.toContain('in the idea is a market')
  await settle($)
})

test('#16 a second look: long the yen is short USD/JPY, and short the yen long it', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withYen })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const yen = await call($, LOOK_TOOL_NAME, { idea: 'long the yen' })
  expect(yen).toMatch(/^Second look at: long the yen \(USD\/JPY, short\)\./m)
  expect(yen).toContain('Long the yen is short USD/JPY (it falls when the yen gains)')
  expect(await call($, LOOK_TOOL_NAME, { idea: 'short the yen here' })).toMatch(/\(USD\/JPY, long\)\./)
  // The pair as quoted keeps its side.
  const pair = await call($, LOOK_TOOL_NAME, { idea: 'long USD/JPY' })
  expect(pair).toMatch(/\(USD\/JPY, long\)\./)
  expect(pair).not.toContain('the yen is')
  await settle($)
})

test('#18 a Workshop card on a young market is refused at the card on 4h too, as on 1d', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: coin => candlesFixture(coin === 'xyz:NVDA' ? 240 : 600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const card = await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'n4h', rule: 'rsi < 30 hold 6', coin: 'nvda', interval: '4h' })
  expect(card).toMatch(/^Workshop: NVDA 4h has only \d+ closed candles on Hyperliquid, too few to test \(300 needed\), so no card was made\.\nNext: ask Claude "the same idea on 1h"$/)
  // A crypto card on 4h is made as before.
  expect(await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'b4h', rule: 'rsi < 30 hold 6', coin: 'BTC', interval: '4h', deep: false })).toContain('Workshop idea card: b4h.')
  await settle($)
})
