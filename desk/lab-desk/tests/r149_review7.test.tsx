// Review round 7 for 1.4.9: what happened after on a coin with no closed candle yet says too few, never "could not
// read"; an everyday word that is also a ticker ("now", "coin", "be", "net", "cost") typed in lower case next to other
// words is the word, never the stock, in the /lab-swarm head, across, /lab-like, the second look and /lab-fee.
// Capitals or a $ still name the market. No network.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { HISTORY_TOOL_NAME, LOOK_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { BAND, NOW, XYZ_FIXTURE, candlesFixture, engine, typed } from './fixtures'

/** $.store, readable by the test. */
function world(on: On): { store: Map<string, unknown> } {
  const store = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.read', (_, e, next) => {
    if (e.path.replaceAll('\\', '/').startsWith('/data/')) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
  on('fs.write', () => ({ value: undefined }))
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

/** The markets read with five everyday-word tickers listed too (NOW, BE, NET, COST, COIN), as the live read lists them. */
const WORDS = ['NOW', 'BE', 'NET', 'COST', 'COIN']
const withWords = () =>
  JSON.stringify([
    { ...XYZ_FIXTURE[0], universe: [...XYZ_FIXTURE[0].universe, ...WORDS.map(t => ({ name: `xyz:${t}`, szDecimals: 2, deployerFeeScale: '1.0', growthMode: 'enabled' }))] },
    [...XYZ_FIXTURE[1], ...WORDS.map(() => ({ funding: '0.00001', openInterest: '1000.0', markPx: '100.0', midPx: '100.0', prevDayPx: '99.0', dayNtlVlm: '1000000.0', oraclePx: '100.0' }))],
  ])

const SWARM = 'rsi < 30 hold 6; rsi > 70 hold 6 short'

test('#1 a coin or market with no closed candle yet on 1d or 1w: what happened after says 0 closed candles and a shorter interval', { timeoutMs: 120_000 }, async ($, on) => {
  // kPEPE and Gold answer only the day's forming candle (opened at 00:00 UTC, 12 hours ago), as on the day they list.
  const forming = candlesFixture(1, NOW - 11 * 3_600_000)
  engine(on, {
    markets: true,
    candles: c => (c === 'kPEPE' || c === 'xyz:GOLD' ? forming : candlesFixture(600)),
    // SOL's candle read fails outright: a failed read keeps its own words.
    delay: body => (body.includes('candleSnapshot') && body.includes('"coin":"SOL"') ? Promise.reject(new Error('reset')) : undefined),
  })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'kPEPE', when: 'rsi < 40', interval: '1d' })).toBe(
    'History: kPEPE 1d has only 0 closed candles so far, too few to ask (50 needed).\nNext: /lab-after kPEPE rsi < 40 on 4h',
  )
  expect(await run($, 'lab-after', 'kPEPE rsi < 40 on 1w')).toBe('History: kPEPE 1w has only 0 closed candles so far, too few to ask (50 needed).\nNext: /lab-after kPEPE rsi < 40 on 1d')
  expect(await run($, 'lab-after', 'gold rsi < 40 on 1d')).toBe('History: Gold 1d has only 0 closed candles so far, too few to ask (50 needed).\nNext: /lab-after gold rsi < 40 on 4h')
  // Asked again later: the same, never "try again in a minute".
  expect(await run($, 'lab-after', 'kPEPE rsi < 40 on 1w')).not.toMatch(/Could not read|try again in a minute/)
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'SOL', when: 'rsi < 40', interval: '1d' })).toBe('Could not read SOL 1d history from Hyperliquid just now; try again in a minute.')
  expect(ledgerKeys(store)).toEqual([])
  expect(await call($, READ_TOOL_NAME, {})).toMatch(/^Chart: BTC 1h,/m)
  await settle($)
})

test('#2 the /lab-swarm head: an everyday word after the coin is the word; the coin named runs, or the ask is refused, never a stock', { timeoutMs: 240_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withWords, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-swarm', `sol 4h now: ${SWARM}`)).toMatch(/^Swarm: 2 rules on SOL 4h on Hyperliquid/)
  expect(await run($, 'lab-swarm', `btc now: ${SWARM}`)).toMatch(/^Swarm: 2 rules on BTC 1h on Hyperliquid/)
  expect(await run($, 'lab-swarm', `btc 4h Now: ${SWARM}`)).toMatch(/^Swarm: 2 rules on BTC 4h on Hyperliquid/)
  // Other words around it: refused as no name, as 1.4.7 refused them; nothing counted.
  expect(await run($, 'lab-swarm', `eth 1h at no cost: ${SWARM}`)).toMatch(/^No Hyperliquid perp named no\. Name .*\nNext: /)
  expect(await run($, 'lab-swarm', `eth 4h, no cost: ${SWARM}`)).toMatch(/^No Hyperliquid perp named no\. Name .*\nNext: /)
  expect(await run($, 'lab-swarm', `this coin: ${SWARM}`)).toMatch(/^No Hyperliquid perp named this\. Name .*\nNext: /)
  expect(await run($, 'lab-swarm', `on this coin: ${SWARM}`)).toMatch(/^No Hyperliquid perp named this\. Name .*\nNext: /)
  expect(await run($, 'lab-swarm', `coin now: ${SWARM}`)).toMatch(/^No Hyperliquid perp named coin now\. Name .*\nNext: /)
  expect(await run($, 'lab-swarm', `btc deep now: ${SWARM}`)).not.toMatch(/\bNOW\b/)
  expect(ledgerKeys(store).filter(k => k.startsWith('xyz:'))).toEqual([])
  expect(ledgerKeys(store).sort()).toEqual(['BTC 1h', 'BTC 4h', 'SOL 4h'])
  // Alone, or in capitals, it is the stock, as typed.
  expect(await run($, 'lab-swarm', `now 4h: ${SWARM}`)).toMatch(/^Swarm: 2 rules on NOW 4h on Hyperliquid/)
  expect(await run($, 'lab-swarm', `sol COIN: ${SWARM}`)).toMatch(/^Swarm: 2 rules on COIN 1h on Hyperliquid/)
  expect(await run($, 'lab-swarm', `sol NOW: ${SWARM}`)).toMatch(/^Swarm: 2 rules on NOW 1h on Hyperliquid/)
  expect(await run($, 'lab-swarm', `sol $now: ${SWARM}`)).toMatch(/^Swarm: 2 rules on NOW 1h on Hyperliquid/)
  await settle($)
})

test('#3 test across: trailing plain words ("for now", "to be safe", "net of fees", "at no cost") are words, never a stock tried', { timeoutMs: 240_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withWords, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const words = (t: string) => t.split('\n').filter(l => /taken as the word/.test(l))
  const now = await run($, 'lab-test', 'rsi < 30 hold 5 across btc eth sol for now')
  expect(now).toMatch(/^Test across 5 coins on 1h: /)
  expect(now).toContain("Each coin's own fee a side (BTC 0.045%, ETH 0.045%, SOL 0.045%: Hyperliquid's)")
  expect(now).toContain('· FOR: no Hyperliquid perp by that name.')
  expect(words(now)).toEqual(['· now: taken as the word; NOW in capitals is the market.'])
  expect(words(await run($, 'lab-test', 'rsi < 30 hold 5 across btc eth sol now'))).toEqual(['· now: taken as the word; NOW in capitals is the market.'])
  expect(words(await run($, 'lab-test', 'rsi < 30 hold 5 across btc, eth and sol for now'))).toEqual(['· now: taken as the word; NOW in capitals is the market.'])
  expect(words(await run($, 'lab-test', 'rsi < 30 hold 5 across btc eth to be safe'))).toEqual(['· be: taken as the word; BE in capitals is the market.'])
  expect(words(await run($, 'lab-test', 'rsi < 30 hold 5 across btc and eth net of fees'))).toEqual(['· net: taken as the word; NET in capitals is the market.'])
  expect(words(await run($, 'lab-test', 'rsi < 30 hold 5 across btc eth sol at no cost'))).toEqual(['· cost: taken as the word; COST in capitals is the market.'])
  expect(words(await run($, 'lab-test', 'rsi < 30 hold 5 across btc eth, cost 0'))).toEqual(['· cost: taken as the word; COST in capitals is the market.'])
  // The tool: a coins string and a coins list read the same.
  expect(words(await call($, TEST_TOOL_NAME, { enter: 'rsi < 30', hold: 5, coins: 'btc eth for now', mark: false }))).toEqual(['· now: taken as the word; NOW in capitals is the market.'])
  expect(words(await call($, TEST_TOOL_NAME, { enter: 'rsi < 30', hold: 5, coins: ['BTC', 'ETH', 'now'], mark: false }))).toEqual(['· now: taken as the word; NOW in capitals is the market.'])
  // Only words: nothing runs, and the Next line names listed coins, never the words typed back.
  const only = await run($, 'lab-test', 'rsi < 30 hold 5 across now be')
  expect(only).toMatch(/^Next: \/lab-test rsi < 30 hold 5 across BTC ETH SOL on 1h$/m)
  expect(only).not.toMatch(/across now be/)
  expect(ledgerKeys(store).sort()).toEqual(['BTC 1h', 'ETH 1h', 'SOL 1h'])
  // Capitals or a $ keep the stock.
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across btc NOW')).toContain('NOW 0.009%')
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across btc $be')).toContain('BE 0.009%')
  expect(ledgerKeys(store).sort()).toEqual(['BTC 1h', 'ETH 1h', 'SOL 1h', 'xyz:BE 1h', 'xyz:NOW 1h'])
  await settle($)
})

test('#3 test across with the markets read down: an everyday word is still the word, never a market to wait for', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, isXyzDown: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const t = await run($, 'lab-test', 'rsi < 30 hold 5 across btc eth for now')
  expect(t).toContain('· now: taken as the word.')
  expect(t).not.toMatch(/could not be had|in a minute/)
  expect(ledgerKeys(store).sort()).toEqual(['BTC 1h', 'ETH 1h'])
  await settle($)
})

test('#4 /lab-like "this coin", "my coin": never the Coinbase stock; the chart stays and the next test runs on its coin', { timeoutMs: 240_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withWords, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'SOL 4h')
  expect(await run($, 'lab-like', 'this coin')).toMatch(/^No Hyperliquid perp named this\. Name .*\nNext: /)
  expect(await run($, 'lab-like', 'my coin')).toMatch(/^No Hyperliquid perp named my\. Name .*\nNext: /)
  expect(await run($, 'lab-like', 'on this coin')).toMatch(/^No Hyperliquid perp named this\. Name .*\nNext: /)
  expect(await run($, 'lab-like', 'this coin now')).toMatch(/^No Hyperliquid perp named this\. Name .*\nNext: /)
  expect(await run($, 'lab-like', 'coin now')).toMatch(/^No Hyperliquid perp named coin now\. Name .*\nNext: /)
  expect(await call($, READ_TOOL_NAME, {})).toMatch(/^Chart: SOL 4h,/m)
  expect(await run($, 'lab-test', 'rsi < 30 hold 5')).toMatch(/^Test: SOL 4h\b/)
  expect(ledgerKeys(store)).toEqual(['SOL 4h'])
  // A coin with it runs that coin, as round 6 read "btc now"; "coin" alone (or in capitals) is the stock, as typed.
  expect(await run($, 'lab-like', 'eth coin 4h')).toMatch(/^Moments like now: ETH 4h\b/)
  expect(await run($, 'lab-like', 'coin 4h')).toMatch(/^Moments like now: COIN 4h\b/)
  expect(await run($, 'lab-like', 'eth COIN 4h')).toMatch(/^Moments like now: COIN 4h\b/)
  await settle($)
})

test('#4 /lab-like "this coin" with the markets read down: the same refusal', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, isXyzDown: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'SOL 4h')
  expect(await run($, 'lab-like', 'this coin')).toMatch(/^No Hyperliquid perp named this\. Name .*\nNext: /)
  expect(await call($, READ_TOOL_NAME, {})).toMatch(/^Chart: SOL 4h,/m)
  await settle($)
})

test('#5 second look: an everyday word after long or short is the word, so the brief is on the chart coin, as in 1.4.7', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withWords, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  for (const idea of ['long coin here, it bounced off support', 'long the coin here, it bounced off support', 'long be here']) {
    const t = await call($, LOOK_TOOL_NAME, { idea })
    expect(t).toMatch(new RegExp(`^Second look at: ${idea} \\(BTC, long\\)\\.`, 'm'))
    expect(t).not.toMatch(/\bCOIN\b|\bBE\b|No Hyperliquid perp named|US-listed/)
  }
  // Capitals or a $ name the market.
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long COIN here' })).toMatch(/^Second look at: long COIN here \(COIN, long\)\./m)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long here, $coin looks strong' })).toMatch(/\(COIN, long\)\./)
  await settle($)
})

test('#5 second look with the markets read down: "long coin here" is the chart coin, with no line about a market to wait for', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, isXyzDown: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const t = await call($, LOOK_TOOL_NAME, { idea: 'long coin here, it bounced off support' })
  expect(t).toMatch(/^Second look at: long coin here, it bounced off support \(BTC, long\)\./m)
  expect(t).not.toMatch(/could not be had|No Hyperliquid perp named/)
  await settle($)
})

test('#6 /lab-fee "0.035 now" and "reset now" are the member\'s own fee; "0.035 net" changes nothing; name first or capitals set the market', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withWords, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-fee', '0.035 now')).toMatch(/^Your fee is set: 0\.035% a side on crypto coins\./)
  expect(store.get('fees')).toEqual({ coins: {}, tier: 0.035 })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-test', 'rsi < 30 hold 5')).toMatch(/Fee 0\.035% a side/)
  expect(await run($, 'lab-fee', 'reset now')).toMatch(/^Back to Hyperliquid's fees: .* Your own fees are gone\./)
  expect(store.get('fees')).toBeUndefined()
  expect(await run($, 'lab-fee', '0.03 for now')).toMatch(/^Your fee is set: 0\.03% a side on crypto coins\./)
  expect(await run($, 'lab-fee', '0.035 net')).toBe('Nothing was changed: "net" after the fee reads as a word here (NET in capitals is the market).\nNext: /lab-fee 0.035 sets yours.')
  expect(await run($, 'lab-fee', 'reset coin')).toBe('Nothing was changed: "coin" after the reset reads as a word here (COIN in capitals is the market).\nNext: /lab-fee shows the fees the tests use.')
  expect(store.get('fees')).toEqual({ coins: {}, tier: 0.03 })
  // The Next line runs as said: the member's own fee, never one set on the stock.
  expect(await run($, 'lab-fee', '0.035')).toMatch(/^Your fee is set: 0\.035% a side/)
  expect(store.get('fees')).toEqual({ coins: {}, tier: 0.035 })
  // Name first, capitals, or a ticker typed on purpose: the market.
  expect(await run($, 'lab-fee', 'now 0.02')).toMatch(/^NOW's fee is set: 0\.02% a side/)
  expect(await run($, 'lab-fee', '0.02 COIN')).toMatch(/^COIN's fee is set: 0\.02% a side/)
  expect(await run($, 'lab-fee', '0.02 nvda')).toMatch(/^NVDA's fee is set: 0\.02% a side/)
  expect(await run($, 'lab-fee', 'now')).toMatch(/^Tests on NOW pay 0\.02% a side/)
  await settle($)
})

test('#6 /lab-fee with the markets read down: "0.035 net" changes nothing and waits for no read; "0.035 now" sets the member\'s fee', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, isXyzDown: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-fee', '0.035 net')).toBe('Nothing was changed: "net" after the fee reads as a word here.\nNext: /lab-fee 0.035 sets yours.')
  expect(store.get('fees')).toBeUndefined()
  expect(await run($, 'lab-fee', '0.035 now')).toMatch(/^Your fee is set: 0\.035% a side on crypto coins\./)
  await settle($)
})
