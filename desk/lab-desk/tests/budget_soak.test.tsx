// 1.5.6 B8: the desk's own reads stay well under Hyperliquid's 1,200 a minute for one PC. Measured from outside (the
// requests the fake info API saw, weighed with the table written out here), not from the meter itself. Past 600 in the
// last minute the background (chart refresh, band, market context) waits a round; what the member asks always reads.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { BAND, NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import type { World, WorldOptions } from './fixtures'

const H = 3_600_000
const WALLET = '0x12ab000000000000000000000000000000009f3c'
const TOKEN = '0123456789abcdef0123' + 'AbCdEfGhIjKlMnOpQrStUv_-'
const FEED = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/${TOKEN}/recent`

/** Hyperliquid's clearinghouseState shape with one open position per row. */
const stateOf = (rows: Record<string, unknown>[]) => ({ marginSummary: {}, crossMarginSummary: {}, withdrawable: '0', time: NOW, assetPositions: rows.map(position => ({ type: 'oneWay', position })) })
const posRow = (coin: string, szi: string, entryPx: string) => ({ coin, szi, entryPx, liquidationPx: null, unrealizedPnl: '0', positionValue: '0', returnOnEquity: '0', leverage: { type: 'cross', value: 10 }, marginUsed: '0' })

/** $.store beneath the plugin, readable by the test. */
function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

/** Toasts kept for the test; every notification goes out. */
function quiet(on: On): string[] {
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  return toasts
}

/** Hyperliquid's weight for a request as it goes out: 2 for the light ones, 20 for the rest. Written out here, not imported. */
const LIGHT = ['clearinghouseState', 'l2Book', 'allMids', 'orderStatus', 'exchangeStatus']
const LEN: Record<string, number> = { '1m': 60_000, '5m': 300_000, '15m': 900_000, '1h': H, '4h': 4 * H, '1d': 24 * H, '1w': 168 * H }

/** Candles a candleSnapshot body asks for, as Hyperliquid would send them (5,000 at most). */
function rowsAsked(body: string): number {
  const r = (JSON.parse(body) as { req: { interval: string; startTime: number; endTime: number } }).req
  return Math.min(5_000, Math.ceil((r.endTime - r.startTime) / (LEN[r.interval] ?? H)) + 1)
}

/**
 * One request's whole weight, the rows of its answer too: 1 for every 60 candles started (as many as it asks for, or
 * `rows` when given), 1 for every 20 funding or fill rows started (a page of 500 at most here: 25).
 */
function weighOf(kind: string, body: string, rows?: number): number {
  const base = LIGHT.includes(kind) ? 2 : 20
  if (kind === 'candleSnapshot') return base + Math.ceil((rows ?? rowsAsked(body)) / 60)
  return base + (['fundingHistory', 'userFills', 'userFillsByTime'].includes(kind) ? 25 : 0)
}

const kindOf = (body: string): string => (body === '' ? 'GET' : ((JSON.parse(body) as { type?: string }).type ?? ''))

/** The info requests the fake saw after `from`, each with its time and weight (the TradingView feed is not Hyperliquid). */
function weighed(w: World, from: number): { t: number; weight: number }[] {
  return Object.entries(w.tally)
    .filter(([kind]) => kind !== 'feed' && kind !== 'GET')
    .flatMap(([kind, times]) => {
      // The requests of a kind and their times are kept in the same order.
      const bodies = w.requests.filter(b => kindOf(b) === kind)
      return times.map((t, i) => ({ t, weight: weighOf(kind, bodies[i] ?? '') }))
    })
    .filter(r => r.t > from)
    .sort((x, y) => x.t - y.t)
}

/** The largest sum of weights in any 60 s window ending at a request. */
function busiestMinute(rows: readonly { t: number; weight: number }[]): number {
  let top = 0
  for (const end of rows) top = Math.max(top, rows.filter(r => r.t > end.t - 60_000 && r.t <= end.t).reduce((sum, r) => sum + r.weight, 0))
  return top
}

const FAILED = /failed|Could not/i

/** Candle reads of a coin other than BTC: 6,000 candles each in the heavy world, so five weigh 600. */
const heavyReads = (w: World) => w.requests.filter(body => /"type":"candleSnapshot"/.test(body) && !/"coin":"BTC"/.test(body)).length

test('soak: 15 minutes with a 1m chart, Compare, 6 watchlist coins and markets, 10 alerts, a wallet and the feed stay under 600 in every minute', { options: { forecast: 'off' }, timeoutMs: 180_000 }, async ($, on) => {
  const w = engine(on, {
    markets: true,
    candles: () => candlesFixture(320),
    feed: () => ({ status: 200, body: { ok: true, alerts: [] } }),
    position: (user, dex) => stateOf(user === WALLET && dex === null ? [posRow('BTC', '0.25', '95000.0')] : []),
    orders: () => [],
    fills: user => (user === WALLET ? [{ coin: 'BTC', px: '95000.0', sz: '0.25', side: 'B', time: NOW - 20 * H, startPosition: '0', dir: 'Open Long', closedPnl: '0', fee: '1', oid: 1, tid: 1 }] : []),
    now: () => clock.now(),
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED, tvWallet: WALLET })
  const toasts = quiet(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1m'))
  expect((await $.command.run(typed('lab-chart', 'compare ETH'))).text).toMatch(/ETH/)
  expect((await $.command.run(typed('lab-watch', 'BTC ETH SOL HYPE kPEPE Gold'))).text).toMatch(/Gold/)
  const p = w.price('BTC')
  for (let k = 1; k <= 7; k++) await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 1000 * k)}`))
  for (const c of ['SOL close > 500000', 'ETH close > 900000 on 5m', 'BTC close > 9000000 on 15m']) await $.command.run(typed('lab-alert', c))
  const candles = (w.tally.candleSnapshot ?? []).length
  for (let k = 0; k < 30; k++) await clock.advance(30_000)
  // The background ran all along (the 1m chart reads its candles every 15 s)...
  expect((w.tally.candleSnapshot ?? []).length - candles).toBeGreaterThan(40)
  expect((w.tally.metaAndAssetCtxs ?? []).filter(t => t > NOW + 14 * 60_000).length).toBeGreaterThan(0)
  expect((w.tally.clearinghouseState ?? []).filter(t => t > NOW + 14 * 60_000).length).toBeGreaterThan(0)
  // ...and no minute after the first reached the background cap (the busiest is near 475 of 600).
  const top = busiestMinute(weighed(w, NOW))
  expect(top).toBeGreaterThan(0)
  expect(top).toBeLessThan(600)
  expect(toasts.filter(t => FAILED.test(t))).toEqual([])
  // No reason for the load line: chart_read says nothing about reads.
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)).not.toContain('Desk reads:')
})

/** A 1h BTC chart open at 12:00 with light candles; every other coin's answer is 6,000 candles (weight 20 + 100). */
async function heavyWorld($: Engine, on: On, opts: WorldOptions = {}) {
  const heavy = candlesFixture(6_000)
  const o: WorldOptions = { candles: coin => (coin === 'BTC' ? candlesFixture(60) : heavy), ...opts, now: () => clock.now() }
  const w = engine(on, o)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const toasts = quiet(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  return { w, o, clock, toasts }
}

test('held back: past 600 a chart tick reads nothing and keeps the chart, its time and no error; an asked chart still reads', { options: { forecast: 'off' }, timeoutMs: 60_000 }, async ($, on) => {
  const { w, clock, toasts } = await heavyWorld($, on)
  // The member's AI looks through five charts in a moment and comes back to BTC: over 600 in the minute, all asked.
  const replies: string[] = []
  for (const coin of ['ETH', 'SOL', 'HYPE', 'kPEPE', 'ETH', 'BTC']) replies.push(String((await $.tool.call({ tool: CHART_TOOL_NAME, coin, interval: '1h' } as never)).result))
  expect(replies.every(r => r.startsWith('Chart: '))).toBe(true)
  expect(heavyReads(w)).toBeGreaterThanOrEqual(5)
  const status = w.statuses.at(-1) ?? ''
  expect(status).toMatch(/^Lab desk READ-ONLY · as of 12:00:00 UTC · BTC /)
  const count = (kind: string) => (w.tally[kind] ?? []).length
  const before = [count('candleSnapshot'), count('metaAndAssetCtxs')]
  // The 1h chart's 30 s refresh: held back, so nothing is read and nothing is written over.
  await clock.advance(30_000)
  expect([count('candleSnapshot'), count('metaAndAssetCtxs')]).toEqual(before)
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · as of 12:00:00 UTC · BTC /)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.find({ type: 'Text', text: /Prices from Hyperliquid/ }))?.text).toContain('updated 12:00 UTC')
  await pane.unmount()
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)
  expect(read).not.toMatch(/last refresh failed/i)
  expect(read).toMatch(/^Desk reads: [\d,]+ of Hyperliquid's 1,200 a minute for this PC \(top [\d,]+ in the last 10 min\); background reads waited above 600\.$/m)
  // The meter's own count is the outside one: every request of this minute, with the rows this world answered.
  const outside = w.requests.reduce((sum, body) => sum + weighOf(kindOf(body), body, /"coin":"BTC"/.test(body) ? 60 : 6_000), 0)
  expect(Number((/^Desk reads: ([\d,]+) of/m.exec(read)?.[1] ?? '').replace(/,/g, ''))).toBe(outside)
  expect(toasts.filter(t => FAILED.test(t))).toEqual([])
  // In the same minute the member asks for ETH: it reads at once.
  const eth = (await $.command.run(typed('lab-chart', 'ETH'))).text ?? ''
  expect(eth).not.toMatch(FAILED)
  expect(count('candleSnapshot')).toBe((before[0] as number) + 1)
  // A minute later the load has gone and the refresh reads again.
  await clock.advance(60_000)
  expect(count('candleSnapshot')).toBeGreaterThan((before[0] as number) + 1)
})

test('an asked read right after a held-back band read gets its data; the band read nothing of its own', { options: { forecast: 'off' }, timeoutMs: 60_000 }, async ($, on) => {
  const { w, clock, toasts } = await heavyWorld($, on)
  await $.command.run(typed('lab-watch', 'BTC ETH'))
  for (const coin of ['ETH', 'SOL', 'HYPE', 'kPEPE', 'ETH', 'SOL']) await $.tool.call({ tool: CHART_TOOL_NAME, coin, interval: '1h' } as never)
  expect(heavyReads(w)).toBeGreaterThanOrEqual(5)
  const reads = () => (w.tally.metaAndAssetCtxs ?? []).filter(t => t > NOW).length
  // The band's 30 s tick and the chart's refresh, both background reads: held back.
  await clock.advance(30_000)
  expect(reads()).toBe(0)
  // The AI's watchlist glance (asked) in the same minute: it reads the market itself.
  const text = String((await $.tool.call({ tool: READ_TOOL_NAME, watchlist: true } as never)).result)
  expect(text).toMatch(/BTC [\d,]+/)
  expect(text).not.toMatch(FAILED)
  expect(reads()).toBeGreaterThanOrEqual(1)
  expect(toasts.filter(t => FAILED.test(t))).toEqual([])
})

const xyzReads = (w: World) => w.requests.filter(b => /"dex":"xyz"/.test(b)).length

/** The AI looks through six charts in a moment and comes back to BTC 1m: 720 in the minute, all asked. */
async function lookThrough($: Engine) {
  for (const coin of ['ETH', 'SOL', 'HYPE', 'kPEPE', 'ETH', 'SOL', 'BTC']) await $.tool.call({ tool: CHART_TOOL_NAME, coin, interval: '1m' } as never)
}

/** The pane's and the band's words that say old data or a retry. */
async function staleWords($: Engine): Promise<string[]> {
  const out: string[] = []
  for (const place of [{ ...PANE, surface: 'desktop' }, { ...BAND, surface: 'terminal' }] as const) {
    const ui = await $.ui.mount(place as never)
    out.push(...(await ui.findAll({ type: 'Text' })).map(t => t.text ?? '').filter(t => /stale|retrying/i.test(t)))
    await ui.unmount()
  }
  return out
}

/** Counts every write of the stamp old data is measured against: each one draws the pane and the band anew. */
function stampCount(on: On): () => number {
  let stamps = 0
  on('state.set', (_, e, next) => {
    if ((e as { key?: string }).key === 'checked') stamps++
    return next(e)
  })
  return () => stamps
}

test('held back for 3 periods and more: the status line keeps the time of its data; no "stale", no "retrying" anywhere', { options: { forecast: 'off' }, timeoutMs: 90_000 }, async ($, on) => {
  const stamps = stampCount(on)
  const { w, clock } = await heavyWorld($, on)
  await $.command.run(typed('lab-watch', 'BTC ETH'))
  await lookThrough($)
  const reads = (w.tally.candleSnapshot ?? []).length
  expect(stamps()).toBeGreaterThan(0)
  const stamped = stamps()
  // A 1m chart refreshes every 15 s; the band beats at +30 s. All of them held back: the stamp is never touched, so
  // "stale" does not even flash.
  for (let k = 0; k < 3; k++) await clock.advance(15_000)
  expect((w.tally.candleSnapshot ?? []).length).toBe(reads)
  expect(stamps()).toBe(stamped)
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · as of 12:00:00 UTC · BTC /)
  expect(await staleWords($)).toEqual([])
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.find({ type: 'Text', text: /Prices from Hyperliquid/ }))?.text).toContain('updated 12:00 UTC')
  await pane.unmount()
  // The minute is over: the next refresh reads, and its time moves on.
  await clock.advance(30_000)
  expect((w.tally.candleSnapshot ?? []).length).toBeGreaterThan(reads)
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · as of 12:01:\d\d UTC · BTC /)
  expect(await staleWords($)).toEqual([])
})

test('the band finds fresh prices the AI just read while the chart stays held back: the chart is not called stale', { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
  const { w, clock } = await heavyWorld($, on)
  await $.command.run(typed('lab-watch', 'BTC ETH SOL HYPE'))
  await lookThrough($)
  // Reads at a beat of the chart (every 15 s) or the band (every 30 s); the AI's own come at 25 s and 55 s.
  const beatReads = () => ['candleSnapshot', 'metaAndAssetCtxs'].flatMap(kind => w.tally[kind] ?? []).filter(t => t > NOW && (t - NOW) % 15_000 === 0)
  // Two and a half minutes over 600 (two scans of 380 each half minute), an asked market read 5 s before each band beat.
  for (let k = 0; k < 5; k++) {
    await clock.advance(25_000)
    for (const interval of k % 2 === 0 ? ['5m', '15m'] : ['4h', '1d']) await $.tool.call({ tool: READ_TOOL_NAME, scan: `rsi < 30 on ${interval}` } as never)
    await $.tool.call({ tool: READ_TOOL_NAME, watchlist: true } as never)
    await clock.advance(5_000)
    expect(beatReads()).toEqual([])
    expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · as of 12:00:00 UTC · BTC /)
    expect(await staleWords($)).toEqual([])
  }
})

for (const pages of [186, 194, 202]) {
  test(`just under the cap one read of a round goes out and the other waits (${pages} pages a scan): still nothing is called stale`, { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
    const { w, clock } = await heavyWorld($, on, { candles: coin => candlesFixture(coin === 'ETH' ? 60 * pages : 60) })
    await $.command.run(typed('lab-chart', 'BTC 1h'))
    await $.command.run(typed('lab-watch', 'BTC ETH SOL HYPE'))
    const dataTimes = new Set<string>()
    let isSplit = false
    // An asked scan of about 275 to 290 five seconds before each beat: two of them and the round before stand near 600.
    for (let k = 1; k <= 8; k++) {
      await clock.advance(25_000)
      await $.tool.call({ tool: READ_TOOL_NAME, scan: `rsi < 30 on ${['5m', '15m', '4h', '1d'][k % 4]}` } as never)
      await clock.advance(5_000)
      const at = (kind: string) => (w.tally[kind] ?? []).filter(t => t === NOW + k * 30_000).length
      dataTimes.add(/as of (12:0\d:\d\d) UTC/.exec(w.statuses.at(-1) ?? '')?.[1] ?? 'none')
      if (at('candleSnapshot') > 0 && dataTimes.size < k) isSplit = true
      expect(await staleWords($)).toEqual([])
    }
    // Every round said when its data is from; in some the candles came and the prices waited, so the time stood still.
    expect(dataTimes.has('none')).toBe(false)
    expect(isSplit).toBe(true)
  })
}

test('a 4h chart held back twice while the band reads in between is not called stale', { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
  const { w, clock } = await heavyWorld($, on)
  await $.command.run(typed('lab-chart', 'BTC 4h'))
  await $.command.run(typed('lab-watch', 'BTC ETH SOL HYPE kPEPE'))
  await clock.settle()
  // Scans of 500 each: two at 25 s and two at 85 s keep the chart's beats at 60 s and 120 s waiting; by 150 s the band reads.
  for (const [wait, intervals] of [[25_000, ['5m', '15m']], [60_000, ['1h', '1d']]] as const) {
    await clock.advance(wait)
    for (const interval of intervals) await $.tool.call({ tool: READ_TOOL_NAME, scan: `rsi < 30 on ${interval}` } as never)
  }
  await clock.advance(65_000)
  expect((w.tally.metaAndAssetCtxs ?? []).filter(t => t === NOW + 150_000).length).toBeGreaterThan(0)
  expect((w.tally.candleSnapshot ?? []).filter(t => t === NOW + 60_000 || t === NOW + 120_000)).toEqual([])
  expect(await staleWords($)).toEqual([])
  // At 180 s the chart reads again.
  await clock.advance(30_000)
  expect((w.tally.candleSnapshot ?? []).filter(t => t === NOW + 180_000).length).toBeGreaterThan(0)
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · as of 12:03:00 UTC · BTC /)
})

test('a band beat that starts under the cap and is held back halfway is no try either', { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
  // Five coins of 97 pages: 585 a scan. At 30 s two scans count (held back); at 60 s one, and the markets read of the
  // beat takes the rest, so its prices wait.
  const { w, clock } = await heavyWorld($, on, { candles: () => candlesFixture(60 * 97) })
  await $.command.run(typed('lab-watch', 'BTC ETH SOL HYPE kPEPE'))
  await clock.settle()
  await $.tool.call({ tool: READ_TOOL_NAME, scan: 'rsi < 30 on 1h' } as never)
  await clock.advance(25_000)
  await $.tool.call({ tool: READ_TOOL_NAME, scan: 'rsi < 30 on 4h' } as never)
  await clock.advance(35_000)
  expect((w.tally.metaAndAssetCtxs ?? []).filter(t => t > NOW)).toEqual([NOW + 60_000])
  expect(xyzReads(w)).toBe(2)
  expect(await staleWords($)).toEqual([])
})

test('a band whose beats are held back, with no chart open, keeps its prices and is not called stale', { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
  const stamps = stampCount(on)
  const { w, clock } = await heavyWorld($, on, { candles: () => candlesFixture(6_000) })
  await $.command.run(typed('lab-watch', 'BTC ETH SOL HYPE kPEPE'))
  await clock.settle()
  const stamped = stamps()
  const beats = () => (w.tally.metaAndAssetCtxs ?? []).filter(t => t > NOW).length
  // Scans the AI asks for: five coins of 120 each, a new interval every 25 s.
  for (const interval of ['1h', '4h', '1d', '15m']) {
    await $.tool.call({ tool: READ_TOOL_NAME, scan: `rsi < 30 on ${interval}` } as never)
    await clock.advance(25_000)
  }
  expect(beats()).toBe(0)
  expect(stamps()).toBe(stamped)
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await band.findAll({ type: 'Text' })).map(t => t.text ?? '').filter(t => /stale/i.test(t))).toEqual([])
  expect((await band.find({ type: 'Button', key: 'coin-BTC' }))?.text).toMatch(/^BTC [\d,]+ [+-][\d.]+%$/)
  await band.unmount()
})

/**
 * Over 600 in the minute, a BTC alert waiting and no market in play: the alert check's read has no markets half. Its
 * crypto answer comes at once, or when `answer` resolves.
 */
async function busyCheck($: Engine, on: On, answer?: Promise<void>) {
  const world = await heavyWorld($, on, { markets: true })
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(world.w.price('BTC') + 5000)}`))
  await world.clock.advance(30_000)
  for (const coin of ['ETH', 'SOL', 'HYPE', 'kPEPE', 'ETH', 'SOL']) await $.tool.call({ tool: CHART_TOOL_NAME, coin, interval: '1h' } as never)
  // The check at +60 s: the markets read of 12:00 is a minute old, a new one is due and waits; the crypto one goes out.
  const before = [(world.w.tally.metaAndAssetCtxs ?? []).length, xyzReads(world.w)]
  world.o.delay = () => answer
  await world.clock.advance(30_000)
  expect([(world.w.tally.metaAndAssetCtxs ?? []).length, xyzReads(world.w)]).toEqual([(before[0] as number) + 1, before[1]])
  return world
}
test('Gold asked in the seconds after an alert check whose markets half was held back: the alert is set, by one read for two asks', { options: { forecast: 'off' }, timeoutMs: 90_000 }, async ($, on) => {
  // The check's crypto answer is held until both asks have joined its read.
  let release = (): void => undefined
  const answer = new Promise<void>(res => void (release = res))
  const { w, clock, toasts } = await busyCheck($, on, answer)
  const before = [(w.tally.metaAndAssetCtxs ?? []).length, xyzReads(w)]
  const asks = Promise.all([$.command.run(typed('lab-alert', 'gold 3900')), $.tool.call({ tool: READ_TOOL_NAME, watchlist: true } as never)])
  await clock.settle()
  expect((w.tally.metaAndAssetCtxs ?? []).length).toBe(before[0])
  release()
  const [set, glance] = await asks
  expect(set.text).toMatch(/^Alert set: Gold above 3,900/)
  expect(String(glance.result)).toMatch(/BTC [\d,]+/)
  // One read of its own, crypto and markets, shared by both.
  expect([(w.tally.metaAndAssetCtxs ?? []).length, xyzReads(w)]).toEqual([(before[0] as number) + 2, (before[1] as number) + 1])
  await clock.advance(5_000)
  expect(toasts.filter(t => FAILED.test(t))).toEqual([])
})

test('the Gold chart asked in those seconds opens', { options: { forecast: 'off' }, timeoutMs: 90_000 }, async ($, on) => {
  const { clock } = await busyCheck($, on)
  const text = (await $.command.run(typed('lab-chart', 'Gold 1h'))).text ?? ''
  expect(text).toMatch(/Gold/)
  expect(text).not.toMatch(/could not be had|could not be read|not answering/i)
  await clock.advance(5_000)
})

test('a crypto ask in those seconds with Hyperliquid down since keeps the prices the check read', { options: { forecast: 'off' }, timeoutMs: 90_000 }, async ($, on) => {
  const { w, o, clock } = await busyCheck($, on)
  o.isFetchDown = true
  expect((await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 6000)}`))).text).toMatch(/^Alert set: BTC above/)
  o.isFetchDown = false
  await clock.advance(5_000)
})

/** Hourly funding rows from `start` to NOW, 500 a page, as Hyperliquid answers. */
function fundingPage(start: number): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = []
  for (let t = Math.ceil(start / H) * H; t < NOW && rows.length < 500; t += H) rows.push({ coin: 'BTC', fundingRate: '0.0000125', premium: '0', time: t })
  return rows
}

test('burst: tests of 4 coins with all their funding pages go out past 1,000 in a minute; the chart waits, then reads again', { options: { forecast: 'off' }, timeoutMs: 180_000 }, async ($, on) => {
  const history = candlesFixture(5_000)
  const { w, clock, toasts } = await heavyWorld($, on, { candles: () => history, funding: (_coin, start) => fundingPage(start) })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const one = (await $.command.run(typed('lab-test', 'rsi < 50 exit rsi > 55 on 1h'))).text ?? ''
  const more = (await $.command.run(typed('lab-test', 'rsi < 50 exit rsi > 55 across ETH SOL HYPE'))).text ?? ''
  expect(one).toMatch(/^Test: BTC 1h on Hyperliquid, .* funding from 2026-04-2\d on\./)
  expect(more).toMatch(/^Test across 3 coins on 1h: /)
  for (const text of [one, more]) expect(text).not.toMatch(/busy|failed|could not/i)
  const count = (kind: string) => (w.tally[kind] ?? []).length
  // 5,000 hours of funding are 10 pages of 500 for BTC, and more for the unseen part of the three others.
  expect(count('fundingHistory')).toBeGreaterThanOrEqual(10 + 3 * 3)
  const sum = w.requests.reduce((s, body) => s + weighOf(kindOf(body), body, 5_000), 0)
  expect(sum).toBeGreaterThan(1_000)
  // The chart's refresh at +30 s waits: nothing is read, nothing is said to be old.
  const before = [count('candleSnapshot'), count('metaAndAssetCtxs')]
  await clock.advance(30_000)
  expect([count('candleSnapshot'), count('metaAndAssetCtxs')]).toEqual(before)
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · as of 12:00:00 UTC · BTC /)
  await clock.advance(60_000)
  expect(count('candleSnapshot')).toBeGreaterThan(before[0] as number)
  expect(toasts.filter(t => FAILED.test(t))).toEqual([])
})
