// Review round 6 for 1.4.9: "/lab-like btc now" runs BTC, never the ServiceNow stock; an after question with under 50
// candles says too few and where more are, never "could not read"; an unknown name's hint names crypto coins only for
// asks a market refuses; with no chart, compare and mark say back only what would run; SPX given to an alert or a
// second look says it is a crypto coin. No network.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, LOOK_TOOL_NAME, READ_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { BAND, NOW, XYZ_FIXTURE, candlesFixture, engine, typed } from './fixtures'

/** $.store, readable by the test, and the tools as registered. */
function world(on: On): { store: Map<string, unknown>; regs: { name: string; inputSchema?: unknown }[] } {
  const store = new Map<string, unknown>()
  const regs: { name: string; inputSchema?: unknown }[] = []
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
  on('tool.register', (_, e) => {
    regs.push(e as { name: string; inputSchema?: unknown })
    return { value: { tool: `mcp__lab-desk__${e.name}` } }
  })
  return { store, regs }
}

const settle = async ($: Engine) => {
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
}

const call = async ($: Engine, tool: string, input: Record<string, unknown>) => String((await $.tool.call({ tool, ...input } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string) => (await $.command.run(typed(command, args))).text ?? ''

/** The tries ledger's coins and intervals. */
const ledgerKeys = (store: Map<string, unknown>) => Object.keys((store.get('ledger') as Record<string, unknown> | undefined) ?? {})

/** The markets read with the ServiceNow stock (NOW) listed too, as the live read lists it. */
const withNow = () =>
  JSON.stringify([
    { ...XYZ_FIXTURE[0], universe: [...XYZ_FIXTURE[0].universe, { name: 'xyz:NOW', szDecimals: 2, deployerFeeScale: '1.0', growthMode: 'enabled' }] },
    [...XYZ_FIXTURE[1], { funding: '0.00001', openInterest: '1000.0', markPx: '1000.0', midPx: '1000.0', prevDayPx: '990.0', dayNtlVlm: '1000000.0', oraclePx: '1000.0' }],
  ])

test('#5 /lab-like btc now runs BTC and leaves the chart on BTC 1h, so the next test counts its try on BTC', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withNow, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const like = await run($, 'lab-like', 'btc now')
  expect(like).toMatch(/^Moments like now: BTC 1h\b/)
  expect(like).not.toMatch(/\bNOW\b/)
  expect(await call($, READ_TOOL_NAME, {})).toMatch(/^Chart: BTC 1h,/m)
  expect(await run($, 'lab-test', 'rsi < 30 hold 10')).toMatch(/^Test: BTC 1h\b/)
  expect(ledgerKeys(store)).toEqual(['BTC 1h'])
  // Other ways to say it: the coin typed is the one read.
  expect(await run($, 'lab-like', 'what looks like btc now')).toMatch(/^Moments like now: BTC 1h\b/)
  expect(await run($, 'lab-like', 'BTC Now.')).toMatch(/^Moments like now: BTC 1h\b/)
  expect(await run($, 'lab-like', 'sol ahead 20 now')).toMatch(/^Moments like now: SOL 1h\b/)
  expect(await run($, 'lab-like', 'eth 4h now')).toMatch(/^Moments like now: ETH 4h\b/)
  // Two coins: the last one, as dev 1.4.7 read it; "now" alone is the ServiceNow stock, as typed.
  expect(await run($, 'lab-like', 'btc eth 1h')).toMatch(/^Moments like now: ETH 1h\b/)
  expect(await run($, 'lab-like', 'now 4h')).toMatch(/^Moments like now: NOW 4h\b/)
  expect(await run($, 'lab-like', 'now now 4h')).toMatch(/^Moments like now: NOW 4h\b/)
  expect(await run($, 'lab-like', 'btc NOW 1h')).toMatch(/^Moments like now: BTC 1h\b/)
  await settle($)
})

test('#5 /lab-like btc now while the markets read is down still runs BTC', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, isXyzDown: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-like', 'btc now')).toMatch(/^Moments like now: BTC 1h\b/)
  await settle($)
})

test('#1 in bar replay on the chart\'s own coin and interval, an after question with under 50 candles says too few and a shorter interval', { timeoutMs: 120_000 }, async ($, on) => {
  // kPEPE and Gold: 140 candles, so the 100 the replay hides leave about 40.
  engine(on, { markets: true, candles: c => candlesFixture(c === 'kPEPE' || c.endsWith('GOLD') ? 140 : 600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const once = (t: string, head: string, next: string) => {
    expect(t).toMatch(new RegExp(`^History: ${head} has only \\d+ closed candles so far, too few to ask \\(50 needed\\)\\.\\nNext: `))
    expect(t.split('\n')[1]).toBe(next)
    expect(t).not.toMatch(/Could not read|try again in a minute/)
    expect(t.split('Next: ').length).toBe(2)
  }
  await run($, 'lab-chart', 'kpepe 4h')
  expect(await run($, 'lab-chart', 'replay')).toMatch(/UTC:/)
  once(await run($, 'lab-after', 'rsi < 40'), 'kPEPE 4h', 'Next: /lab-after kPEPE rsi < 40 on 1h')
  once(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'kPEPE', when: 'rsi < 40', interval: '4h' }), 'kPEPE 4h', 'Next: /lab-after kPEPE rsi < 40 on 1h')
  await run($, 'lab-chart', 'replay off')
  await run($, 'lab-chart', 'gold 4h')
  expect(await run($, 'lab-chart', 'replay')).toMatch(/UTC:/)
  once(await run($, 'lab-after', 'rsi < 30'), 'Gold 4h', 'Next: /lab-after gold rsi < 30 on 1h')
  once(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'gold', when: 'rsi < 30', interval: '4h' }), 'Gold 4h', 'Next: /lab-after gold rsi < 30 on 1h')
  expect(ledgerKeys(store)).toEqual([])
  await settle($)
})

test('#1 in bar replay on a 1m chart, too few candles point to replay off (no shorter interval)', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(140) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1m')
  expect(await run($, 'lab-chart', 'replay')).toMatch(/UTC:/)
  const t = await run($, 'lab-after', 'rsi < 40')
  expect(t).toMatch(/^History: BTC 1m has only \d+ closed candles so far, too few to ask \(50 needed\)\. With practice off, the same ask reads up to now\.\nNext: \/lab-chart practice off$/)
  await settle($)
})

test('#1 live, a young coin with under 50 candles says too few and a shorter interval; an empty read too (round 7)', { timeoutMs: 120_000 }, async ($, on) => {
  const opts: { young: number } = { young: 37 }
  engine(on, { markets: true, candles: c => (c !== 'kPEPE' ? candlesFixture(600) : opts.young === 0 ? [] : candlesFixture(opts.young)) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const t = await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'kPEPE', when: 'rsi < 40', interval: '4h' })
  expect(t).toMatch(/^History: kPEPE 4h has only 3\d closed candles so far, too few to ask \(50 needed\)\.\nNext: \/lab-after kPEPE rsi < 40 on 1h$/)
  // The Next works as typed: on 1h the same young coin is read (the fixture answers the same 37 candles, so too few again, said the same way).
  expect(await run($, 'lab-after', 'kPEPE rsi < 40 on 1h')).toMatch(/^History: kPEPE 1h has only 3\d closed candles so far, too few to ask \(50 needed\)\.\nNext: \/lab-after kPEPE rsi < 40 on 15m$/)
  // On 1m there is no shorter interval: the Next waits for more candles.
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'kPEPE', when: 'rsi < 40', interval: '1m' })).toMatch(/^History: kPEPE 1m has only 3\d closed candles so far, too few to ask \(50 needed\)\. In an hour more 1m candles have closed\.\nNext: \/lab-chart kPEPE 1m$/)
  // Nothing closed yet (read without error): too few, as the like and test asks say it (round 7 #1).
  opts.young = 0
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'kPEPE', when: 'rsi < 40', interval: '1d' })).toBe('History: kPEPE 1d has only 0 closed candles so far, too few to ask (50 needed).\nNext: /lab-after kPEPE rsi < 40 on 4h')
  await settle($)
})

test('#2 an unknown name in a deep, funding or open interest ask: the hint names crypto coins only; other asks keep the market hint', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const crypto = 'No Hyperliquid perp named Dow Jones. Name a listed coin, e.g. BTC, ETH or SOL.\nNext: ask Claude "the same on BTC"'
  const markets = 'No Hyperliquid perp named Dow Jones. Name a listed coin or market, e.g. BTC, Gold or S&P 500.\nNext: ask Claude "the same on BTC"'
  expect(await call($, TEST_TOOL_NAME, { coin: 'Dow Jones', enter: 'rsi < 35', hold: 12, interval: '1h', deep: true })).toBe(crypto)
  expect(await call($, TEST_TOOL_NAME, { coin: 'Dow Jones', enter: 'oi change 24 > 10', hold: 12, interval: '1h' })).toBe(crypto)
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'Dow Jones', when: 'funding > 20' })).toBe(crypto)
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'Dow Jones', when: 'rsi < 30', deep: true })).toBe(crypto)
  expect(await call($, SWARM_TOOL_NAME, { coin: 'Dow Jones', rules: ['rsi < 30 hold 6', 'rsi > 70 hold 6 short'], deep: true })).toBe(crypto)
  // A market takes these: the market hint, as round 5 made it (a swarm's oi rules are left out on a market, not refused).
  expect(await call($, TEST_TOOL_NAME, { coin: 'Dow Jones', enter: 'rsi < 35', hold: 12, interval: '1h' })).toBe(markets)
  expect(await call($, TEST_TOOL_NAME, { coin: 'Dow Jones', enter: 'funding < 0', hold: 12, interval: '1h' })).toBe(markets)
  expect(await call($, SWARM_TOOL_NAME, { coin: 'Dow Jones', rules: ['oi change 24 > 10 hold 12 short', 'rsi > 70 hold 6 short'] })).toBe(markets)
  expect(ledgerKeys(store)).toEqual([])
  await settle($)
})

test('#3 with no chart, compare says back only a name that would compare; other words get ETH, which then works', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const eth = 'Open a chart first, then /lab-chart compare ETH.\nNext: /lab-chart BTC 1h'
  for (const words of ['dow jones', 'eth 4h', 'eth and sol', '"eth"', 'nasdaq composite', 'x'.repeat(300)]) expect(await run($, 'lab-chart', `compare ${words}`)).toBe(eth)
  // A listed name is said back as typed (BTC opens ETH's chart first), as round 5 made it.
  expect(await run($, 'lab-chart', 'compare gold')).toBe('Open a chart first, then /lab-chart compare gold.\nNext: /lab-chart BTC 1h')
  expect(await run($, 'lab-chart', 'compare sol')).toBe('Open a chart first, then /lab-chart compare sol.\nNext: /lab-chart BTC 1h')
  expect(await run($, 'lab-chart', 'compare btc')).toBe('Open a chart first, then /lab-chart compare btc.\nNext: /lab-chart ETH 1h')
  // The Next as said: it runs.
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-chart', 'compare ETH')).toMatch(/^ETH is on the BTC chart as a % line\./)
  await settle($)
})

test('#3 with no chart and the markets read down, a market word is still said back (it waits for that read)', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, isXyzDown: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-chart', 'compare gold')).toBe('Open a chart first, then /lab-chart compare gold.\nNext: /lab-chart BTC 1h')
  expect(await run($, 'lab-chart', 'compare eth 4h')).toBe('Open a chart first, then /lab-chart compare ETH.\nNext: /lab-chart BTC 1h')
  await settle($)
})

test('#3 with no chart, mark says back only words that read as a mark; other words get the usual example, which then works', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const usual = 'Open a chart first, then /lab-mark 65000 resistance.\nNext: /lab-chart BTC 1h'
  for (const words of ['foo bar', 'resistance 65000', 'support here', 'list', 'fib 58000', 'fib foo']) expect(await run($, 'lab-mark', words)).toBe(usual)
  for (const words of ['fib', 'fib 58000 65000', 'trend lows', '65000 resistance', '58000 60000 demand', '65k'])
    expect(await run($, 'lab-mark', words)).toBe(`Open a chart first, then /lab-mark ${words}.\nNext: /lab-chart BTC 1h`)
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-mark', '65000 resistance')).toMatch(/^Drew /)
  await settle($)
})

test('#4 SPX given to a chart-tool alert (a price or a condition) or a second look says once it is a crypto coin', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, mainExtra: [{ name: 'SPX', markPx: '1.2', prevDayPx: '1.1' }], candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { regs } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const note = 'SPX here is a crypto coin; the S&P 500 is sp500.'
  const times = (t: string) => t.split('SPX here is a crypto coin').length - 1
  const price = await call($, CHART_TOOL_NAME, { alerts: [{ coin: 'SPX', price: 7000 }] })
  expect(price).toContain(`Alert set: SPX above 7,000. 7,000 is far from the price now (1.2000). The desk tells you once when it gets there, while Claude Code is open. A price reached while it was closed is told at the next open. ${note}`)
  expect(times(price)).toBe(1)
  const when = await call($, CHART_TOOL_NAME, { alerts: [{ coin: 'spx', when: 'rsi < 30' }] })
  expect(when).toContain(note)
  expect(times(when)).toBe(1)
  // The chart's own coin SPX and an SPX alert in one call: said once.
  expect(times(await call($, CHART_TOOL_NAME, { coin: 'SPX', alerts: [{ coin: 'SPX', price: 2 }, { coin: 'SPX', price: 0.5 }] }))).toBe(1)
  // Another coin's alert, or the S&P 500's own: no note.
  expect(await call($, CHART_TOOL_NAME, { coin: 'BTC', alerts: [{ coin: 'BTC', price: 200000 }, { coin: 'S&P 500', price: 8000 }] })).not.toContain('SPX here')
  const look = await call($, LOOK_TOOL_NAME, { idea: 'long the index here', coin: 'SPX' })
  expect(look.split('\n')[1]).toBe(note)
  expect(times(look)).toBe(1)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long here', coin: 'ETH' })).not.toContain('SPX here')
  // The coin fields say it too, so Claude asks for the S&P 500 by its name.
  type Field = { description?: string }
  type Schema = { properties?: Record<string, Field & { items?: { properties?: Record<string, Field> } }> }
  const schema = (name: string) => (regs.find(r => r.name === name)?.inputSchema ?? {}) as Schema
  const said = 'SPX is a crypto coin, not the index: the S&P 500 is "S&P 500"'
  // Said once among the tools always in the prompt: on the chart's own coin, not again on its alerts' coin.
  expect(schema('chart').properties?.coin?.description).toContain(said)
  expect(schema('chart').properties?.alerts?.items?.properties?.coin?.description).not.toContain(said)
  expect(schema('chart_second_look').properties?.coin?.description).toContain(said)
  expect(schema('chart_workshop').properties?.coin?.description).toContain(said)
  await settle($)
})
