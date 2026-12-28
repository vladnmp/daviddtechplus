// The second half of fresh156.test.tsx: what the review of that part found. Two files, so that neither comes near the
// time limit of a file on a busy PC.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, Market } from '../types'
import { INFO_URL } from '../hooks/data'
import { fanFrom } from '../hooks/forecast'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import { BRIEF_FIXTURE, NOW, PANE } from './fixtures'
import type { WorldOptions } from './fixtures'
import { H, M, rangeDesk, typed, walk } from './fixtures-c'

const TOOL = 'mcp__daviddtechplus__analyze_asset'
/** DaviddTech+'s answer at the live price it was sent, as the server echoes it: ±5% around it. */
const at = (price: number) => ({
  content: [{ type: 'text' as const, text: '# brief' }],
  isError: false,
  structuredContent: { ...BRIEF_FIXTURE, data: { ...BRIEF_FIXTURE.data, reference_price: null }, at_your_price: { price_now: price, central_path_at_horizon: price, range_80_at_horizon: [price * 0.95, price * 1.05] } },
})
const call = async ($: Engine, tool: string, fields: Record<string, unknown> = {}): Promise<string> => String((await $.tool.call({ tool, ...fields } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string): Promise<string> => String((await $.command.run(typed(command, args) as never)).text ?? '')
const line = (text: string, re: RegExp): string => text.split('\n').find(l => re.test(l)) ?? ''
const ask = (text: string) => ({ text, origin: { kind: 'composer' }, wait: false }) as never

/** The desk on the range market, with Hyperliquid and DaviddTech+ each on a switch, and what it asks counted. */
async function desk($: Engine, on: On, opts: WorldOptions & { series?: (interval: string) => Candle[] } = {}, surface: 'desktop' | 'terminal' = 'desktop') {
  const net = { tried: 0, isDown: false, isPricesDown: false, isPricesEmpty: false, isMarketsDown: false, isCandlesDown: false, held: null as Promise<void> | null, isPlusDown: false, isPlusBusy: false, busySays: 'busy', isPlusLost: false, heldPlus: null as Promise<void> | null, context: [] as string[][], typed: [] as string[], asks: [] as Record<string, unknown>[] }
  const isOut = (body: string) => net.isDown || (net.isPricesDown && body.includes('metaAndAssetCtxs')) || (net.isMarketsDown && body.includes('"xyz"')) || (net.isCandlesDown && body.includes('candleSnapshot'))
  // With a matcher, so it stands beside the shared engine's own http.fetch.
  on('http.fetch', { url: INFO_URL }, async (_, e, next) => {
    net.tried++
    if (net.held) await net.held
    const body = typeof e.init?.body === 'string' ? e.init.body : ''
    if (net.isPricesEmpty && body.includes('metaAndAssetCtxs')) return { value: { status: 200, ok: true, headers: {}, text: 'null' } }
    return isOut(body) ? { value: { status: 503, ok: false, headers: {}, text: 'down' } } : next(e)
  })
  on('prompt.submit', (_, e) => (net.context.push([...(e.context ?? [])]), net.typed.push(e.text), { text: e.text }))
  on('mcp.call', { tool: 'analyze_asset' }, async (_, e, next) => {
    if (net.heldPlus) await net.heldPlus
    return next(e)
  })
  on('config.set', (_, e) => ({ value: e.value }))
  const w = await rangeDesk($, on, surface, {
    tools: [TOOL],
    mcpTool: (server, tool, args) => {
      if (net.isPlusDown || server !== 'daviddtechplus') throw new Error('not connected')
      if (tool === 'get_usage') return { content: [], isError: false, structuredContent: opts.usage ?? { tier: 'member' } }
      net.asks.push(args)
      if (net.isPlusLost) throw new Error('timed out')
      if (net.isPlusBusy) return { content: [{ type: 'text' as const, text: net.busySays }], isError: true }
      // The 20 day range is twice as far off, so its words tell it from the 5 day one.
      return args.price_now === undefined ? { ...at(1), structuredContent: BRIEF_FIXTURE } : at(Number(args.price_now) * (args.horizon === 20 ? 2 : 1))
    },
    ...opts,
  })
  w.store.set('tourStep', 0)
  return { w, net }
}

// ---- What the review of this part found -----------------------------------------------------------------------------

test('a chart opened again while Hyperliquid does not answer keeps the time of its candles: no hours-old price is said as now', { timeoutMs: 60_000 }, async ($, on) => {
  const WALLET = '0x' + 'a'.repeat(40)
  const { w, net } = await desk($, on, {
    position: () => ({ assetPositions: [{ position: { coin: 'BTC', szi: '0.5', entryPx: '99000', unrealizedPnl: '-4500', liquidationPx: '80000' } }] }),
    orders: () => [],
  })
  await run($, 'lab-chart', 'BTC 1h')
  await call($, TRADES_TOOL_NAME, { wallet: WALLET, keep: true, position: true })
  await run($, 'lab-chart', 'close')
  // The prices and the candles can't be read; the wallet's own state can.
  net.isPricesDown = true
  net.isCandlesDown = true
  await w.clock.advance(3 * H)
  const text = await call($, CHART_TOOL_NAME, { add: ['rsi'] })
  expect(line(text, /^Chart: /)).toMatch(/^Chart: BTC 1h, 300 candles as of 12:00 UTC \(last refresh failed: /)
  expect(line(text, /^Your BTC long/)).toMatch(/^Your BTC long: 0\.5 BTC from 99,000 \(−\$4,500\)\. Liquidation 80,000\. /)
  await $.prompt.submit(ask('and now?'))
  expect(net.context.at(-1)?.[0]).toMatch(/^Lab desk chart on screen: BTC 1h, price [\d,.]+ as of 12:00 UTC · /)
  expect(await run($, 'lab-ind', 'what rsi')).toMatch(/\nBTC 1h as of 12:00 UTC: \d+\.\d \(on the chart\)\.\n/)
  expect(await call($, TRADES_TOOL_NAME, { position: true })).toMatch(/^Your BTC long: 0\.5 BTC from 99,000 \(−\$4,500\)\. /)
  // Read after all, they are said as now again.
  net.isPricesDown = false
  net.isCandlesDown = false
  await w.clock.advance(M)
  expect(await call($, READ_TOOL_NAME)).not.toMatch(/ as of /)
})

test('an open chart whose refresh works never says "as of", also when it shares the watchlist\'s read of the prices', { timeoutMs: 60_000 }, async ($, on) => {
  const { w } = await desk($, on)
  await run($, 'lab-watch', 'BTC ETH')
  // The watchlist reads every 30 s; this chart's 15 s beats then take a price up to 10 s old.
  for (const wait of [24_000, 7_000]) {
    await w.clock.advance(wait)
    await run($, 'lab-chart', 'BTC 5m')
    const old: number[] = []
    for (let s = 1; s <= 32; s++) {
      await w.clock.advance(1_000)
      if (/ as of /.test(await call($, READ_TOOL_NAME, { candles: 1 }))) old.push(s)
    }
    expect(old).toEqual([])
  }
})

test('an answer that comes after its setting changed is never drawn: off stays off, 5 days stays 5 days', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  const shown = async () => line(await call($, READ_TOOL_NAME), /^DaviddTech\+ forecast range/)
  let answer = (): void => undefined
  net.heldPlus = new Promise(res => (answer = res))
  const open = run($, 'lab-chart', 'BTC 1h')
  await w.clock.advance(2_000)
  await open
  const off = call($, CHART_TOOL_NAME, { settings: { forecast: 'off' } })
  await w.clock.advance(2_000)
  await off
  net.heldPlus = null
  answer()
  await w.clock.advance(1_000)
  expect(net.asks).toHaveLength(1)
  expect(await shown()).toBe('')
  // Kept all the same: on again draws it without a new request.
  await call($, CHART_TOOL_NAME, { settings: { forecast: 'on' } })
  expect(await shown()).toMatch(/80% range 92,267 to 101,979 /)
  net.heldPlus = new Promise(res => (answer = res))
  const long = call($, CHART_TOOL_NAME, { settings: { horizon: '20' } })
  await w.clock.advance(2_000)
  await long
  await call($, CHART_TOOL_NAME, { settings: { horizon: '5' } })
  net.heldPlus = null
  answer()
  await w.clock.advance(1_000)
  expect(net.asks.map(a => a.horizon)).toEqual([5, 20])
  expect(await shown()).toMatch(/80% range 92,267 to 101,979 /)
  await call($, CHART_TOOL_NAME, { settings: { horizon: '20' } })
  expect(await shown()).toMatch(/80% range 184,534 to 203,958 /)
  expect(net.asks).toHaveLength(2)
})

test('settings and another coin in one call ask for that coin alone; with Hyperliquid down the settings are said all the same', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  await call($, CHART_TOOL_NAME, { coin: 'ETH', settings: { horizon: '20' } })
  expect(net.asks.map(a => `${a.symbol} ${a.horizon}`)).toEqual(['BTC/USD 5', 'ETH/USD 20'])
  // The chart's own coin named: its range follows at once.
  await call($, CHART_TOOL_NAME, { coin: 'eth', settings: { horizon: '5' } })
  expect(net.asks.map(a => `${a.symbol} ${a.horizon}`)).toEqual(['BTC/USD 5', 'ETH/USD 20', 'ETH/USD 5'])
  net.isDown = true
  await w.clock.advance(M)
  expect(await call($, CHART_TOOL_NAME, { coin: 'SOL', settings: { forecast: 'off' } })).toBe('Forecast range on the chart: off (nothing is asked).\nHyperliquid is not answering just now, so SOL was not opened, and nothing else on the chart was changed. Try again in a minute.\nNext: ask Claude "try that again"')
  expect(await call($, READ_TOOL_NAME)).not.toMatch(/80% range/)
})

test('a range that failed at the 6 hours is asked again 6 hours later on a chart left open, and not before', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 4h')
  net.isPlusBusy = true
  await w.clock.advance(6 * H + 5 * M)
  expect(net.asks).toHaveLength(2)
  net.isPlusBusy = false
  await w.clock.advance(5 * H)
  expect(net.asks).toHaveLength(2)
  await w.clock.advance(H + 5 * M)
  expect(net.asks).toHaveLength(3)
  expect(line(await call($, READ_TOOL_NAME), /^DaviddTech\+ forecast range/)).toMatch(/80% range/)
})

/** A range read `age` ms ago, as the store keeps it: a chart opened now draws it and asks nothing. */
const kept = (age: number) => ({ at: NOW - age, view: { coin: 'BTC', horizon: 5, at: NOW - age, status: 'ok', fan: fanFrom(at(97_123).structuredContent), note: '' } })

test('DaviddTech+ away or busy after the 6 hours: another timeframe keeps the range with its time, and it is asked again within minutes', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 4h')
  await run($, 'lab-chart', 'close')
  await w.clock.advance(6 * H + M)
  const range = async () => line(await call($, READ_TOOL_NAME, { candles: 1 }), /^DaviddTech\+ forecast range/)
  // Not reached at all.
  net.isPlusDown = true
  await run($, 'lab-chart', 'BTC 1h')
  expect(await range()).toMatch(/80% range 92,267 to 101,979 .* at 97,123, asked 12:00 UTC\./)
  await run($, 'lab-chart', 'BTC 15m')
  expect(await range()).toMatch(/80% range 92,267 to 101,979 /)
  // Reached but busy, in the words it uses then: each try waits twice as long as the one before.
  Object.assign(net, { isPlusDown: false, isPlusBusy: true, busySays: 'The forecast could not be completed right now. Please try again in a minute.' })
  await w.clock.advance(20 * M)
  expect(net.asks.length).toBeGreaterThan(2)
  expect(net.asks.length).toBeLessThanOrEqual(6)
  expect(await range()).toMatch(/80% range 92,267 to 101,979 .* at 97,123, asked 12:00 UTC\./)
  net.isPlusBusy = false
  await w.clock.advance(20 * M)
  expect(await range()).toMatch(/asked 18:\d\d UTC/)
  const asked = net.asks.length
  await w.clock.advance(H)
  expect(net.asks).toHaveLength(asked)
})

/** The kept range is 6 hours old, the pane was closed and nothing has asked yet: what the next presses cost. */
async function pressesIn($: Engine, on: On, away: Record<string, unknown>) {
  const { w, net } = await desk($, on)
  w.store.set('forecast:BTC:5', kept(6 * H - M))
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'close')
  await w.clock.advance(5 * M)
  Object.assign(net, away)
  for (const iv of ['4h', '15m', '5m', '1h']) await run($, 'lab-chart', `BTC ${iv}`)
  const first = net.asks.length
  await run($, 'lab-chart', 'close')
  await w.clock.advance(61_000)
  for (const iv of ['4h', '15m']) await run($, 'lab-chart', `BTC ${iv}`)
  return { w, net, first, range: line(await call($, READ_TOOL_NAME, { candles: 1 }), /^DaviddTech\+ forecast range/) }
}

test('an answer lost on the way: four timeframes pressed one after the other cost one request, a minute later one more', { timeoutMs: 60_000 }, async ($, on) => {
  const { net, first, range } = await pressesIn($, on, { isPlusLost: true })
  expect([first, net.asks.length]).toEqual([1, 2])
  expect(range).toMatch(/80% range 92,267 to 101,979 /)
})

test('old or missing market data: timeframes pressed one after the other cost one request, and no other within 6 hours', { timeoutMs: 60_000 }, async ($, on) => {
  const { net, first, range } = await pressesIn($, on, { isPlusBusy: true, busySays: 'Market data is temporarily unavailable. Please try again in a few minutes.' })
  expect([first, net.asks.length]).toEqual([1, 1])
  expect(range).toMatch(/80% range 92,267 to 101,979 /)
  // The person's own ask always goes out.
  net.isPlusBusy = false
  expect(await call($, CHART_TOOL_NAME, { show_range: true })).toMatch(/Asked DaviddTech\+ for the forecast range \(1 request\)/)
  expect(net.asks).toHaveLength(2)
})

test('old market data ("please try again later") costs a request each time: the range stays, and the next ask is 6 hours later', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 4h')
  Object.assign(net, { isPlusBusy: true, busySays: 'The latest available data for BTC/USD is from 2026-11-12. The data looks stale; please try again later.' })
  await w.clock.advance(6 * H + 5 * M)
  expect(net.asks).toHaveLength(2)
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^DaviddTech\+ forecast range/)).toMatch(/80% range 92,267 to 101,979 .* at 97,123, asked 12:00 UTC\./)
  net.isPlusBusy = false
  await w.clock.advance(5 * H)
  expect(net.asks).toHaveLength(2)
  await w.clock.advance(H + 5 * M)
  expect(net.asks).toHaveLength(3)
})

test('a first range that found DaviddTech+ busy comes by itself within minutes; "no requests left" is not asked again', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  Object.assign(net, { isPlusBusy: true, busySays: 'The analysis service is temporarily unavailable. Please try again in a minute.' })
  await run($, 'lab-chart', 'BTC 1h')
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^DaviddTech\+ forecast range/)).toMatch(/not drawn/)
  await w.clock.advance(2 * M)
  net.isPlusBusy = false
  await w.clock.advance(5 * M)
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^DaviddTech\+ forecast range/)).toMatch(/80% range/)
  await run($, 'lab-chart', 'close')
  Object.assign(net, { isPlusBusy: true, busySays: 'The daily limit of 40 briefs is used up. It resets at 00:00 UTC.' })
  await run($, 'lab-chart', 'ETH 1h')
  const asked = net.asks.length
  await w.clock.advance(H)
  expect(net.asks).toHaveLength(asked)
})

test('Hyperliquid away when the 6 hours are over: the range is asked at the price it gives once it answers', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  w.store.set('forecast:BTC:5', kept(6 * H - M))
  await run($, 'lab-chart', 'BTC 5m')
  net.isDown = true
  await w.clock.advance(5 * M)
  expect(net.asks).toHaveLength(0)
  net.isDown = false
  w.setPrice('BTC', 105_000)
  await w.clock.advance(M)
  expect(net.asks).toEqual([{ symbol: 'BTC/USD', horizon: 5, price_now: 105_000 }])
})

test('an answer lost on the way costs a few requests at most: each try waits twice as long as the one before', { timeoutMs: 120_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  w.store.set('forecast:BTC:5', kept(6 * H - M))
  await run($, 'lab-chart', 'BTC 5m')
  // Each request goes out and is counted; its answer never comes back.
  net.isPlusLost = true
  await w.clock.advance(H)
  expect(net.asks.length).toBeGreaterThan(2)
  expect(net.asks.length).toBeLessThanOrEqual(6)
  net.isPlusLost = false
  await w.clock.advance(H)
  expect(line(await call($, READ_TOOL_NAME), /^DaviddTech\+ forecast range/)).toMatch(/asked 13:\d\d UTC/)
  // Once one came, the next time starts at a minute again: a few tries in the first quarter of an hour, not one.
  await run($, 'lab-chart', 'BTC 4h')
  const before = net.asks.length
  net.isPlusLost = true
  await w.clock.advance(5 * H + 15 * M)
  expect(net.asks.length - before).toBeGreaterThan(2)
  expect(net.asks.length - before).toBeLessThanOrEqual(5)
})

test('the question about where the price could go names the live price only while it is live', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 4h')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'next' })
  expect(net.typed.at(-1)).toBe('Analyze BTC/USD with DaviddTech+ for the next 5 days at the live price 97,123 (price_now).')
  // Only the prices fail: the chart's own newest close is the price of now.
  net.isPricesDown = true
  await w.clock.advance(10 * M)
  await ui.press({ key: 'next' })
  expect(net.typed.at(-1)).toMatch(/ for the next 5 days at the live price (?!97,123)[\d,.]+ \(price_now\)\.$/)
  net.isDown = true
  await w.clock.advance(10 * M)
  await ui.press({ key: 'next' })
  expect(net.typed.at(-1)).toBe('Analyze BTC/USD with DaviddTech+ for the next 5 days.')
  await ui.unmount()
})

test('an indicator the scan has no word for is never sent to the scan', { timeoutMs: 60_000 }, async ($, on) => {
  await desk($, on, { series: walk })
  await run($, 'lab-chart', 'BTC 1h')
  const text = await call($, CHART_TOOL_NAME, { add: ['adx 200 200'] })
  expect(text).toMatch(/ADX 200 200 is painted, but its line is a little off: it needs 4,000 candles to settle and the chart reads 1,500\. On the chart: /)
  // A formula's own words read there: it is sent.
  const plot = await call($, CHART_TOOL_NAME, { clear: true, add: ['plot ta.ema(close, 900)'] })
  expect(plot).toMatch(/ needs 3,600 candles to settle and the chart reads 1,500\. \/lab-scan and \/lab-alert read enough for it\./)
  expect(await run($, 'lab-scan', 'ta.ema(close, 900) > 0 on 1h')).not.toMatch(/isn't a word|not part of/)
})
