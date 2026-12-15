// Your open position on the chart: the public wallet set with /lab-trades, its position on the chart's coin and its
// own resting stop and take profit orders, read straight from Hyperliquid by this PC (the address goes to Hyperliquid,
// never to DaviddTech). Memory only: drawn on the live chart, never kept, never in a save, an export or the test
// picture, and hidden in practice. Read-only: the desk never places or changes orders. Pure: no `$`.
//
// The shapes are Hyperliquid's documented ones (clearinghouseState, frontendOpenOrders); the trigger rows and the
// coin names of markets ("xyz:GOLD") are read loosely, and a row that does not fit is left out.

import { fmtPrice } from './data'
import { shortWallet } from './fills'
import { nameOf } from './markets'

/** Stops, and take profits, drawn and said at most: the nearest to the entry first. */
export const MAX_ORDERS = 3

/** A position held more than this long is not drawn: its read is too old to show as now. */
export const POSITION_KEEP_MS = 2 * 60_000

/** The wallet's position on one coin, with its own resting stop and take profit orders. */
export type Position = {
  coin: string
  side: 'long' | 'short'
  size: number
  entry: number
  liquidation: number | null
  /** Hyperliquid's own unrealized PnL, when it gave one. */
  pnl: number | null
  stops: number[]
  takes: number[]
}

/** What the chart draws for a position, from any source (the plan mark draws the same look). */
export type PositionLook = {
  side: 'long' | 'short'
  entry: number
  stops: readonly number[]
  takes: readonly number[]
  liquidation: number | null
  /** When the position opened (its first fill), or null when not known: then no zones. */
  from: number | null
}

/** The dex a coin trades on: "xyz" for a market ("xyz:GOLD"), null for a crypto perp on the main dex. */
export function dexOf(coin: string): string | null {
  const i = coin.indexOf(':')
  return i > 0 ? coin.slice(0, i) : null
}

/** The request for the wallet's positions on the coin's dex: type, user and, for a market, dex. Nothing else. */
export function positionRequest(user: string, coin: string): { type: 'clearinghouseState'; user: string; dex?: string } {
  const dex = dexOf(coin)
  return dex ? { type: 'clearinghouseState', user, dex } : { type: 'clearinghouseState', user }
}

/** The request for the wallet's resting orders on the coin's dex: type, user and, for a market, dex. */
export function ordersRequest(user: string, coin: string): { type: 'frontendOpenOrders'; user: string; dex?: string } {
  const dex = dexOf(coin)
  return dex ? { type: 'frontendOpenOrders', user, dex } : { type: 'frontendOpenOrders', user }
}

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)
const yes = (v: unknown) => v === true || v === 'true'

/** "xyz:GOLD" → ["xyz", "GOLD"]; "BTC" → [null, "BTC"]. */
function partsOf(coin: string): [string | null, string] {
  const i = coin.indexOf(':')
  return i > 0 ? [coin.slice(0, i).toLowerCase(), coin.slice(i + 1).toUpperCase()] : [null, coin.toUpperCase()]
}

/** The same coin: "xyz:GOLD" and "GOLD" match (a row read from the xyz dex may come without its prefix), "abc:GOLD" does not. */
export function sameCoin(row: string, coin: string): boolean {
  const [d1, n1] = partsOf(row)
  const [d2, n2] = partsOf(coin)
  return n1 === n2 && (d1 === null || d2 === null || d1 === d2)
}

/** One position row, with or without its `position` wrapper; null when it is not an open position. */
function rowOf(x: unknown): { coin: string; szi: number; entry: number; liq: number; pnl: number } | null {
  const r = (x ?? {}) as Record<string, unknown>
  const p = (r.position && typeof r.position === 'object' ? r.position : r) as Record<string, unknown>
  if (typeof p.coin !== 'string' || p.coin === '') return null
  const szi = num(p.szi)
  const entry = num(p.entryPx)
  if (!Number.isFinite(szi) || szi === 0 || !(entry > 0)) return null
  return { coin: p.coin, szi, entry, liq: num(p.liquidationPx), pnl: num(p.unrealizedPnl) }
}

/**
 * Which a trigger order is, by its own order type ("Stop Market", "Stop Limit", "Take Profit Market", "Take Profit
 * Limit"); without one, by where it rests against the price now (a long's stop under it, a short's over it), or
 * against the entry when there is no price. A stop moved past the entry stays a stop.
 */
function kindOf(o: Record<string, unknown>, px: number, side: 'long' | 'short', ref: number): 'stop' | 'take' {
  const type = typeof o.orderType === 'string' ? o.orderType.trim().toLowerCase() : ''
  if (type.startsWith('take profit')) return 'take'
  if (type.startsWith('stop')) return 'stop'
  return (side === 'long' ? px < ref : px > ref) ? 'stop' : 'take'
}

/**
 * The wallet's resting stop and take profit on a position: trigger orders that close it (reduce-only, or tied to the
 * position), on its closing side when the side is given, each read as kindOf says. The nearest to the entry first,
 * MAX_ORDERS of each at most.
 */
function ordersOf(raw: unknown, coin: string, side: 'long' | 'short', entry: number, price: number | null): { stops: number[]; takes: number[] } {
  const stops: number[] = []
  const takes: number[] = []
  if (!Array.isArray(raw)) return { stops, takes }
  const closing = side === 'long' ? 'A' : 'B'
  for (const x of raw) {
    const o = (x ?? {}) as Record<string, unknown>
    if (typeof o.coin !== 'string' || !sameCoin(o.coin, coin)) continue
    if (!yes(o.isTrigger) || !(yes(o.reduceOnly) || yes(o.isPositionTpsl))) continue
    if ((o.side === 'A' || o.side === 'B') && o.side !== closing) continue
    const px = num(o.triggerPx)
    if (!(px > 0) || !Number.isFinite(px)) continue
    const list = kindOf(o, px, side, price !== null && price > 0 && Number.isFinite(price) ? price : entry) === 'stop' ? stops : takes
    if (!list.includes(px)) list.push(px)
  }
  const near = (a: number, b: number) => Math.abs(a - entry) - Math.abs(b - entry)
  return { stops: stops.sort(near).slice(0, MAX_ORDERS), takes: takes.sort(near).slice(0, MAX_ORDERS) }
}

/**
 * The open position on `coin` from Hyperliquid's two answers, or null (none, or an answer that cannot be read). `price`,
 * the price now, sorts the trigger orders that carry no order type.
 */
export function parsePosition(state: unknown, orders: unknown, coin: string, price: number | null = null): Position | null {
  const rows = (state as { assetPositions?: unknown } | null)?.assetPositions
  if (!Array.isArray(rows)) return null
  for (const x of rows) {
    const r = rowOf(x)
    if (!r || !sameCoin(r.coin, coin)) continue
    const side = r.szi > 0 ? 'long' : 'short'
    const { stops, takes } = ordersOf(orders, coin, side, r.entry, price)
    return { coin, side, size: Math.abs(r.szi), entry: r.entry, liquidation: r.liq > 0 && Number.isFinite(r.liq) ? r.liq : null, pnl: Number.isFinite(r.pnl) ? r.pnl : null, stops, takes }
  }
  return null
}

/** Every open position in the answer, coin and side, for "open now: ETH long". The coin as Hyperliquid named it. */
export function openPositions(state: unknown): { coin: string; side: 'long' | 'short' }[] {
  const rows = (state as { assetPositions?: unknown } | null)?.assetPositions
  if (!Array.isArray(rows)) return []
  return rows.flatMap(x => {
    const r = rowOf(x)
    return r ? [{ coin: r.coin, side: r.szi > 0 ? ('long' as const) : ('short' as const) }] : []
  })
}

/** The price move from the entry in the position's direction, in %; not the return on margin. */
export function positionMove(p: { side: 'long' | 'short'; entry: number }, price: number): number {
  return ((p.side === 'long' ? 1 : -1) * (price - p.entry) * 100) / p.entry
}

/** "+1.2%", "−0.04%" (a real minus), "0.00%". */
export function movePct(pct: number): string {
  const a = Math.abs(pct)
  const s = a.toFixed(a < 0.1 ? 2 : 1)
  return Number(s) === 0 ? `${s}%` : `${pct > 0 ? '+' : '−'}${s}%`
}

/** "+$142", "−$12.40". */
function usd(v: number): string {
  const a = Math.abs(v)
  const s = a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2)
  return Number(s.replace(/,/g, '')) === 0 ? `$${s}` : `${v > 0 ? '+' : '−'}$${s}`
}

/** A size as Hyperliquid gives it, without trailing zeros: "0.25", "1,200". */
function sizeText(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 6 })
}

/** The header chip: "Your BTC long · +1.2%", or without the move while there is no price. */
export function positionChip(p: Position, price: number | null): string {
  return `Your ${nameOf(p.coin)} ${p.side}${price !== null && price > 0 ? ` · ${movePct(positionMove(p, price))}` : ''}`
}

/** The prices joined: "45,235", "45,235 and 44,000", "45,235, 44,000 and 43,100". */
function prices(list: readonly number[]): string {
  const s = list.map(fmtPrice)
  return s.length <= 1 ? (s[0] ?? '') : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}`
}

/** The stop and take profit words: "Your stop 45,235 · your take profit 49,005.", "No resting stop on it." */
export function ordersWords(p: Position): string {
  const stop = p.stops.length === 0 ? 'No resting stop on it.' : `Your ${p.stops.length === 1 ? 'stop' : 'stops'} ${prices(p.stops)}`
  const take = p.takes.length === 0 ? '' : `${p.takes.length === 1 ? 'take profit' : 'take profits'} ${prices(p.takes)}`
  if (p.stops.length === 0) return take ? `${stop} Your ${take}.` : stop
  return take ? `${stop} · your ${take}.` : `${stop}.`
}

/**
 * The position in words, for Claude and the chart read: "Your BTC long: 0.25 BTC from 47,120, now 47,690 (+1.2%,
 * +$142). Liquidation 41,200, 13.6% away. Your stop 45,235 · your take profit 49,005. Read from Hyperliquid for
 * 0x12ab…9f3c; the address never goes to DaviddTech. The desk never places or changes orders." With none: "No open BTC
 * position for 0x12ab…9f3c.", and the coins that have one.
 */
export function positionWords(p: Position | null, coin: string, price: number | null, wallet: string, others: readonly { coin: string; side: string }[] = []): string {
  const who = shortWallet(wallet)
  const tail = `Read from Hyperliquid for ${who}; the address never goes to DaviddTech. The desk never places or changes orders.`
  if (!p) {
    const rest = others.filter(o => !sameCoin(o.coin, coin))
    const open = rest.length > 0 ? ` Open now: ${rest.slice(0, 6).map(o => `${nameOf(o.coin)} ${o.side}`).join(', ')}.` : ''
    return `No open ${nameOf(coin)} position for ${who}.${open} ${tail}`
  }
  const name = nameOf(p.coin)
  const hasPrice = price !== null && price > 0
  const pnl = hasPrice ? (p.side === 'long' ? 1 : -1) * (price - p.entry) * p.size : p.pnl
  const now = hasPrice ? `, now ${fmtPrice(price)} (${movePct(positionMove(p, price))}${pnl !== null ? `, ${usd(pnl)}` : ''})` : pnl !== null ? ` (${usd(pnl)})` : ''
  const liq =
    p.liquidation === null
      ? 'No liquidation price from Hyperliquid.'
      : `Liquidation ${fmtPrice(p.liquidation)}${hasPrice ? `, ${((Math.abs(price - p.liquidation) * 100) / price).toFixed(1)}% away` : ''}.`
  return `Your ${name} ${p.side}: ${sizeText(p.size)} ${name} from ${fmtPrice(p.entry)}${now}. ${liq} ${ordersWords(p)} ${tail}`
}

/** The look the chart draws for a position, opened at `from` (null when not known). */
export function lookOf(p: Position, from: number | null): PositionLook {
  return { side: p.side, entry: p.entry, stops: p.stops, takes: p.takes, liquidation: p.liquidation, from }
}

/**
 * A position's identity for its open time: wallet, coin and side, so an add or a partial close keeps it. Another coin or
 * side is another position; one closed and opened again is told apart by the reads (see isSamePosition).
 */
export function positionKey(wallet: string, p: { coin: string; side: 'long' | 'short' }): string {
  return `${wallet}|${p.coin}|${p.side}`
}

/**
 * Whether a position read now is the one read before at the same key: more size (an add) or the same entry (a partial
 * close keeps the entry) is the same; an entry moved without more size is one closed and opened again.
 */
export function isSamePosition(was: { size: number; entry: number }, p: { size: number; entry: number }): boolean {
  return p.entry === was.entry || p.size > was.size
}
