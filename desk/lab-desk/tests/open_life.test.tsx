// The open trades over a member's day (1.5.7, stream R2), not one call at a time: orders that fill in parts, stops that
// move, a coin that cannot be read, an address changed, a second window, a PC that slept. What the list and the notice
// say; what the bell says of the same days is tests/open_bell.test.tsx.
import { expect, test } from 'claude-code/testing'

import { listRows } from '../hooks/openrows'
import { openReply } from '../hooks/openwords'
import { positionKey } from '../hooks/position'
import { toldId } from '../hooks/stopnotice'
import { typed } from './fixtures'
import { H, LONG, desk, fill, itsStop, opened, short } from './fixtures-account'
import type { Raw } from './fixtures-account'
import { WALLET, posRow, stopRow } from './fixtures-r2'

const DAY = { ...LONG, timeoutMs: 300_000, options: { forecast: 'off' } }
const noStop = (toasts: string[]) => toasts.filter(t => /no stop on Hyperliquid/.test(t))
/** A fill of the ETH long of this day. */
const eth = (time: number, sz: string, startPosition: string, more: Raw = {}) => fill({ coin: 'ETH', px: '3000', sz, side: 'B', time, startPosition, dir: 'Open Long', closedPnl: '0', oid: 21, crossed: false, ...more })
const limit = { ...stopRow('ETH', 'B', '3000', false), isTrigger: false, triggerPx: '0.0', orderType: 'Limit', reduceOnly: false, sz: '1', origSz: '1', oid: 21 }

test('a day: an order fills in three parts, its stop comes late and moves, a part is taken off, the stop closes it', DAY, async ($, on) => {
  const d = await desk($, on, { pos: [], orders: [limit], fills: [] })
  await d.beats(6)
  expect(d.list()).toMatchObject({ positions: { state: 'ok' }, trades: [] })
  // Three parts, 20 seconds apart: one trade that grows, and it keeps the time of its first fill.
  const t0 = d.now() + 5_000
  for (const [k, sz] of ['0.2', '0.3', '0.5'].entries()) {
    const was = ['0', '0.2', '0.5'][k] as string
    d.b.pos = [posRow('ETH', ['0.2', '0.5', '1'][k] as string, '3000')]
    d.b.orders = k < 2 ? [{ ...limit, sz: ['0.8', '0.5'][k] }] : []
    d.b.fills = [...(d.b.fills ?? []), eth(t0 + k * 20_000, sz, was, { tid: 40 + k })]
    await d.beats(2)
    expect(d.row('ETH')).toMatchObject({ side: 'long', size: [0.2, 0.5, 1][k], state: 'open' })
  }
  await d.beats(1)
  expect(d.row('ETH')?.since).toBe(t0)
  expect(d.row('ETH')?.stop.is).toBe('none')
  // Two minutes without a stop, no more: a member who sets one at once is not told off.
  d.b.orders = [{ ...stopRow('ETH', 'A', '2900'), oid: 22 }]
  await d.beats(30)
  expect(d.row('ETH')?.stop).toMatchObject({ is: 'stop', px: 2_900 })
  // The stop moves up.
  d.b.orders = [{ ...stopRow('ETH', 'A', '2950'), oid: 23 }]
  await d.beats(4)
  expect(d.row('ETH')?.stop).toMatchObject({ is: 'stop', px: 2_950 })
  // Half is taken off by hand; the stop stays for what is left.
  d.b.pos = [posRow('ETH', '0.5', '3000')]
  d.b.fills = [...(d.b.fills ?? []), eth(d.now() + 2_000, '0.5', '1', { side: 'A', px: '3100', closedPnl: '50', oid: 24, tid: 50, crossed: true })]
  await d.beats(4)
  expect(d.row('ETH')).toMatchObject({ size: 0.5, state: 'open', since: t0, stop: { is: 'stop', px: 2_950 } })
  // The stop is taken away and never put back: said once, and only after two reads.
  const before = noStop(d.s.toasts).length
  d.b.orders = []
  await d.beats(40)
  expect(noStop(d.s.toasts).slice(before)).toEqual(['Your ETH long has no stop on Hyperliquid.'])
  // It closes at 2,950 by a stop set in between: gone first, closed only with its fill.
  d.b.pos = []
  await d.beats(1)
  expect(d.row('ETH')).toMatchObject({ state: 'checking', size: 0.5 })
  d.b.fills = [...(d.b.fills ?? []), eth(d.now() + 2_000, '0.5', '0.5', { side: 'A', px: '2950', closedPnl: '-25', oid: 23, tid: 60, crossed: true })]
  await d.beats(2)
  expect(d.row('ETH')).toMatchObject({ state: 'closed', since: t0, end: { px: 2_950, cause: 'stop' } })
  // Its parts together: +50 and −25, less five fees of 0.1.
  expect(d.row('ETH')?.end?.money?.toFixed(6)).toBe('24.500000')
  await d.beats(62)
  expect(d.list()?.trades).toEqual([])
})

test('one coin cannot be read for ten minutes: it says so from the first look on, the others go on, nothing is told as if it were known', DAY, async ($, on) => {
  const d = await desk($, on, { pos: [short(), posRow('ETH', '1', '3000')], orders: [itsStop()] })
  await d.beats(20)
  expect(noStop(d.s.toasts)).toEqual(['Your ETH long has no stop on Hyperliquid.'])
  d.b.pos = [{ ...short(), szi: 'n/a' }, posRow('ETH', '1', '3000')]
  d.b.orders = [itsStop({ orderType: undefined }), { ...stopRow('ETH', 'A', '2900'), oid: 31 }]
  await d.beats(4)
  for (let k = 0; k < 14; k++) {
    await d.beats(4)
    expect(d.row('BTC')).toMatchObject({ isOld: true, size: 0.02, state: 'open', stop: { is: 'unread' } })
    expect(d.row('ETH')).toMatchObject({ stop: { is: 'stop', px: 2_900 } })
  }
  expect(d.list()?.positions).toMatchObject({ state: 'failed', kind: 'changed' })
  expect(noStop(d.s.toasts)).toHaveLength(1)
  // Whole again, its stop gone meanwhile: two reads, then two minutes, then it is said.
  d.b.pos = [short(), posRow('ETH', '1', '3000')]
  d.b.orders = [{ ...stopRow('ETH', 'A', '2900'), oid: 31 }]
  await d.beats(1)
  expect(noStop(d.s.toasts)).toHaveLength(1)
  await d.beats(24)
  expect(noStop(d.s.toasts)).toEqual(['Your ETH long has no stop on Hyperliquid.', 'Your BTC short has no stop on Hyperliquid.'])
  expect(d.list()?.positions.state).toBe('ok')
})

test('another address: the old one\'s trades go from the list at once, nothing of the new one\'s past is told', DAY, async ($, on) => {
  const other = `0x${'cd'.repeat(20)}`
  const d = await desk($, on)
  await d.beats(6)
  expect(d.row('BTC')).not.toBeNull()
  const from = d.asked.length
  const since = d.now() - H
  Object.assign(d.b, { pos: [posRow('ETH', '1', '3000')], orders: [{ ...stopRow('ETH', 'A', '2900'), oid: 31 }], fills: [eth(since, '1', '0')] })
  await $.command.run(typed('lab-trades', other))
  await d.beats(1)
  expect(d.list()).toMatchObject({ of: '0xcdcd…cdcd', trades: [{ coin: 'ETH' }] })
  await d.beats(12)
  expect(d.row('BTC')).toBeNull()
  expect(d.row('ETH')).toMatchObject({ since, stop: { is: 'stop' } })
  expect(d.asked.slice(from).filter(a => a.body.includes(WALLET))).toEqual([])
  // Taken away in another window: this one follows within a look and forgets the list.
  d.store.delete('tvWallet')
  await d.beats(2)
  expect(d.list()?.trades ?? []).toEqual([])
  const gone = d.asked.length
  await d.beats(12)
  expect(d.asked.slice(gone).filter(a => a.body.includes(other))).toEqual([])
})

test('two windows: what the other one said first is not said here, and its word on this trade stays in the notes', DAY, async ($, on) => {
  const d = await desk($, on, { orders: [] })
  await d.beats(6)
  expect(d.row('BTC')?.stop.is).toBe('none')
  expect(noStop(d.s.toasts)).toEqual([])
  // The other window opened a little earlier, so its two minutes are over first.
  const other = { id: toldId({ key: positionKey(WALLET, { coin: 'BTC', side: 'short' }), entry: 97_480 }), dex: '', kinds: ['none'], row: 'nostop:abc' }
  d.store.set('noStopTold', [other])
  await d.beats(60)
  expect(noStop(d.s.toasts)).toEqual([])
  expect(d.store.get('noStopTold')).toEqual([other])
  // Its trade closed: the note goes with it, in whichever window sees it.
  Object.assign(d.b, { pos: [], fills: [opened, fill({ time: d.now() + 1_000 })] })
  await d.beats(20)
  expect(d.row('BTC')?.state).toBe('closed')
  expect(d.store.get('noStopTold')).toEqual([])
})

test('a new session whose first reads of the trade cannot be read: it was told of before, so it is not told again', DAY, async ($, on) => {
  const told = [{ id: toldId({ key: positionKey(WALLET, { coin: 'BTC', side: 'short' }), entry: 97_480 }), dex: '', kinds: ['none'] }]
  const d = await desk($, on, { orders: [], pos: [{ ...short(), szi: 'n/a' }, posRow('ETH', '1', '3000')], store: { noStopTold: told } })
  await d.beats(12)
  d.b.pos = [short(), posRow('ETH', '1', '3000')]
  await d.beats(40)
  expect(noStop(d.s.toasts)).toEqual(['Your ETH long has no stop on Hyperliquid.'])
})

test('the PC slept eight hours: what was read before is not taken as a second read, and a trade closed meanwhile is told by its fill', DAY, async ($, on) => {
  const d = await desk($, on, { pos: [short(), posRow('ETH', '1', '3000')], orders: [itsStop()] })
  // One read finds ETH bare; then the lid is closed.
  await d.beats(1)
  expect(d.row('ETH')?.stop.is).toBe('new')
  d.sleep(8 * H)
  d.b.pos = [posRow('ETH', '1', '3000')]
  d.b.orders = []
  d.b.fills = [opened, fill({ time: d.now() - 5 * H })]
  await d.beats(1)
  // Eight hours are no two minutes of watching: read once more before anything is said.
  expect(noStop(d.s.toasts)).toEqual([])
  expect(d.row('ETH')?.stop.is).toBe('new')
  await d.beats(2)
  expect(d.row('BTC')).toMatchObject({ state: 'closed', end: { px: 99_000, cause: 'stop' } })
  expect(d.list()).toMatchObject({ positions: { state: 'ok' }, orders: { state: 'ok' } })
  await d.beats(20)
  expect(noStop(d.s.toasts)).toEqual(['Your ETH long has no stop on Hyperliquid.'])
})

test('practice for an hour: nothing is asked, said or shown; back live the reads start anew', DAY, async ($, on) => {
  const d = await desk($, on, { orders: [] })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await d.beats(4)
  const said = noStop(d.s.toasts).length
  await $.command.run(typed('lab-chart', 'practice 50'))
  await d.beats(60)
  expect(noStop(d.s.toasts)).toHaveLength(said)
  d.b.orders = [itsStop()]
  await $.command.run(typed('lab-chart', 'practice off'))
  await d.beats(4)
  expect(d.row('BTC')).toMatchObject({ state: 'open', stop: { is: 'stop', px: 99_000 } })
  await d.beats(20)
  expect(noStop(d.s.toasts)).toHaveLength(said)
})

test('the reply "what do I have open" from the same reads: never "closed" without its fill, never "no stop" while the orders are down', DAY, async ($, on) => {
  const d = await desk($, on, { pos: [short(), posRow('ETH', '1', '3000')], orders: [itsStop()] })
  const reply = () => openReply({ list: d.list(), rows: listRows(d.list(), null, { ETH: 3_050 }), now: d.now() })
  await d.beats(1)
  expect(reply()).toContain('ETH long 1 from 3,000.00: +$50.00 (+1.7%). Its stop is still being read')
  await d.beats(3)
  expect(reply()).toContain('No stop on Hyperliquid.')
  d.b.pos = [posRow('ETH', '1', '3000')]
  await d.beats(1)
  expect(reply()).toContain('BTC short was not in the last read. The desk is checking whether it closed.')
  d.b.fills = [opened, fill({ time: d.now() + 1_000 })]
  await d.beats(3)
  expect(reply()).toContain('BTC short closed 12:00 UTC at the stop, 99,000. −$30.60 after fees')
  d.b.orders = null
  await d.beats(9)
  expect(reply()).toMatch(/Its orders could not be read just now/)
  expect(reply()).not.toMatch(/no stop/i)
})

test('no stop, and the chart of that coin open: one notice in six minutes, and chart_read says it once', DAY, async ($, on) => {
  const d = await desk($, on, { orders: [] })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await d.beats(36)
  expect(noStop(d.s.toasts)).toEqual(['Your BTC short has no stop on Hyperliquid.'])
  const said = (await d.readTool()).split('\n').filter(l => /no (resting )?stop/i.test(l) && !l.startsWith('New in '))
  expect(said).toHaveLength(1)
  expect(said[0]).toMatch(/^Your BTC short: .* No resting stop on it\./)
})
