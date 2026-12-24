// What the fills say of the member's trades (1.5.7, stream R2), by itself: orders told whole, how a trade was closed as
// far as it is proven, what it made, and a trade closed only by its own closing fill.
import { expect, test } from 'claude-code/testing'

import { fillsIn, roundTrips } from '../hooks/fills'
import type { Fill } from '../hooks/fills'
import { deedsOf, isExplained, newsOf, orderWay, settle, toAsk } from '../hooks/fillnews'
import type { OrderWay } from '../hooks/fillnews'
import { freshBook, ordersIn, positionsIn, tradeOn, withOrders, withPositions } from '../hooks/openbook'
import type { OrdersAnswer, PosAnswer, TradeBook } from '../hooks/openbook'
import { rowsIn } from '../hooks/shape'
import { NOW } from './fixtures'
import { WALLET, posRow, stateOf, stopRow } from './fixtures-r2'

type Raw = Record<string, unknown>
const MIN = 60_000
let n = 0
const f = (time: number, side: 'B' | 'A', sz: string, startPosition: string, px: string, more: Raw = {}): Raw => ({ coin: 'BTC', px, sz, side, time, startPosition, dir: 'x', closedPnl: '0', fee: '0', oid: ++n, tid: n, crossed: true, ...more })
const read = (...rows: Raw[]): Fill[] => rowsIn(fillsIn(rows)) ?? []
const none: ReadonlyMap<number, OrderWay> = new Map()

/** A book that saw this position and these orders at `at`. */
function seen(pos: Raw[], orders: Raw[] = [], at = NOW, b: TradeBook = freshBook(WALLET)): TradeBook {
  withPositions(b, '', positionsIn(stateOf(pos), '') as Extract<PosAnswer, { is: 'read' }>, at)
  withOrders(b, '', ordersIn(orders, '') as Extract<OrdersAnswer, { is: 'read' }>, at)
  return b
}
const news = (b: TradeBook, fills: Fill[], ways = none, isStopRead = true) => newsOf(b, deedsOf(fills, WALLET), roundTrips(fills), ways, () => isStopRead)

test('one order that fills in three parts is one deed: its whole size, its average price, the trade after it', () => {
  const fills = read(f(NOW, 'B', '0.1', '0', '100', { oid: 5 }), f(NOW + 1, 'B', '0.2', '0.1', '103', { oid: 5 }), f(NOW + 9, 'B', '0.1', '0.3', '106', { oid: 5 }), f(NOW + MIN, 'A', '0.4', '0.4', '110', { oid: 6, closedPnl: '2.8' }))
  const [open, close] = deedsOf(fills, WALLET)
  expect(open).toMatchObject({ is: 'in', side: 'long', oid: 5, firstAt: NOW, at: NOW + 9, before: 0, isWhole: true })
  expect([open?.size, open?.px, open?.after, open?.entry].map(x => Number(x?.toFixed(6)))).toEqual([0.4, 103, 0.4, 103])
  expect(close).toMatchObject({ is: 'out', isWhole: true, before: 0.4, after: 0 })
})

test('how it was closed: the order seen resting, else what the order itself says; a stop nobody saw is not called a plain close', () => {
  const at = (more: Raw) => read(f(NOW - MIN, 'B', '1', '0', '100', { oid: 1 }), f(NOW, 'A', '1', '1', '90', { oid: 2, closedPnl: '-10', ...more }))
  const cause = (b: TradeBook, fills: Fill[], ways = none) => news(b, fills, ways).at(-1)
  const rested = seen([posRow('BTC', '1', '100')], [{ ...stopRow('BTC', 'A', '90'), oid: 2 }], NOW - MIN)
  expect(cause(rested, at({}))).toMatchObject({ kind: 'closed', cause: 'stop', px: 90 })
  const bare = freshBook(WALLET)
  expect(toAsk(deedsOf(at({}), WALLET), bare.resting)).toEqual([2])
  expect(cause(bare, at({}))).toMatchObject({ cause: 'unknown' })
  const way = (orderType: string, tif = 'Gtc') => orderWay({ status: 'order', order: { order: { orderType, tif }, status: 'filled' } })
  expect(cause(bare, at({}), new Map([[2, way('Stop Market')]]))).toMatchObject({ cause: 'stop' })
  expect(cause(bare, at({}), new Map([[2, way('Take Profit Limit')]]))).toMatchObject({ cause: 'take' })
  expect(cause(bare, at({}), new Map([[2, way('Limit', 'Ioc')]]))).toMatchObject({ cause: 'unknown' })
  expect(cause(bare, at({ crossed: false }))).toMatchObject({ cause: 'limit' })
  expect(orderWay({ status: 'unknownOid' })).toBeNull()
  // A liquidation is this address's only when it was the one liquidated.
  const liq = (user: string) => at({ dir: 'Close Long', liquidation: { liquidatedUser: user, markPx: '90', method: 'market' } })
  expect(cause(bare, liq(WALLET))).toMatchObject({ kind: 'liquidated', cause: 'liquidated' })
  expect(cause(bare, liq(`0x${'cd'.repeat(20)}`))).toMatchObject({ kind: 'closed', cause: 'unknown' })
})

test('what it made: after fees with its opening at hand; without it no result, as a part may have been closed before', () => {
  const whole = read(f(NOW - MIN, 'B', '2', '0', '100', { fee: '0.1' }), f(NOW, 'A', '2', '2', '110', { closedPnl: '20', fee: '0.11' }))
  const e = news(freshBook(WALLET), whole).at(-1)
  expect(e).toMatchObject({ kind: 'closed', openedAt: NOW - MIN, size: 2 })
  expect(e && 'money' in e ? Number(e.money?.toFixed(4)) : null).toBe(19.79)
  expect(e && 'pct' in e ? Number(e.pct?.toFixed(3)) : null).toBe(9.895)
  expect(news(freshBook(WALLET), read(f(NOW, 'A', '2', '2', '110', { closedPnl: '20', fee: '0.11' })))[0]).toMatchObject({ kind: 'closed', px: 110, money: null, pct: null, openedAt: null })
})

test('a part closed, a resting order that opened, one that added, a market order: one piece of news each; a market add is none', () => {
  const b = seen([posRow('BTC', '0.3', '100')], [{ ...stopRow('BTC', 'A', '90'), oid: 9 }, { ...stopRow('BTC', 'A', '120'), orderType: 'Take Profit Market', oid: 10 }], NOW)
  b.resting.set(5, { way: 'limit', whole: 0.5 })
  const fills = read(f(NOW, 'B', '0.4', '0', '100', { oid: 5, crossed: false }), f(NOW + 1, 'A', '0.1', '0.4', '110', { oid: 6, closedPnl: '1' }))
  expect(news(b, fills)).toMatchObject([
    { kind: 'filled', oid: 5, size: 0.4, px: 100, orderSize: 0.5, total: null, stop: 90, take: 120, isStopKnown: true },
    { kind: 'part', oid: 6, size: 0.1, of: 0.4, money: 1 },
  ])
  const add = read(f(NOW, 'B', '0.2', '0', '100', { oid: 1 }), f(NOW + 1, 'B', '0.1', '0.2', '100', { oid: 2, crossed: false }), f(NOW + 2, 'B', '0.1', '0.3', '100', { oid: 3 }))
  const [first, second, ...more] = news(b, add)
  expect([first?.kind, second?.kind, more]).toEqual(['opened', 'filled', []])
  expect(second && 'total' in second ? [Number(second.total?.size.toFixed(9)), second.total?.entry] : null).toEqual([0.3, 100])
  // The orders could not be read since: nothing is said of a stop.
  expect(news(b, fills, none, false)[0]).toMatchObject({ stop: null, take: null, isStopKnown: false })
})

test('turned from long to short by one order: the long closed and the short opened, both of that moment', () => {
  const fills = read(f(NOW - MIN, 'B', '1', '0', '100', { oid: 1 }), f(NOW, 'A', '3', '1', '110', { oid: 2, closedPnl: '10' }))
  expect(news(freshBook(WALLET), fills).slice(1)).toMatchObject([{ kind: 'closed', side: 'long', size: 1, oid: 2 }, { kind: 'opened', side: 'short', size: 2, oid: 2 }])
})

test('gone from the positions, it is closed only once its own closing fill is there; its row then says what it made', () => {
  const b = seen([posRow('BTC', '1', '100')], [{ ...stopRow('BTC', 'A', '90'), oid: 2 }], NOW - MIN)
  const open = f(NOW - 2 * MIN, 'B', '1', '0', '100', { oid: 1 })
  const go = (fills: Fill[]) => settle(b, deedsOf(fills, WALLET), roundTrips(fills), none, NOW + MIN)
  go(read(open))
  expect(tradeOn(b, 'BTC')?.since).toBe(NOW - 2 * MIN)
  seen([], [], NOW, b)
  expect(go(read(open)).closed).toEqual([])
  expect([tradeOn(b, 'BTC')?.state, isExplained(b, deedsOf(read(open), WALLET), 0)]).toEqual(['checking', false])
  const both = read(open, f(NOW - 1_000, 'A', '1', '1', '90', { oid: 2, closedPnl: '-10' }))
  expect(go(both).closed).toMatchObject([{ state: 'closed', since: NOW - 2 * MIN, end: { px: 90, money: -10, pct: -10, cause: 'stop' } }])
  expect([tradeOn(b, 'BTC'), isExplained(b, deedsOf(both, WALLET), 0)]).toEqual([null, true])
})

test('closed and opened again between two reads: a new trade, so its notice starts anew', () => {
  const b = seen([posRow('BTC', '1', '100')], [], NOW - MIN)
  const first = read(f(NOW - 2 * MIN, 'B', '1', '0', '100', { oid: 1 }))
  settle(b, deedsOf(first, WALLET), roundTrips(first), none, NOW)
  const again = read(f(NOW - 2 * MIN, 'B', '1', '0', '100', { oid: 1 }), f(NOW, 'A', '1', '1', '100', { oid: 2 }), f(NOW + 1, 'B', '1', '0', '100', { oid: 3 }))
  expect(settle(b, deedsOf(again, WALLET), roundTrips(again), none, NOW + MIN)).toMatchObject({ closed: [], anew: [{ coin: 'BTC', since: NOW + 1 }] })
})

test('a fill in between is missing: the trade is still closed by its own fill, but no result is said that lacks a part', () => {
  const open = f(NOW - 3 * MIN, 'B', '1', '0', '100', { oid: 1 })
  // Half was taken off at a loss; that row could not be read.
  const last = f(NOW, 'A', '0.5', '0.5', '120', { oid: 3, closedPnl: '10' })
  expect(news(freshBook(WALLET), read(open, last)).at(-1)).toMatchObject({ kind: 'closed', px: 120, money: null, pct: null, openedAt: NOW - 3 * MIN })
  const b = seen([posRow('BTC', '0.5', '100')], [], NOW - MIN)
  seen([], [], NOW, b)
  const fills = read(open, last)
  expect(settle(b, deedsOf(fills, WALLET), roundTrips(fills), none, NOW + MIN).closed).toMatchObject([{ state: 'closed', end: { px: 120, money: null, pct: null } }])
  // A part closed right after a hole: its own result is not known whole either.
  expect(news(freshBook(WALLET), read(open, f(NOW, 'A', '0.2', '0.6', '120', { oid: 3, closedPnl: '4' }))).at(-1)).toMatchObject({ kind: 'part', of: 0.6, money: null })
  // The next trade has all its fills again.
  expect(news(freshBook(WALLET), read(open, last, f(NOW + MIN, 'B', '1', '0', '100', { oid: 4 }), f(NOW + 2 * MIN, 'A', '1', '1', '101', { oid: 5, closedPnl: '1' }))).at(-1)).toMatchObject({ kind: 'closed', money: 1, pct: 1 })
})
