// Review round 4 for 1.4.9: "etc." after an across list is et cetera; a deep across refused by Binance points to the
// coins asked without deep; deep on markets while their read is down waits a minute; bar replay says when a test,
// across, history question or swarm elsewhere reads only up to its point; /lab-fee on one coin or market never points
// to a higher fee; a market chart's watchlist Next names it; "open a chart first" says what was typed. No network.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { HISTORY_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME, deepWord, parseTestWords } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import { BAND, NOW, candlesFixture, engine, typed } from './fixtures'

/** $.store, readable by the test. */
function world(on: On): { store: Map<string, unknown> } {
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
  return { store }
}

const settle = async ($: Engine) => {
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
}

const call = async ($: Engine, tool: string, input: Record<string, unknown>) => String((await $.tool.call({ tool, ...input } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string) => (await $.command.run(typed(command, args))).text ?? ''

/** The tries ledger's coins and intervals. */
const ledgerKeys = (store: Map<string, unknown>) => Object.keys((store.get('ledger') as Record<string, unknown> | undefined) ?? {})

/** Binance refuses this location, as it does for a US member. */
const refused = (url: string) => (url.includes('binance.com') ? { status: 451, text: JSON.stringify({ code: 0, msg: 'Service unavailable from a restricted location.' }) } : undefined)

test('#1 "etc." with its dot after the across names is et cetera, not the coin ETC', () => {
  expect(parseTestWords('rsi < 30 hold 5 across btc, eth, sol, etc.')?.coins).toEqual(['btc', 'eth', 'sol'])
  expect(parseTestWords('rsi < 30 hold 5 across btc, eth, sol, etc. on 4h')).toEqual({ enter: 'rsi < 30', hold: 5, interval: '4h', coins: ['btc', 'eth', 'sol'] })
  expect(parseTestWords('rsi < 30 hold 5 across btc eth etc.!')?.coins).toEqual(['btc', 'eth'])
  expect(parseTestWords('rsi < 30 hold 5 across btc,etc., sol')?.coins).toEqual(['btc', 'sol'])
  expect(parseTestWords(deepWord('rsi < 30 hold 5 across btc, eth, etc. deep').rest)?.coins).toEqual(['btc', 'eth'])
  // ETC typed without its dot is the coin.
  expect(parseTestWords('rsi < 30 hold 5 across btc eth etc')?.coins).toEqual(['btc', 'eth', 'etc'])
})

test('#1 "across btc, eth, sol, etc." runs BTC ETH SOL and counts no try on ETC; "etc" without a dot is ETC', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { mainExtra: [{ name: 'ETC', markPx: '20.5', prevDayPx: '20.1' }], candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const a = await run($, 'lab-test', 'rsi < 30 hold 5 across btc, eth, sol, etc.')
  expect(a).toMatch(/^Test across 3 coins on 1h: /)
  expect(a).not.toMatch(/ETC/)
  const b = await run($, 'lab-test', 'rsi < 30 hold 5 across btc, eth, sol, etc. on 4h')
  expect(b).toMatch(/^Test across 3 coins on 4h: /)
  expect(b).not.toMatch(/ETC/)
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across btc eth etc.!')).toMatch(/^Test across 2 coins on 1h: /)
  // One coin left is that coin's own test; none left is the plain refusal.
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across btc, etc.')).toMatch(/^Test: BTC 1h on Hyperliquid/)
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across etc.')).toBe('Test: "across" takes 2 to 5 coins at the end, e.g. across BTC ETH SOL.\nNext: /lab-test rsi < 30 exit rsi > 50 hold 10')
  expect(ledgerKeys(store).filter(k => k.startsWith('ETC'))).toEqual([])
  const c = await run($, 'lab-test', 'rsi < 30 hold 5 across btc etc')
  expect(c).toMatch(/^Test across 2 coins on 1h: /)
  expect(c).toMatch(/^· ETC: /m)
  expect(ledgerKeys(store)).toContain('ETC 1h')
  await settle($)
})

test('#2 a deep across refused by Binance: the Next runs the coins asked without deep, each at its own fee', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600), get: refused })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const t = await run($, 'lab-test', 'rsi < 40 hold 10 across eth sol deep')
  expect(t).toContain('does not serve this location')
  expect(t).toMatch(/^Without deep it runs on Hyperliquid's own candles\.\nNext: \/lab-test rsi < 40 hold 10 across ETH SOL on 1h$/m)
  expect(t).not.toContain('fee 0.05')
  expect(ledgerKeys(store)).toEqual([])
  // Run as it says: the coins asked, each at Hyperliquid's own fee, and no try on BTC.
  const next = nextSuggestion(t) ?? ''
  expect(next).toBe('/lab-test rsi < 40 hold 10 across ETH SOL on 1h')
  const ran = await run($, 'lab-test', next.replace(/^\/lab-test /, ''))
  expect(ran).toMatch(/^Test across 2 coins on 1h: /)
  expect(ran).toContain("Each coin's own fee a side (ETH 0.045%, SOL 0.045%: Hyperliquid's)")
  expect(ledgerKeys(store).sort()).toEqual(['ETH 1h', 'SOL 1h'])
  // The chart's coin among those asked: the same, never the bare test at Binance's fee.
  const own = await run($, 'lab-test', 'rsi < 40 hold 9 across btc eth deep')
  expect(own).toMatch(/^Without deep it runs on Hyperliquid's own candles\.\nNext: \/lab-test rsi < 40 hold 9 across BTC ETH on 1h$/m)
  expect(own).not.toContain('fee 0.05')
  // A fee asked stays in it.
  expect(await run($, 'lab-test', 'rsi < 40 hold 8 fee 0.02 across eth sol deep')).toMatch(/^Without deep it runs on Hyperliquid's own candles\.\nNext: \/lab-test rsi < 40 hold 8 fee 0\.02 across ETH SOL on 1h$/m)
  await settle($)
})

test('#3 deep across on markets while the markets read is down: the Next waits a minute', { timeoutMs: 60_000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false, candles: () => candlesFixture(600) }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  opts.isXyzDown = true
  await clock.advance(70_000)
  const t = await run($, 'lab-test', 'rsi < 30 hold 5 across gold sp500 deep')
  expect(t).toMatch(/^Without deep it runs on Hyperliquid's own candles, in a minute\.\nNext: \/lab-test rsi < 30 hold 5 across gold sp500 on 1h$/m)
  expect(nextSuggestion(t)).toBe('/lab-test rsi < 30 hold 5 across gold sp500 on 1h')
  expect(ledgerKeys(store)).toEqual([])
  // With the read back, deep on markets says the same without the wait.
  opts.isXyzDown = false
  await clock.advance(70_000)
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across gold sp500 deep')).toMatch(/^Without deep it runs on Hyperliquid's own candles\.\nNext: \/lab-test rsi < 30 hold 5 across gold sp500 on 1h$/m)
  await settle($)
})

test('#4 in bar replay a test, across, history question or swarm on another coin or interval says it reads up to the replay point and pins nothing', { timeoutMs: 180_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'ETH 4h')
  const started = await run($, 'lab-chart', 'replay')
  const at = /it is (\d{4}-\d\d-\d\d \d\d:\d\d) UTC:/.exec(started)?.[1] ?? 'none'
  expect(at).not.toBe('none')
  const line = `Practice (Replay) is on (ETH 4h), so this reads only up to ${at} UTC and pins nothing. With practice off, the same ask reads up to now.\nNext: /lab-chart practice off`
  const once = (t: string) => {
    expect(t).toContain(line)
    expect(t.split('Next: ').length).toBe(2)
    expect(t).not.toMatch(/pinned on the chart/)
  }
  once(await run($, 'lab-test', 'gold rsi < 35 hold 12 on 1h'))
  once(await call($, TEST_TOOL_NAME, { coin: 'gold', enter: 'rsi < 35', hold: 12, interval: '1h' }))
  // The chart's coin on another interval, and other coins across.
  once(await run($, 'lab-test', 'rsi < 35 hold 12 on 1h'))
  once(await run($, 'lab-test', 'rsi < 35 hold 12 across btc sol'))
  once(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'gold', when: 'rsi < 40', interval: '4h' }))
  once(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'BTC', when: 'rsi < 40', interval: '4h' }))
  once(await call($, HISTORY_TOOL_NAME, { mode: 'like', coin: 'BTC', interval: '4h' }))
  once(await call($, SWARM_TOOL_NAME, { coin: 'gold', interval: '1h', rules: ['rsi < 30 hold 6', 'rsi > 70 hold 6 short', 'close > ema 50 hold 12'] }))
  // The replay chart's own coin and interval: as before, no such line.
  expect(await run($, 'lab-test', 'rsi < 35 hold 12')).not.toContain('Practice (Replay) is on')
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', when: 'rsi < 40' })).not.toContain('Practice (Replay) is on')
  // Back to live: the same ask reads up to now.
  await run($, 'lab-chart', 'replay off')
  expect(await run($, 'lab-test', 'gold rsi < 35 hold 12 on 1h')).not.toContain('Practice (Replay) is on')
  await settle($)
})

test('#4 in bar replay, too few candles elsewhere: the replay line in place of "a shorter interval" (test, swarm, like, after)', { timeoutMs: 120_000 }, async ($, on) => {
  // Coins and intervals not read earlier in this file (its history cache is kept), each short enough that the cut leaves too few.
  engine(on, { markets: true, candles: c => candlesFixture(c.endsWith('NVDA') ? 260 : c === 'HYPE' ? 150 : c === 'kPEPE' ? 250 : 600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'ETH 4h')
  const started = await run($, 'lab-chart', 'replay')
  const at = /it is (\d{4}-\d\d-\d\d \d\d:\d\d) UTC:/.exec(started)?.[1] ?? 'none'
  const line = `Practice (Replay) is on (ETH 4h), so this reads only up to ${at} UTC and pins nothing. With practice off, the same ask reads up to now.\nNext: /lab-chart practice off`
  const once = (t: string, head: RegExp) => {
    expect(t).toMatch(head)
    expect(t).toContain(line)
    expect(t.split('Next: ').length).toBe(2)
  }
  once(await call($, TEST_TOOL_NAME, { coin: 'nvda', enter: 'rsi < 35', hold: 12, interval: '1h' }), /^Test: NVDA 1h has only \d+ closed candles so far, too few for seen and unseen parts \(\d+ needed\)\.\n/)
  once(await call($, SWARM_TOOL_NAME, { coin: 'nvda', interval: '1h', rules: ['rsi < 30 hold 6', 'rsi > 70 hold 6 short'] }), /^Swarm: NVDA 1h has only \d+ closed candles, too few to search \(300 needed\)\.\n/)
  once(await call($, HISTORY_TOOL_NAME, { mode: 'like', coin: 'HYPE', interval: '4h' }), /^Moments like now: HYPE 4h has only \d+ closed candles so far, too few to compare shapes \(70 needed\)\.\n/)
  once(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'kPEPE', when: 'close > ema 200', interval: '4h' }), /^History: kPEPE 4h, .*so there is nothing to count yet\.\n/)
  await settle($)
})

test('#4 a market chart in bar replay: a test on that market and interval is the practice, as before', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'gold 1h')
  expect(await run($, 'lab-chart', 'replay')).toMatch(/^Practice \(Replay\) from/)
  expect(await run($, 'lab-test', 'rsi < 35 hold 12')).not.toContain('Practice (Replay) is on')
  expect(await run($, 'lab-test', 'rsi < 35 hold 12 on 4h')).toContain('Practice (Replay) is on (Gold 1h), so this reads only up to ')
  await settle($)
})

test('#5 /lab-fee on one coin or market points to the fees in use, never to a higher fee', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const nvda = await run($, 'lab-fee', 'nvda')
  expect(nvda).toMatch(/^Tests on NVDA pay 0\.009% a side \(Hyperliquid's fee for NVDA\)\.\nNext: \/lab-fee shows the fees the tests use\.$/)
  expect(nextSuggestion(nvda)).toBe('/lab-fee')
  expect(await run($, 'lab-fee', 'eur/usd')).toMatch(/\nNext: \/lab-fee shows the fees the tests use\.$/)
  expect(await run($, 'lab-fee', 'btc')).toBe("Tests on BTC pay 0.045% a side (Hyperliquid's fee for BTC).\nNext: /lab-fee shows the fees the tests use.")
  // A fee out of range on one name: its fee now, not an example that sets one.
  expect(await run($, 'lab-fee', 'nvda 5')).toBe("A fee a side is between 0 and 1%, so 5% can't be right.\nNext: /lab-fee nvda shows its fee now.")
  expect(store.has('fees')).toBe(false)
})

test('#6 a market chart\'s watchlist Next names that market, and runs as it says; a coin\'s stays as it was', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const g = await run($, 'lab-chart', 'gold')
  expect(g).toMatch(/\nNext: \/lab-watch BTC ETH gold puts them above the prompt\.$/)
  expect(nextSuggestion(g)).toBe('/lab-watch BTC ETH gold')
  expect(await run($, 'lab-watch', 'BTC ETH gold')).toMatch(/^Watchlist above the prompt: BTC, ETH, Gold/)
  await run($, 'lab-watch', 'off')
  const s = await run($, 'lab-chart', 's&p 500')
  expect(nextSuggestion(s)).toBe('/lab-watch BTC ETH sp500')
  expect(await run($, 'lab-watch', 'BTC ETH sp500')).toMatch(/^Watchlist above the prompt: BTC, ETH, S&P 500/)
  await run($, 'lab-watch', 'off')
  const e = await run($, 'lab-chart', 'eur/usd')
  expect(nextSuggestion(e)).toBe('/lab-watch BTC ETH eurusd')
  expect(await run($, 'lab-watch', 'BTC ETH eurusd')).toMatch(/^Watchlist above the prompt: BTC, ETH, EUR\/USD/)
  await run($, 'lab-watch', 'off')
  expect(await run($, 'lab-chart', 'SOL')).toMatch(/\nNext: \/lab-watch puts BTC ETH SOL HYPE above the prompt\.$/)
  await settle($)
})

test('#6 a market chart kept open while the markets read is down: its watchlist Next waits a minute, as /lab-watch would', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'gold 1h')
  opts.isXyzDown = true
  await clock.advance(70_000)
  const t = await run($, 'lab-chart', '4h')
  expect(t).toMatch(/^Gold 4h chart open/)
  expect(t).toMatch(/\nThe watchlist can take Gold in a minute\.\nNext: \/lab-watch BTC ETH gold puts them above the prompt\.$/)
  expect(nextSuggestion(t)).toBe('/lab-watch BTC ETH gold')
  expect(await run($, 'lab-watch', 'BTC ETH gold')).toContain('in a minute')
  opts.isXyzDown = false
  await clock.advance(70_000)
  expect(await run($, 'lab-watch', 'BTC ETH gold')).toMatch(/^Watchlist above the prompt: BTC, ETH, Gold/)
  await settle($)
})

test('#7 with no chart open, compare and mark say what was typed in one runnable Next', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const c = await run($, 'lab-chart', 'compare S&P 500')
  expect(c).toBe('Open a chart first, then /lab-chart compare S&P 500.\nNext: /lab-chart BTC 1h')
  expect(nextSuggestion(c)).toBe('/lab-chart BTC 1h')
  expect(await run($, 'lab-mark', 'fib')).toBe('Open a chart first, then /lab-mark fib.\nNext: /lab-chart BTC 1h')
  expect(await run($, 'lab-mark', '58000 60000 demand')).toBe('Open a chart first, then /lab-mark 58000 60000 demand.\nNext: /lab-chart BTC 1h')
  // Nothing typed, or a word that lists or takes away: the usual example.
  expect(await run($, 'lab-mark', '')).toBe('Open a chart first, then /lab-mark 65000 resistance.\nNext: /lab-chart BTC 1h')
  expect(await run($, 'lab-mark', 'clear')).toBe('Open a chart first, then /lab-mark 65000 resistance.\nNext: /lab-chart BTC 1h')
  // An exact name typed is never said back.
  expect(await run($, 'lab-chart', 'compare xyz:gold')).toBe('Open a chart first, then /lab-chart compare gold.\nNext: /lab-chart BTC 1h')
  await settle($)
})
