// 1.5.6 lock-in: the desk never acts. With everything that runs on its own switched on (a wallet, the TradingView feed,
// the most alerts a member can set, an open position with no resting stop, a plan mark), ten minutes with a price
// crossing send nothing to the chat, ask no DaviddTech+ tool and reach no other site: public info reads only.
// Also the 1.5.6 seams (the rule that joins chart_read's parts), the new saved-item words, and the fakes stream Z added
// to fixtures.tsx. (A test cannot add a part to the seam: its import of register.tsx is not the module the engine runs.)

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { INFO_URL } from '../hooks/data'
import { CHART_TOOL_NAME, READ_TOOL_NAME, joinReadParts } from '../hooks/register'
import { BRIEF_FIXTURE, NOW, engine, everyFake, typed } from './fixtures'

const H = 3_600_000
const WALLET = '0x12ab000000000000000000000000000000009f3c'
const TOKEN = '0123456789abcdef0123' + 'AbCdEfGhIjKlMnOpQrStUv_-'
const FEED = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/${TOKEN}/recent`
/** The info reads the desk may make (tests/readonly.test.tsx keeps the same list). */
const READ_TYPES = ['candleSnapshot', 'metaAndAssetCtxs', 'fundingHistory', 'userFillsByTime', 'clearinghouseState', 'frontendOpenOrders', 'l2Book']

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

/** Toasts and notifications answered, the toasts kept. */
function quiet(on: On): string[] {
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  return toasts
}

test('lock-in: ten minutes with everything on and a price crossing send nothing to the chat, ask no DaviddTech+ tool and read public info only', { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
  const w = engine(on, {
    // A DaviddTech+ server is there, so any call to it would be counted.
    tools: ['mcp__daviddtechplus__analyze_asset'],
    mcp: () => ({ content: [{ type: 'text', text: 'brief' }], isError: false, structuredContent: BRIEF_FIXTURE }),
    feed: () => ({ status: 200, body: { ok: true, alerts: [] } }),
    // A BTC long with no resting stop: no orders at all.
    position: (user, dex) => stateOf(user === WALLET && dex === null ? [posRow('BTC', '0.25', '95000.0')] : []),
    orders: () => [],
    fills: user => (user === WALLET ? [{ coin: 'BTC', px: '95000.0', sz: '0.25', side: 'B', time: NOW - 20 * H, startPosition: '0', dir: 'Open Long', closedPnl: '0', fee: '1', oid: 1, tid: 1 }] : []),
    now: () => clock.now(),
  })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on, { tvFeed: FEED, tvWallet: WALLET })
  const sent: string[] = []
  on('prompt.submit', (_, e) => (sent.push(e.text), { text: e.text }))
  const toasts = quiet(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const p = w.price('BTC')
  // The most alerts a member can set: 10 in all, 3 of them conditions (two judged within the ten minutes).
  for (let k = 1; k <= 6; k++) await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 1000 * k)}`))
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 100)}`))
  for (const c of ['SOL close > 500000', 'ETH close > 900000 on 5m', 'BTC close > 9000000 on 15m']) await $.command.run(typed('lab-alert', c))
  const set = (store.get('alerts') ?? []) as { when?: unknown }[]
  expect(set).toHaveLength(10)
  expect(set.filter(a => typeof a.when === 'string')).toHaveLength(3)
  await $.command.run(typed('lab-mark', `plan ${Math.round(p)} stop ${Math.round(p * 0.97)} take ${Math.round(p * 1.03)}`))
  expect(((store.get('marks') ?? []) as { kind?: string }[]).some(m => m.kind === 'plan')).toBe(true)
  await clock.settle()

  // The forecast is off for this test (with it on, the first chart asks get_usage and analyze_asset once each), so no
  // DaviddTech+ tool has been asked at all.
  expect([w.mcpCalls.length, w.usageCalls.length]).toEqual([0, 0])
  const fills = w.fills.length
  const count = (kind: string) => (w.tally[kind] ?? []).length
  const kinds = ['metaAndAssetCtxs', 'candleSnapshot', 'clearinghouseState', 'feed']
  const before = kinds.map(count)
  // Ten minutes, the price crossing the nearest alert on the way.
  await clock.advance(30_000)
  w.setPrice('BTC', p + 250)
  for (let k = 0; k < 19; k++) await clock.advance(30_000)

  // The background ran: prices, candles, the position and the feed were read, and the crossing was told once.
  expect(kinds.map(count).every((n, i) => n > (before[i] as number))).toBe(true)
  expect(toasts.filter(t => t.startsWith('Alert: BTC is above'))).toHaveLength(1)
  expect(store.get('alerts')).toHaveLength(9)
  // And it acted on nothing: no chat message, no DaviddTech+ call, nothing put in the prompt box.
  expect(sent).toEqual([])
  expect([w.mcpCalls.length, w.usageCalls.length]).toEqual([0, 0])
  expect(w.fills.length).toBe(fills)
  // Every request of the whole walk is a POST to the info API or a GET of the feed: no other site, no order endpoint.
  expect(w.fetches.every(f => f === `POST ${INFO_URL}` || f.startsWith(`GET ${FEED}`))).toBe(true)
  expect(w.fetches.some(f => f.includes('/exchange'))).toBe(false)
  const types = new Set(w.requests.filter(body => body !== '').map(body => (JSON.parse(body) as { type: string }).type))
  expect([...types].every(type => READ_TYPES.includes(type))).toBe(true)
})

test('chart_read with no part in the seam adds no Next and keeps its CSV; the chart tool still answers', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const r = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)
  expect(r).not.toMatch(/^Next: /m)
  expect(r).toMatch(/\nLast \d+ candles?:\n/)
  expect(String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC' } as never)).result)).toMatch(/BTC/)
})

test('the readLines rule: one Next from the lowest rank, none when the report already has one, Next lines in a part dropped', () => {
  const parts = [
    { rank: 30, part: { lines: ['Load line.'], next: '/lab-chart BTC 1h' } },
    { rank: 10, part: { lines: ['No stop line.', 'Next: /lab-alert 1'], next: 'ask Claude "what if my stop is hit?"' } },
    { rank: 20, part: { lines: [''] } },
  ]
  expect(joinReadParts('Report.', ['Tour line.'], parts)).toEqual(['Tour line.', 'No stop line.', 'Load line.', 'Next: ask Claude "what if my stop is hit?"'])
  expect(joinReadParts('Report.\nNext: /lab help', [], parts)).toEqual(['No stop line.', 'Load line.'])
  expect(joinReadParts('Report.', [], [{ rank: 40, part: { lines: ['Only words.'] } }])).toEqual(['Only words.'])
})

test('a reset names the 1.5.6 saved items in the member\'s words', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on, { alertsSaid: [], alertsUnsent: [], noStopTold: [], studied: [], stopNotice: false })
  const ask = (await $.command.run(typed('lab-chart', 'reset'))).text ?? ''
  const wipes = ask.split('\n').find(l => l.startsWith('· wipes ')) ?? ''
  expect(wipes).toContain('the alerts already said')
  expect(wipes).toContain('your history studies')
  expect(wipes).toContain('the no-stop notice setting')
  expect(wipes).not.toContain('other desk notes')
  expect(wipes.split('the alerts already said')).toHaveLength(2)
})

test('the clock.every fake: a timer that fires twice then goes quiet with its handle kept; a period refused at once', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const every = everyFake(on, 30_000, 2)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  quiet(on)
  const p = w.price('BTC')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 5000)}`))
  const reads = () => (w.tally.metaAndAssetCtxs ?? []).length
  const start = reads()
  await clock.advance(5 * 60_000)
  // Two checks, then the third period is refused and the check stops for good.
  expect(every.asked()).toBe(3)
  expect(every.refused()).toBe(1)
  expect(reads() - start).toBeGreaterThan(0)
  const quietFrom = reads()
  // The desk still holds its timer, so a second alert starts no new one: nothing is read again.
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 6000)}`))
  const afterSet = reads()
  every.allow(100)
  await clock.advance(5 * 60_000)
  expect(reads()).toBe(afterSet)
  expect(afterSet - quietFrom).toBeLessThanOrEqual(2)
  // The times each read came are kept with it.
  expect((w.tally.metaAndAssetCtxs ?? []).every(t => t >= NOW && t <= NOW + 10 * 60_000)).toBe(true)
})

test('the clock.every fake with no period: the first one is refused at once, and the desk still answers', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  const every = everyFake(on, 30_000, 0)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  quiet(on)
  const set = (await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 5000)}`))).text ?? ''
  const start = w.requests.length
  await clock.advance(2 * 60_000)
  expect(set).toMatch(/^Alert set: /)
  expect(every.asked()).toBe(1)
  expect(every.refused()).toBe(1)
  expect(w.requests.length).toBe(start)
  expect((await $.command.run(typed('lab-alert', ''))).text).toMatch(/1\. BTC above /)
})
