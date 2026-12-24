// What the fills of the kept address say (1.5.7, stream R2): which orders opened, added to, closed or cut a trade, what a
// trade made, and the news of it for the bell. Pure: no `$`. The fills come from hooks/openreads.ts (freshFills), the
// trades and the orders seen resting from hooks/openbook.ts.
//
// Every time here is a fill's own time (Hyperliquid's clock), never this PC's.

import type { CloseCause, TradeEnd } from '../types'
import type { BellEvent } from './bellstore'
import type { Fill, Trip } from './fills'
import { ordersOn, tradeOn } from './openbook'
import type { TradeBook, Trade } from './openbook'
import { SIZE_SAME } from './plancheck'

/** What one order did to one trade: 'in' opened or added to it, 'out' closed it or a part. `size` and `px` are the whole order so far. */
export type Deed = {
  is: 'in' | 'out'
  coin: string
  side: 'long' | 'short'
  oid: number | null
  /** Its first and its newest fill. */
  firstAt: number
  at: number
  size: number
  px: number
  /** The trade's size before it, and after its newest fill with the average entry then (null: the opening is not in the fills). */
  before: number
  after: number
  entry: number | null
  /** 'in': it opened the trade. 'out': nothing was left after it. */
  isWhole: boolean
  /** closedPnl less its own fees: all that is known without the opening. */
  own: number
  /** It rested and did not take from the book; null when Hyperliquid did not say. */
  isMaker: boolean | null
  isMyLiquidation: boolean
  /** A fill is missing right before one of its own (a row that could not be read): what it brought may lack a part. */
  isTorn: boolean
  /** The same anywhere in the trade so far: what the trade made is not known. */
  isTradeTorn: boolean
  fills: Fill[]
}

const isFlat = (x: number): boolean => Math.abs(x) < 1e-12
const sideOf = (x: number): 'long' | 'short' => (x > 0 ? 'long' : 'short')

/** What each order did, oldest first. `me`: the address, to tell its own liquidation from one it was the other side of. */
export function deedsOf(fills: readonly Fill[], me: string): Deed[] {
  const out: Deed[] = []
  /** Per coin: which trade it is (counted), its average entry, its size after the last fill, whether a fill of it is missing; and the deeds of it by order. */
  const now = new Map<string, { n: number; entry: number | null; after: number | null; isTorn: boolean }>()
  const open = new Map<string, Deed>()
  const take = (f: Fill, is: 'in' | 'out', side: 'long' | 'short', size: number, before: number, after: number, isWhole: boolean, n: number, entry: number | null, isGap: boolean, isTradeTorn: boolean): void => {
    const key = `${f.coin}|${f.oid ?? `t${f.time}`}|${is}|${n}`
    const d = open.get(key)
    const share = size / f.sz
    const own = (is === 'out' ? f.closedPnl : 0) - f.fee * share
    const isMine = f.liquidation ? f.liquidation.liquidatedUser === me.toLowerCase() : /^liquidated/i.test(f.dir)
    if (!d) {
      const made: Deed = { is, coin: f.coin, side, oid: f.oid ?? null, firstAt: f.time, at: f.time, size, px: f.px, before, after, entry, isWhole, own, isMaker: f.crossed === undefined ? null : !f.crossed, isMyLiquidation: isMine, isTorn: isGap, isTradeTorn, fills: [f] }
      open.set(key, made)
      out.push(made)
      return
    }
    Object.assign(d, { at: f.time, px: (d.px * d.size + f.px * size) / (d.size + size), size: d.size + size, after, entry, isWhole: is === 'in' ? d.isWhole : isWhole, own: d.own + own, isMyLiquidation: d.isMyLiquidation || isMine, isTorn: d.isTorn || isGap, isTradeTorn })
    if (f.crossed === false) d.isMaker = true
    d.fills.push(f)
  }
  for (const f of fills) {
    const before = f.start
    const signed = f.side === 'B' ? f.sz : -f.sz
    const after = Math.abs(before + signed) <= 1e-9 * f.sz ? 0 : before + signed
    let t = now.get(f.coin) ?? { n: 0, entry: null, after: null, isTorn: false }
    // The position before this fill is Hyperliquid's own word: one that does not follow from the last fill had fills the desk did not read.
    const isGap = t.after !== null && Math.abs(t.after - before) > 1e-6 * Math.max(Math.abs(t.after), Math.abs(before))
    if (isGap) t = { ...t, entry: null, isTorn: true }
    if (!isFlat(before) && Math.sign(before) !== Math.sign(signed)) {
      const size = Math.min(f.sz, Math.abs(before))
      const isEnd = isFlat(after) || Math.sign(after) !== Math.sign(before)
      take(f, 'out', sideOf(before), size, Math.abs(before), isEnd ? 0 : Math.abs(after), isEnd, t.n, t.entry, isGap, t.isTorn)
      if (isEnd) t = { n: t.n + 1, entry: null, after, isTorn: false }
      if (isEnd && !isFlat(after)) {
        t.entry = f.px
        take(f, 'in', sideOf(after), Math.abs(after), 0, Math.abs(after), true, t.n, t.entry, false, false)
      }
    } else {
      const isFirst = isFlat(before)
      if (isFirst) t = { n: t.n + 1, entry: f.px, after, isTorn: false }
      else if (t.entry !== null) t.entry = (t.entry * Math.abs(before) + f.px * f.sz) / Math.abs(after)
      take(f, 'in', sideOf(after), f.sz, Math.abs(before), Math.abs(after), isFirst, t.n, t.entry, isGap && !isFirst, t.isTorn)
    }
    now.set(f.coin, { ...t, after })
  }
  return out
}

/** What orderStatus says an order was; null: not asked, no answer, or a form the desk does not know. */
export type OrderWay = 'stop' | 'take' | 'limit' | 'market' | null

/** The order's type in Hyperliquid's orderStatus answer. */
export function orderWay(raw: unknown): OrderWay {
  const o = (raw as { order?: { order?: Record<string, unknown> } } | null)?.order?.order
  if (!o || typeof o.orderType !== 'string') return null
  const type = o.orderType.trim().toLowerCase()
  if (type.startsWith('stop')) return 'stop'
  if (type.startsWith('take profit')) return 'take'
  if (type === 'market' || (typeof o.tif === 'string' && /^(ioc|frontendmarket)$/i.test(o.tif))) return 'market'
  return type === 'limit' ? 'limit' : null
}

/**
 * How a trade was closed, as far as it is proven (the bell has the same rule, hooks/bell.ts closeCause). A stop takes from
 * the book as a market order does, so an order nobody saw resting and nobody can name stays 'unknown'.
 */
export function causeOf(d: Deed, resting: TradeBook['resting'], ways: ReadonlyMap<number, OrderWay>): CloseCause {
  if (d.isMyLiquidation) return 'liquidated'
  const seen = d.oid === null ? undefined : resting.get(d.oid)
  if (seen) return seen.way
  const way = d.oid === null ? null : (ways.get(d.oid) ?? null)
  if (way === 'stop' || way === 'take') return way
  return d.isMaker === true ? 'limit' : 'unknown'
}

/** The orders whose kind is worth a question: they closed something, and nothing at hand says how. Newest first. */
export const toAsk = (deeds: readonly Deed[], resting: TradeBook['resting']): number[] =>
  [...new Set(deeds.filter(d => d.is === 'out' && d.oid !== null && causeOf(d, resting, new Map()) === 'unknown').reverse().map(d => d.oid as number))]

/** The round trip a deed belongs to, when its opening is in the fills. */
const tripOf = (trips: readonly Trip[], d: Deed): Trip | undefined => trips.find(t => t.coin === d.coin && t.side === d.side && t.open <= d.firstAt && (t.close === null || t.close >= d.at))

/**
 * What a closed trade made: after fees, without funding. Not known without its opening, as parts of it may have been
 * closed before the fills at hand, nor with a fill of it missing: a sum that lacks a part is a wrong one.
 */
export function endOf(d: Deed, trips: readonly Trip[], cause: CloseCause): TradeEnd & { openedAt: number | null } {
  const t = trips.find(x => x.coin === d.coin && x.side === d.side && x.close === d.at)
  if (!t || d.isTradeTorn || !(t.entry * t.size > 0)) return { at: d.at, px: d.px, money: null, pct: null, cause, openedAt: t?.open ?? null }
  return { at: d.at, px: d.px, money: t.net, pct: (t.net * 100) / (t.entry * t.size), cause, openedAt: t.open }
}

/** What the fills changed in the book: trades found closed, and ones that turned out to be another trade than the reads thought. */
export type Settled = { closed: Trade[]; anew: Trade[] }

/**
 * The book against the fills. A trade that is gone from the reads is closed only here, by its own closing fill: the last
 * one on its coin and side, with no opening after it (then the closing fill is not in the fills yet), and not one that
 * was at hand while a later read still had it open (that one closed the trade before). An open one gets the time it was
 * opened, and is a new trade when that moment moved: closed and opened again between two reads.
 */
export function settle(book: TradeBook, deeds: readonly Deed[], trips: readonly Trip[], ways: ReadonlyMap<number, OrderWay>, now: number): Settled {
  const out: Settled = { closed: [], anew: [] }
  for (const t of book.trades) {
    const mine = deeds.filter(d => d.coin === t.coin && d.side === t.side)
    const end = mine.filter(d => d.is === 'out' && d.isWhole).at(-1)
    if (t.state === 'checking' || (t.state === 'closed' && !t.end)) {
      if (!end || end.at < (t.since ?? 0) || end.at <= t.endBefore || mine.some(d => d.is === 'in' && d.isWhole && d.firstAt > end.at)) continue
      const { openedAt, ...e } = endOf(end, trips, causeOf(end, book.resting, ways))
      Object.assign(t, { state: 'closed', end: e, endSeenAt: now, since: openedAt ?? t.since })
      out.closed.push(t)
    } else if (t.state === 'open') {
      t.endAtHand = end?.at ?? 0
      const trip = trips.filter(x => x.coin === t.coin && x.side === t.side).at(-1)
      if (!trip || trip.close !== null) continue
      if (t.since !== null && trip.open > t.since) {
        Object.assign(t, { firstAt: now, bare: 0, isNear: false, ...(t.stop.is === 'none' ? { stop: { is: 'new' } } : {}) })
        out.anew.push(t)
      }
      t.since = trip.open
    }
  }
  return out
}

/**
 * Whether the fills at hand lead to the trades as the positions have them now; if not, a fill is still to come. A trade
 * with no fill at all was opened before them, when it was there at the first look (`firstAt`).
 */
export function isExplained(book: TradeBook, deeds: readonly Deed[], firstAt: number): boolean {
  return book.trades.every(t => {
    if (t.state !== 'open' || t.isOdd) return t.state !== 'checking'
    const last = deeds.filter(d => d.coin === t.coin).at(-1)
    return last ? last.side === t.side && Math.abs(last.after - t.size) <= 1e-6 * t.size : t.firstAt <= firstAt
  })
}

/** What rests with a trade right after an order filled; not known while its orders were not read well, or only once. */
function setWith(book: TradeBook, coin: string, side: 'long' | 'short', isStopRead: (t: Trade) => boolean): { stop: number | null; take: number | null; isStopKnown: boolean } {
  const t = tradeOn(book, coin)
  if (!t || t.side !== side || t.state !== 'open' || t.stopAt === 0 || t.stop.is === 'new' || !isStopRead(t)) return { stop: null, take: null, isStopKnown: false }
  const near = (a: number, b: number) => Math.abs(a - t.entry) - Math.abs(b - t.entry)
  const rows = book.dexes.get(t.dex)?.rows ?? []
  const take = ordersOn(rows, coin, side, t.entry).flatMap(r => (r.kind === 'take' && r.trigger !== null ? [r.trigger] : [])).sort(near)[0]
  return { stop: 'px' in t.stop ? (t.stop.px ?? null) : null, take: take ?? null, isStopKnown: true }
}

/**
 * The news of these deeds for the bell, oldest first. A trade opened by the member's own market order is 'opened'; one
 * more market order into it is no news, they made it a moment ago. A trade that came and went is both.
 */
export function newsOf(book: TradeBook, deeds: readonly Deed[], trips: readonly Trip[], ways: ReadonlyMap<number, OrderWay>, isStopRead: (t: Trade) => boolean): BellEvent[] {
  return deeds
    .flatMap((d): BellEvent[] => {
      const of = { coin: d.coin, side: d.side, oid: d.oid, size: d.size, px: d.px }
      if (d.is === 'out') {
        const cause = causeOf(d, book.resting, ways)
        if (!d.isWhole) return [{ ...of, kind: 'part', at: d.at, cause, money: d.isTorn ? null : tripOf(trips, d) || d.fills.some(f => f.closedPnl !== 0) ? d.own : null, of: d.before }]
        const { at, px: _, ...end } = endOf(d, trips, cause)
        return [{ ...of, ...end, kind: cause === 'liquidated' ? 'liquidated' : 'closed', at }]
      }
      const seen = d.oid === null ? undefined : book.resting.get(d.oid)
      const isResting = seen !== undefined || d.isMaker === true
      if (!isResting && !d.isWhole) return []
      const rests = setWith(book, d.coin, d.side, isStopRead)
      if (!isResting) return [{ ...of, ...rests, kind: 'opened', at: d.firstAt }]
      const t = tradeOn(book, d.coin)
      const entry = t && t.side === d.side && Math.abs(t.size - d.after) <= SIZE_SAME * d.after ? t.entry : d.entry
      return [{ ...of, ...rests, kind: 'filled', at: d.at, orderSize: seen?.whole ?? null, total: d.isWhole || entry === null ? null : { size: d.after, entry } }]
    })
    .sort((a, b) => a.at - b.at)
}
