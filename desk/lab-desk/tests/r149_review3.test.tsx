// Review round 3 for 1.4.9: the yen flips only when long or short is said of it; an "across" where nothing ran never
// points at the chart's coin; a closing mark after "on 4h" or "deep"; a coin named next to "across"; "S & P 500" as one
// name; "$SOL" leading a swarm; "etc."; history Next lines that name their coin; a Swarm fee of 0.045 said back; deep on
// markets; one market said twice; the refusal's Next; a coin named in a whole rule; the open market while the markets
// read is down; an alert set twice; the watchlist's waiting Next; the status line while the markets read is down; the
// examples that reach the luck check. No network.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { statusText, watchArgs } from '../hooks/data'
import { marketWords } from '../hooks/markets'
import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, LOOK_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME, deepWord, parseTestWords } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import { BAND, NOW, XYZ_FIXTURE, candlesFixture, engine, typed } from './fixtures'

/** $.store and the toasts said, readable by the test. */
function world(on: On): { store: Map<string, unknown>; toasts: string[] } {
  const store = new Map<string, unknown>()
  const files = new Map<string, string>()
  const toasts: string[] = []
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
  on('ui.toast', (_, e) => (toasts.push(e.text), { value: undefined }))
  return { store, toasts }
}

const settle = async ($: Engine) => {
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
}

const call = async ($: Engine, tool: string, input: Record<string, unknown>) => String((await $.tool.call({ tool, ...input } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string) => (await $.command.run(typed(command, args))).text ?? ''

/** The tries ledger's coins and intervals. */
const ledgerKeys = (store: Map<string, unknown>) => Object.keys((store.get('ledger') as Record<string, unknown> | undefined) ?? {})

/** A market's row in the markets read. */
const ctx = (px: string, vol: string) => ({ funding: '0.0000100', openInterest: '1000.0', markPx: px, midPx: px, prevDayPx: px, dayNtlVlm: vol, oraclePx: px })
/** The markets read with USD/JPY next to the fixture's. */
const withYen = () => JSON.stringify([{ universe: [...XYZ_FIXTURE[0].universe, { name: 'xyz:JPY', szDecimals: 3, deployerFeeScale: '1.0', growthMode: 'enabled' }] }, [...XYZ_FIXTURE[1], ctx('155.2', '9000000.0')]])

test('#1 a second look flips USD/JPY only when long or short is said of the yen itself', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withYen })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const sliding = await call($, LOOK_TOOL_NAME, { idea: 'long USD/JPY, the yen keeps sliding' })
  expect(sliding).toMatch(/\(USD\/JPY, long\)\./)
  expect(sliding).not.toContain('the yen is')
  expect(await call($, LOOK_TOOL_NAME, { idea: 'short USD/JPY, yen to rally' })).toMatch(/\(USD\/JPY, short\)\./)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long USDJPY, yen weak' })).toMatch(/\(USD\/JPY, long\)\./)
  // The side the member typed is kept.
  expect(await call($, LOOK_TOOL_NAME, { coin: 'USD/JPY', side: 'long', idea: 'long USD/JPY as the yen weakens' })).toMatch(/\(USD\/JPY, long\)\./)
  // Long or short of the yen itself still flips.
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long the yen' })).toMatch(/\(USD\/JPY, short\)\./)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'short jpy here' })).toMatch(/\(USD\/JPY, long\)\./)
  await settle($)
})

test('#2 an across where no row ran never offers the bare test, which would run on the chart\'s coin', { timeoutMs: 60_000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false, candles: () => candlesFixture(600) }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  // Names no read knows: other coins, never the chart's alone.
  const nope = await run($, 'lab-test', 'rsi < 30 exit rsi > 50 across nope1 nope2')
  expect(nope).toMatch(/^Next: \/lab-test rsi < 30 exit rsi > 50 across BTC ETH SOL on 1h$/m)
  opts.isXyzDown = true
  await clock.advance(70_000)
  const down = await run($, 'lab-test', 'rsi < 30 exit rsi > 50 across gold sp500')
  expect(down).toMatch(/^Try again in a minute\.\nNext: \/lab-test rsi < 30 exit rsi > 50 across gold sp500 on 1h$/m)
  expect(down).not.toMatch(/^Next: one /m)
  expect(nextSuggestion(down)).toBe('/lab-test rsi < 30 exit rsi > 50 across gold sp500 on 1h')
  expect(ledgerKeys(store)).toEqual([])
  await settle($)
})

test('#3 a closing mark after "on 4h" or "deep" leaves them the interval and the flag', { timeoutMs: 60_000 }, async ($, on) => {
  for (const mark of ['!', '?', '.']) {
    const t = parseTestWords(`rsi < 30 hold 5 across btc eth on 4h${mark}`)
    expect(t?.interval).toBe('4h')
    expect(t?.coins).toEqual(['btc', 'eth'])
  }
  expect(deepWord('rsi < 30 hold 5 across btc eth deep!')).toEqual({ deep: true, rest: 'rsi < 30 hold 5 across btc eth' })
  // Side, hold and fee still read with no interval.
  const s = parseTestWords('rsi > 70 hold 12 short fee 0.02!')
  expect([s?.enter, s?.hold, s?.side, s?.fee]).toEqual(['rsi > 70', 12, 'short', 0.02])
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across btc eth on 4h!')).toMatch(/^Test across 2 coins on 4h: /)
  expect(ledgerKeys(store).sort()).toEqual(['BTC 4h', 'ETH 4h'])
  await settle($)
})

test('#4 a coin named on its own next to "across" is tested with them', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const t = await run($, 'lab-test', 'gold rsi < 30 hold 5 across sp500 eurusd')
  expect(t).toMatch(/^Test across 3 markets on 1h: /)
  expect(t).toMatch(/^· Gold: /m)
  expect(ledgerKeys(store)).toContain('xyz:GOLD 1h')
  // Six in all is past what across takes: said, with the five that fit.
  const six = await call($, TEST_TOOL_NAME, { coin: 'gold', coins: ['sp500', 'eurusd', 'nvda', 'btc', 'eth'], enter: 'rsi < 30', hold: 5, mark: false })
  expect(six).toBe('Test: across takes 2 to 5 coins, and Gold named on its own makes 6.\nNext: /lab-test rsi < 30 hold 5 across gold sp500 eurusd nvda BTC')
  await settle($)
})

test('#5 "S & P 500" typed with spaces is one name', { timeoutMs: 20000 }, async ($, on) => {
  expect(marketWords('S & P 500 above 7400')).toEqual(['S & P 500', 'above', '7400'])
  expect(marketWords('s&p 500 above 7400')).toEqual(['s&p 500', 'above', '7400'])
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-alert', 'S & P 500 above 7400')).toMatch(/^Alert set: S&P 500 above 7,400\./)
  expect(((store.get('alerts') as { coin: string; price: number }[] | undefined) ?? []).map(a => [a.coin, a.price])).toEqual([['xyz:SP500', 7400]])
  await settle($)
})

test('#6 /lab-swarm takes a crypto coin typed $SOL or sol. first; a formula first is still a rule', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-swarm', '$SOL 4h rsi < 30 hold 6; rsi > 70 hold 6 short')).toMatch(/^Swarm: 2 rules on SOL 4h on Hyperliquid/)
  expect(await run($, 'lab-swarm', 'sol. 4h rsi < 30 hold 6; rsi > 70 hold 6 short')).toMatch(/^Swarm: 2 rules on SOL 4h on Hyperliquid/)
  expect(await run($, 'lab-swarm', 'ta.roc(close, 1) > 0.5 hold 1; rsi > 70 hold 6 short')).toMatch(/^Swarm: 2 rules on BTC 1h on Hyperliquid/)
  await settle($)
})

test('#7 "etc." at the end of a watchlist is et cetera, not ETC', () => {
  expect(watchArgs('btc, eth, sol, etc.')).toEqual(['BTC', 'ETH', 'SOL'])
  expect(watchArgs('btc eth sol etc.')).toEqual(['BTC', 'ETH', 'SOL'])
})

test('#8 what happened after: its Next lines name the coin, so they run on it whatever chart is open', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'gold 4h')
  const after = await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'ETH', when: 'rsi < 30', interval: '1h', mark: false })
  expect(after).toContain('Next: /lab-test ETH rsi < 30 hold 10 on 1h')
  const typedNext = nextSuggestion(after) ?? ''
  expect(typedNext).toBe('/lab-test ETH rsi < 30 hold 10 on 1h')
  expect(await run($, 'lab-test', typedNext.replace(/^\/lab-test /, ''))).toMatch(/^Test: ETH 1h on Hyperliquid/)
  expect(ledgerKeys(store)).toEqual(['ETH 1h'])
  const like = await call($, HISTORY_TOOL_NAME, { mode: 'like', coin: 'ETH', interval: '1h', mark: false })
  expect(like).toContain('\nNext: ask Claude "what happened after rsi < 30 on ETH?"\n')
  await settle($)
})

test('#8 the warm-up Next of what happened after names the coin too', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'gold 1h')
  const warm = await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'ETH', when: 'close > ema 200', interval: '1h' })
  expect(warm).toContain('there is nothing to count yet')
  expect(warm).toMatch(/^Next: \/lab-after ETH close > ema 200 on 15m$/m)
  await settle($)
})

test('#9 a Swarm rule whose fee of 0.045 was given says it in its row', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const t = await call($, SWARM_TOOL_NAME, { coin: 'S&P 500', interval: '1h', fee: 0.045, rules: ['rsi < 30 hold 6', 'rsi > 70 hold 6 short'], mark: false })
  expect(t).toContain('Fee: as each rule gives it.')
  expect(t).toContain('rsi < 30 hold 6 fee 0.045')
  // A rule that gave none still says none (it pays NVDA's own).
  const n = await call($, SWARM_TOOL_NAME, { coin: 'nvda', interval: '1h', rules: ['rsi < 30 hold 6 fee 0.045', 'rsi > 70 hold 6 short'], mark: false })
  expect(n).toContain('rsi < 30 hold 6 fee 0.045')
  expect(n).not.toContain('rsi > 70 hold 6 short fee')
  await settle($)
})

test('#10 a deep test across markets only points to the same without deep, never to BTC', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const t = await call($, TEST_TOOL_NAME, { enter: 'rsi < 30', hold: 5, coins: ['Gold', 'S&P 500'], deep: true, mark: false })
  expect(t).toMatch(/^· Gold: no years of history: Binance has no such market\.$/m)
  expect(t).toMatch(/^Without deep it runs on Hyperliquid's own candles\.\nNext: \/lab-test rsi < 30 hold 5 across gold sp500 on 1h$/m)
  expect(t).toMatch(/\nMarket data: Hyperliquid public API$/)
  // On a market chart too.
  await run($, 'lab-chart', 'gold 4h')
  expect(await call($, TEST_TOOL_NAME, { enter: 'rsi < 30', hold: 5, coins: ['Gold', 'S&P 500'], deep: true, mark: false })).toMatch(/^Without deep it runs on Hyperliquid's own candles\.\nNext: \/lab-test rsi < 30 hold 5 across gold sp500 on 4h$/m)
  expect(ledgerKeys(store)).toEqual([])
  await settle($)
})

test('#11 one market said twice in coins is that market\'s own test', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await call($, TEST_TOOL_NAME, { enter: 'rsi < 30', hold: 5, coins: ['Gold', 'xau'], mark: false })).toMatch(/^Test: Gold 1h on Hyperliquid/)
  expect(await call($, TEST_TOOL_NAME, { enter: 'rsi < 30', hold: 5, coins: ['ETH', '$eth'], mark: false })).toMatch(/^Test: ETH 1h on Hyperliquid/)
  await settle($)
})

test('#12 a coin with one other in coins is refused with a Next that names the two asked', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await call($, TEST_TOOL_NAME, { coin: 'Gold', coins: ['S&P 500'], enter: 'rsi < 30', hold: 5, mark: false })).toBe('Test: across takes 2 to 5 coins, all named after it.\nNext: /lab-test rsi < 30 hold 5 across gold sp500')
  expect(await call($, TEST_TOOL_NAME, { coin: 'Gold', coins: ['S&P 500'], enter: 'rsi < 30', hold: 5, fee: 0.045, interval: '4h', mark: false })).toBe('Test: across takes 2 to 5 coins, all named after it.\nNext: /lab-test rsi < 30 hold 5 fee 0.045 across gold sp500 on 4h')
  await settle($)
})

test('#13 the test tool reads a coin or market named in a whole rule, as the typed command does', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await call($, TEST_TOOL_NAME, { enter: 'rsi < 30 hold 5 on Gold 1h', mark: false })).toMatch(/^Test: Gold 1h on Hyperliquid/)
  expect(await call($, TEST_TOOL_NAME, { enter: 'rsi < 30 hold 5 on S&P 500 4h', mark: false })).toMatch(/^Test: S&P 500 4h on Hyperliquid/)
  expect(await call($, TEST_TOOL_NAME, { enter: 'rsi < 30', hold: 5, mark: false })).toMatch(/^Test: BTC 1h on Hyperliquid/)
  await settle($)
})

test('#14 while the markets read is down, typed /lab-chart keeps the market already open; one not open waits', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-chart', 'gold 1h')).toContain('Gold 1h chart open')
  opts.isXyzDown = true
  await clock.advance(70_000)
  expect(await run($, 'lab-chart', '4h')).toContain('Gold 4h chart open')
  expect(await run($, 'lab-chart', '')).toContain('Gold 4h chart open')
  expect(await run($, 'lab-chart', 'xau 1d')).toContain('Gold 1d chart open')
  expect(await run($, 'lab-chart', 'nvda')).toBe("The markets read could not be had just now, so NVDA can't be opened. Try again in a minute.\nNext: /lab-chart nvda 1d")
  await settle($)
})

test('#15 the same alert set twice waits once and is told once', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { markets: true })
  const clock = mock.clock(on, { now: NOW })
  const { store, toasts } = world(on)
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-alert', 'btc above 99000')
  await run($, 'lab-alert', 'btc above 99000')
  await call($, CHART_TOOL_NAME, { alerts: [{ coin: 'SOL', price: 300, direction: 'above' }, { coin: 'SOL', price: 300, direction: 'above' }] })
  await run($, 'lab-alert', 'gold above 3900')
  await run($, 'lab-alert', 'xau above 3900')
  expect(((store.get('alerts') as { coin: string; price: number }[] | undefined) ?? []).map(a => `${a.coin} ${a.price}`)).toEqual(['BTC 99000', 'SOL 300', 'xyz:GOLD 3900'])
  w.setPrice('BTC', 99_500)
  w.setPrice('SOL', 301)
  w.setPrice('xyz:GOLD', 3950)
  await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert:')).length).toBe(3)
  await settle($)
})

test('#16 the markets-down /lab-watch Next names each waiting market once, so the suggestion keeps them all', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-watch', 'btc, eth')
  opts.isXyzDown = true
  await clock.advance(70_000)
  const t = await run($, 'lab-watch', 'gold, nvda, xau')
  expect(t).toMatch(/ Try again in a minute\.\nNext: \/lab-watch gold nvda$/)
  expect(nextSuggestion(t)).toBe('/lab-watch gold nvda')
  // With coins that are known beside it the whole line stays: gold alone would take their place.
  expect(await run($, 'lab-watch', 'btc, eth, gold')).toMatch(/ Try again in a minute\.\nNext: \/lab-watch btc, eth, gold$/)
  await settle($)
})

test('#17 the status line on a market chart keeps its time while the markets read is down', () => {
  expect(statusText('xyz:GOLD', undefined, NOW, NOW + 60_000, 60_000)).toBe('Lab desk READ-ONLY · as of 12:00:00 UTC · Gold - · price not read just now')
  // Before any data, and a crypto coin with no price, still say loading.
  expect(statusText('xyz:GOLD', undefined, null, NOW, 60_000)).toBe('Lab desk READ-ONLY · loading · Gold -')
  expect(statusText('BTC', undefined, NOW, NOW, 60_000)).toBe('Lab desk READ-ONLY · loading · BTC -')
})

test('#17 the live status line on a Gold chart: its price while the markets read is up, "price not read just now" while it is down', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  const w = engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await run($, 'lab-chart', 'gold 1h')).toContain('Gold 1h chart open')
  await clock.advance(61_000)
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · as of \d\d:\d\d:\d\d UTC · Gold 3,801/)
  expect(w.statuses.filter(t => t?.includes('price not read'))).toEqual([])
  opts.isXyzDown = true
  await clock.advance(70_000)
  await run($, 'lab-chart', '4h')
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · as of \d\d:\d\d:\d\d UTC · Gold - · price not read just now$/)
  await settle($)
})

test('#2 a refused deep across, on a chart of a coin not asked, names the coins asked without deep', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { markets: true, get: (url: string) => (url.includes('binance.com') ? { status: 451, text: JSON.stringify({ code: 0, msg: 'Service unavailable from a restricted location.' }) } : undefined) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'SOL 1d')
  const t = await call($, TEST_TOOL_NAME, { enter: 'rsi < 30', hold: 6, coins: ['BTC', 'ETH'], interval: '1d', deep: true, mark: false })
  expect(t).toContain('does not serve this location')
  expect(t).toMatch(/^Without deep it runs on Hyperliquid's own candles\.\nNext: \/lab-test rsi < 30 hold 6 across BTC ETH on 1d$/m)
  expect(ledgerKeys(store)).toEqual([])
  await settle($)
})

test('#18 the examples run as written: /lab-fee points to one with trades enough, a market named first, across with markets', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-fee', '0.035')).toContain('\nNext: /lab-test rsi < 40 hold 10')
  await run($, 'lab-chart', 'BTC 4h')
  expect(await run($, 'lab-test', 'gold 1h rsi < 40 hold 10')).toMatch(/^Test: Gold 1h on Hyperliquid/)
  expect(await run($, 'lab-test', 'rsi < 40 hold 10 across BTC gold sp500')).toMatch(/^Test across 3 coins on 4h: /)
  await settle($)
})
