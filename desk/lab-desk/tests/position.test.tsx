// Your open position on the chart: the wallet set with /lab-trades, its position on the chart's coin and its own
// resting stop and take profit, read from Hyperliquid (the address goes there, never to DaviddTech). Memory only:
// drawn on the live chart, never kept, never in a save, and hidden in practice.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle } from '../types'
import { deskCells } from '../hooks/cells'
import { INFO_URL, fmtPrice } from '../hooks/data'
import { PALETTES } from '../hooks/draw'
import { lookOf, movePct, ordersRequest, parsePosition, positionChip, positionRequest, positionWords, sameCoin } from '../hooks/position'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import { deskSvg } from '../hooks/svg'
import { spreadTags } from '../hooks/tester'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const WALLET = '0x12ab000000000000000000000000000000009f3c'
const banned = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i

/** Hyperliquid's documented shape: the position inside `position`, numbers as strings. */
const stateOf = (rows: Record<string, unknown>[]) => ({ marginSummary: {}, crossMarginSummary: {}, withdrawable: '0', time: NOW, assetPositions: rows.map(position => ({ type: 'oneWay', position })) })
const posRow = (coin: string, szi: string, entryPx: string, liquidationPx: string | null, unrealizedPnl = '0') => ({ coin, szi, entryPx, liquidationPx, unrealizedPnl, positionValue: '0', returnOnEquity: '0', leverage: { type: 'cross', value: 10 }, marginUsed: '0' })
/** Hyperliquid's trigger order types, as frontendOpenOrders names them. */
type OrderType = 'Stop Market' | 'Stop Limit' | 'Take Profit Market' | 'Take Profit Limit'
/**
 * One trigger row in the shape the app's own orders take: a position's tp/sl with its order type. Side A closes a long,
 * so its stop triggers on the way down and its take profit on the way up; side B closes a short, the other way.
 */
const trigger = (coin: string, side: 'A' | 'B', triggerPx: string, orderType: OrderType, more: Record<string, unknown> = {}) => {
  const isBelow = (side === 'A') === orderType.startsWith('Stop')
  return { coin, side, limitPx: triggerPx, sz: '0.0', oid: 1, timestamp: NOW, triggerCondition: `Price ${isBelow ? 'below' : 'above'} ${triggerPx}`, isTrigger: true, triggerPx, children: [], isPositionTpsl: true, reduceOnly: true, orderType, origSz: '0.0', tif: null, cloid: null, ...more }
}

test('a long: each resting order read by its own order type; one without a type by the price now, else the entry; other rows left out', () => {
  const state = stateOf([posRow('BTC', '0.25', '47120.0', '41200.0', '142.5'), posRow('ETH', '-2.0', '3100.0', '3500.0')])
  const orders = [
    // The app's position tp/sl, read by their order type.
    trigger('BTC', 'A', '45235', 'Stop Market'),
    trigger('BTC', 'A', '49005', 'Take Profit Market'),
    // A plain reduce-only trigger with no order type (numbers, not strings), and rows that are no stop or take profit of this position.
    { coin: 'BTC', side: 'A', isTrigger: true, triggerPx: 50_100, reduceOnly: true, isPositionTpsl: false },
    { coin: 'BTC', side: 'B', isTrigger: true, triggerPx: '44000', reduceOnly: true },
    { coin: 'BTC', side: 'A', isTrigger: false, triggerPx: '0.0', reduceOnly: true, limitPx: '52000' },
    { coin: 'BTC', side: 'A', isTrigger: true, triggerPx: '51000', reduceOnly: false, isPositionTpsl: false },
    trigger('ETH', 'B', '3300', 'Stop Market'),
    { coin: 'BTC', isTrigger: true, triggerPx: 'n/a', reduceOnly: true },
  ]
  const p = parsePosition(state, orders, 'BTC')
  expect(p).toEqual({ coin: 'BTC', side: 'long', size: 0.25, entry: 47120, liquidation: 41200, pnl: 142.5, stops: [45235], takes: [49005, 50100] })
  // The limit kinds read the same; the type's words win over where the order rests.
  expect(parsePosition(state, [trigger('BTC', 'A', '45000', 'Stop Limit'), trigger('BTC', 'A', '49500', 'Take Profit Limit')], 'BTC')).toMatchObject({ stops: [45000], takes: [49500] })
  // No order type: under the price now is a stop, over it a take profit; with no price, the entry decides.
  const plain = [{ coin: 'BTC', side: 'A', isTrigger: true, triggerPx: '48000', reduceOnly: true }]
  expect(parsePosition(state, plain, 'BTC', 48500)).toMatchObject({ stops: [48000], takes: [] })
  expect(parsePosition(state, plain, 'BTC', 47500)).toMatchObject({ stops: [], takes: [48000] })
  expect(parsePosition(state, plain, 'BTC')).toMatchObject({ stops: [], takes: [48000] })
  expect(positionChip(p!, 47689)).toBe('Your BTC long · +1.2%')
  expect(positionWords(p, 'BTC', 47689, WALLET)).toBe(
    'Your BTC long: 0.25 BTC from 47,120, now 47,689 (+1.2%, +$142). Liquidation 41,200, 13.6% away. Your stop 45,235 · your take profits 49,005 and 50,100. Read from Hyperliquid for 0x12ab…9f3c; the address never goes to DaviddTech. The desk never places or changes orders.',
  )
  // A position's tp/sl row with no size and no reduce-only flag still counts (its size is the position's).
  expect(parsePosition(state, [{ coin: 'BTC', side: 'A', isTrigger: true, triggerPx: '45000', isPositionTpsl: true }], 'BTC')?.stops).toEqual([45000])
  // Without a price: Hyperliquid's own unrealized PnL.
  expect(positionWords(p, 'BTC', null, WALLET)).toMatch(/^Your BTC long: 0\.25 BTC from 47,120 \(\+\$143\)\. Liquidation 41,200\. /)
})

test('a short: its stop over the entry; two stops nearest first, at most three; the rows without the position wrapper read too', () => {
  const state = { assetPositions: [{ coin: 'ETH', szi: -2, entryPx: 3100, liquidationPx: '3650.5', unrealizedPnl: '-40' }] }
  const orders = [trigger('ETH', 'B', '3300', 'Stop Market'), trigger('ETH', 'B', '3200', 'Stop Market'), trigger('ETH', 'B', '3400', 'Stop Market'), trigger('ETH', 'B', '3500', 'Stop Market'), trigger('ETH', 'B', '3200', 'Stop Limit'), trigger('ETH', 'B', '2900', 'Take Profit Market')]
  const p = parsePosition(state, orders, 'ETH')
  expect(p?.side).toBe('short')
  expect(p?.size).toBe(2)
  expect(p?.stops).toEqual([3200, 3300, 3400])
  expect(p?.takes).toEqual([2900])
  expect(positionChip(p!, 3131)).toBe('Your ETH short · −1.0%')
  expect(positionWords(p, 'ETH', 3131, WALLET)).toMatch(/^Your ETH short: 2 ETH from 3,100\.0, now 3,131\.0 \(−1\.0%, −\$62\.00\)\. Liquidation 3,650\.5, 16\.6% away\. Your stops 3,200\.0, 3,300\.0 and 3,400\.0 · your take profit 2,900\.0\. /)
})

test('none: no row, a closed one (size 0), or an answer that cannot be read; the words name the coins that are open', () => {
  expect(parsePosition(stateOf([]), [], 'BTC')).toBeNull()
  expect(parsePosition(stateOf([posRow('BTC', '0.0', '47120.0', null)]), [], 'BTC')).toBeNull()
  expect(parsePosition([], [], 'BTC')).toBeNull()
  expect(parsePosition(null, null, 'BTC')).toBeNull()
  expect(parsePosition({ assetPositions: [{ position: { coin: 'BTC', szi: 'x', entryPx: '1' } }, 7, null] }, 'oops', 'BTC')).toBeNull()
  expect(positionWords(null, 'BTC', 47000, WALLET, [{ coin: 'ETH', side: 'short' }])).toBe(
    'No open BTC position for 0x12ab…9f3c. Open now: ETH short. Read from Hyperliquid for 0x12ab…9f3c; the address never goes to DaviddTech. The desk never places or changes orders.',
  )
})

test('no liquidation price (null) and no resting orders: said plainly, and none drawn', () => {
  const p = parsePosition(stateOf([posRow('SOL', '10', '180.5', null)]), [], 'SOL')
  expect(p?.liquidation).toBeNull()
  expect(positionWords(p, 'SOL', 182, WALLET)).toMatch(/^Your SOL long: 10 SOL from 180\.50, now 182\.00 \(\+0\.8%, \+\$15\.00\)\. No liquidation price from Hyperliquid\. No resting stop on it\. Read from/)
  const p2 = parsePosition(stateOf([posRow('SOL', '10', '180.5', '150')]), [trigger('SOL', 'A', '200', 'Take Profit Market')], 'SOL')
  expect(positionWords(p2, 'SOL', 182, WALLET)).toContain('No resting stop on it. Your take profit 200.00.')
  expect(movePct(0.004)).toBe('0.00%')
  expect(movePct(-0.04)).toBe('−0.04%')
})

test('a market on the xyz dex: the request asks that dex, and its rows match with or without the prefix', () => {
  expect(positionRequest(WALLET, 'xyz:GOLD')).toEqual({ type: 'clearinghouseState', user: WALLET, dex: 'xyz' })
  expect(ordersRequest(WALLET, 'xyz:GOLD')).toEqual({ type: 'frontendOpenOrders', user: WALLET, dex: 'xyz' })
  // The body holds the type, the address and the dex: nothing else.
  expect(Object.keys(positionRequest(WALLET, 'BTC'))).toEqual(['type', 'user'])
  expect(Object.keys(ordersRequest(WALLET, 'BTC'))).toEqual(['type', 'user'])
  expect(sameCoin('xyz:GOLD', 'xyz:GOLD')).toBe(true)
  expect(sameCoin('GOLD', 'xyz:GOLD')).toBe(true)
  expect(sameCoin('abc:GOLD', 'xyz:GOLD')).toBe(false)
  expect(sameCoin('GOLD', 'BTC')).toBe(false)
  const p = parsePosition(stateOf([posRow('xyz:GOLD', '-1.5', '2650.0', '3010.0')]), [trigger('GOLD', 'B', '2700', 'Stop Market'), trigger('xyz:GOLD', 'B', '2500', 'Take Profit Market')], 'xyz:GOLD')
  expect(p).toMatchObject({ coin: 'xyz:GOLD', side: 'short', stops: [2700], takes: [2500] })
  expect(positionChip(p!, 2623.5)).toBe('Your Gold short · +1.0%')
  expect(positionWords(p, 'xyz:GOLD', 2623.5, WALLET)).toMatch(/^Your Gold short: 1\.5 Gold from 2,650\.0, now 2,623\.5 \(\+1\.0%, \+\$39\.75\)\. /)
})

const candles: Candle[] = candlesFixture(80).map(r => ({ t: Number(r.t), o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: Number(r.v) }))
const lastClose = (candles.at(-1) as Candle).c
const lo = Math.min(...candles.slice(-60).map(c => c.l))
const hi = Math.max(...candles.slice(-60).map(c => c.h))
const round = (v: number) => Math.round(v)

test('drawn in the one trade look on both panels at 720 and 400 px: lines, zones from the open, tags apart, the entry filled; under 480 px the prices on the scale', () => {
  // Close to the last price, so every width shows them; the tags are pushed apart.
  const look = { side: 'long' as const, entry: round(lastClose - 40), stops: [round(lastClose - 140)], takes: [round(lastClose + 140)], liquidation: round(lo - (hi - lo)), from: candles[70]?.t ?? null }
  for (const theme of ['dark', 'light'] as const)
    for (const width of [720, 400]) {
      const svg = deskSvg({ candles, cursor: 0, fan: null, theme, width, palette: PALETTES.classic, position: look }, '1h', 'BTC', null)
      const panel = theme === 'dark' ? '#16181c' : '#fafafa'
      const bright = theme === 'dark' ? '#d1d4dc' : '#1f2937'
      // The entry is the one filled tag; the stop and take profit words in text-safe inks on the panel's knockout.
      expect(svg).toMatch(new RegExp(`<rect [^>]*height="16" rx="3" fill="${bright}"/><text [^>]*fill="${panel}" font-weight="600">Entry [\\d,]+</text>`))
      if (width < 480) {
        // Under 480 px (1.5.5) the entry is the one label in the plot; the stop, take profit and liquidation are prices
        // on the price scale, filled in the candle colours, the far liquidation pinned at the bottom with an arrow.
        expect(svg).not.toMatch(/>(Your stop|Your take profit|Liquidation) /)
        const scale = [...svg.matchAll(/<rect x="([\d.]+)" y="(-?\d+)" width="[\d.]+" height="16" rx="3" fill="(#[0-9a-f]{6})"\/>(<path [^>]*\/>)?<text [^>]*>([\d,]+)<\/text>/g)]
        const said = (p: number) => scale.find(m => m[5] === fmtPrice(p))
        expect(scale.map(m => m[5]).sort()).toEqual([look.stops[0] as number, look.takes[0] as number, look.liquidation].map(fmtPrice).sort())
        expect(scale.every(m => Number(m[1]) > 300)).toBe(true)
        expect(said(look.liquidation)?.[4]).toMatch(/l4 -7h-8Z/)
        expect([said(look.stops[0] as number)?.[3], said(look.takes[0] as number)?.[3], said(look.liquidation)?.[3]]).toEqual(['#ef5350', '#26a69a', '#ef5350'])
        const ys = scale.map(m => Number(m[2])).sort((a, b) => a - b)
        for (let k = 1; k < ys.length; k++) expect((ys[k] as number) - (ys[k - 1] as number)).toBeGreaterThanOrEqual(16)
        expect(svg).not.toMatch(banned)
        continue
      }
      expect(svg).toMatch(new RegExp(`<rect class="k" [^>]*height="16" rx="3"/><text [^>]*fill="${theme === 'dark' ? '#ef5350' : '#c62828'}">Your stop [\\d,]+</text>`))
      expect(svg).toMatch(new RegExp(`<rect class="k" [^>]*height="16" rx="3"/><text [^>]*fill="${theme === 'dark' ? '#26a69a' : '#00695c'}">Your take profit [\\d,]+</text>`))
      // The liquidation price is far under the candles: the scale never stretches for it, its tag is pinned at the bottom with an arrow.
      expect(svg).toMatch(/l4 -7h-8Z" fill="#(ef5350|c62828)"\/><text [^>]*>Liquidation [\d,]+<\/text>/)
      expect(svg).not.toMatch(/<line [^>]*stroke-width="1" stroke-dasharray="4 3"\/>/)
      // Stop and take profit 1.5 px in the candle colours, the entry 1 px in ink, zones from the open.
      expect(svg).toMatch(/<line [^>]*stroke="#26a69a" stroke-width="1\.5"\/>/)
      expect(svg).toMatch(/<line [^>]*stroke="#ef5350" stroke-width="1\.5"\/>/)
      expect(svg).toMatch(new RegExp(`<line [^>]*stroke="${bright}" stroke-width="1"/>`))
      expect(svg.match(new RegExp(`fill-opacity="${theme === 'dark' ? '\\.16' : '\\.12'}"/>`, 'g'))?.length).toBeGreaterThanOrEqual(2)
      // The tags sit 16 px apart or more, inside the chart.
      const ys = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="12"[^>]*>(Entry|Your stop|Your take profit|Liquidation) /g)].map(m => [Number(m[1]), Number(m[2])] as const)
      expect(ys).toHaveLength(4)
      const sorted = ys.map(y => y[1]).sort((a, b) => a - b)
      for (let k = 1; k < sorted.length; k++) expect((sorted[k] as number) - (sorted[k - 1] as number)).toBeGreaterThanOrEqual(15.9)
      for (const [x] of ys) expect(x).toBeGreaterThanOrEqual(4)
      expect(svg).not.toMatch(banned)
    }
  // A short opened before the chart's first candle: lines and zones from the left edge, the tags there too, no dot.
  const short = { side: 'short' as const, entry: round(lastClose + 150), stops: [round(hi + 50)], takes: [], liquidation: null, from: (candles[0] as Candle).t - 50 * H }
  const svg = deskSvg({ candles, cursor: 0, fan: null, width: 400, position: short }, '1h', 'BTC', null)
  expect(svg).toMatch(/<text x="10" y="[\d.]+" font-size="12"[^>]*>Entry /)
  expect(svg).not.toContain('Liquidation')
  // Opened on the third candle in view: no room left of it, so the tags start just right of it and the dot stays seen.
  const shown = svg.split('<g class="c">').length - 1
  const near = { ...look, from: (candles[candles.length - shown + 2] as Candle).t }
  const nearSvg = deskSvg({ candles, cursor: 0, fan: null, width: 400, position: near }, '1h', 'BTC', null)
  const dot = /<circle cx="([\d.]+)" cy="[\d.]+" r="3" /.exec(nearSvg)
  const tag = /<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="16" rx="3" fill="#d1d4dc"\/>/.exec(nearSvg)
  expect(dot && tag).toBeTruthy()
  if (dot && tag) expect(Number(tag[1])).toBeGreaterThan(Number(dot[1]) + 3)
  // Practice marks the candle just guessed: no position then.
  expect(deskSvg({ candles, cursor: 0, fan: null, position: short, reveal: { mark: 'right' } }, '1h', 'BTC', null)).not.toContain('Entry ')
})

test('tags pinned at a crowded edge push back only the tags in their way; the test picture keeps moving the whole set', () => {
  // The entry at 100, a stop and the liquidation both pinned at the bottom (300), the take profit at 120.
  const tags = [{ y: 100, isAnchor: true }, { y: 120 }, { y: 500 }, { y: 900 }]
  expect(spreadTags(tags, 16, 10, 300, true).map(t => t.y)).toEqual([100, 120, 284, 300])
  expect(spreadTags(tags, 16, 10, 300).map(t => t.y)).toEqual([84, 104, 284, 300])
  // Crowded both ways: they still keep 16 px and stay inside.
  const ys = spreadTags([{ y: 0 }, { y: 1 }, { y: 2, isAnchor: true }, { y: 400 }, { y: 401 }], 16, 10, 300, true).map(t => t.y)
  expect(ys).toEqual([10, 26, 42, 284, 300])
})

test('the terminal chart: a labelled row per price, two on one row share it, one off the scale keeps its words', () => {
  const look = { side: 'long' as const, entry: round(lastClose), stops: [round(lo + 50)], takes: [round(hi - 50)], liquidation: round(lo - 3 * (hi - lo)), from: candles[60]?.t ?? null }
  const cells = deskCells({ candles, cursor: 0, fan: null, position: look }, 100, 24)
  const rows = Array.from({ length: 24 }, (_, y) => String.fromCodePoint(...cells.slice(y * 100, y * 100 + 100).map(c => c[0])))
  const text = rows.join('\n')
  expect(text).toContain(`Entry ${look.entry.toLocaleString('en-US')}`)
  expect(text).toContain(`Your stop ${(look.stops[0] as number).toLocaleString('en-US')}`)
  expect(text).toContain(`Your take profit ${(look.takes[0] as number).toLocaleString('en-US')}`)
  expect(text).toMatch(/↓ Liquidation [\d,]+/)
  // The stop's words in the down colour, the take profit's in the up colour.
  const colorAt = (s: string) => {
    for (let y = 0; y < 24; y++) {
      const x = (rows[y] as string).indexOf(s)
      if (x >= 0) return cells[y * 100 + x]?.[1]
    }
    return undefined
  }
  expect(colorAt('Your stop')).toBe(PALETTES.classic.down)
  expect(colorAt('Your take profit')).toBe(PALETTES.classic.up)
  // A stop one row from the entry: both on rows of their own; on the same row: shared.
  const near = deskCells({ candles, cursor: 0, fan: null, position: { ...look, stops: [look.entry - 1], takes: [], liquidation: null } }, 100, 24)
  const nearText = Array.from({ length: 24 }, (_, y) => String.fromCodePoint(...near.slice(y * 100, y * 100 + 100).map(c => c[0]))).join('\n')
  expect(nearText).toMatch(/Entry [\d,]+ · Your stop [\d,]+/)
})

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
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

/** The world for a wallet with a BTC long opened 20 h ago (its fills), its stop and take profit resting. */
function withPosition(on: On, opts: { gold?: boolean } = {}) {
  const entry = round(lastClose - 200)
  const asked: { type: string; user: string; dex: string | null }[] = []
  const w = engine(on, {
    markets: true,
    position: (user, dex) => {
      asked.push({ type: 'clearinghouseState', user, dex })
      if (user !== WALLET) return stateOf([])
      return dex === 'xyz' ? stateOf(opts.gold ? [posRow('xyz:GOLD', '-1', '2650.0', '3010.0')] : []) : stateOf([posRow('BTC', '0.25', String(entry), String(round(lo - 2000))), posRow('ETH', '-2', '3100', '3600')])
    },
    orders: (user, dex) => {
      asked.push({ type: 'frontendOpenOrders', user, dex })
      return user === WALLET && dex === null ? [trigger('BTC', 'A', String(round(lo + 100)), 'Stop Market'), trigger('BTC', 'A', String(round(hi - 100)), 'Take Profit Market')] : []
    },
    fills: user => (user === WALLET ? [{ coin: 'BTC', px: String(entry), sz: '0.25', side: 'B', time: NOW - 20 * H + 60_000, startPosition: '0', dir: 'Open Long', closedPnl: '0', fee: '1', oid: 1, tid: 1 }] : []),
  })
  return { w, asked, entry }
}

test('the pane draws the position and says it in the header; practice hides both; a save leaves it out', { timeoutMs: 20000 }, async ($, on) => {
  const { w, asked, entry } = withPosition(on)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  const written = new Map<string, string>()
  on('fs.write', (_, e) => {
    written.set(e.path, e.text)
    return { value: undefined }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // No wallet: nothing is asked of Hyperliquid about any address.
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(31_000)
  expect(asked).toEqual([])
  await $.command.run(typed('lab-trades', WALLET))
  await clock.advance(31_000)
  // One pair at the first look, then the positions alone every 10 s; the markets' once each at first. To Hyperliquid only,
  // with the type, the address and the dex, nothing else.
  expect(asked.filter(a => !a.dex).map(a => a.type)).toEqual(['clearinghouseState', 'frontendOpenOrders', 'clearinghouseState', 'clearinghouseState'])
  const bodies = w.requests.filter(b => /clearinghouseState|frontendOpenOrders/.test(b)).map(b => JSON.parse(b) as Record<string, unknown>)
  expect(bodies.every(b => ['type,user', 'type,user,dex'].includes(Object.keys(b).join()) && b.user === WALLET && (b.dex ?? 'xyz') === 'xyz')).toBe(true)
  expect(w.fetches.every(f => f.endsWith(INFO_URL) || !f.includes(WALLET))).toBe(true)
  // The store keeps the address (as before) and nothing of the position.
  expect(JSON.stringify([...store.entries()])).not.toMatch(/clearinghouse|assetPositions|entryPx/)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = async () => String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  const chip = async () => (await pane.find({ type: 'Text', text: /^Your BTC long/ }))?.text
  expect(await chip()).toMatch(/^Your BTC long · [+−]\d+\.\d+%$/)
  // The open time comes from the fills, read once for this position without holding up the chart.
  await clock.advance(1_000)
  const drawn = await svg()
  expect(drawn).toContain(`>Entry ${entry.toLocaleString('en-US')}</text>`)
  expect(drawn).toContain('>Your stop ')
  expect(drawn).toContain('>Your take profit ')
  expect(drawn).toContain('>Liquidation ')
  // Opened 20 h ago (its first fill): the entry's hollow dot and an arrow under that candle.
  expect(drawn).toMatch(/<circle cx="[\d.]+" cy="[\d.]+" r="3" fill="#16181c" stroke="#d1d4dc" stroke-width="1.3"\/>/)
  // The chart read says it in one line.
  const readText = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? '')
  expect(readText).toMatch(/^Your BTC long: 0\.25 BTC from [\d,]+, now [\d,.]+ \([+−][\d.]+%, [+−]\$[\d,.]+\)\. Liquidation [\d,]+, [\d.]+% away\. Your stop [\d,]+ · your take profit [\d,]+\. Read from Hyperliquid for 0x12ab…9f3c; the address never goes to DaviddTech\. The desk never places or changes orders\.$/m)
  // A save: the picture and its numbers leave the position out.
  await $.command.run(typed('lab-chart', 'save'))
  const saved = [...written.values()].join('\n')
  expect(saved.length).toBeGreaterThan(1000)
  expect(saved).not.toMatch(/Your stop|Your take profit|Liquidation|Entry [\d,]+|Your BTC/)
  // Practice: no position on the chart or in the header, and no read of it while it runs.
  await pane.press({ key: 'replay' })
  const before = asked.length
  await clock.advance(31_000)
  expect(asked.length).toBe(before)
  expect(await svg()).not.toContain('Your stop')
  expect(await chip()).toBeUndefined()
  await pane.press({ key: 'replay-off' })
  await clock.advance(31_000)
  expect(await svg()).toContain('Your stop')
  // Forgotten: gone from the chart at once.
  await $.command.run(typed('lab-trades', 'off'))
  expect(await svg()).not.toContain('Your stop')
  expect(await chip()).toBeUndefined()
  await pane.unmount()
})

test('chart_trades position: the chart coin in words; none with the coins that are open; a market reads the xyz dex', { timeoutMs: 20000 }, async ($, on) => {
  const { asked } = withPosition(on, { gold: true })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(String((await $.tool.call({ tool: TRADES_TOOL_NAME, position: true } as never)).result)).toMatch(/^No wallet set\./)
  await $.command.run(typed('lab-trades', WALLET))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const btc = String((await $.tool.call({ tool: TRADES_TOOL_NAME, position: true } as never)).result)
  expect(btc).toMatch(/^Your BTC long: 0\.25 BTC from [\d,]+, now [\d,.]+ \([+−][\d.]+%, [+−]\$[\d,.]+\)\. Liquidation [\d,]+, [\d.]+% away\. Your stop [\d,]+ · your take profit [\d,]+\. Read from Hyperliquid for 0x12ab…9f3c; the address never goes to DaviddTech\. The desk never places or changes orders\.\nResting orders: .*\nNext: \/lab-second-look long BTC here sets it against your own rules and the market now\.\n/)
  await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'SOL' } as never)
  const sol = String((await $.tool.call({ tool: TRADES_TOOL_NAME, position: true } as never)).result)
  expect(sol).toMatch(/^No open SOL position for 0x12ab…9f3c\. Open now: BTC long, ETH short\. Read from Hyperliquid/)
  expect(sol).toMatch(/\nNext: \/lab-chart BTC shows that one with its lines on the chart\.\n/)
  await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'Gold' } as never)
  const gold = String((await $.tool.call({ tool: TRADES_TOOL_NAME, position: true } as never)).result)
  expect(gold).toMatch(/^Your Gold short: 1 Gold from 2,650\.0, /)
  expect(asked.some(a => a.dex === 'xyz' && a.type === 'clearinghouseState')).toBe(true)
  expect(asked.filter(a => a.dex === 'xyz').every(a => a.user === WALLET)).toBe(true)
  // The terminal header says it too.
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await pane.find({ type: 'Text', text: /^Your Gold short/ }))?.text).toMatch(/^Your Gold short · [+−]?\d+\.\d+%$/)
  await pane.unmount()
  for (const t of [btc, sol, gold]) expect(t).not.toMatch(banned)
})

test('the open time is looked for again when the fills were read before the position opened; one that is never found costs a few reads, not one a look', { timeoutMs: 30_000 }, async ($, on) => {
  let opened = false
  let size = '0.25'
  let fillReads = 0
  const entry = round(lastClose - 200)
  engine(on, {
    markets: true,
    position: (user, dex) => (user === WALLET && dex === null ? stateOf([posRow('BTC', size, String(entry), String(round(lo - 2000)))]) : stateOf([])),
    orders: () => [],
    fills: user => {
      fillReads++
      return user === WALLET && opened ? [{ coin: 'BTC', px: String(entry), sz: '0.25', side: 'B', time: NOW - 20 * H + 60_000, startPosition: '0', dir: 'Open Long', closedPnl: '0', fee: '1', oid: 1, tid: 1 }] : []
    },
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-trades', WALLET))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const dot = async () => /<circle cx="[\d.]+" cy="[\d.]+" r="3" fill="#16181c"/.test(String((await pane.find({ type: 'Svg' }))?.props?.source ?? ''))
  await clock.advance(31_000)
  await clock.advance(1_000)
  expect(await dot()).toBe(false)
  // The fills read a moment before it opened: the same position is looked for again a while later, and found.
  opened = true
  await clock.advance(60_000)
  expect(await dot()).toBe(false)
  await clock.advance(61_000)
  await clock.advance(1_000)
  expect(await dot()).toBe(true)
  // Another position (turned short) whose open is never in the fills: five looks and the chart's own three, then only
  // the slow ones, one of each kind in ten minutes.
  size = '-0.5'
  await clock.advance(240_000)
  expect(await dot()).toBe(false)
  const reads = fillReads
  await clock.advance(300_000)
  expect(fillReads - reads).toBeLessThanOrEqual(2)
  pane.unmount()
})

test('the resting orders are read once per 30 s at most and the positions every 10 s, a failed read keeps the last one, and an old read is not drawn', { timeoutMs: 20000 }, async ($, on) => {
  let isDown = false
  const asked: string[] = []
  engine(on, {
    position: (user, dex) => {
      asked.push(`state ${dex ?? 'main'}`)
      if (dex === 'xyz') return stateOf([])
      return isDown ? null : stateOf([posRow('BTC', '0.1', String(round(lastClose)), null)])
    },
    orders: (_, dex) => {
      asked.push(`orders ${dex ?? 'main'}`)
      return isDown ? null : []
    },
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-trades', WALLET))
  await $.command.run(typed('lab-chart', 'BTC 5m'))
  // The 5m chart refreshes every 15 s and reads nothing of its own while the reader's beat runs.
  await clock.advance(61_000)
  expect(['state main', 'orders main', 'state xyz', 'orders xyz'].map(x => asked.filter(a => a === x).length)).toEqual([7, 3, 2, 1])
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const chip = async () => (await pane.find({ type: 'Text', text: /^Your BTC long/ }))?.text
  expect(await chip()).toMatch(/^Your BTC long/)
  isDown = true
  await clock.advance(61_000)
  expect(await chip()).toMatch(/^Your BTC long/)
  // Over two minutes without a read: not drawn as now.
  await clock.advance(90_000)
  expect(await chip()).toBeUndefined()
  isDown = false
  await clock.advance(31_000)
  expect(await chip()).toMatch(/^Your BTC long/)
  await pane.unmount()
})
