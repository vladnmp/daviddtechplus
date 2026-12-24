// What the bell keeps and says of the member's trades when the desk's own reads feed it (1.5.7, streams R2 and B): each
// thing once, whole, with its own time, whatever windows, addresses and nights lie between.
import { expect, test } from 'claude-code/testing'

import { bellNote } from '../hooks/bellstore'
import { addressId } from '../hooks/openreads'
import type { BellRow } from '../types'
import { typed } from './fixtures'
import { H, LONG, desk, fill, itsStop, opened, short } from './fixtures-account'
import type { Raw } from './fixtures-account'
import { WALLET, posRow, stopRow } from './fixtures-r2'

const DAY = { ...LONG, timeoutMs: 300_000, options: { forecast: 'off' } }
type Desk = Awaited<ReturnType<typeof desk>>
/** The bell's rows of these kinds by name, oldest first. */
const rows = (d: Desk, ...kinds: string[]) =>
  [...d.store.entries()]
    .filter(([k]) => k.startsWith('bell:'))
    .map(([name, row]) => ({ name, ...(row as BellRow) }))
    .filter(r => kinds.length === 0 || kinds.includes(r.kind))
    .sort((x, y) => x.at - y.at)
const eth = (time: number, sz: string, startPosition: string, more: Raw = {}) => fill({ coin: 'ETH', px: '3000', sz, side: 'B', time, startPosition, dir: 'Open Long', closedPnl: '0', oid: 21, crossed: false, ...more })
const limit = { ...stopRow('ETH', 'B', '3000', false), isTrigger: false, triggerPx: '0.0', orderType: 'Limit', reduceOnly: false, sz: '1', origSz: '1', oid: 21 }
const closing = (time: number, more: Raw = {}) => fill({ time, ...more })

// Until stream B's bellNote is in, it keeps nothing ('unsaved'): there is no bell to ask. It is known by takeNews, the
// function it calls: with that renamed, change it here too.
if (/takeNews/.test(String(bellNote))) {
  test('a day: the order that fills in three parts is one row that grows, the part taken off one, the close one, each at its fill\'s time', DAY, async ($, on) => {
    const d = await desk($, on, { pos: [], orders: [limit], fills: [] })
    await d.beats(6)
    const t0 = d.now() + 5_000
    for (const [k, sz] of ['0.2', '0.3', '0.5'].entries()) {
      d.b.pos = [posRow('ETH', ['0.2', '0.5', '1'][k] as string, '3000')]
      d.b.orders = k < 2 ? [{ ...limit, sz: ['0.8', '0.5'][k] }] : [{ ...stopRow('ETH', 'A', '2900'), oid: 22 }]
      d.b.fills = [...(d.b.fills ?? []), eth(t0 + k * 20_000, sz, ['0', '0.2', '0.5'][k] as string, { tid: 40 + k })]
      await d.beats(2)
    }
    await d.beats(6)
    expect(rows(d)).toMatchObject([{ kind: 'filled', coin: 'ETH', at: t0, words: ['your long order filled', '1 at 3,000.00', 'set with it: stop 2,900.00'] }])
    const t1 = d.now() + 2_000
    d.b.pos = [posRow('ETH', '0.5', '3000')]
    d.b.fills = [...(d.b.fills ?? []), eth(t1, '0.5', '1', { side: 'A', px: '3100', closedPnl: '50', oid: 24, tid: 50, crossed: true })]
    await d.beats(6)
    const t2 = d.now() + 2_000
    d.b.pos = []
    d.b.orders = []
    await d.beats(1)
    // Gone from the positions alone is no news.
    expect(rows(d, 'closed')).toEqual([])
    d.b.fills = [...(d.b.fills ?? []), eth(t2, '0.5', '0.5', { side: 'A', px: '2900', closedPnl: '-50', oid: 22, tid: 60, crossed: true })]
    await d.beats(6)
    expect(rows(d).map(r => [r.kind, r.at])).toEqual([['filled', t0], ['part', t1], ['closed', t2]])
    expect(rows(d, 'closed')[0]?.words[0]).toBe('your long closed at the stop')
    // The order that filled further was said once, when it began.
    expect(d.s.toasts.filter(t => /^Your ETH long order filled/.test(t))).toHaveLength(1)
    expect(d.s.toasts.filter(t => /^Your ETH long closed/.test(t))).toHaveLength(1)
  })

  test('a night with the lid closed: three trades closed meanwhile make one pop-up and three rows, each with its own time', DAY, async ($, on) => {
    const d = await desk($, on)
    await d.beats(6)
    d.sleep(9 * H)
    const woke = d.now()
    const at = (k: number) => woke - k * H
    d.b.pos = []
    d.b.orders = []
    d.b.fills = [opened, eth(at(7), '1', '0'), closing(at(6)), eth(at(5), '1', '1', { side: 'A', px: '3100', closedPnl: '100', oid: 25, tid: 71 }), eth(at(4), '1', '0', { oid: 26, tid: 72 }), eth(at(3), '1', '1', { side: 'A', px: '2990', closedPnl: '-10', oid: 27, tid: 73 })]
    await d.beats(12)
    expect(rows(d, 'closed').map(r => r.at)).toEqual([at(6), at(5), at(3)])
    expect(d.s.toasts.filter(t => /closed/.test(t))).toHaveLength(1)
  })

  test('two windows: what the other one kept and noted is not told again; what it noted but did not reach is', DAY, async ($, on) => {
    const d = await desk($, on)
    await d.beats(6)
    const t = d.now() + 2_000
    // The other window saw the close first: its row is on the bell and its note has moved.
    d.store.set(`bell:closed:BTC:8:${t}`, { v: 1, kind: 'closed', at: t, by: 'other', dot: true, isMine: true, coin: 'BTC', words: ['your short closed at the stop', '−$30.60', '0.02 at 99,000'] })
    d.store.set('bellFrom', { ...(d.store.get('bellFrom') as Raw), t, ids: [`BTC:8:${t}`] })
    Object.assign(d.b, { pos: [], orders: [], fills: [opened, closing(t)] })
    await d.beats(6)
    expect(rows(d)).toHaveLength(1)
    expect(d.s.toasts).toEqual([])
    // Then a trade of its own time: told here.
    const t2 = d.now() + 2_000
    d.b.pos = [posRow('ETH', '1', '3000')]
    d.b.orders = [{ ...stopRow('ETH', 'A', '2900'), oid: 31 }]
    d.b.fills = [...(d.b.fills ?? []), eth(t2, '1', '0', { crossed: true, oid: 30 })]
    await d.beats(6)
    expect(rows(d, 'opened')).toMatchObject([{ at: t2, coin: 'ETH' }])
  })

  test('the note moves only after the news is kept: a look cut off in between tells it again, and the row is there once', DAY, async ($, on) => {
    const d = await desk($, on)
    await d.beats(6)
    const was = d.store.get('bellFrom')
    const from = d.writes.length
    const t = d.now() + 2_000
    Object.assign(d.b, { pos: [], orders: [], fills: [opened, closing(t)] })
    await d.beats(3)
    const order = d.writes.slice(from)
    expect(order.indexOf('bellFrom')).toBeGreaterThan(order.indexOf(`bell:closed:BTC:8:${t}`))
    expect(d.store.get('bellFrom')).toMatchObject({ of: addressId(WALLET), t })
    // As if the window had died right before the note was written.
    d.store.set('bellFrom', was)
    await d.beats(6)
    expect(rows(d, 'closed')).toHaveLength(1)
    expect(d.s.toasts.filter(x => /closed/.test(x))).toHaveLength(1)
  })

  test('another address: its past is not told, and nothing of the first one comes after the change', DAY, async ($, on) => {
    const d = await desk($, on)
    await d.beats(6)
    const other = `0x${'cd'.repeat(20)}`
    Object.assign(d.b, { pos: [], orders: [], fills: [eth(d.now() - 2 * H, '1', '0', { oid: 40 }), eth(d.now() - H, '1', '1', { side: 'A', px: '3100', closedPnl: '100', oid: 41, tid: 81 })] })
    await $.command.run(typed('lab-trades', other))
    await d.beats(12)
    expect(rows(d)).toEqual([])
    expect(d.store.get('bellFrom')).toMatchObject({ of: addressId(other) })
    const t = d.now() + 2_000
    d.b.fills = [...(d.b.fills ?? []), eth(t, '1', '0', { oid: 42, tid: 82, crossed: true })]
    d.b.pos = [posRow('ETH', '1', '3000')]
    await d.beats(8)
    expect(rows(d, 'opened')).toMatchObject([{ at: t }])
  })

  test('its fills cannot be read for ten minutes: nothing is told as closed, and the news comes whole when they can', DAY, async ($, on) => {
    const d = await desk($, on)
    await d.beats(6)
    const t = d.now() + 2_000
    Object.assign(d.b, { pos: [], orders: [], fills: null })
    await d.beats(60)
    expect(rows(d)).toEqual([])
    expect(d.row('BTC')?.state).toBe('checking')
    d.b.fills = [opened, closing(t)]
    await d.beats(6)
    expect(rows(d)).toMatchObject([{ kind: 'closed', at: t }])
    expect(d.row('BTC')).toMatchObject({ state: 'closed', end: { cause: 'stop' } })
  })

  test('a no-stop row is kept once with the notice\'s own number, the notice on or off; close to liquidation is one row that holds', DAY, async ($, on) => {
    const d = await desk($, on, { orders: [], store: { stopNotice: false }, pos: [{ ...short(), liquidationPx: '99000', positionValue: '1976' }] })
    await d.beats(60)
    expect(d.s.toasts.filter(x => /no stop/.test(x))).toEqual([])
    expect(rows(d, 'nostop')).toHaveLength(1)
    expect(rows(d, 'nearliq')).toHaveLength(1)
    expect(d.s.toasts.filter(x => /close to liquidation/.test(x))).toHaveLength(1)
    d.b.orders = [itsStop()]
    await d.beats(6)
    expect(rows(d, 'nostop')).toHaveLength(1)
  })

  for (const [what, answer, cause] of [
    ['says it was a stop', () => ({ status: 'order', order: { order: { orderType: 'Stop Market', tif: null }, status: 'filled' } }), 'your short closed at the stop'],
    ['cannot be read', () => ({ status: 'odd' }), 'your short closed'],
  ] as const)
    test(`a stop nobody saw resting closes the trade and its order's own answer ${what}: told once, at that look`, DAY, async ($, on) => {
      const d = await desk($, on, { status: answer })
      await d.beats(6)
      const t = d.now() + 2_000
      // Order 77 was set and filled between two reads.
      Object.assign(d.b, { pos: [], orders: [], fills: [opened, closing(t, { oid: 77, tid: 77 })] })
      await d.beats(4)
      expect(rows(d)).toMatchObject([{ kind: 'closed', at: t }])
      expect(rows(d)[0]?.words[0]).toBe(cause)
      const asks = d.asked.filter(a => a.type === 'orderStatus').length
      expect(asks).toBeGreaterThan(0)
      await d.beats(30)
      expect(rows(d)).toHaveLength(1)
      expect(d.s.toasts.filter(x => /closed/.test(x))).toHaveLength(1)
      expect(d.asked.filter(a => a.type === 'orderStatus')).toHaveLength(asks)
    })

  test('switched off (/lab bell trades off), the trades leave no row; the pane\'s list goes on', DAY, async ($, on) => {
    const d = await desk($, on, { store: { bellOff: ['trades'] } })
    await $.command.run(typed('lab-chart', 'ETH 1h'))
    await d.beats(6)
    Object.assign(d.b, { pos: [], orders: [], fills: [opened, closing(d.now() + 2_000)] })
    await d.beats(8)
    expect(d.row('BTC')).toMatchObject({ state: 'closed' })
    expect(rows(d)).toEqual([])
  })
} else {
  // When this one runs, the tests above do not: once the bell is in, it must be gone from the list of tests that ran.
  test('NO BELL IN THIS BUILD: the note still moves after each look, so nothing old is told when it comes', DAY, async ($, on) => {
    const d = await desk($, on)
    await d.beats(6)
    const t = d.now() + 2_000
    Object.assign(d.b, { pos: [], orders: [], fills: [opened, closing(t)] })
    await d.beats(6)
    expect(d.store.get('bellFrom')).toMatchObject({ of: addressId(WALLET), t })
  })
}
