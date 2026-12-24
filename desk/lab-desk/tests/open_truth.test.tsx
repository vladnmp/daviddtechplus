// The desk's words against the truth where a random-life machine found them apart (check of stream R2, 1.5.7): a missing
// stop that stayed unsaid on a bad line, orders beside the wrong trade, an old answer taken for one of now, a trade
// closed with another one's price.
import { expect, test } from 'claude-code/testing'

import { freshBook, ordersIn, positionsIn, stopNow, withOrders, withPositions } from '../hooks/openbook'
import { listRows } from '../hooks/openrows'
import { openReply } from '../hooks/openwords'
import { positionKey } from '../hooks/position'
import { toldId } from '../hooks/stopnotice'
import { NOW } from './fixtures'
import { H, LONG, MIN, S10, desk, fill, itsStop, opened, short } from './fixtures-account'
import type { Raw } from './fixtures-account'
import { WALLET, posRow, stateOf, stopRow } from './fixtures-r2'

const DAY = { ...LONG, timeoutMs: 300_000, options: { forecast: 'off' } }
type Desk = Awaited<ReturnType<typeof desk>>
const noStop = (d: Desk) => d.s.toasts.filter(t => /no stop on Hyperliquid/.test(t))
const rowsOf = (d: Desk) => listRows(d.list(), null, {})
const reply = (d: Desk) => openReply({ list: d.list(), rows: rowsOf(d), now: d.now() })
/** A take profit of the whole trade, and a plain order. */
const take = (coin: string, side: 'A' | 'B', px: string, oid: number): Raw => ({ ...stopRow(coin, side, px), orderType: 'Take Profit Market', oid })
const limit = (coin: string, side: 'A' | 'B', px: string, oid: number): Raw => ({ ...stopRow(coin, side, px, false), isTrigger: false, triggerPx: '0.0', orderType: 'Limit', reduceOnly: false, limitPx: px, sz: '1', origSz: '1', oid })

for (const what of ['positions', 'orders'] as const)
  test(`a line on which ${what === 'orders' ? 'every second read of the orders' : 'the positions of every third look'} never comes: a missing stop is still told within five minutes, and the list does not go back to "reading" once it knew`, DAY, async ($, on) => {
    const d = await desk($, on, { orders: [] })
    const from = d.now()
    let told = 0
    const said = new Set<string>()
    // The orders are asked for less often: there every second answer does not come.
    let n = 0
    if (what === 'orders') Object.defineProperty(d.b, 'orders', { get: () => (n++ % 2 ? null : []) })
    for (let k = 0; k < 60 && told === 0; k++) {
      if (what === 'positions') d.b.pos = k % 3 === 1 ? null : [short()]
      await d.beats(1)
      const is = d.row('BTC')?.stop.is
      if (is && (is !== 'new' || said.has('none'))) said.add(is)
      if (noStop(d).length > 0) told = d.now() - from
    }
    expect(told).toBeGreaterThanOrEqual(2 * MIN)
    expect(told).toBeLessThanOrEqual(5 * MIN)
    expect(said.has('new')).toBe(false)
    expect(noStop(d)).toEqual(['Your BTC short has no stop on Hyperliquid.'])
  })

test('every answer takes nine seconds: a missing stop is told all the same', DAY, async ($, on) => {
  let gates: { at: number; open: () => void }[] = []
  let d: Desk | null = null
  const now = () => d?.now() ?? NOW
  d = await desk($, on, { orders: [], delay: () => new Promise<void>(open => gates.push({ at: now() + 9_000, open })) })
  for (let k = 0; k < 300 && noStop(d).length === 0; k++) {
    for (const g of gates.filter(x => x.at <= now())) g.open()
    gates = gates.filter(x => x.at > now())
    await d.clock.advance(1_000)
  }
  expect(noStop(d)).toEqual(['Your BTC short has no stop on Hyperliquid.'])
})

test('closed by its stop while only the positions cannot be read: the empty orders are not taken for a missing stop', DAY, async ($, on) => {
  const d = await desk($, on)
  await d.beats(15)
  expect(d.row('BTC')?.stop.is).toBe('stop')
  Object.assign(d.b, { pos: null, orders: [], fills: null })
  await d.beats(30)
  expect(noStop(d)).toEqual([])
  expect(d.row('BTC')).toMatchObject({ isOld: true, stop: { is: 'unread' } })
  expect(reply(d)).not.toMatch(/no stop/i)
  // Read again and still open: now it is told.
  Object.assign(d.b, { pos: [short()] })
  await d.beats(6)
  expect(noStop(d)).toEqual(['Your BTC short has no stop on Hyperliquid.'])
})

for (const looks of [4, 5, 6])
  test(`a trade whose row could not be read for ${looks} looks, its stop cancelled meanwhile: the old stop does not come back with the row`, DAY, async ($, on) => {
    const d = await desk($, on)
    await d.beats(6)
    expect(d.row('BTC')?.stop.is).toBe('stop')
    Object.assign(d.b, { pos: [{ ...short(), szi: 'n/a' }], orders: [] })
    await d.beats(looks)
    d.b.pos = [short()]
    for (let k = 0; k < 6; k++) {
      await d.beats(1)
      expect(d.row('BTC')?.stop.is).not.toBe('stop')
    }
    expect(d.row('BTC')?.stop.is).toBe('none')
  })

test('told of a missing stop, then closed and opened again bigger within one look, again without a stop: it is told of the new trade too', DAY, async ($, on) => {
  const d = await desk($, on, { orders: [] })
  await d.beats(18)
  expect(noStop(d)).toHaveLength(1)
  const t = d.now()
  d.b.pos = [posRow('BTC', '-0.05', '97600')]
  d.b.fills = [opened, fill({ time: t + 1_000 }), fill({ px: '97600', sz: '0.05', side: 'A', time: t + 2_000, startPosition: '0', dir: 'Open Short', closedPnl: '0', oid: 91, tid: 91 })]
  await d.beats(20)
  expect(noStop(d)).toHaveLength(2)
  // An add is the same trade: once is enough.
  d.b.pos = [posRow('BTC', '-0.07', '97700')]
  d.b.fills = [...d.b.fills, fill({ px: '97950', sz: '0.02', side: 'A', time: d.now() + 1_000, startPosition: '-0.05', dir: 'Open Short', closedPnl: '0', oid: 92, tid: 92 })]
  await d.beats(20)
  expect(noStop(d)).toHaveLength(2)
})

test('a new session on a bad line, the orders come and the positions do not: what was told before is not told again', DAY, async ($, on) => {
  const told = [{ id: toldId({ key: positionKey(WALLET, { coin: 'BTC', side: 'short' }), entry: 97_480 }), dex: '', kinds: ['none'] }]
  const d = await desk($, on, { orders: [], pos: null, store: { noStopTold: told } })
  await d.beats(4)
  d.b.pos = [short()]
  await d.beats(30)
  expect(d.row('BTC')?.stop.is).toBe('none')
  expect(noStop(d)).toEqual([])
})

test('a trade that is gone from the positions, its closing fill not in yet: its stop is not said as one of now', () => {
  const b = freshBook(WALLET)
  const read = (pos: Raw[], orders: Raw[], at: number) => {
    const p = positionsIn(stateOf(pos), '')
    const o = ordersIn(orders, '')
    if (p.is !== 'read' || o.is !== 'read') throw new Error('made up answers that cannot be read')
    withPositions(b, '', p, at)
    withOrders(b, '', o, at)
  }
  read([short()], [itsStop()], NOW)
  expect(stopNow(b, 'BTC').stop).toMatchObject({ is: 'stop', px: 99_000 })
  read([], [], NOW + 30_000)
  expect(stopNow(b, 'BTC')).toMatchObject({ stop: { is: 'unread' }, last: { is: 'stop', px: 99_000 }, kind: null })
})

test('nothing open on crypto and the markets cannot be read any more: not "nothing open"', DAY, async ($, on) => {
  const d = await desk($, on, { pos: [], orders: [], fills: [] })
  await d.beats(6)
  expect(reply(d)).toMatch(/nothing open now/)
  d.b.xyzPos = null
  await d.beats(15)
  expect(reply(d)).not.toMatch(/nothing open now/)
  expect(d.list()?.positions.state).toBe('failed')
  d.b.xyzPos = []
  await d.beats(4)
  expect(reply(d)).toMatch(/nothing open now/)
})

test('a stop set again on the bad line: two reads that found none, one before it and none after, are never told', DAY, async ($, on) => {
  const d = await desk($, on)
  await d.beats(15)
  // Taken away for one look only; then nothing comes for two minutes, and it rests again.
  d.b.orders = []
  await d.beats(3)
  d.b.orders = null
  await d.beats(12)
  d.b.orders = [itsStop()]
  await d.beats(30)
  expect(noStop(d)).toEqual([])
  expect(d.row('BTC')?.stop).toMatchObject({ is: 'stop', px: 99_000 })
})

test('turned from short to long in one order while the fills do not come: the long has its own orders and its missing stop', DAY, async ($, on) => {
  const d = await desk($, on)
  await d.beats(6)
  // The old stop of the short is the long's opening side now, so it is no stop of it.
  Object.assign(d.b, { pos: [posRow('BTC', '0.01', '99000')], orders: [take('BTC', 'A', '105000', 41)], fills: null })
  await d.beats(6)
  const rows = rowsOf(d)
  expect(rows.map(r => [r.side, r.state, r.stop?.is, r.take?.px ?? null])).toEqual([['short', 'checking', 'stop', null], ['long', 'open', 'none', 105_000]])
  expect(reply(d)).toMatch(/BTC long 0\.01 from 99,000\. .*No stop on Hyperliquid\. Take profit 105,000\./)
  // The same in the words the bell and the check ask for.
  const b = freshBook(WALLET)
  const read = (pos: Raw[], orders: Raw[], at: number) => {
    const p = positionsIn(stateOf(pos), '')
    const o = ordersIn(orders, '')
    if (p.is === 'read') withPositions(b, '', p, at)
    if (o.is === 'read') withOrders(b, '', o, at)
  }
  read([short()], [itsStop()], NOW)
  read([posRow('BTC', '0.01', '99000')], [], NOW + S10)
  read([posRow('BTC', '0.01', '99000')], [], NOW + 2 * S10)
  expect(stopNow(b, 'BTC')).toMatchObject({ side: 'long', stop: { is: 'none' } })
})

test('a coin and a market of one name: an order on the coin never stands beside the trade on the market', DAY, async ($, on) => {
  const d = await desk($, on, { pos: [], orders: [take('SPX', 'A', '1.3', 51), limit('SPX', 'B', '1.1', 52)], fills: [], xyzPos: [posRow('xyz:SPX', '1', '6000')], xyzOrders: [stopRow('xyz:SPX', 'A', '5900')] })
  await d.beats(6)
  const rows = rowsOf(d)
  expect(rows.map(r => [r.coin, r.kind, r.take?.px ?? null, r.orders.length])).toEqual([['xyz:SPX', 'trade', null, 1], ['SPX', 'orders', null, 2]])
  expect(reply(d)).not.toMatch(/take profit 1\.3/i)
})

test('the PC slept eight hours and the first read after it fails: the stop of before is not shown as one of now', DAY, async ($, on) => {
  const d = await desk($, on)
  await d.beats(6)
  expect(d.row('BTC')?.stop.is).toBe('stop')
  d.sleep(8 * H)
  Object.assign(d.b, { pos: null, orders: null })
  await d.beats(1)
  expect(d.list()?.positions.state).toBe('failed')
  expect(d.row('BTC')).toMatchObject({ isOld: true, stop: { is: 'unread' } })
  expect(reply(d)).toContain('could not be read just now')
})

test('the PC slept eight hours and the answers take their time: meanwhile the list says how old it is, and blames nobody', DAY, async ($, on) => {
  let open: (() => void)[] = []
  let isSlow = false
  const d = await desk($, on, { delay: () => (isSlow ? new Promise<void>(res => open.push(res)) : undefined) })
  await d.beats(6)
  d.sleep(8 * H)
  isSlow = true
  await d.beats(1)
  expect(d.row('BTC')).toMatchObject({ isOld: true, stop: { is: 'unread' } })
  expect(reply(d)).toContain('read at 12:01 UTC')
  expect(reply(d)).toContain('Its stop could not be read just now; the last one known is 99,000.')
  isSlow = false
  for (const f of open) f()
  open = []
  await d.clock.advance(1_000)
  expect(d.row('BTC')).toMatchObject({ stop: { is: 'stop', px: 99_000 } })
  expect(d.row('BTC')?.isOld).toBeUndefined()
})

test('the only market trade cannot be read at the first look: the list says so at once, not "nothing open"', DAY, async ($, on) => {
  const d = await desk($, on, { pos: [], orders: [], fills: [], xyzPos: [{ ...posRow('xyz:GOLD', '1', '3800'), szi: 'n/a' }] })
  await d.beats(1)
  expect(d.list()?.positions).toMatchObject({ state: 'failed', kind: 'changed' })
  expect(reply(d)).not.toMatch(/nothing open now/)
})

test('a closing fill that stays unreadable: after 21 minutes the trade is said to be closed, without a result; when the fill can be read it has its price', DAY, async ($, on) => {
  const d = await desk($, on)
  await d.beats(6)
  const end = fill({ time: d.now() + 1_000 })
  Object.assign(d.b, { pos: [], orders: [], fills: [opened, { ...end, px: undefined }] })
  await d.beats(60)
  expect(reply(d)).toContain('BTC short was not in the last read. The desk is checking whether it closed.')
  await d.beats(70)
  expect(d.row('BTC')).toMatchObject({ state: 'closed' })
  expect(reply(d)).toContain('BTC short closed. Its result is not read yet.')
  // Its place in the list ends as every closed trade's does.
  await d.beats(60)
  expect(d.list()?.trades).toEqual([])
})

test('closed and opened again, its fills not in yet, then gone: never closed with the price of the trade before', DAY, async ($, on) => {
  const before = [opened, fill({ time: NOW - H, px: '96000', closedPnl: '29.6', oid: 6, tid: 6 })]
  const d = await desk($, on, { orders: [], fills: before })
  await d.beats(6)
  expect(d.row('BTC')?.state).toBe('open')
  d.b.pos = []
  await d.beats(3)
  expect(d.row('BTC')?.state).toBe('checking')
  const at = d.now() - 5_000
  d.b.fills = [...before, fill({ px: '97480', side: 'A', time: NOW + 1, startPosition: '0', dir: 'Open Short', closedPnl: '0', oid: 71, tid: 71 }), fill({ time: at, oid: 72, tid: 72 })]
  await d.beats(3)
  expect(d.row('BTC')).toMatchObject({ state: 'closed', since: NOW + 1, end: { at, px: 99_000 } })
})

test('closed, opened again bigger and closed, all between two looks: the row is of the last trade alone', DAY, async ($, on) => {
  const d = await desk($, on, { orders: [] })
  await d.beats(6)
  const t = d.now()
  d.b.pos = [posRow('BTC', '-0.03', '97000')]
  d.b.fills = null
  await d.beats(1)
  d.b.pos = []
  d.b.fills = [opened, fill({ time: t + 1_000 }), fill({ px: '97000', sz: '0.03', side: 'A', time: t + 2_000, startPosition: '0', dir: 'Open Short', closedPnl: '0', oid: 81, tid: 81 }), fill({ sz: '0.03', px: '96000', time: t + 12_000, startPosition: '-0.03', closedPnl: '30', oid: 82, tid: 82 })]
  await d.beats(3)
  expect(d.row('BTC')).toMatchObject({ state: 'closed', since: t + 2_000, end: { px: 96_000 } })
})

for (const days of [20, 100])
  test(`open for ${days} days, a part closed long ago, its end read before its opening was known: ${days < 90 ? 'the result is of the whole trade' : 'the opening cannot be read, so no result is made up'}`, DAY, async ($, on) => {
    const long = (o: Raw) => fill({ side: 'A', dir: 'Close Long', fee: '1', ...o })
    const old = [
      long({ time: NOW - days * 24 * H, side: 'B', dir: 'Open Long', px: '90000', sz: '0.2', startPosition: '0', closedPnl: '0', oid: 1, tid: 1 }),
      long({ time: NOW - (days / 2) * 24 * H, px: '95000', sz: '0.1', startPosition: '0.2', closedPnl: '500', oid: 2, tid: 2 }),
    ]
    // The fills cannot be read until it has closed.
    const d = await desk($, on, { pos: [posRow('BTC', '0.1', '90000')], orders: [], fills: null })
    await d.beats(6)
    const at = d.now() + 1_000
    Object.assign(d.b, { pos: [], fills: [...old, long({ time: at, px: '89000', sz: '0.1', startPosition: '0.1', closedPnl: '-100', oid: 3, tid: 3 })] })
    await d.beats(6)
    expect(d.row('BTC')).toMatchObject({ state: 'closed', end: { at, px: 89_000, money: days < 90 ? 397 : null } })
    expect(reply(d)).toContain(days < 90 ? '+$397.00 after fees' : 'Its result is not known: the desk does not have all of its fills.')
    expect(reply(d)).not.toContain('101')
  })

test('a stop left behind after its trade closed is called a stop, and one that would open a new trade says which way', DAY, async ($, on) => {
  const d = await desk($, on, { pos: [], orders: [itsStop({ isPositionTpsl: false, sz: '0.02', reduceOnly: true })], fills: [] })
  await d.beats(4)
  expect(reply(d)).toContain('BTC stop order 0.02 at 99,000')
  expect(reply(d)).not.toMatch(/long order/)
  d.b.orders = [itsStop({ isPositionTpsl: false, sz: '0.02', reduceOnly: false })]
  await d.beats(4)
  expect(reply(d)).toContain('BTC long stop order 0.02 at 99,000')
})
