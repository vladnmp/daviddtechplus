// The open trades as the reads follow them (1.5.7, stream R2), by themselves: Hyperliquid's two answers read strictly,
// what may be said of a stop and when, and the list. The desk around it is tests/open_reads.test.tsx.
import { expect, test } from 'claude-code/testing'

import { GONE_READS, coinIsRead, freshBook, isFollowed, isMoved, listOf, nearNow, noticeOf, ordersIn, positionsIn, stopNow, tidy, tradeOn, withLook, withMiss, withOrders, withPositions } from '../hooks/openbook'
import type { OrdersAnswer, PosAnswer, TradeBook } from '../hooks/openbook'
import { NOW } from './fixtures'
import { WALLET, posRow, stateOf, stopRow } from './fixtures-r2'

type Raw = Record<string, unknown>
const S = 10_000
const DOWN = { kind: 'down', isOwn: false } as const
const state = (...pos: Raw[]) => stateOf(pos)
const stop = (more: Raw = {}): Raw => ({ ...stopRow('BTC', 'A', '92000'), oid: 7, ...more })
/** The BTC long's row, liquidated at 60,000. */
const long = (more: Raw = {}): Raw => ({ ...posRow('BTC', '0.25', '95000'), liquidationPx: '60000', ...more })

const pos = (b: TradeBook, raw: unknown, at: number, dex = '') => {
  const a = positionsIn(raw, dex)
  if (a.is !== 'read') throw new Error('the positions could not be read')
  return withPositions(b, dex, a as Extract<PosAnswer, { is: 'read' }>, at)
}
const rests = (b: TradeBook, raw: unknown, at: number, dex = '') => {
  const a = ordersIn(raw, dex)
  if (a.is !== 'read') throw new Error('the orders could not be read')
  withOrders(b, dex, a as Extract<OrdersAnswer, { is: 'read' }>, at)
}
/** A book after one good look: a BTC long, with these orders resting. */
const book = (orders: Raw[] = [stop()], at = NOW) => {
  const b = freshBook(WALLET)
  pos(b, state(long()), at)
  rests(b, orders, at)
  return b
}

test('the positions: a row with a field gone or odd makes its coin unreadable, never flat; one without its coin the whole answer', () => {
  expect(positionsIn(state(long({ positionValue: '23750' })), '')).toEqual({ is: 'read', rows: [{ coin: 'BTC', side: 'long', size: 0.25, entry: 95_000, liquidation: 60_000, mark: 95_000 }], odd: [] })
  for (const odd of [{ szi: undefined }, { szi: 'n/a' }, { entryPx: null }, { entryPx: '' }, { liquidationPx: 'soon' }, { liquidationPx: undefined }]) {
    expect(positionsIn(state(long(odd)), '')).toEqual({ is: 'read', rows: [], odd: ['BTC'] })
  }
  // null is Hyperliquid's word for "there is none", and a size of 0 is no position.
  expect(positionsIn(state(long({ liquidationPx: null })), '')).toMatchObject({ rows: [{ liquidation: null }], odd: [] })
  expect(positionsIn(state(long({ szi: '0.0' })), '')).toEqual({ is: 'read', rows: [], odd: [] })
  for (const raw of [state(long({ coin: undefined })), { assetPositions: [null] }, {}, null, 'busy', [], { error: 'x' }]) expect(positionsIn(raw, '').is).toBe('unreadable')
  // The markets' rows come with or without their prefix.
  expect(positionsIn(state(posRow('GOLD', '1', '3800')), 'xyz')).toMatchObject({ rows: [{ coin: 'xyz:GOLD' }] })
})

test('the orders: what tells a stop from another order must be there; spot orders are counted, not guessed at', () => {
  for (const odd of [{ side: 'X' }, { orderType: undefined }, { orderType: '' }, { isTrigger: undefined }, { triggerPx: undefined }, { triggerPx: '0' }, { reduceOnly: undefined }, { isPositionTpsl: 1 }, { sz: 'all' }, { orderType: 'Trailing' }]) {
    expect(ordersIn([stop(odd), stop({ coin: 'ETH' })], '')).toMatchObject({ is: 'read', rows: [{ coin: 'ETH' }], odd: ['BTC'] })
  }
  expect(ordersIn([stop({ coin: null })], '').is).toBe('unreadable')
  expect(ordersIn([{ ...stop(), coin: '@107' }, { ...stop(), coin: 'PURR/USDC' }], '')).toEqual({ is: 'read', rows: [], odd: [], others: 2 })
  expect(ordersIn([], '')).toEqual({ is: 'read', rows: [], odd: [], others: 0 })
  for (const raw of [null, {}, 'x', { error: 'busy' }]) expect(ordersIn(raw, '').is).toBe('unreadable')
  // Its two answers for one coin, as the check and chart_read ask.
  expect(coinIsRead(state(long()), [stop({ sz: 'all' })], 'BTC')).toEqual({ position: true, orders: false })
  expect(coinIsRead(state(long()), [stop({ coin: 'ETH', sz: 'all' })], 'BTC')).toEqual({ position: true, orders: true })
})

test('"no stop" only after two good reads in a row; a miss counts for nothing, an odd row or a gap starts the count again', () => {
  const b = book([])
  expect(stopNow(b, 'BTC')).toMatchObject({ side: 'long', stop: { is: 'new' }, kind: null })
  rests(b, [], NOW + 3 * S)
  expect(stopNow(b, 'BTC').stop).toEqual({ is: 'none' })
  // One read of the orders fails: unread at once, and what was last known kept beside it.
  withMiss(b, '', 'orders', DOWN, NOW + 6 * S)
  expect(stopNow(b, 'BTC')).toMatchObject({ stop: { is: 'unread' }, last: { is: 'none' }, kind: 'down', failedAt: NOW + 6 * S, at: NOW })
  // The next good one found none either: it is not taken back for a line that was bad in between.
  rests(b, [], NOW + 9 * S)
  expect(stopNow(b, 'BTC').stop).toEqual({ is: 'none' })
  rests(b, [stop({ orderType: undefined })], NOW + 12 * S)
  expect(stopNow(b, 'BTC')).toMatchObject({ stop: { is: 'unread' }, kind: 'changed' })
  rests(b, [], NOW + 15 * S)
  expect(stopNow(b, 'BTC').stop).toEqual({ is: 'new' })
  // The PC slept two hours between the two.
  withLook(b, NOW + 15 * S)
  expect(withLook(b, NOW + 7_200_000)).toBe(true)
  // Until both are read again, what was known is two hours old.
  expect(stopNow(b, 'BTC')).toMatchObject({ stop: { is: 'unread' }, last: { is: 'new' } })
  pos(b, state(long()), NOW + 7_200_000)
  rests(b, [], NOW + 7_200_000)
  expect(stopNow(b, 'BTC').stop).toEqual({ is: 'new' })
  rests(b, [], NOW + 7_230_000)
  expect(stopNow(b, 'BTC').stop).toEqual({ is: 'none' })
})

test('the stop of a trade: whole, part, one that never fires, one that could open a new trade', () => {
  const at = (...orders: Raw[]) => stopNow(book(orders), 'BTC').stop
  expect(at(stop())).toEqual({ is: 'stop', px: 92_000, count: 1 })
  expect(at(stop({ isPositionTpsl: false, sz: '0.1' }))).toEqual({ is: 'part', px: 92_000, count: 1, size: 0.1 })
  expect(at(stop({ isPositionTpsl: false, sz: '0.1' }), stop({ isPositionTpsl: false, sz: '0.15', triggerPx: '93000', oid: 9 }))).toMatchObject({ is: 'stop', px: 93_000, count: 2 })
  // Past the liquidation price it never comes to it.
  expect(at(stop({ triggerPx: '59000' }))).toEqual({ is: 'check', px: 59_000, count: 1, why: 'late' })
  expect(at(stop({ reduceOnly: false, isPositionTpsl: false, sz: '0.25' }))).toMatchObject({ is: 'check', px: 92_000, why: 'opens' })
})

test('a trade gone from one read is "checking", back in the next it is the same one; five reads, then the notice follows it no more', () => {
  const b = book()
  expect(isMoved(pos(b, state(long()), NOW + S))).toBe(false)
  const gone = pos(b, state(), NOW + 2 * S)
  expect([gone.went.length, tradeOn(b, 'BTC')?.state, isFollowed(b, 'BTC', 'long')]).toEqual([1, 'checking', true])
  const back = pos(b, state(long()), NOW + 3 * S)
  expect([back.back.length, back.came.length, tradeOn(b, 'BTC')?.state, tradeOn(b, 'BTC')?.firstAt]).toEqual([1, 0, 'open', NOW])
  for (let k = 0; k < GONE_READS; k++) pos(b, state(), NOW + (4 + k) * S)
  expect([tradeOn(b, 'BTC')?.state, isFollowed(b, 'BTC', 'long')]).toEqual(['checking', false])
  // Without a closing fill it is not "closed" before two of the slow looks at the fills went by; then it is, with no price and no result.
  tidy(b, NOW + 10 * 60_000)
  expect(listOf(b, ['']).trades).toMatchObject([{ state: 'checking' }])
  tidy(b, NOW + 30 * 60_000)
  expect(listOf(b, ['']).trades).toMatchObject([{ state: 'closed' }])
  expect(listOf(b, ['']).trades[0]?.end).toBeUndefined()
  tidy(b, NOW + 41 * 60_000)
  expect(listOf(b, ['']).trades).toEqual([])
})

test('a coin whose row is odd: its trade stays as last read and says so; one never seen before makes the list say that it is not whole', () => {
  const b = book()
  pos(b, state(long({ szi: 'n/a' })), NOW + S)
  expect(tradeOn(b, 'BTC')).toMatchObject({ state: 'open', isOdd: true, missed: 0 })
  expect(listOf(b, [''])).toMatchObject({ positions: { state: 'failed', kind: 'changed', okAt: NOW }, trades: [{ coin: 'BTC', isOld: true, stop: { is: 'unread' } }] })
  expect(noticeOf(b, WALLET, '')).toEqual([])
  expect(isFollowed(b, 'BTC', 'long')).toBe(true)
  const other = book()
  pos(other, state(long(), long({ coin: 'HYPE', szi: null })), NOW + S)
  expect(listOf(other, [''])).toMatchObject({ positions: { state: 'failed', kind: 'changed' }, trades: [{ coin: 'BTC' }] })
  expect(stopNow(other, 'HYPE')).toMatchObject({ side: null, stop: { is: 'unread' }, kind: 'changed' })
})

test('the list: one late answer says nothing, two in a row do; nothing open is said only of a good read; the desk\'s own pause has its own word', () => {
  const b = freshBook(WALLET)
  expect(listOf(b, [''])).toMatchObject({ of: '0x12ab…9f3c', positions: { state: 'reading' }, orders: { state: 'reading' }, trades: [] })
  withMiss(b, '', 'positions', DOWN, NOW)
  expect(listOf(b, ['']).positions).toEqual({ state: 'failed', okAt: 0, kind: 'down' })
  const c = book()
  withMiss(c, '', 'positions', DOWN, NOW + S)
  expect(listOf(c, ['']).positions.state).toBe('ok')
  withMiss(c, '', 'positions', DOWN, NOW + 2 * S)
  expect(listOf(c, [''])).toMatchObject({ positions: { state: 'failed', okAt: NOW, kind: 'down' }, trades: [{ coin: 'BTC', isOld: true }] })
  const d = book()
  for (const k of [1, 2]) withMiss(d, '', 'orders', { kind: 'busy', isOwn: true }, NOW + k * S)
  expect(listOf(d, [''])).toMatchObject({ positions: { state: 'ok' }, orders: { state: 'held', okAt: NOW }, trades: [{ stop: { is: 'unread', px: 92_000 } }] })
  expect(listOf(freshBook(null), [''])).toMatchObject({ of: null, positions: { state: 'off' } })
})

test('a price, a mark or a liquidation price that creeps changes nothing in the list; a stop that moved does', () => {
  const b = book()
  const was = JSON.stringify(listOf(b, ['']))
  for (let k = 1; k <= 20; k++) pos(b, state(long({ positionValue: String(23_000 + k), unrealizedPnl: String(k), liquidationPx: String(60_000 + k) })), NOW + k * S)
  rests(b, [stop()], NOW + 21 * S)
  expect(JSON.stringify(listOf(b, ['']))).toBe(was)
  rests(b, [stop({ triggerPx: '94000' })], NOW + 24 * S)
  expect(listOf(b, [''])).toMatchObject({ trades: [{ stop: { is: 'stop', px: 94_000 } }] })
  // Another trade of the account moved it far: shown.
  pos(b, state(long({ liquidationPx: '70000' })), NOW + 25 * S)
  expect(listOf(b, [''])).toMatchObject({ trades: [{ liquidation: 70_000 }] })
})

test('close to liquidation: from three quarters of the way on, over only under half of it; without a price nothing changes', () => {
  const b = book()
  const at = (price: number | null) => nearNow(b, () => price, () => 'n1').map(n => [n.trade.nearId, n.price, n.liquidation])
  expect(at(70_000)).toEqual([])
  expect(at(68_000)).toEqual([['n1', 68_000, 60_000]])
  expect(at(null)).toEqual([])
  expect(at(75_000)).toHaveLength(1)
  expect(at(80_000)).toEqual([])
  expect(at(75_000)).toEqual([])
})
