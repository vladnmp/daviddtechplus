// The member's open trades as the reads follow them (1.5.7, stream R2): Hyperliquid's two answers read strictly, the
// trades kept from read to read, the stop of each, and the list the panes draw. Pure: no `$`, no memory of its own
// (hooks/openreads.ts holds the one book). hooks/fillnews.ts reads the fills.
//
// Strict means: a row with a field gone or odd makes that coin "could not be read", a row whose coin nobody can name
// makes the whole answer so. Never "no stop", never "nothing open", for something that was not read. The chart's own
// reading (position.ts, plancheck.ts) stays as it was.

import type { OpenList, OpenOrder, OpenRead, OpenTrade, StopState, TradeEnd, TroubleKind } from '../types'
import { shortWallet } from './fills'
import type { StopNow } from './openreads'
import { SIZE_SAME, looseRows, rowsOf } from './plancheck'
import type { OrderRow } from './plancheck'
import { isSamePosition, positionKey, sameCoin } from './position'
import { bodyOf, fieldsOf } from './shape'
import type { SeenFacts } from './shape'
import type { OpenNow } from './stopnotice'

/** Good reads without a trade before it counts as gone although no closing fill came (positions are read every 10 s). */
export const GONE_READS = 5
/** A trade that closed stays in the list this long. */
export const CLOSED_MS = 10 * 60_000
/** A gone trade whose closing fill never came is called closed after this long: two of the slow looks at the fills. */
export const GONE_MS = 21 * 60_000
/** Without a look for this long (a PC that slept) nothing before it counts as "in a row" with what comes after. */
export const GAP_MS = 90_000
/** A first miss when the last good answer is older than this is said at once: the rows are of before a sleep, or of an answer that came very late. */
const OLD_MS = 45_000
/** Orders seen resting that are remembered by their number, so a fill can say which it was. */
const RESTING_KEPT = 1_000
/** The list keeps the liquidation price it shows until it moved this share of it: on a shared margin it moves with every price. */
const LIQ_SHOWN = 0.002

// ---- the two answers, strictly -------------------------------------------------------------------------------------

const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)
const isPrice = (v: number): boolean => Number.isFinite(v) && v > 0
const isYesNo = (v: unknown): boolean => typeof v === 'boolean' || v === 'true' || v === 'false'
const isYes = (v: unknown): boolean => v === true || v === 'true'

/** The coin's full name: a row of the markets' dex may come without its prefix. */
const coinIn = (coin: string, dex: string): string => (dex !== '' && !coin.includes(':') ? `${dex}:${coin}` : coin)

/** One open position whose every field could be read. `mark` is Hyperliquid's own price of it; null when it gave none. */
export type PosIn = { coin: string; side: 'long' | 'short'; size: number; entry: number; liquidation: number | null; mark: number | null }
/** 'read': the positions, and the coins whose row could not be read. */
export type PosAnswer = { is: 'read'; rows: PosIn[]; odd: string[] } | { is: 'unreadable'; seen: SeenFacts }

const POS_FIELDS = ['coin', 'szi', 'entryPx', 'liquidationPx']

/** clearinghouseState of one dex ('' the main one). A position of size 0 is none. */
export function positionsIn(raw: unknown, dex: string): PosAnswer {
  const list = (raw as { assetPositions?: unknown } | null)?.assetPositions
  const wraps = Array.isArray(list) ? list.map(x => (x as { position?: unknown } | null)?.position ?? null) : null
  const seen = (): SeenFacts => ({ body: bodyOf(raw), fields: fieldsOf(wraps ?? raw), wanted: wraps ? POS_FIELDS : ['assetPositions'] })
  if (!wraps) return { is: 'unreadable', seen: seen() }
  const rows: PosIn[] = []
  const odd: string[] = []
  for (const x of wraps) {
    const p = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>
    if (typeof p.coin !== 'string' || p.coin === '') return { is: 'unreadable', seen: { ...seen(), rowsIn: wraps.length, rowsRead: rows.length } }
    const coin = coinIn(p.coin, dex)
    const szi = num(p.szi)
    if (szi === 0) continue
    const entry = num(p.entryPx)
    // null: there is none. Anything else must be a number, or "close to liquidation" would never be said without a word.
    const liq = p.liquidationPx === null ? 0 : num(p.liquidationPx)
    if (!Number.isFinite(szi) || !isPrice(entry) || !Number.isFinite(liq)) {
      odd.push(coin)
      continue
    }
    const size = Math.abs(szi)
    const mark = num(p.positionValue) / size
    rows.push({ coin, side: szi > 0 ? 'long' : 'short', size, entry, liquidation: liq > 0 ? liq : null, mark: isPrice(mark) ? mark : null })
  }
  return { is: 'read', rows, odd }
}

/** One resting order as it came (a perp's; its coin by its full name), and the size it was placed with. */
export type OrderIn = { coin: string; raw: Record<string, unknown>; oid: number | null; way: 'stop' | 'take' | 'limit'; whole: number | null }
/** 'read': the orders, the coins with a row that could not be read, and how many rest on markets the desk has no chart for (spot). */
export type OrdersAnswer = { is: 'read'; rows: OrderIn[]; odd: string[]; others: number } | { is: 'unreadable'; seen: SeenFacts }

const ORDER_FIELDS = ['coin', 'side', 'orderType', 'isTrigger', 'triggerPx', 'reduceOnly', 'isPositionTpsl', 'sz', 'oid']
/** "@107" and "PURR/USDC": spot, no chart on the desk. */
const isSpot = (coin: string): boolean => coin.startsWith('@') || coin.includes('/')

/** frontendOpenOrders of one dex. What tells a stop from any other order must be there in every row. */
export function ordersIn(raw: unknown, dex: string): OrdersAnswer {
  const seen = (): SeenFacts => ({ body: bodyOf(raw), fields: fieldsOf(raw), wanted: ORDER_FIELDS })
  if (!Array.isArray(raw)) return { is: 'unreadable', seen: seen() }
  const rows: OrderIn[] = []
  const odd: string[] = []
  let others = 0
  for (const x of raw as unknown[]) {
    const o = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>
    if (typeof o.coin !== 'string' || o.coin === '') return { is: 'unreadable', seen: { ...seen(), rowsIn: raw.length, rowsRead: rows.length } }
    if (isSpot(o.coin)) {
      others++
      continue
    }
    const coin = coinIn(o.coin, dex)
    const type = typeof o.orderType === 'string' ? o.orderType.trim().toLowerCase() : ''
    const isTrigger = isYes(o.isTrigger)
    const isFit =
      (o.side === 'A' || o.side === 'B') &&
      type !== '' &&
      isYesNo(o.isTrigger) &&
      isYesNo(o.reduceOnly) &&
      isYesNo(o.isPositionTpsl) &&
      Number.isFinite(num(o.sz)) &&
      (!isTrigger || (isPrice(num(o.triggerPx)) && (type.startsWith('stop') || type.startsWith('take profit'))))
    if (!isFit) {
      odd.push(coin)
      continue
    }
    const oid = num(o.oid)
    const whole = num(o.origSz)
    const left = num(o.sz)
    rows.push({ coin, raw: { ...o, coin }, oid: Number.isSafeInteger(oid) ? oid : null, way: !isTrigger ? 'limit' : type.startsWith('stop') ? 'stop' : 'take', whole: isPrice(whole) ? whole : isPrice(left) ? left : null })
  }
  return { is: 'read', rows, odd: [...new Set(odd)], others }
}

/** The orders of one coin in the plan check's words, told apart by the side of the trade there (null: none is open). */
export function ordersOn(rows: readonly OrderIn[], coin: string, side: 'long' | 'short' | null, entry: number | null = null): OrderRow[] {
  return rows.filter(r => sameCoin(r.coin, coin)).flatMap(r => rowsOf([r.raw], coin, side, null, entry))
}

/**
 * What rests for a trade, from one good answer. One that could open a new trade comes first: it is what the member must
 * know. A stop past the liquidation price never fires, so it covers nothing. 'none' here is one read's word only: whether
 * it may be said is the book's (withOrders).
 */
export function stopOf(rows: readonly OrderRow[], t: { side: 'long' | 'short'; size: number; entry: number; liquidation: number | null }): Extract<StopState, { is: 'stop' | 'part' | 'check' | 'none' }> {
  const near = (list: readonly OrderRow[]): number => list.map(r => r.trigger as number).sort((a, b) => Math.abs(a - t.entry) - Math.abs(b - t.entry))[0] as number
  const stops = rows.filter(r => r.kind === 'stop' && r.trigger !== null)
  if (stops.length === 0) return { is: 'none' }
  const loose = looseRows(stops)
  if (loose.length > 0) return { is: 'check', px: near(loose), count: loose.length, why: 'opens' }
  const isLate = (r: OrderRow) => t.liquidation !== null && (t.side === 'long' ? (r.trigger as number) <= t.liquidation : (r.trigger as number) >= t.liquidation)
  const good = stops.filter(r => !isLate(r))
  if (good.length === 0) return { is: 'check', px: near(stops), count: stops.length, why: 'late' }
  const size = good.reduce((a, r) => a + (r.size ?? 0), 0)
  if (good.some(r => r.isWhole) || size >= t.size * (1 - SIZE_SAME)) return { is: 'stop', px: near(good), count: good.length }
  return { is: 'part', px: near(good), count: good.length, size }
}

// ---- the book ------------------------------------------------------------------------------------------------------

/** A trade as the reads follow it. */
export type Trade = {
  dex: string
  coin: string
  side: 'long' | 'short'
  size: number
  entry: number
  liquidation: number | null
  mark: number | null
  /** The first read of this window it was in, the last one, and when it was opened (its first fill; null: not known). */
  firstAt: number
  at: number
  since: number | null
  state: 'open' | 'checking' | 'closed'
  /** Good reads in a row without it, and the first of them. */
  missed: number
  goneAt: number
  /** Its row came, but could not be read; one of its orders could not. */
  isOdd: boolean
  isStopOdd: boolean
  /** Good reads of the orders in a row that found no stop, all after it was first seen. A read that failed says nothing, so it neither counts nor ends the row. */
  bare: number
  /** The newest closing fill of this coin and side that was at hand while the trade was open (its time), and the one that is another trade's for sure, as a later read still had this one open. */
  endAtHand: number
  endBefore: number
  /** The stop at the last good read of the orders, and when that was (0: none yet). */
  stop: StopState
  stopAt: number
  end?: TradeEnd
  /** This PC's time it was found closed: from here it stays CLOSED_MS in the list. */
  endSeenAt: number
  /** Close to liquidation since a look; its name for the bell; the liquidation price as the list shows it. */
  isNear: boolean
  nearId: string
  shownLiq: number | null
}

/** How one of a dex's two answers stands: the last one that could be read, the last one every row of which could, and the misses since. */
export type Stand = { okAt: number; allAt: number; fails: number; failedAt: number; kind: TroubleKind | null; isOwn: boolean }
/** One dex: the coins whose rows could not be read in the last answer (since when), and its resting orders as last read. */
export type DexBook = { positions: Stand; orders: Stand; oddPositions: Map<string, number>; oddOrders: Map<string, number>; rows: OrderIn[]; others: number }

/** An order seen resting, by its number: what it was, and the size it was placed with. */
export type Resting = { way: 'stop' | 'take' | 'limit'; whole: number | null }

export type TradeBook = { of: string | null; dexes: Map<string, DexBook>; trades: Trade[]; resting: Map<number, Resting>; lookAt: number }

export const freshBook = (of: string | null = null): TradeBook => ({ of, dexes: new Map(), trades: [], resting: new Map(), lookAt: 0 })

const freshStand = (): Stand => ({ okAt: 0, allAt: 0, fails: 0, failedAt: 0, kind: null, isOwn: false })

export function dexBook(book: TradeBook, dex: string): DexBook {
  const had = book.dexes.get(dex)
  if (had) return had
  const made: DexBook = { positions: freshStand(), orders: freshStand(), oddPositions: new Map(), oddOrders: new Map(), rows: [], others: 0 }
  book.dexes.set(dex, made)
  return made
}

/** Why an answer did not come; `isOwn`: the desk held its own read back. */
export type Miss = { kind: TroubleKind; isOwn: boolean }

const good = (s: Stand, at: number, isAll: boolean): Stand => ({ okAt: at, allAt: isAll ? at : s.allAt, fails: 0, failedAt: 0, kind: null, isOwn: false })
const missed = (s: Stand, at: number, m: Miss): Stand => ({ ...s, fails: s.fails + 1, failedAt: s.failedAt || at, kind: m.kind, isOwn: m.isOwn })
const oddSince = (was: ReadonlyMap<string, number>, now: readonly string[], at: number): Map<string, number> => new Map(now.map(c => [c, was.get(c) ?? at]))
const isIn = (odd: ReadonlyMap<string, number>, coin: string): boolean => [...odd.keys()].some(c => sameCoin(c, coin))

/** What one read of the positions changed: trades that are new, gone from it, back in it, of another size or entry. */
export type Moved = { came: Trade[]; went: Trade[]; back: Trade[]; grew: Trade[] }
export const isMoved = (m: Moved): boolean => m.came.length + m.went.length + m.back.length + m.grew.length > 0

/** The book after a good answer on the positions of one dex. */
export function withPositions(book: TradeBook, dex: string, a: Extract<PosAnswer, { is: 'read' }>, at: number): Moved {
  const b = dexBook(book, dex)
  b.positions = good(b.positions, at, a.odd.length === 0)
  b.oddPositions = oddSince(b.oddPositions, a.odd, at)
  const out: Moved = { came: [], went: [], back: [], grew: [] }
  const seen = new Set<Trade>()
  for (const p of a.rows) {
    const was = book.trades.find(t => t.dex === dex && t.coin === p.coin && t.side === p.side && t.state !== 'closed')
    if (was && isSamePosition(was, p)) {
      if (was.state === 'checking') out.back.push(was)
      else if (was.size !== p.size || was.entry !== p.entry) out.grew.push(was)
      Object.assign(was, { size: p.size, entry: p.entry, liquidation: p.liquidation, mark: p.mark, at, state: 'open', missed: 0, goneAt: 0, isOdd: false, endBefore: was.endAtHand })
      seen.add(was)
      continue
    }
    // Another trade on the same coin and side: closed and opened again between two reads. A row has one name, so the old one goes.
    book.trades = book.trades.filter(t => !(t.coin === p.coin && t.side === p.side))
    const t: Trade = { dex, coin: p.coin, side: p.side, size: p.size, entry: p.entry, liquidation: p.liquidation, mark: p.mark, firstAt: at, at, since: null, state: 'open', missed: 0, goneAt: 0, isOdd: false, isStopOdd: false, bare: 0, endAtHand: 0, endBefore: 0, stop: { is: 'new' }, stopAt: 0, endSeenAt: 0, isNear: false, nearId: '', shownLiq: p.liquidation }
    book.trades.push(t)
    seen.add(t)
    out.came.push(t)
  }
  for (const t of book.trades) {
    if (t.dex !== dex || t.state === 'closed' || seen.has(t)) continue
    if (isIn(b.oddPositions, t.coin)) {
      t.isOdd = true
      continue
    }
    t.missed++
    if (t.state === 'open') {
      Object.assign(t, { state: 'checking', goneAt: at, isOdd: false })
      out.went.push(t)
    }
  }
  return out
}

/** The book after a good answer on the resting orders of one dex. */
export function withOrders(book: TradeBook, dex: string, a: Extract<OrdersAnswer, { is: 'read' }>, at: number): void {
  const b = dexBook(book, dex)
  b.orders = good(b.orders, at, a.odd.length === 0)
  Object.assign(b, { oddOrders: oddSince(b.oddOrders, a.odd, at), rows: a.rows, others: a.others })
  for (const r of a.rows) {
    if (r.oid === null) continue
    // A stop-limit rests as a plain limit order once it went off: it stays the stop it was.
    const was = book.resting.get(r.oid)
    book.resting.delete(r.oid)
    book.resting.set(r.oid, { way: was && was.way !== 'limit' ? was.way : r.way, whole: r.whole ?? was?.whole ?? null })
  }
  for (const oid of [...book.resting.keys()].slice(0, Math.max(0, book.resting.size - Math.max(RESTING_KEPT, a.rows.length)))) book.resting.delete(oid)
  for (const t of book.trades) {
    if (t.dex !== dex || t.state !== 'open') continue
    t.isStopOdd = isIn(b.oddOrders, t.coin)
    if (t.isStopOdd || t.isOdd || at < t.firstAt) {
      t.bare = 0
      continue
    }
    const s = stopOf(ordersOn(a.rows, t.coin, t.side, t.entry), t)
    t.bare = s.is === 'none' ? t.bare + 1 : 0
    t.stop = s.is === 'none' && t.bare < 2 ? { is: 'new' } : s
    t.stopAt = at
  }
}

/** The book after a read that brought no answer, or one that could not be read. What the good reads found stands: a bad line must not keep a missing stop unsaid. */
export function withMiss(book: TradeBook, dex: string, what: 'positions' | 'orders', m: Miss, at: number): void {
  const b = dexBook(book, dex)
  b[what] = missed(b[what], at, m)
}

/**
 * At the start of a look: after a gap (a PC that slept, practice) two reads around it are not "in a row", and what was
 * read before it is old until it is read again: "read 8 h ago", nobody's failure.
 */
export function withLook(book: TradeBook, at: number): boolean {
  const isGap = book.lookAt > 0 && at - book.lookAt > GAP_MS
  book.lookAt = at
  if (isGap)
    for (const t of book.trades) {
      t.bare = 0
      if (t.state === 'checking') t.missed = 0
    }
  if (isGap) for (const b of book.dexes.values()) for (const what of ['positions', 'orders'] as const) if (b[what].okAt > 0) b[what] = missed(b[what], at, { kind: 'busy', isOwn: true })
  return isGap
}

/**
 * Rows that had their time. One that Hyperliquid's positions did not have for GONE_MS is closed, also without its closing
 * fill: it is said so, with no price and no result (settle adds them when the fill comes after all). Closed ones go.
 */
export function tidy(book: TradeBook, at: number): void {
  for (const t of book.trades) if (t.state === 'checking' && at - t.goneAt >= GONE_MS && t.missed >= GONE_READS) Object.assign(t, { state: 'closed', endSeenAt: at })
  book.trades = book.trades.filter(t => !(t.state === 'closed' && at - t.endSeenAt >= CLOSED_MS))
}

/**
 * This PC's clock was set back by `by` ms (below 0): its times in the book move with it, so each read is as old as it was.
 * Left as they were, every new read would be passed over as an older one until the old time came again. 0 is "never" and
 * stays; Hyperliquid's own times (when a trade was opened or closed, its fills) are not this PC's.
 */
export function withClock(book: TradeBook, by: number): void {
  const moved = (at: number): number => (at === 0 ? 0 : at + by)
  const stand = (s: Stand): Stand => ({ ...s, okAt: moved(s.okAt), allAt: moved(s.allAt), failedAt: moved(s.failedAt) })
  const odd = (was: ReadonlyMap<string, number>): Map<string, number> => new Map([...was].map(([coin, at]) => [coin, moved(at)]))
  for (const b of book.dexes.values()) Object.assign(b, { positions: stand(b.positions), orders: stand(b.orders), oddPositions: odd(b.oddPositions), oddOrders: odd(b.oddOrders) })
  for (const t of book.trades) Object.assign(t, { firstAt: moved(t.firstAt), at: moved(t.at), goneAt: moved(t.goneAt), stopAt: moved(t.stopAt), endSeenAt: moved(t.endSeenAt) })
  book.lookAt = moved(book.lookAt)
}

/** What the no-stop notice follows (hooks/stopnotice.ts): the open trades of a dex whose stop the last read of the orders could tell. */
export function noticeOf(book: TradeBook, wallet: string, dex: string): OpenNow[] {
  const b = dexBook(book, dex)
  return book.trades.flatMap((t): OpenNow[] => {
    if (t.dex !== dex || t.state !== 'open' || t.isOdd || t.isStopOdd || t.stopAt === 0 || t.stopAt !== b.orders.okAt) return []
    const stops = ordersOn(b.rows, t.coin, t.side, t.entry).filter(r => r.kind === 'stop')
    const loose = [...new Set(looseRows(stops).flatMap(r => (r.trigger === null ? [] : [r.trigger])))].sort((x, y) => Math.abs(x - t.entry) - Math.abs(y - t.entry))
    return [{ key: positionKey(wallet, t), coin: t.coin, side: t.side, size: t.size, entry: t.entry, found: stops.length === 0 ? 'none' : loose.length > 0 ? 'loose' : 'ok', stops: loose }]
  })
}

/** A trade that is still followed though the last answer did not show it well: gone for a few reads only, or its row (or an order's) could not be read. */
export const isFollowed = (book: TradeBook, coin: string, side: 'long' | 'short'): boolean =>
  book.trades.some(t => t.coin === coin && t.side === side && ((t.state === 'checking' && t.missed < GONE_READS) || (t.state === 'open' && (t.isOdd || t.isStopOdd))))

/** Whether two raw answers can be trusted on one coin: its position's row, and every order on it. For whoever says a position from an answer of its own. */
export function coinIsRead(state: unknown, orders: unknown, coin: string): { position: boolean; orders: boolean } {
  const dex = dexIn(coin)
  const p = positionsIn(state, dex)
  const o = ordersIn(orders, dex)
  return { position: p.is === 'read' && !p.odd.some(c => sameCoin(c, coin)), orders: o.is === 'read' && !o.odd.some(c => sameCoin(c, coin)) }
}

// ---- what is asked of it -------------------------------------------------------------------------------------------

const dexIn = (coin: string): string => (coin.indexOf(':') > 0 ? coin.slice(0, coin.indexOf(':')) : '')
const pxOf = (s: StopState): { px?: number } => ('px' in s && s.px !== undefined ? { px: s.px } : {})
const oddAt = (odd: ReadonlyMap<string, number>, coin: string): number => [...odd].find(([c]) => sameCoin(c, coin))?.[1] ?? 0

/**
 * The trade on a coin that is not known to be closed. Hyperliquid holds one position a coin, so the open one comes first:
 * beside it stands the one it was turned from (long to short in one order) until its closing fill is read.
 */
export function tradeOn(book: TradeBook, coin: string): Trade | null {
  const on = book.trades.filter(x => x.state !== 'closed' && x.coin === coin)
  return on.find(x => x.state === 'open') ?? on[0] ?? null
}

/** Its stop is of an older read of the orders than the last good one, as its own row could not be read then: not known until the next one. */
const isBehind = (b: DexBook, t: Trade): boolean => t.stopAt > 0 && t.stopAt < b.orders.okAt

/** What hooks/openreads.ts, stopState answers: 'unread' as soon as the last read of either answer failed. */
export function stopNow(book: TradeBook, coin: string): StopNow {
  const blank: StopNow = { coin, side: null, at: 0, stop: { is: 'unread' }, last: null, kind: null, failedAt: 0 }
  const b = book.dexes.get(dexIn(coin))
  if (!b) return blank
  const t = tradeOn(book, coin)
  const posOdd = oddAt(b.oddPositions, coin)
  // Nothing is open there as far as the positions say: then the orders do not matter.
  if (!t) return { ...blank, at: posOdd > 0 ? b.positions.allAt : b.positions.okAt, ...(b.positions.fails > 0 ? { kind: b.positions.kind, failedAt: b.positions.failedAt } : posOdd > 0 ? { kind: 'changed' as const, failedAt: posOdd } : {}) }
  const at = t.stopAt === 0 ? 0 : Math.min(t.at, t.stopAt)
  const last = t.stopAt === 0 ? null : t.stop
  const stopOdd = oddAt(b.oddOrders, coin)
  const why =
    b.positions.fails > 0 ? { kind: b.positions.kind, failedAt: b.positions.failedAt }
    : b.orders.fails > 0 ? { kind: b.orders.kind, failedAt: b.orders.failedAt }
    : posOdd > 0 || stopOdd > 0 ? { kind: 'changed' as const, failedAt: Math.min(...[posOdd, stopOdd].filter(x => x > 0)) }
    : t.state === 'open' && isBehind(b, t) ? { kind: 'changed' as const, failedAt: b.orders.okAt }
    : null
  if (why) return { coin, side: t.side, at, stop: { is: 'unread', ...pxOf(t.stop) }, last, ...why }
  // Not in the last good read of the positions: most likely closed, so its stop is not said as one of now. Nothing failed, so there is no kind.
  return { coin, side: t.side, at, stop: t.state === 'open' ? t.stop : { is: 'unread', ...pxOf(t.stop) }, last, kind: null, failedAt: 0 }
}

/**
 * Whether the list says that a dex's answer did not come: from the second miss on, as one answer that came late is asked
 * for again 10 s later and the rows are as young then as they ever were in 1.5.6. An answer nobody can read is said at
 * once, and so is the first miss when the rows are old already (OLD_MS).
 */
const isOff = (s: Stand): boolean => s.fails > 1 || (s.fails === 1 && (s.kind === 'changed' || s.okAt === 0 || s.failedAt - s.okAt > OLD_MS))

/** The two dexes' reads as one: the worse of them. */
function readOf(stands: readonly { s: Stand; isOdd: boolean }[]): OpenRead {
  const bad = stands.filter(x => isOff(x.s) || x.isOdd)
  if (bad.length === 0) return stands.length === 0 || stands.some(x => x.s.okAt === 0) ? { state: 'reading', okAt: 0, kind: null } : { state: 'ok', okAt: 0, kind: null }
  const worst = bad.find(x => !(isOff(x.s) && x.s.isOwn)) ?? (bad[0] as (typeof bad)[number])
  const okAt = bad.some(x => x.s.allAt === 0) ? 0 : Math.min(...bad.map(x => (isOff(x.s) ? x.s.okAt : x.s.allAt)))
  return isOff(worst.s) ? { state: worst.s.isOwn ? 'held' : 'failed', okAt, kind: worst.s.kind } : { state: 'failed', okAt, kind: 'changed' }
}

/** The liquidation price the list shows: a new one only when it moved by LIQ_SHOWN, so a price alone draws nothing. */
function liqShown(t: Trade): number | null {
  const was = t.shownLiq
  if (t.liquidation === null || was === null || Math.abs(t.liquidation - was) > LIQ_SHOWN * was) t.shownLiq = t.liquidation
  return t.shownLiq
}

const plainOrder = ({ children: _, ...o }: OrderRow): OpenOrder => o

/** The structure of the Open trades list. `dexes`: the ones the reader reads now. */
export function listOf(book: TradeBook, dexes: readonly string[]): OpenList {
  const off: OpenRead = { state: 'off', okAt: 0, kind: null }
  if (book.of === null) return { of: null, positions: off, orders: off, trades: [], resting: [], others: 0 }
  const books = dexes.map(d => dexBook(book, d))
  const trades = book.trades
    .map((t): OpenTrade => {
      const b = dexBook(book, t.dex)
      const isOld = t.state !== 'closed' && (t.isOdd || isOff(b.positions))
      // Its orders go with a trade that closes: none found while the positions cannot be read says nothing of a trade.
      const isBare = t.stop.is === 'none' || t.stop.is === 'new'
      const isStopOff = t.state === 'open' && (t.isStopOdd || t.isOdd || isBehind(b, t) || isOff(b.orders) || (isOld && isBare))
      return { coin: t.coin, side: t.side, size: t.size, entry: t.entry, liquidation: liqShown(t), stop: isStopOff ? { is: 'unread', ...pxOf(t.stop) } : t.stop, since: t.since, state: t.state, ...(t.end ? { end: t.end } : {}), ...(isOld ? { isOld: true as const } : {}) }
    })
    .sort((a, b) => (a.coin < b.coin ? -1 : a.coin > b.coin ? 1 : a.side < b.side ? -1 : 1))
  const resting = [...book.dexes.values()]
    .flatMap(b => b.rows)
    .flatMap(r => {
      const t = tradeOn(book, r.coin)
      return rowsOf([r.raw], r.coin, t?.side ?? null, null, t?.entry ?? null).map(plainOrder)
    })
    .sort((a, b) => (a.coin < b.coin ? -1 : a.coin > b.coin ? 1 : (a.oid ?? 0) - (b.oid ?? 0)))
  return {
    of: shortWallet(book.of),
    positions: readOf(books.map(b => ({ s: b.positions, isOdd: b.oddPositions.size > 0 }))),
    orders: readOf(books.map(b => ({ s: b.orders, isOdd: b.oddOrders.size > 0 }))),
    trades,
    resting,
    others: [...book.dexes.values()].reduce((n, b) => n + b.others, 0),
  }
}

// ---- close to liquidation ------------------------------------------------------------------------------------------

/** From three quarters of the way to the liquidation price on, and over again only under half the way (as the bell has it, hooks/bell.ts). */
const LIQ_ON = 0.75
const LIQ_OFF = 0.5

/** How far the price has gone from the entry (0) to the liquidation price (1). */
export function liqWay(t: { side: 'long' | 'short'; entry: number }, price: number, liquidation: number): number {
  const sign = t.side === 'long' ? 1 : -1
  const all = sign * (t.entry - liquidation)
  // Other trades of the account can push that price past the entry: then only the distance says how close it is.
  if (!(all > 0)) return Math.abs(price - liquidation) <= price * 0.05 ? 1 : 0
  return (sign * (t.entry - price)) / all
}

export type Near = { trade: Trade; price: number; liquidation: number }

/** The open trades close to liquidation at these prices (null: not known, then nothing changes); each keeps that it is, with a name from `idOf` at the first look. */
export function nearNow(book: TradeBook, priceOf: (t: Trade) => number | null, idOf: (t: Trade) => string): Near[] {
  return book.trades.flatMap(t => {
    if (t.state !== 'open' || t.isOdd) return []
    if (t.liquidation === null) {
      t.isNear = false
      return []
    }
    const price = priceOf(t)
    if (price === null) return []
    const isNear = liqWay(t, price, t.liquidation) >= (t.isNear ? LIQ_OFF : LIQ_ON)
    if (isNear && !t.isNear) t.nearId = idOf(t)
    t.isNear = isNear
    return isNear ? [{ trade: t, price, liquidation: t.liquidation }] : []
  })
}
