// The member's open trades as one list of rows (1.5.7, stream P): one order and one numbering for the pane, the terminal's
// digits and the reply. What a row says stands in hooks/openwords.ts. Pure: no `$`, no read, no clock.
//
// Two rules hold everywhere here. A stop is what the reads behind OpenTrade.stop and the program's own file say; a missing
// stop order is never turned into "no stop" in this file. And every resting order is a cell of a row or is counted.

import { INTERVALS } from './data'
import { troubleShort, SOURCES } from './kinds'
import type { SourceName } from './kinds'
import { ALIASES, nameOf, norm } from './markets'
import { OWN, PLAY, programStop, rowId } from './opentypes'
import type { LiveOpen, LiveState, LiveView, OpenList, OpenOrder, OpenTrade, Prices, Row, StopState } from './opentypes'
import { positionMove } from './position'

/** Rows the full list shows at most; the rest is one line that names what to ask. */
export const FULL_ROWS = 12
/** Two times of the program's file this close are one trade (its row in `trades` and its open one). */
const SAME_TRADE_MS = 5_000

const known = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
const priceIn = (prices: Prices, coin: string): number | null => (Object.hasOwn(prices, coin) ? known(prices[coin]) : null)
const closingSide = (side: 'long' | 'short') => (side === 'long' ? 'A' : 'B')

// ---- orders --------------------------------------------------------------------------------------------------------

/** The price an order works at: its trigger, else its limit; null when the answer gave none. */
export const orderPrice = (o: OpenOrder): number | null => known(o.trigger) ?? known(o.limit)

/** Which way an order would go when it fills: Hyperliquid's "B" opens or adds to a long, "A" to a short. */
export const orderSide = (o: OpenOrder): 'long' | 'short' | null => (o.side === 'B' ? 'long' : o.side === 'A' ? 'short' : null)

/** A plain limit order that can only close the trade. */
export const isClosingLimit = (o: OpenOrder, side: 'long' | 'short'): boolean => !o.isTrigger && o.isReduceOnly && o.side === closingSide(side) && o.kind !== 'stop' && o.kind !== 'take'

/**
 * Whether an order takes the trade's profit: a take profit order, or a plain limit order that can only close it (the
 * reader calls that one 'other') at the entry's price or better. One at a worse price than the entry closes at a loss,
 * so it is counted and named as what it is: a closing order.
 */
export function isTakeOrder(o: OpenOrder, side: 'long' | 'short', entry: number | null): boolean {
  const px = orderPrice(o)
  if (px === null) return false
  if (o.kind === 'take') return true
  return isClosingLimit(o, side) && (entry === null || (side === 'long' ? px >= entry : px <= entry))
}

/** The trade's take profits, the one reached before the others in front. */
export function takesOf(row: Pick<Row, 'side' | 'entry' | 'orders'>): OpenOrder[] {
  const side = row.side
  if (side === null) return []
  const s = side === 'long' ? 1 : -1
  return row.orders.filter(o => isTakeOrder(o, side, row.entry)).sort((a, b) => s * ((orderPrice(a) ?? 0) - (orderPrice(b) ?? 0)))
}

/** The trade's stop orders, the one reached before the others in front: a long's highest, a short's lowest. */
export function stopsOf(row: Pick<Row, 'side' | 'orders'>): OpenOrder[] {
  const s = row.side === 'short' ? 1 : -1
  return row.orders.filter(o => o.kind === 'stop' && orderPrice(o) !== null).sort((a, b) => s * ((orderPrice(a) ?? 0) - (orderPrice(b) ?? 0)))
}

/**
 * How many of the trade's resting stop orders its stop cell stands for; the others are counted ("+1 order"). A stop that
 * could not be read stands for every stop order still at hand: those are of an older read, and "stop not read" beside
 * "stop 178.00" would say two things at once.
 */
export function stopsSaid(stop: StopState | null, orders: readonly OpenOrder[]): number {
  if (stop === null || (stop.is !== 'stop' && stop.is !== 'part' && stop.is !== 'check' && stop.is !== 'unread')) return 0
  const held = orders.filter(o => o.kind === 'stop' && orderPrice(o) !== null).length
  return stop.is === 'unread' ? held : Math.min(stop.count, held)
}

// ---- rows ----------------------------------------------------------------------------------------------------------

function tradeRow(t: OpenTrade, orders: OpenOrder[], prices: Prices): Row {
  const entry = known(t.entry)
  const size = known(t.size)
  const price = priceIn(prices, t.coin)
  // The result of now belongs to a trade the last read saw: an older row says none.
  const isNow = t.state === 'open' && t.isOld !== true
  const move = isNow && price !== null && entry !== null ? positionMove({ side: t.side, entry }, price) : null
  const money = move !== null && price !== null && entry !== null && size !== null ? (t.side === 'long' ? 1 : -1) * (price - entry) * size : null
  const takes = takesOf({ side: t.side, entry, orders })
  const take = takes[0] === undefined ? null : { px: orderPrice(takes[0]) as number, count: takes.length }
  const stop = t.state === 'closed' ? null : t.stop
  return {
    kind: 'trade',
    id: rowId(OWN, t.coin, t.side),
    no: 0,
    account: OWN,
    coin: t.coin,
    interval: null,
    side: t.side,
    size,
    entry,
    state: t.state,
    end: t.state === 'closed' ? (t.end ?? null) : null,
    isOld: t.isOld === true,
    stop,
    take,
    more: orders.length - stopsSaid(stop, orders) - (take ? 1 : 0),
    orders,
    liquidation: known(t.liquidation),
    price,
    move,
    money,
    isAbout: false,
    since: known(t.since),
    endsBy: null,
    program: null,
  }
}

const BLANK: Omit<Row, 'kind' | 'id' | 'coin' | 'account'> = { no: 0, interval: null, side: null, size: null, entry: null, state: 'open', end: null, isOld: false, stop: null, take: null, more: 0, orders: [], liquidation: null, price: null, move: null, money: null, isAbout: false, since: null, endsBy: null, program: null }

/** A coin with resting orders and no open trade: one row, however many orders; its side when they all go one way. */
function ordersRow(coin: string, orders: OpenOrder[], prices: Prices): Row {
  const price = priceIn(prices, coin)
  // Nearest to the price in front; one without a price behind all others.
  const far = (o: OpenOrder) => (price === null ? 0 : Math.abs((orderPrice(o) ?? Number.MAX_VALUE) - price))
  const sides = new Set(orders.map(orderSide))
  return { ...BLANK, kind: 'orders', id: rowId(OWN, coin, null), account: OWN, coin, side: sides.size === 1 ? (orderSide(orders[0] as OpenOrder) ?? null) : null, orders: [...orders].sort((a, b) => far(a) - far(b)), price }
}

/** The program's open trade was made by the member's own hand: then the rule's hold does not end it. */
const isByHand = (s: LiveState, p: LiveOpen): boolean => s.trades.some(x => !x.close && x.isByHand && Math.abs(x.at - p.at) < SAME_TRADE_MS)

/**
 * When the rule ends the trade at the latest: at the close of the hold's last candle, counted from the one the entry was
 * judged on (`t`). Held against the program's own trades: with hold 3 on 1m they went out 4 minutes after `t`.
 */
function endOf(s: LiveState, p: LiveOpen): number | null {
  const step = INTERVALS[s.rule.interval]
  if (s.rule.hold === null || step === undefined || isByHand(s, p)) return null
  return p.t + (s.rule.hold + 1) * step
}

/** The program's one row: its trade while one is open, else that it waits, has trouble, or is not running. */
function programRow(v: LiveView, prices: Prices): Row {
  const s = v.state
  const p = s.open
  const coin = s.rule.coin
  const price = priceIn(prices, coin)
  const base: Row = { ...BLANK, kind: p ? 'trade' : 'program', id: rowId(PLAY, coin, p?.side ?? null), account: PLAY, coin, interval: s.rule.interval, stop: programStop(v), price, program: v }
  if (!p) return base
  const entry = known(p.entry)
  // Only the practice account trades at the prices this desk shows. The file's own flag says so for the test exchange
  // too, whose prices differ by cents, so it is not asked.
  const isAbout = s.venue !== 'practice'
  const take = known(p.take)
  return {
    ...base,
    side: p.side,
    size: known(p.size),
    entry,
    take: take !== null && (p.isTakeResting || s.venue === 'practice') ? { px: take, count: 1 } : null,
    move: v.isRunning && price !== null && entry !== null ? positionMove({ side: p.side, entry }, price) : null,
    isAbout,
    since: known(p.at),
    endsBy: endOf(s, p),
  }
}

/** Largest first by size x entry (it stands still while the price moves, so rows do not jump), then by name. */
const byWorth = (a: OpenTrade, b: OpenTrade): number => {
  const worth = (t: OpenTrade) => (known(t.size) ?? 0) * (known(t.entry) ?? 0)
  const byName = nameOf(a.coin) < nameOf(b.coin) ? -1 : nameOf(a.coin) > nameOf(b.coin) ? 1 : 0
  return worth(b) - worth(a) || byName || (a.side === b.side ? 0 : a.side === 'long' ? -1 : 1)
}

/**
 * The rows of the Open trades list in their one order, numbered from 1: the member's own trades, largest first; the coins
 * with orders and no trade, by name; the program's row; and, when `others` resting orders are on markets the desk has no
 * chart for, one line that counts them (number 0: it opens nothing). Trades that closed a moment ago, or are not in the
 * last read, come inside `positions` and keep their place. `prices`: the chart's last close for its coin, else the mark.
 */
export function openRows(positions: readonly OpenTrade[], orders: readonly OpenOrder[], program: LiveView | null, prices: Prices, others = 0): Row[] {
  const trades = [...positions].sort(byWorth)
  // An order belongs to the trade of its very coin ("SPX" is a coin, "xyz:SPX" a market: the reader gives full names), to
  // the open one when the trade it was turned from is still being checked. A trade that closed has none: what still rests
  // there is a row of its own.
  const live = trades.filter(t => t.state !== 'closed')
  const byTrade = new Map<OpenTrade, OpenOrder[]>()
  const byCoin = new Map<string, OpenOrder[]>()
  for (const o of orders) {
    const t = live.find(x => x.coin === o.coin && x.state === 'open') ?? live.find(x => x.coin === o.coin)
    if (t) byTrade.set(t, [...(byTrade.get(t) ?? []), o])
    else byCoin.set(o.coin, [...(byCoin.get(o.coin) ?? []), o])
  }
  const rows = [
    ...trades.map(t => tradeRow(t, byTrade.get(t) ?? [], prices)),
    ...[...byCoin].sort(([a], [b]) => (nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : 0)).map(([coin, list]) => ordersRow(coin, list, prices)),
    ...(program ? [programRow(program, prices)] : []),
  ].map((r, i): Row => ({ ...r, no: i + 1 }))
  return others > 0 ? [...rows, { ...BLANK, kind: 'others', id: rowId(OWN, '', null), account: OWN, coin: '', more: others }] : rows
}

/**
 * The rows of the structure atom (R2 writes it), the program's state and the prices of now: what every pane draws. A trade
 * says itself that it is of an older read; a row of orders alone is one when either of the two reads failed.
 */
export function listRows(list: OpenList | null, program: LiveView | null, prices: Prices): Row[] {
  const rows = openRows(list?.trades ?? [], list?.resting ?? [], program, prices, list?.others ?? 0)
  const isFailed = list !== null && (list.positions.state === 'failed' || list.orders.state === 'failed')
  return isFailed ? rows.map(r => (r.kind === 'orders' || r.kind === 'others' ? { ...r, isOld: true } : r)) : rows
}

// ---- which rows show -----------------------------------------------------------------------------------------------

/** The member's own open trade with no stop, or with one to check: it stays in view when rows are cut. */
export const isToLook = (r: Row): boolean => r.account !== PLAY && r.state === 'open' && (r.stop?.is === 'none' || r.stop?.is === 'check')

/**
 * The rows that show when `max` fit: those with no stop stay, then those with a stop to check, then the others from the
 * top; in the list's own order, each with its own number. `hidden` is what "+3 more" says: rows, so the line that counts
 * orders without a chart goes before any of them and is counted only when nothing else is hidden.
 */
export function cutRows(rows: readonly Row[], max: number): { shown: Row[]; hidden: number } {
  const room = Math.max(0, Math.floor(max))
  if (rows.length <= room) return { shown: [...rows], hidden: 0 }
  const rank = (r: Row) => (!isToLook(r) ? 2 : r.stop?.is === 'none' ? 0 : 1)
  const own = rows.filter(r => r.kind !== 'others')
  const kept = new Set([0, 1, 2].flatMap(k => own.filter(r => rank(r) === k)).slice(0, room))
  return { shown: own.filter(r => kept.has(r)), hidden: Math.max(1, own.length - kept.size) }
}

// ---- the numbers last shown or said --------------------------------------------------------------------------------

/** A row by name: "BTC short", "HYPE", "ETH long play". */
export const rowName = (r: Pick<Row, 'coin' | 'side' | 'account' | 'kind'>): string => [nameOf(r.coin), r.kind === 'trade' && r.side !== null ? r.side : '', r.account].filter(x => x !== '').join(' ')

/** One number of the list the member last saw, or the AI last said. */
export type SaidRow = { no: number; id: string; name: string }

/** The list to keep when rows were shown or said, so that "open 3" means the 3 the member read, also a minute later. */
export const saidRows = (rows: readonly Row[]): SaidRow[] => rows.filter(r => r.no > 0).map(r => ({ no: r.no, id: r.id, name: rowName(r) }))

/** What a coin or a number names: a row, one that is not in the list any more, or nothing the list knows. */
export type FoundRow = { is: 'row'; row: Row } | { is: 'gone'; name: string } | { is: 'unknown'; word: string }

/**
 * The row for what was typed or said: a number of the list last shown or said (`said`; none yet: of the list now), a coin
 * ("BTC", "gold"), with its side or "play" when there are two ("ETH play", "eth short"). A coin alone means the member's
 * own trade before the play one. A number never slides to another trade: when its trade is gone, that is the answer.
 */
export function findRow(rows: readonly Row[], said: readonly SaidRow[], word: string | number): FoundRow {
  const text = String(word).trim()
  const no = /^#?(\d{1,3})\.?$/.exec(text)?.[1]
  if (no !== undefined) {
    const was = (said.length > 0 ? said : saidRows(rows)).find(x => x.no === Number(no))
    if (!was) return { is: 'unknown', word: text }
    const [account, coin] = was.id.split('|')
    // The program keeps one row through all its trades; one of the member's own is that very trade or none.
    const row = rows.find(r => r.id === was.id) ?? (account === PLAY ? rows.find(r => r.account === PLAY && r.coin === coin) : undefined)
    return row ? { is: 'row', row } : { is: 'gone', name: was.name }
  }
  const words = text.toLowerCase().split(/\s+/)
  const isPlay = words.includes(PLAY)
  const side = words.find(w => w === 'long' || w === 'short') ?? null
  const coin = norm(words.filter(w => w !== PLAY && w !== 'long' && w !== 'short').join(''))
  const isCoin = (c: string) => c !== '' && (coin === '' ? isPlay : norm(c) === coin || norm(nameOf(c)) === coin || norm(c.slice(c.indexOf(':') + 1)) === coin || ALIASES[coin] === c)
  const rank = (r: Row) => (r.account === PLAY ? 4 : r.kind === 'orders' ? 3 : r.state === 'open' ? 0 : r.state === 'checking' ? 1 : 2)
  const hit = rows
    .filter(r => r.no > 0 && isCoin(r.coin) && (!isPlay || r.account === PLAY) && (side === null || r.side === side))
    .sort((a, b) => rank(a) - rank(b))[0]
  if (hit) return { is: 'row', row: hit }
  const was = said.find(x => {
    const [account, c, s] = x.id.split('|')
    return isCoin(c ?? '') && (!isPlay || account === PLAY) && (side === null || s === side)
  })
  return was ? { is: 'gone', name: was.name } : { is: 'unknown', word: text }
}

// ---- the program's trouble -----------------------------------------------------------------------------------------

/** What is wrong with the program now, in a few words ("order not answered"); '' while nothing is, or while it does not run. */
export function programTrouble(v: LiveView | null): string {
  if (!v || !v.isRunning) return ''
  const s = v.state
  if (s.status === 'error') {
    const said = /\bTrouble: (.+)$/.exec(s.note)?.[1] ?? s.note
    return said.trim().replace(/[.\s]+$/, '') || 'something is wrong'
  }
  const t = s.health?.troubles[0]
  return t ? troubleShort(t.kind, Object.hasOwn(SOURCES, t.source) ? (t.source as SourceName) : 'program') : ''
}
