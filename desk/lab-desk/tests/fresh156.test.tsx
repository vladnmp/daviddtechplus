// Numbers said as now are now (audit of 1.5.5, part "fresh"): the DaviddTech+ range is asked again after 6 hours in one
// session too, a price older than the chart's own refresh is read again first or said with its time, a changed forecast
// setting shows at once, an indicator's card gives the painted number, long averages get the candles they need in scans
// and alerts, and a read that failed never says that a coin does not exist.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, Fan, Market } from '../types'
import { parseAlert } from '../hooks/alerts'
import { contextLine } from '../hooks/context'
import { INFO_URL } from '../hooks/data'
import { fanCaption, fanFrom, legendLine } from '../hooks/forecast'
import { formulaWarmup } from '../hooks/formula'
import { formulaSettles, parseSpec, warmup } from '../hooks/indicators'
import type { Spec } from '../hooks/indicators'
import { parseScan } from '../hooks/scan'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import { BRIEF_FIXTURE, NOW, PANE, everyFake } from './fixtures'
import type { WorldOptions } from './fixtures'
import { BANNED, H, M, rangeDesk, typed } from './fixtures-c'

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

// ---- 2 and 6: the forecast range ------------------------------------------------------------------------------------

test('the range is kept 6 hours in one session: a chart opened before that asks nothing, one opened after it asks again', { timeoutMs: 120_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  expect(net.asks).toEqual([{ symbol: 'BTC/USD', horizon: 5, price_now: 97_123 }])
  // Closed, so nothing refreshes it by itself.
  await run($, 'lab-chart', 'close')
  await w.clock.advance(6 * H - M)
  await run($, 'lab-chart', 'BTC 4h')
  expect(net.asks).toHaveLength(1)
  await run($, 'lab-chart', 'close')
  w.setPrice('BTC', 105_000)
  await w.clock.advance(2 * M)
  await run($, 'lab-chart', 'BTC 1h')
  expect(net.asks).toEqual([{ symbol: 'BTC/USD', horizon: 5, price_now: 97_123 }, { symbol: 'BTC/USD', horizon: 5, price_now: 105_000 }])
  expect(line(await call($, READ_TOOL_NAME), /^DaviddTech\+ forecast range/)).toMatch(/80% range 99,750 to 110,250 .* at the live price 105,000\./)
})

test('a chart left open asks again once after 6 hours, and not before', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 4h')
  await w.clock.advance(6 * H - 2 * M)
  expect(net.asks).toHaveLength(1)
  w.setPrice('BTC', 105_000)
  await w.clock.advance(5 * M)
  expect(net.asks).toHaveLength(2)
  expect(net.asks[1]).toEqual({ symbol: 'BTC/USD', horizon: 5, price_now: 105_000 })
  await w.clock.advance(H)
  expect(net.asks).toHaveLength(2)
})

test('a guest is never spent on: 6 hours later the button is back, and nothing was asked', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, net } = await desk($, on, { usage: { tier: 'guest', remaining_today: 2, daily_limit: 3 } }, 'terminal')
  await run($, 'lab-chart', 'BTC 4h')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'range' })
  expect(net.asks).toHaveLength(1)
  expect(await ui.find({ type: 'Text', text: /^80% range/ })).toBeDefined()
  await w.clock.advance(6 * H + 3 * M)
  expect(net.asks).toHaveLength(1)
  expect(await ui.find({ type: 'Text', text: /^80% range/ })).toBeUndefined()
  expect(await ui.find({ key: 'range' })).toBeDefined()
  await ui.unmount()
})

test('a price the desk could not read again is never sent to DaviddTech+ as the live one', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 4h')
  await w.clock.advance(5 * H)
  net.isPricesDown = true
  await w.clock.advance(H + 5 * M)
  // The candles came, the prices did not: the range is asked with no price, so its words never say the live price.
  expect(net.asks).toEqual([{ symbol: 'BTC/USD', horizon: 5, price_now: 97_123 }, { symbol: 'BTC/USD', horizon: 5 }])
  const text = await call($, READ_TOOL_NAME, { candles: 1 })
  expect(line(text, /^Price /)).toMatch(/^Price 97,123 as of 17:00 UTC, /)
  expect(line(text, /^DaviddTech\+ forecast range/)).toMatch(/ · from the latest price\./)
})

test('DaviddTech+ away when the 6 hours are over: the range stays with its time, and is read once it answers', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 4h')
  net.isPlusDown = true
  await w.clock.advance(6 * H + 5 * M)
  const kept = line(await call($, READ_TOOL_NAME), /^DaviddTech\+ forecast range/)
  expect(kept).toMatch(/80% range 92,267 to 101,979 .* at 97,123, asked 12:00 UTC\./)
  // When it was asked is said once, by the legend.
  expect(kept).toContain('(the shaded band right of the last candle): ')
  expect(kept.split('asked ')).toHaveLength(2)
  net.isPlusDown = false
  await w.clock.advance(3 * M)
  expect(net.asks).toHaveLength(2)
  expect(line(await call($, READ_TOOL_NAME), /^DaviddTech\+ forecast range/)).toMatch(/asked 18:0\d UTC/)
})

test('the legend says "at the live price" only while it is: later the price and when it was asked', async () => {
  const fan = fanFrom(at(97_123).structuredContent) as Fan
  const fmt = (p: number) => p.toFixed(0)
  expect(legendLine(fan, 97_500, fmt, 200)).toMatch(/ · at the live price 97123$/)
  expect(legendLine(fan, 97_500, fmt, 200, '12:00 UTC')).toMatch(/ · at 97123, asked 12:00 UTC$/)
  expect(fanCaption(fan, 97_500, fmt, 200, '21 Nov 12:00 UTC').lineB).toMatch(/ · at 97123, asked 21 Nov 12:00 UTC$/)
  // A range that starts at a close or at the chart's latest price says that, as before.
  expect(legendLine(fanFrom(BRIEF_FIXTURE) as Fan, 97_500, fmt, 200, '12:00 UTC')).toMatch(/ · from the 15 Nov close$/)
})

test('the pane and chart_read say when an hour-old range was asked', { timeoutMs: 120_000 }, async ($, on) => {
  const { w } = await desk($, on, {}, 'terminal')
  await run($, 'lab-chart', 'BTC 1h')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^Darker shade/ }))?.text).toMatch(/ · at the live price 97,123$/)
  await w.clock.advance(H)
  expect((await ui.find({ type: 'Text', text: /^Darker shade/ }))?.text).toMatch(/ · at 97,123, asked 12:00 UTC$/)
  await ui.unmount()
})

// ---- 18: the settings -----------------------------------------------------------------------------------------------

test('settings: 20 days puts the 20 day range on the open chart, off takes it away, on brings it back without a new request', { timeoutMs: 60_000 }, async ($, on) => {
  const { net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  const long = await call($, CHART_TOOL_NAME, { settings: { horizon: '20' } })
  expect(long).toMatch(/^DaviddTech\+ forecast length: 20 days ahead\.\n/)
  expect(net.asks.map(a => a.horizon)).toEqual([5, 20])
  const off = await call($, CHART_TOOL_NAME, { settings: { forecast: 'off' } })
  expect(off).toMatch(/^Forecast range on the chart: off \(nothing is asked\)\.\n/)
  expect(off).not.toMatch(/80% range/)
  expect(await call($, READ_TOOL_NAME)).not.toMatch(/80% range/)
  const back = await call($, CHART_TOOL_NAME, { settings: { forecast: 'on', horizon: '5' } })
  expect(back).toMatch(/80% range/)
  // Both lengths were read within 6 hours: nothing new was asked.
  expect(net.asks).toHaveLength(2)
  await call($, CHART_TOOL_NAME, { settings: { palette: 'colorblind' } })
  expect(net.asks).toHaveLength(2)
})

test('settings with the pane closed or in practice ask nothing; the old range is not said, and the chart asks once it is live again', { timeoutMs: 120_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'close')
  expect(await call($, CHART_TOOL_NAME, { settings: { horizon: '20' } })).not.toMatch(/80% range/)
  expect(net.asks).toHaveLength(1)
  await run($, 'lab-chart', 'BTC 1h')
  expect(net.asks.map(a => a.horizon)).toEqual([5, 20])
  await run($, 'lab-chart', 'ETH 1h')
  await run($, 'lab-chart', 'practice 50')
  // ETH's 5 days were never read: in practice they are not asked either.
  await call($, CHART_TOOL_NAME, { settings: { horizon: '5' } })
  await w.clock.advance(M)
  expect(net.asks.map(a => `${a.symbol} ${a.horizon}`)).toEqual(['BTC/USD 5', 'BTC/USD 20', 'ETH/USD 20'])
  await run($, 'lab-chart', 'practice off')
  await w.clock.advance(M)
  expect(await call($, READ_TOOL_NAME)).toMatch(/80% range/)
  expect(net.asks.map(a => `${a.symbol} ${a.horizon}`)).toEqual(['BTC/USD 5', 'BTC/USD 20', 'ETH/USD 20', 'ETH/USD 5'])
})

// ---- 7: chart_read, the watchlist check and the line with each question ---------------------------------------------

test('chart_read with the pane closed reads the market again; the status line stays empty', { timeoutMs: 60_000 }, async ($, on) => {
  const { w } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'close')
  await w.clock.advance(8 * H)
  w.setPrice('BTC', 89_000)
  const reads = w.reads.length
  const text = await call($, READ_TOOL_NAME, { candles: 1 })
  expect(line(text, /^Price /)).toMatch(/^Price 89,000, 24h -7\.22%/)
  expect(text).toMatch(/\nThe chart pane is closed: chart with a coin opens it again\.\n/)
  expect(w.reads.length).toBe(reads + 1)
  expect(w.reads.at(-1)?.to).toBe(NOW + 8 * H)
  expect(w.statuses.at(-1)).toBeUndefined()
  // Asked again at once: the numbers are fresh, nothing more is read.
  await call($, READ_TOOL_NAME, { candles: 1 })
  expect(w.reads.length).toBe(reads + 1)
})

test('chart_read when Hyperliquid does not answer: the price and the candles say their time, with the day once it is another one', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'close')
  net.isDown = true
  await w.clock.advance(3 * H)
  const text = await call($, READ_TOOL_NAME, { candles: 1 })
  expect(line(text, /^Price /)).toMatch(/^Price 97,123 as of 12:00 UTC, 24h /)
  expect(line(text, /^Chart: /)).toMatch(/^Chart: BTC 1h, 300 candles as of 12:00 UTC \(last refresh failed: Hyperliquid answered 503\)\.$/)
  // Asked again at once: it was tried a moment ago, so the answer waits for nothing.
  const tried = net.tried
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^Price /)).toMatch(/^Price 97,123 as of 12:00 UTC, /)
  expect(net.tried).toBe(tried)
  await w.clock.advance(12 * H)
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^Price /)).toMatch(/^Price 97,123 as of 16 Nov 12:00 UTC, /)
  net.isDown = false
  await w.clock.advance(M)
  const back = await call($, READ_TOOL_NAME, { candles: 1 })
  expect(line(back, /^Price /)).toMatch(/^Price 97,123, 24h /)
  expect(line(back, /^Chart: /)).toMatch(/^Chart: BTC 1h, \d+ candles\.$/)
})

test('a market whose own prices could not be read says their time, though the crypto prices came', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on, { markets: true })
  await run($, 'lab-chart', 'gold 1h')
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^Price /)).not.toMatch(/ as of /)
  await run($, 'lab-chart', 'close')
  net.isMarketsDown = true
  await w.clock.advance(45_000)
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^Price /)).toMatch(/^Price [\d,.]+ as of 12:00 UTC, 24h /)
  expect(await run($, 'lab-chart', 'gold 1h')).toMatch(/Gold [\d,.]+ as of 12:00 UTC · 24h /)
  await run($, 'lab-chart', 'close')
  // Hours later the desk has let it go (a market's price is kept a minute): no price is said at all.
  await w.clock.advance(3 * H)
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^Price /)).toBe('')
  net.isMarketsDown = false
  await w.clock.advance(M)
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^Price /)).toMatch(/^Price [\d,.]+, 24h /)
})

test('chart_read on an open chart reads nothing more, and practice stays as it was', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  await w.clock.advance(5 * M)
  const reads = w.requests.length
  expect(await call($, READ_TOOL_NAME)).not.toMatch(/ as of /)
  expect(w.requests.length).toBe(reads)
  await run($, 'lab-chart', 'practice 50')
  const before = await call($, READ_TOOL_NAME, { candles: 3 })
  await run($, 'lab-chart', 'close')
  net.isDown = true
  await w.clock.advance(H)
  const asked = w.requests.length
  const text = await call($, READ_TOOL_NAME, { candles: 3 })
  expect(w.requests.length).toBe(asked)
  expect(text).not.toMatch(/ as of /)
  expect(line(text, /^Bar replay is on/)).toBe(line(before, /^Bar replay is on/))
})

test('a Hyperliquid that never answers holds chart_read and the card up for a few seconds at most, and its late answer leaves no status line', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'close')
  await w.clock.advance(3 * H)
  let answer = (): void => undefined
  net.held = new Promise(res => (answer = res))
  const text = call($, READ_TOOL_NAME, { candles: 1 })
  await w.clock.advance(3_000)
  expect(line(await text, /^Price /)).toMatch(/^Price 97,123 as of 12:00 UTC, /)
  const card = run($, 'lab-ind', 'what ema 200')
  await w.clock.advance(6_000)
  expect(await card).not.toMatch(/ now: | as of /)
  // It answers after all: the numbers are kept, and with no chart up the status line stays empty.
  net.held = null
  answer()
  await w.clock.advance(1_000)
  expect(line(await call($, READ_TOOL_NAME, { candles: 1 }), /^Price /)).toMatch(/^Price 97,123, /)
  expect(w.statuses.at(-1)).toBeUndefined()
})

test('chart_read while a refresh is on its way waits for it and starts no second one', { timeoutMs: 60_000 }, async ($, on) => {
  everyFake(on, M, 0)
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 4h')
  await w.clock.advance(3 * H)
  let answer = (): void => undefined
  net.held = new Promise(res => (answer = res))
  // The chart tool's "Try again", still waiting for its answer.
  const again = call($, CHART_TOOL_NAME, { refresh: true })
  await w.clock.advance(100)
  const reads = w.reads.length
  const text = call($, READ_TOOL_NAME, { candles: 1 })
  await w.clock.advance(300)
  w.setPrice('BTC', 90_000)
  net.held = null
  answer()
  await w.clock.advance(1_000)
  expect(line(await text, /^Price /)).toMatch(/^Price 90,000, /)
  await again
  expect(w.reads.length).toBe(reads + 1)
})

test('/lab-scan now while Hyperliquid does not answer says so and from when the prices are', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-scan', 'now')).not.toMatch(/not answering| as of /)
  await run($, 'lab-chart', 'close')
  net.isDown = true
  await w.clock.advance(3 * H)
  const text = await run($, 'lab-scan', 'now')
  expect(text).toMatch(/\nHyperliquid is not answering just now: these prices are as of 12:00 UTC\.\n· BTC 97,123 · /)
  expect(text).not.toMatch(BANNED)
})

test('a typed question on a chart whose refresh went quiet: read again first; with no answer the line says the time', { timeoutMs: 60_000 }, async ($, on) => {
  // The 4h chart's timer gets no period, as while the PC slept: its candles stay those of the opening.
  everyFake(on, M, 0)
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 4h')
  const reads = w.requests.length
  await $.prompt.submit(ask('is this a good place?'))
  expect(net.context.at(-1)?.[0]).toMatch(/^Lab desk chart on screen: BTC 4h, price [\d,.]+ · /)
  expect(w.requests.length).toBe(reads)
  await w.clock.advance(2 * H)
  await $.prompt.submit(ask('and now?'))
  expect(w.reads.at(-1)?.to).toBe(NOW + 2 * H)
  expect(net.context.at(-1)?.[0]).not.toMatch(/ as of /)
  net.isDown = true
  await w.clock.advance(H)
  await $.prompt.submit(ask('and now?'))
  expect(net.context.at(-1)?.[0]).toMatch(/^Lab desk chart on screen: BTC 4h, price [\d,.]+ as of 14:00 UTC · /)
})

test('the context line looked back says the time of its readings, not of the old candle', async () => {
  const candles = Array.from({ length: 80 }, (_, i) => ({ t: i * H, o: 100, h: 101, l: 99, c: 100 + (i % 3), v: 1 }))
  const view = { coin: 'BTC', tf: '1h', candles, live: candles, replayAt: 0, backTo: '15 Nov 09:00', studies: [], marks: 0, alerts: 0 }
  expect(contextLine(view, String)).toMatch(/looking back to 15 Nov 09:00 UTC, not live · now Trend /)
  expect(contextLine({ ...view, asOf: ' as of 14:00 UTC' }, String)).toMatch(/^Lab desk chart on screen: BTC 1h, price 101 · looking back to 15 Nov 09:00 UTC, not live · as of 14:00 UTC Trend /)
})

// ---- 14: the open position ------------------------------------------------------------------------------------------

test('chart_trades position hours after the pane was closed: the price is read now; with no price Hyperliquid\'s own profit stands alone', { timeoutMs: 60_000 }, async ($, on) => {
  const WALLET = '0x' + 'a'.repeat(40)
  let price = 97_123
  const { w, net } = await desk($, on, {
    position: () => ({ assetPositions: [{ position: { coin: 'BTC', szi: '0.5', entryPx: '99000', unrealizedPnl: String((price - 99_000) * 0.5), liquidationPx: '80000' } }] }),
    orders: () => [],
  })
  await run($, 'lab-chart', 'BTC 1h')
  await call($, TRADES_TOOL_NAME, { wallet: WALLET, keep: true, position: true })
  await run($, 'lab-chart', 'close')
  await w.clock.advance(5 * H)
  price = 90_000
  w.setPrice('BTC', price)
  expect(await call($, TRADES_TOOL_NAME, { position: true })).toMatch(/^Your BTC long: 0\.5 BTC from 99,000, now 90,000 \(−9\.1%, −\$4,500\)\. Liquidation 80,000, 11\.1% away\. /)
  // The prices can't be read (only they fail): no old price, and the profit is the one of this read.
  price = 85_000
  await w.clock.advance(H)
  net.isPricesDown = true
  const text = await call($, TRADES_TOOL_NAME, { position: true })
  expect(text).toMatch(/^Your BTC long: 0\.5 BTC from 99,000 \(−\$7,000\)\. Liquidation 80,000\. /)
})

// ---- 20: the indicator card -----------------------------------------------------------------------------------------

/** 5,000 closed candles of a wandering price on any interval, up to NOW and past it. */
const walks = new Map<string, Candle[]>()
function walk(interval: string): Candle[] {
  const step = { '1m': M, '5m': 5 * M, '15m': 15 * M, '1h': H, '4h': 4 * H, '1d': 24 * H }[interval] ?? H
  if (!walks.has(interval)) {
    let seed = 7
    let p = 60_000
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    walks.set(
      interval,
      Array.from({ length: 6000 }, (_, i) => {
        const o = p
        // A long climb that ends 2,000 candles ago, then a fall: a long average needs its old candles.
        p *= 1 + (rnd() - 0.5) * 0.004 + (i < 4000 ? 0.0003 : -0.0004)
        return { t: NOW - (6000 - i) * step, o, h: Math.max(o, p) * 1.001, l: Math.min(o, p) * 0.999, c: p, v: 5 + (i % 9) }
      }),
    )
  }
  return walks.get(interval) as Candle[]
}

test('the card\'s number is the painted one: EMA 200 and SMA 400 on 1h, VWAP on 1m', { timeoutMs: 60_000 }, async ($, on) => {
  const { w } = await desk($, on, { series: walk })
  for (const [chart, id, label] of [['BTC 1h', 'ema 200', 'EMA 200'], ['BTC 1h', 'sma 400', 'SMA 400'], ['BTC 1m', 'vwap', 'VWAP']] as const) {
    await run($, 'lab-chart', chart)
    const card = /now: ([\d,.]+)\.\n/.exec(await run($, 'lab-ind', `what ${id}`))?.[1]
    expect(await call($, READ_TOOL_NAME, { learn: id })).toContain(` now: ${card}.`)
    const painted = new RegExp(`\\n${label}: ([\\d,.]+)\\n`).exec(await call($, CHART_TOOL_NAME, { add: [id] }))?.[1]
    expect(painted).toBeDefined()
    expect(`${id} ${card}`).toBe(`${id} ${painted}`)
    expect(await run($, 'lab-ind', `what ${id}`)).toContain(`now: ${painted} (on the chart).`)
    await call($, CHART_TOOL_NAME, { clear: true })
  }
  // A short one is settled on the candles held: nothing is read for it, until they are old.
  await run($, 'lab-chart', 'BTC 1h')
  const reads = w.reads.length
  expect(await run($, 'lab-ind', 'what rsi')).toMatch(/BTC 1h now: /)
  expect(w.reads.length).toBe(reads)
  await run($, 'lab-chart', 'close')
  await w.clock.advance(5 * H)
  expect(await run($, 'lab-ind', 'what rsi')).toMatch(/BTC 1h now: /)
  expect(w.reads.at(-1)?.to).toBe(NOW + 5 * H)
})

test('the card in practice reads up to the shown candle; with no answer it leaves the number out, and an old one says its time', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on, { series: walk })
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'practice 100')
  const card = /now: ([\d,.]+)\.\n/.exec(await run($, 'lab-ind', 'what ema 200'))?.[1]
  const shown = walk('1h').slice(0, 6000 - 100)
  const ema = shown.slice(-1100).reduce((e, k, i) => (i === 0 ? k.c : e + (k.c - e) * (2 / 201)), 0)
  expect(Math.abs(Number(String(card).replace(/,/g, '')) / ema - 1)).toBeLessThan(0.0005)
  await run($, 'lab-chart', 'practice off')
  await run($, 'lab-chart', 'close')
  net.isDown = true
  await w.clock.advance(2 * H)
  const gone = await run($, 'lab-ind', 'what ema 200')
  expect(gone).not.toMatch(/ now: | as of /)
  expect(gone).toMatch(/\nNext: \/lab-ind ema 200 paints it\.$/)
  expect(await run($, 'lab-ind', 'what rsi')).toMatch(/\nBTC 1h as of 12:00 UTC: \d+\.\d\.\n/)
})

// ---- 22: long averages ----------------------------------------------------------------------------------------------

const node = (side: string) => {
  const s = parseScan(`${side} > 0`)
  if ('error' in s) throw new Error(s.error)
  return s.left
}

test('formulaSettles: 4 lengths of an EMA and 10 of Wilder\'s, whatever the length', () => {
  expect(['ema 200', 'ema 1000', 'rsi 14', 'rsi 200', 'sma 1000', 'atr 300', 'ta.ema(ta.ema(close, 500), 500)', 'close'].map(w => formulaSettles(node(w)))).toEqual([800, 4000, 140, 2000, 1000, 3000, 4000, 0])
  // Up to 1,000 candles it is the formula's own count, so every usual scan and alert reads what it did.
  for (const w of ['macd', 'macd hist', 'bb upper', 'ema 250', 'rsi 100', 'hma 55', 'cci', 'roc', 'ta.ema(ta.rsi(close, 14), 9)', 'math.max(close, open)', '-ta.atr(14) * 2']) expect(`${w} ${formulaSettles(node(w))}`).toBe(`${w} ${formulaWarmup(node(w))}`)
  // A formula on the chart asks for what the same indicator does.
  const spec = (t: string) => parseSpec(t) as Spec
  expect(warmup(spec('plot ta.ema(close, 800)'))).toBe(warmup(spec('ema 800')))
})

test('a scan and an alert on EMA 800 read enough candles, and answer as all of history does', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on, { series: walk })
  await run($, 'lab-watch', 'BTC')
  const ema = (len: number, cs: readonly Candle[]) => {
    let e = cs.slice(0, len).reduce((a, k) => a + k.c, 0) / len
    for (const k of cs.slice(len)) e += (k.c - e) * (2 / (len + 1))
    return e
  }
  const all = ema(800, walk('1h'))
  const text = await run($, 'lab-scan', 'close > ema 800 on 1h')
  expect(w.reads.at(-1)?.asked).toBe(3250)
  const said = Number((/vs ([\d,.]+)\)/.exec(text)?.[1] ?? '').replace(/,/g, ''))
  expect(Math.abs(said / all - 1)).toBeLessThan(0.0005)
  const set = await run($, 'lab-alert', 'BTC close crosses above ema 1000 on 1h')
  expect(set).toMatch(/^Alert set: /)
  expect(w.reads.at(-1)?.asked).toBe(4051)
  // The checks that follow read as many as the setting did.
  const set0 = w.reads.length
  await w.clock.advance(5 * M)
  expect(w.reads.length).toBeGreaterThan(set0)
  expect(w.reads.slice(set0).every(r => r.asked === 4051)).toBe(true)
  // A usual one reads what it did.
  await run($, 'lab-scan', 'close > ema 200 on 1h')
  expect(w.reads.at(-1)?.asked).toBe(850)
  expect(net.isDown).toBe(false)
})

test('an average too long for the chart is said when it is painted', { timeoutMs: 60_000 }, async ($, on) => {
  await desk($, on, { series: walk })
  await run($, 'lab-chart', 'BTC 1h')
  const text = await call($, CHART_TOOL_NAME, { add: ['ema 800'] })
  expect(text).toContain('EMA 800 is painted, but its line is a little off: it needs 3,200 candles to settle and the chart reads 1,500. /lab-scan and /lab-alert read enough for it.')
  expect(text).not.toMatch(BANNED)
  // Its number says so too: on the chart, in chart_read and on the card. The others' numbers stand alone.
  const mark = ' (not settled: 1,500 of 3,200 candles)'
  await call($, CHART_TOOL_NAME, { add: ['ema 50'] })
  const read = await call($, READ_TOOL_NAME, { candles: 1 })
  expect(line(read, /^EMA 800: /)).toMatch(/^EMA 800: [\d,.]+ \(not settled: 1,500 of 3,200 candles\)$/)
  expect(line(read, /^EMA 50: /)).toMatch(/^EMA 50: [\d,.]+$/)
  expect(await run($, 'lab-ind', 'what ema 800')).toContain(`${mark} (on the chart).`)
  expect(await run($, 'lab-ind', 'what ema 50')).not.toContain('not settled')
  // One the chart still gives right to a few hundredths of a percent is not named.
  const usual = await call($, CHART_TOOL_NAME, { clear: true, add: ['ema 200', 'ema 500', 'rsi 14', 'sma 1000'] })
  expect(usual).not.toMatch(/a little off|not settled/)
})

// ---- 34: a read that failed is not a coin that does not exist -------------------------------------------------------

const MARKET: Market = { at: 1, coins: { SOL: { coin: 'SOL', price: 180, prevDay: null, funding: null, openInterest: null, dayVolume: null } } }

test('parseAlert with no market read: Hyperliquid is not answering, never "no perp named"', () => {
  const down = (coin: string, typedText: string) => ({ error: `Hyperliquid is not answering just now, so the ${coin} alert was not set. Try again in a minute.\nNext: /lab-alert ${typedText}` })
  expect(parseAlert('SOL below 150', null, null, 1)).toEqual(down('SOL', 'SOL below 150'))
  expect(parseAlert('below 90000', null, 'BTC', 1)).toEqual(down('BTC', 'below 90000'))
  // With the read the coin is judged as before, and a line with no price says that first.
  expect(parseAlert('NOPE 5', MARKET, null, 1)).toEqual({ error: 'No Hyperliquid perp named NOPE. E.g. /lab-alert BTC above 65000, or /lab-alert SOL rsi < 30.' })
  expect(parseAlert('SOL', null, null, 1)).toEqual({ error: 'Give a price: /lab-alert BTC above 65000, or /lab-alert SOL 200.' })
})

test('an answer Hyperliquid gives without prices is not a coin that does not exist either', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  net.isPricesEmpty = true
  await w.clock.advance(M)
  expect(await run($, 'lab-chart', 'eth 4h')).toBe('Hyperliquid is not answering just now, so the eth 4h chart was not opened. Try again in a minute.\nNext: /lab-chart eth 4h')
  expect(await run($, 'lab-chart', '4h')).toBe('Hyperliquid is not answering just now, so the BTC 4h chart was not opened. Try again in a minute.\nNext: /lab-chart BTC 4h')
  net.isPricesEmpty = false
  await w.clock.advance(M)
  expect(await run($, 'lab-chart', 'NOPE 4h')).toMatch(/^No perp named NOPE on Hyperliquid\./)
})

test('with Hyperliquid down, alerts, Compare, the test and the chart\'s coin say it is not answering', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, net } = await desk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  net.isDown = true
  await w.clock.advance(20 * M)
  expect(await run($, 'lab-alert', 'SOL below 150')).toBe('Hyperliquid is not answering just now, so the SOL alert was not set. Try again in a minute.\nNext: /lab-alert SOL below 150')
  expect(await run($, 'lab-alert', 'below 90000')).toBe('Hyperliquid is not answering just now, so the BTC alert was not set. Try again in a minute.\nNext: /lab-alert below 90000')
  expect(await run($, 'lab-alert', 'SOL rsi < 30')).toBe('Hyperliquid is not answering just now, so the SOL alert was not set. Try again in a minute.\nNext: /lab-alert SOL rsi < 30')
  expect(await run($, 'lab-alert', 'rsi < 30 on 4h')).toBe('Hyperliquid is not answering just now, so the BTC alert was not set. Try again in a minute.\nNext: /lab-alert rsi < 30 on 4h')
  expect(await run($, 'lab-alert', 'SOL > 150')).toBe('Hyperliquid is not answering just now, so the SOL alert was not set. Try again in a minute.\nNext: /lab-alert SOL > 150')
  // A mistyped condition says its own fault, also now: the coin before it is never the unknown word.
  expect(await run($, 'lab-alert', 'SOL rsl < 30')).toMatch(/^Alert: "rsl" isn't a word it knows/)
  expect(await run($, 'lab-chart', 'compare ETH')).toBe("Hyperliquid is not answering just now, so ETH can't be compared. Try again in a minute.\nNext: /lab-chart compare ETH")
  expect(await run($, 'lab-test', 'ETH rsi < 30 hold 10 on 4h')).toMatch(/^Hyperliquid is not answering just now, so ETH could not be checked\./)
  expect(await call($, TEST_TOOL_NAME, { enter: 'rsi < 30 hold 10 on ETH' })).toMatch(/^Hyperliquid is not answering just now, so ETH could not be checked\./)
  const tool = await call($, CHART_TOOL_NAME, { alerts: [{ coin: 'SOL', price: 150, direction: 'below' }, { coin: 'ETH', when: 'rsi < 30' }] })
  expect(tool).toMatch(/^Hyperliquid is not answering just now, so the SOL alert was not set\. Hyperliquid is not answering just now, so the ETH alert was not set\. Try again in a minute\.\n[^]*\nNext: ask Claude "try that again"\nMarket data: /)
  expect(tool).not.toMatch(/perp named/)
  expect(await call($, CHART_TOOL_NAME, { coin: 'ETH', add: ['rsi'] })).toBe('Hyperliquid is not answering just now, so ETH was not opened, and nothing on the chart was changed. Try again in a minute.\nNext: ask Claude "try that again"')
  // The chart's own coin named again is that chart: the rest of the call holds.
  expect(await call($, CHART_TOOL_NAME, { coin: 'btc', add: ['rsi'] })).toMatch(/^Added RSI 14\./)
})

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
