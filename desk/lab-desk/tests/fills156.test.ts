// Fills 1:1 (1.5.6, L1, the pure part): the fill's own ids are kept when Hyperliquid sends them, the read can ask for
// one row per fill, and repeats are told apart by the trade id (two fills with the same price, size and time are two
// fills). On real rows from a public vault, the 1:1 read and the aggregated read give the same round trips to the cent.

import { expect, test } from 'claude-code/testing'

import type { Fill } from '../hooks/fills'
import { fillsRequest, keepFills, parseFills, roundTrips } from '../hooks/fills'
import { VAULT_FILLS_1TO1, VAULT_FILLS_AGG } from './fixtures-rec/vault_p'

const T0 = Date.UTC(2026, 11, 21, 14, 0, 0)
/** One fill in Hyperliquid's documented userFillsByTime shape, numbers as strings. */
const row = (more: Record<string, unknown> = {}) => ({ coin: 'BTC', px: '47120.0', sz: '0.1', side: 'B', time: T0, startPosition: '0.0', dir: 'Open Long', closedPnl: '0.0', hash: '0xe782a3f1b9c2d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d', oid: 90_001, crossed: true, fee: '1.2', tid: 118_906_512_037_719, feeToken: 'USDC', ...more })
const one = (more: Record<string, unknown> = {}) => parseFills([row(more)])[0] as Fill

test('L1-3: a fill keeps its order id, trade id, hash, builder fee, crossed and fee token when sent; a missing builder fee stays missing', () => {
  expect(one({ builderFee: '0.01' })).toEqual({ coin: 'BTC', px: 47120, sz: 0.1, side: 'B', time: T0, start: 0, dir: 'Open Long', closedPnl: 0, fee: 1.2, oid: 90_001, tid: 118_906_512_037_719, hash: '0xe782a3f1b9c2d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d', builderFee: 0.01, crossed: true, feeToken: 'USDC' })
  const plain = one()
  expect(plain.builderFee).toBeUndefined()
  expect('builderFee' in plain).toBe(false)
  expect(plain.crossed).toBe(true)
  expect(one({ crossed: false }).crossed).toBe(false)
  // A row with none of them (the fakes of 1.5.5 and older) reads as before, with no new keys at all.
  const bare = parseFills([{ coin: 'BTC', px: '100', sz: '1', side: 'A', time: T0, startPosition: '1', dir: 'Close Long', closedPnl: '2', fee: '0.1' }])[0] as Fill
  expect(bare).toEqual({ coin: 'BTC', px: 100, sz: 1, side: 'A', time: T0, start: 1, dir: 'Close Long', closedPnl: 2, fee: 0.1 })
  // Ids that are not whole numbers held exactly, and empty strings, are left out rather than guessed.
  const odd = one({ oid: 'x', tid: 2 ** 60, hash: '', feeToken: '', crossed: 'true', builderFee: null })
  for (const k of ['oid', 'tid', 'hash', 'feeToken', 'crossed', 'builderFee']) expect(k in odd).toBe(false)
  expect(one({ oid: '90002', tid: '17' })).toMatchObject({ oid: 90_002, tid: 17 })
})

test('L1-3 on real rows: every recorded fill parses with its ids; none carries a builder fee; every trade id is new in a 1:1 read', () => {
  const fills = parseFills(VAULT_FILLS_1TO1)
  expect(fills).toHaveLength(VAULT_FILLS_1TO1.length)
  expect(fills.every(f => Number.isSafeInteger(f.tid) && Number.isSafeInteger(f.oid) && typeof f.hash === 'string' && typeof f.crossed === 'boolean' && f.feeToken === 'USDC')).toBe(true)
  expect(fills.some(f => f.builderFee !== undefined)).toBe(false)
  expect(new Set(fills.map(f => f.tid)).size).toBe(fills.length)
  // The aggregated read joins parts: fewer rows than the 1:1 read of the same window.
  expect(VAULT_FILLS_AGG.length).toBeLessThan(VAULT_FILLS_1TO1.length)
})

test('the request: aggregated unless asked for one row per fill; the old three-argument call is unchanged', () => {
  expect(fillsRequest('0x12ab000000000000000000000000000000009f3c', 1, 2)).toEqual({ type: 'userFillsByTime', user: '0x12ab000000000000000000000000000000009f3c', startTime: 1, endTime: 2, aggregateByTime: true })
  expect(fillsRequest('0x12ab000000000000000000000000000000009f3c', 1, 2, false)).toEqual({ type: 'userFillsByTime', user: '0x12ab000000000000000000000000000000009f3c', startTime: 1, endTime: 2, aggregateByTime: false })
  expect(fillsRequest('0x12ab000000000000000000000000000000009f3c', 1, 2, true).aggregateByTime).toBe(true)
})

test('L1-1: two fills at the same price, size and millisecond with different trade ids are both kept, in one read or across two', () => {
  const a = one({ tid: 11 })
  const b = one({ tid: 12 })
  expect(keepFills([], [a, b])).toHaveLength(2)
  expect(keepFills([a], [b])).toHaveLength(2)
  expect(keepFills([a], [b]).map(f => f.tid)).toEqual([11, 12])
})

test('L1-2: the same trade id read again on the next page is kept once; a page that ends mid-millisecond loses nothing', () => {
  const a = one({ tid: 11, time: T0 })
  const b = one({ tid: 12, time: T0 + 5 })
  const b2 = one({ tid: 12, time: T0 + 5 })
  const c = one({ tid: 13, time: T0 + 5 })
  const d = one({ tid: 14, time: T0 + 9 })
  // The next page starts at the last fill's millisecond, so b comes again with c, which shares its millisecond and values.
  const kept = keepFills(keepFills([], [a, b]), [b2, c, d])
  expect(kept.map(f => f.tid)).toEqual([11, 12, 13, 14])
  // Read again in full: nothing new.
  expect(keepFills(kept, [a, b, c, d])).toHaveLength(4)
})

test('rows with and without trade ids: the values decide whenever one of the two has no id; both sides of one trade stay apart', () => {
  const tagged = one({ tid: 21 })
  const untagged = parseFills([row({ tid: undefined })])[0] as Fill
  expect(untagged.tid).toBeUndefined()
  // A held row without an id and the same fill read again with one (or the other way) are one fill.
  expect(keepFills([untagged], [tagged])).toHaveLength(1)
  expect(keepFills([tagged], [untagged])).toHaveLength(1)
  // The same trade id on the other side is the other side of the trade (a wallet that met its own order): kept.
  expect(keepFills([tagged], [one({ tid: 21, side: 'A', dir: 'Close Long', startPosition: '0.1' })])).toHaveLength(2)
  // Different values under one id and side: the id wins (the same fill), as Hyperliquid's id names one fill.
  expect(keepFills([tagged], [one({ tid: 21, px: '47121.0' })])).toHaveLength(1)
})

test('the fakes of 1.5.5 (every row with trade id 1) keep their old count; the newest 10,000 stay', () => {
  // fills.test.ts gives every row tid 1: a SOL fill on side A and a BTC fill on side B are still two fills.
  const sol = one({ coin: 'SOL', side: 'A', tid: 1, oid: 1, px: '50', sz: '2', startPosition: '0' })
  const btc = one({ coin: 'BTC', side: 'B', tid: 1, oid: 1 })
  expect(keepFills([sol, btc], [sol, btc])).toHaveLength(2)
  const many = Array.from({ length: 10_050 }, (_, i) => one({ tid: i + 1, time: T0 + i }))
  const kept = keepFills(many.slice(0, 6_000), many.slice(5_000))
  expect(kept).toHaveLength(10_000)
  expect(kept[0]?.tid).toBe(51)
})

test('L1-4: on real fills, the 1:1 read and the aggregated read give the same round trips: count, sides, times, sizes, net and fees to the cent', () => {
  // Both reads cut at the same millisecond (the recording's own cut). Four coins whose position flipped in the window.
  const rows = parseFills(VAULT_FILLS_1TO1)
  const fine = roundTrips(rows)
  const joined = roundTrips(parseFills(VAULT_FILLS_AGG))
  expect(fine.length).toBeGreaterThan(5)
  expect(joined).toHaveLength(fine.length)
  const key = (t: { coin: string; open: number }) => `${t.coin}|${t.open}`
  const byKey = new Map(joined.map(t => [key(t), t]))
  const off: string[] = []
  for (const t of fine) {
    const u = byKey.get(key(t))
    expect(u).toBeDefined()
    if (!u) continue
    expect(u.side).toBe(t.side)
    expect(u.close).toBe(t.close)
    expect(Math.abs(u.size - t.size)).toBeLessThan(1e-9 * Math.max(1, t.size))
    expect(Math.abs(u.net - t.net)).toBeLessThan(0.005)
    expect(Math.abs(u.fees - t.fees)).toBeLessThan(0.005)
    // Hyperliquid rounds an aggregated row's price: the size-weighted prices agree to a hundredth of a percent...
    if (t.exit !== null && u.exit !== null) expect(Math.abs(u.exit - t.exit)).toBeLessThan(1e-4 * t.exit)
    expect(u.exit === null).toBe(t.exit === null)
    if (Math.abs(u.entry - t.entry) >= 1e-4 * t.entry) off.push(key(t))
    expect(Math.abs(u.entry - t.entry)).toBeLessThan(1e-3 * t.entry)
  }
  // ...except where a trip opens on a flip: the aggregated row prices the part past zero at the whole row's average,
  // the 1:1 read at the price of the very fill that crossed zero (measured on this recording: one trip, 0.06% apart).
  expect(off).toEqual(['COMP|1797864356438'])
  const crossed = rows.find(f => f.coin === 'COMP' && f.time === 1797864356438 && Math.sign(f.start) !== Math.sign(f.start + (f.side === 'B' ? f.sz : -f.sz)))
  expect(fine.find(t => key(t) === 'COMP|1797864356438')?.entry).toBe(crossed?.px)
  // The trips count each fill once in the 1:1 read: never fewer fills than the aggregated rows.
  expect(fine.reduce((a, t) => a + t.fills, 0)).toBeGreaterThan(joined.reduce((a, t) => a + t.fills, 0))
  // And in all: the same closed PnL and fees as the rows themselves, either way.
  const total = (list: readonly unknown[]) => parseFills(list).reduce((a, f) => a + f.closedPnl - f.fee, 0)
  expect(Math.abs(total(VAULT_FILLS_1TO1) - total(VAULT_FILLS_AGG))).toBeLessThan(0.005)
})
