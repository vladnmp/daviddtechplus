// What the reads of the open trades weigh a minute (1.5.7, stream R2; build plan 6.6), measured over ten minutes for each
// case: Hyperliquid allows 1,200 a minute for one internet address, all windows together.
import { expect, test } from 'claude-code/testing'

import { typed } from './fixtures'
import { H, LONG, MINE, desk, fill, itsStop, opened, short } from './fixtures-account'
import { posRow, stopRow } from './fixtures-r2'

const QUIET = { ...LONG, options: { forecast: 'off' } }
const gold = () => posRow('GOLD', '1', '3800')

test('a trade in a coin, nothing in the markets: 52 for it, about 8 for the markets, 2 for the fills', QUIET, async ($, on) => {
  const d = await desk($, on)
  await d.beats(18)
  const from = d.now()
  await d.beats(60)
  const of = (types: string[], dex: string) => d.asked.filter(a => a.at > from && types.includes(a.type) && a.dex === dex).length
  // Ten minutes: the positions every 10 s, the orders every 30 s; of the markets the positions every 30 s, both once in 5 min.
  expect([of(['clearinghouseState'], ''), of(['frontendOpenOrders'], ''), of(['clearinghouseState'], 'xyz'), of(['frontendOpenOrders'], 'xyz'), of(['userFillsByTime'], '')]).toEqual([60, 20, 20, 2, 1])
  expect(d.weighed(from, MINE)).toBe(62)
})

test('a trade in a market as well: the markets are read as often as the coins, 106 in all; closed again, back to 62', QUIET, async ($, on) => {
  const d = await desk($, on, { xyzPos: [gold()], xyzOrders: [stopRow('GOLD', 'A', '3700')], fills: [opened, fill({ coin: 'xyz:GOLD', px: '3800', sz: '1', side: 'B', time: -H, startPosition: '0', oid: 30, tid: 30, closedPnl: '0' })].map(f => (f.time === -H ? { ...f, time: Number(opened.time) + 1 } : f)) })
  await d.beats(18)
  const from = d.now()
  await d.beats(60)
  expect(d.weighed(from, MINE)).toBe(106)
  // Closed, with its fill: it stays in the list for ten minutes, then the slow reads come back.
  Object.assign(d.b, { xyzPos: [], xyzOrders: [], fills: [...(d.b.fills ?? []), fill({ coin: 'xyz:GOLD', px: '3700', sz: '1', side: 'A', time: d.now() + 5_000, startPosition: '1', oid: 1, tid: 31, closedPnl: '-100' })] })
  await d.beats(6)
  expect(d.row('xyz:GOLD')).toMatchObject({ state: 'closed', end: { px: 3_700, cause: 'stop' } })
  // 100 lost, 0.1 paid to open and 0.1 to close.
  expect(d.row('xyz:GOLD')?.end?.money?.toFixed(6)).toBe('-100.200000')
  await d.beats(62)
  expect(d.list()?.trades.map(t => t.coin)).toEqual(['BTC'])
  const later = d.now()
  await d.beats(60)
  expect(d.weighed(later, MINE)).toBe(62)
})

test('nothing open costs the same few reads, and the list is not written again while nothing changed', QUIET, async ($, on) => {
  const d = await desk($, on, { pos: [], orders: [], fills: [] })
  await d.beats(18)
  const from = d.now()
  const was = d.lists.length
  await d.beats(60)
  expect(d.weighed(from, MINE)).toBe(62)
  expect(d.lists.length).toBe(was)
  expect(d.list()).toMatchObject({ positions: { state: 'ok' }, orders: { state: 'ok' }, trades: [] })
})

test('the whole desk with a 1m chart on the coin of an open trade stays under 300 a minute; a price that moves writes no list', { ...QUIET, timeoutMs: 300_000 }, async ($, on) => {
  const d = await desk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1m'))
  await d.beats(18)
  const from = d.now()
  const was = d.lists.length
  for (let k = 0; k < 60; k++) {
    d.w.setPrice('BTC', 97_000 + k)
    d.b.pos = [{ ...short(), positionValue: String(1_940 + k), unrealizedPnl: String(k) }]
    await d.beats(1)
  }
  expect(d.weighed(from, MINE)).toBe(62)
  expect(d.weighed(from)).toBeLessThan(300)
  expect(d.lists.length).toBe(was)
})

test('practice asks nothing about the member; with the notice, the bell and the pane off nobody reads either', QUIET, async ($, on) => {
  const d = await desk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await d.beats(6)
  await $.command.run(typed('lab-chart', 'practice 50'))
  await d.beats(1)
  const from = d.now()
  await d.beats(18)
  expect(d.asked.filter(a => a.at > from && MINE.includes(a.type as (typeof MINE)[number]))).toEqual([])
  await $.command.run(typed('lab-chart', 'practice off'))
  await $.command.run(typed('lab-chart', 'close'))
  d.store.set('stopNotice', false)
  d.store.set('bellOff', ['trades'])
  await d.beats(2)
  const off = d.now()
  await d.beats(18)
  expect(d.asked.filter(a => a.at > off && MINE.includes(a.type as (typeof MINE)[number]))).toEqual([])
  expect(d.list()).toBeNull()
})

test('Hyperliquid down for ten minutes: it is asked no more often than when it works', QUIET, async ($, on) => {
  const d = await desk($, on)
  await d.beats(18)
  Object.assign(d.b, { pos: null, orders: null, xyzPos: null, xyzOrders: null, fills: null })
  const from = d.now()
  await d.beats(60)
  expect(d.weighed(from, MINE)).toBeLessThanOrEqual(110)
  expect(d.list()).toMatchObject({ positions: { state: 'failed', kind: 'down' }, trades: [{ coin: 'BTC', isOld: true, stop: { is: 'unread' } }] })
  Object.assign(d.b, { pos: [short()], orders: [itsStop()], xyzPos: [], xyzOrders: [], fills: [opened] })
  await d.beats(4)
  expect(d.list()).toMatchObject({ positions: { state: 'ok' }, orders: { state: 'ok' }, trades: [{ coin: 'BTC', stop: { is: 'stop' } }] })
  expect(d.list()?.trades[0]?.isOld).toBeUndefined()
})

test('the check of the way to liquidation asks nothing more: the price comes with the position; without it the prices are read once a minute', QUIET, async ($, on) => {
  const d = await desk($, on, { pos: [{ ...short(), liquidationPx: '180000', positionValue: '1940' }] })
  await d.beats(18)
  const from = d.now()
  await d.beats(60)
  const prices = (since: number) => d.asked.filter(a => a.at > since && a.type === 'metaAndAssetCtxs').length
  expect([prices(from), d.weighed(from, MINE)]).toEqual([0, 62])
  d.b.pos = [{ ...short(), liquidationPx: '180000', positionValue: undefined }]
  const later = d.now()
  await d.beats(60)
  // The coins' and the markets' prices, ten times each.
  expect(prices(later)).toBeLessThanOrEqual(20)
})
