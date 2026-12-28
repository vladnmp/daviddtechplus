// The fills since the last look and the note of what was told (1.5.7, stream R2), by themselves: news are told first,
// the note moves after, and a window that died in between tells them again. Nothing here asks the net.
import { expect, test } from 'claude-code/testing'

import type { EngineInterface } from 'claude-code'

import { addressId, bellFromOf, fillsTold, freshFills, newBook, olderFillsIn } from '../hooks/openreads'
import type { BellFrom, FreshFills } from '../hooks/openreads'
import { deedsOf } from '../hooks/fillnews'
import { rowsIn } from '../hooks/shape'
import { clearTroubles, openTroubles, trouble } from '../hooks/troubles'
import { NOW } from './fixtures'
import { WALLET } from './fixtures-r2'

type Raw = Record<string, unknown>
const MIN = 60_000
const DAY = 86_400_000
const OTHER = `0x${'cd'.repeat(20)}`

/** A store, and Hyperliquid's fills: the oldest 2,000 of the window asked for. */
function pc(note?: BellFrom) {
  const store = new Map<string, unknown>(note ? [['bellFrom', note]] : [])
  const p = { store, fills: [] as Raw[], asked: [] as [number, number][], isRefused: false, isDown: false }
  const $ = {
    clock: { now: async () => NOW, after: () => ({ cancel: () => undefined }) },
    store: {
      get: async (k: string) => {
        if (p.isRefused) throw new Error('the notes refuse')
        return store.get(k)
      },
      set: async (k: string, v: unknown) => {
        if (p.isRefused) throw new Error('the notes refuse')
        store.set(k, v)
      },
    },
    state: { get: async () => ({ value: null, version: 1 }), set: async () => ({ isSet: true, version: 2 }) },
  } as unknown as EngineInterface
  const look = (now: number, wallet = WALLET): Promise<FreshFills> =>
    freshFills($, {
      wallet,
      now,
      read: async (from, to) => {
        p.asked.push([from, to])
        if (p.isDown) throw new Error('Hyperliquid answered 503')
        return p.fills.filter(f => Number(f.time) >= from && Number(f.time) <= to).slice(0, 2_000)
      },
    })
  return { ...p, p, $, look, note: () => store.get('bellFrom') as BellFrom | undefined }
}
let n = 0
const f = (time: number, sz = '1', startPosition = '0', oid = ++n): Raw => ({ coin: 'BTC', px: '100', sz, side: 'B', time, startPosition, dir: 'Open Long', closedPnl: '0', fee: '0', oid, tid: ++n, crossed: false })
const times = (got: FreshFills) => got.news.map(x => x.time)

test('the first look ever tells nothing old and sets the note; the next one gives what came since, until it was told', async () => {
  newBook(WALLET)
  const d = pc()
  d.p.fills.push(f(NOW - DAY), f(NOW - MIN))
  const first = await d.look(NOW)
  expect([times(first), rowsIn(first.answer)?.length]).toEqual([[], 2])
  await fillsTold(d.$, first)
  expect(d.note()).toMatchObject({ of: addressId(WALLET), t: NOW - MIN, at: NOW })
  // Nothing of the address itself is kept.
  expect(JSON.stringify(d.note())).not.toContain(WALLET.slice(2, 10))
  d.p.fills.push(f(NOW + 5_000))
  expect(times(await d.look(NOW + 10_000))).toEqual([NOW + 5_000])
  // Not told yet (the look ended early): it comes again.
  const again = await d.look(NOW + 20_000)
  expect(times(again)).toEqual([NOW + 5_000])
  await fillsTold(d.$, again)
  expect(times(await d.look(NOW + 30_000))).toEqual([])
})

test('no fills ever: the note stands at the start of the window, so the first trade is told whatever this PC\'s clock says', async () => {
  newBook(WALLET)
  const d = pc()
  await fillsTold(d.$, await d.look(NOW))
  expect(d.note()?.t).toBe(NOW - 7 * DAY)
  // This PC's clock is three hours fast, then the fill comes with Hyperliquid's own time.
  d.p.fills.push(f(NOW - 3 * 60 * MIN))
  expect(times(await d.look(NOW + 10_000))).toEqual([NOW - 3 * 60 * MIN])
})

test('an order that fills in three parts over two sessions is one order, whole so far, in the second one too', async () => {
  newBook(WALLET)
  const d = pc()
  await fillsTold(d.$, await d.look(NOW))
  d.p.fills.push(f(NOW + 1_000, '1', '0', 77))
  const one = await d.look(NOW + 10_000)
  await fillsTold(d.$, one)
  d.p.fills.push(f(NOW + 11_000, '2', '1', 77))
  // The window closed; a new one opens an hour later, a third part filled meanwhile.
  newBook(null)
  newBook(WALLET)
  d.p.fills.push(f(NOW + 40 * MIN, '4', '3', 77))
  const got = await d.look(NOW + 60 * MIN)
  expect(times(got)).toEqual([NOW + 11_000, NOW + 40 * MIN])
  expect(deedsOf(rowsIn(got.answer) ?? [], WALLET)).toMatchObject([{ oid: 77, size: 7, before: 0, isWhole: true, firstAt: NOW + 1_000 }])
})

test('two parts at one very moment: the second is told though the note stands there; a second window that was further is not moved back', async () => {
  newBook(WALLET)
  const d = pc()
  d.p.fills.push(f(NOW))
  await fillsTold(d.$, await d.look(NOW + 1_000))
  d.p.fills.push(f(NOW))
  expect((await d.look(NOW + 11_000)).news).toHaveLength(1)
  d.store.set('bellFrom', { ...d.note(), t: NOW + 5 * MIN, ids: ['x'] })
  const got = await d.look(NOW + 21_000)
  expect(got.news).toEqual([])
  await fillsTold(d.$, got)
  expect(d.note()?.t).toBe(NOW + 5 * MIN)
})

test('another address has its own note: its old trades are never told, and the first one\'s note is not taken for it', async () => {
  newBook(WALLET)
  const d = pc()
  d.p.fills.push(f(NOW - MIN))
  await fillsTold(d.$, await d.look(NOW))
  newBook(OTHER)
  d.p.fills.push(f(NOW + MIN))
  const got = await d.look(NOW + 2 * MIN, OTHER)
  expect([got.of, got.news]).toEqual([addressId(OTHER), []])
  await fillsTold(d.$, got)
  expect(bellFromOf(d.note(), addressId(WALLET))).toBeNull()
  expect(bellFromOf(d.note(), addressId(OTHER))?.t).toBe(NOW + MIN)
  // Asked about an address that is not the book's: read, but not kept as its own.
  await d.look(NOW + 3 * MIN, WALLET)
  expect(olderFillsIn(WALLET, [], NOW - 9 * DAY)).toEqual([])
})

test('a very busy address: a full answer holds the oldest 2,000 only; its older trades are never told, the next new one is', async () => {
  newBook(WALLET)
  const d = pc()
  for (let k = 0; k < 2_300; k++) d.p.fills.push(f(NOW - 2 * DAY + k * MIN))
  const got = await d.look(NOW)
  expect(got.isCut).toBe(true)
  expect(rowsIn(got.answer)).toHaveLength(2_000)
  await fillsTold(d.$, got)
  d.p.fills.push(f(NOW + 5_000))
  expect(times(await d.look(NOW + 10_000))).toEqual([NOW + 5_000])
  // Later looks ask from what was read on, not for the week again.
  expect(d.asked.at(-1)?.[0]).toBeGreaterThan(NOW - DAY)
})

test('a read that failed gives no news and moves nothing; notes that refuse: told once by this window, and not the whole week again', async () => {
  newBook(WALLET)
  const d = pc()
  d.p.fills.push(f(NOW - MIN))
  await fillsTold(d.$, await d.look(NOW))
  const was = d.note()
  d.p.isDown = true
  const bad = await d.look(NOW + 10_000)
  expect(bad).toMatchObject({ at: 0, news: [], answer: { is: 'unreadable', kind: 'down' } })
  await fillsTold(d.$, bad)
  expect(d.note()).toEqual(was)
  d.p.isDown = false
  d.p.isRefused = true
  d.p.fills.push(f(NOW + 15_000))
  const got = await d.look(NOW + 20_000)
  expect(times(got)).toEqual([NOW + 15_000])
  await fillsTold(d.$, got)
  expect(times(await d.look(NOW + 30_000))).toEqual([])
})

test('a fill whose row cannot be read is not passed over in silence: the others are told, and the desk\'s troubles name the fills', async () => {
  clearTroubles()
  newBook(WALLET)
  const d = pc()
  await fillsTold(d.$, await d.look(NOW))
  expect(openTroubles().filter(t => t.source === 'hyperliquid.fills')).toEqual([])
  d.p.fills.push({ ...f(NOW + 1_000), px: 'n/a' }, f(NOW + 2_000))
  const got = await d.look(NOW + 10_000)
  expect(times(got)).toEqual([NOW + 2_000])
  expect(openTroubles().filter(t => t.source === 'hyperliquid.fills')).toMatchObject([{ kind: 'changed' }])
})

test('off, another address, or nobody who wants the reads: the open troubles of the trades go with the book, and a late answer opens none', async () => {
  clearTroubles()
  newBook(WALLET)
  const d = pc()
  const off = async () => {
    await trouble(d.$, { source: 'hyperliquid.positions', kind: 'down', at: NOW })
    await trouble(d.$, { source: 'hyperliquid.orders', kind: 'changed', coin: 'BTC', at: NOW })
    await trouble(d.$, { source: 'hyperliquid.candles', kind: 'busy', at: NOW })
    d.p.isDown = true
    await d.look(NOW)
  }
  await off()
  expect(openTroubles().map(t => t.key).sort()).toEqual(['hyperliquid.candles', 'hyperliquid.fills', 'hyperliquid.orders:BTC', 'hyperliquid.positions'])
  for (const of of [null, WALLET, OTHER]) {
    newBook(of)
    // The chart's own trouble is not the trades': it stays.
    expect(openTroubles().map(t => t.key)).toEqual(['hyperliquid.candles'])
    if (of !== WALLET) {
      // The fills of the last address, still on their way when it went, and not read.
      await d.look(NOW + 1_000)
      expect(openTroubles().map(t => t.key)).toEqual(['hyperliquid.candles'])
    }
    await off()
  }
  // And its good answer says nothing of the fills of the address kept now.
  newBook(OTHER)
  await d.look(NOW + 2_000, OTHER)
  d.p.isDown = false
  await d.look(NOW + 3_000)
  expect(openTroubles().map(t => t.key).sort()).toEqual(['hyperliquid.candles', 'hyperliquid.fills'])
  clearTroubles()
})
