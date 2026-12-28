// Your trades on the chart: a public Hyperliquid wallet's fills (read straight from Hyperliquid by this PC; the
// address never goes to DaviddTech), turned into round trips, pinned, and graded: net after fees, the share that
// made money, how long they ran, and next to the TradingView alerts: which alerts were taken, how late, and what the
// skipped ones did. Under 10 cases there are no numbers. Pure: no `$`.

import type { Candle } from '../types'
import { INTERVALS } from './data'
import { day, pct, spread, wilson, MIN_CASES } from './history'
import type { TvAlert } from './live'
import { actedAt, alertInterval, isBefore } from './live'
import { readRows } from './shape'
import type { Answer } from './shape'

/** Purple that reads on the dark and the light panel alike (about 3.5:1 or more on both). */
export const TRADE_INK = '#ab47bc'
export const TRADE_LAYER = 'trades'
/** How far back the desk reads fills. */
export const FILLS_DAYS = 90
/** An alert counts as taken when a trip opens its way within this many of its candles. */
export const TAKEN_WITHIN = 3

/**
 * One fill. The last six are kept when Hyperliquid sends them (1.5.6, for the 1:1 read): `oid` the order, `tid` the
 * trade (one per fill in a 1:1 read; an aggregated row carries the tid of one of the fills it joins), `hash` the
 * transaction, `builderFee` (absent when 0; `fee` already holds it), `crossed` (true: it took from the book), `feeToken`.
 * `liquidation` (1.5.7) comes with a fill of a liquidation, also to the other side of it: `liquidatedUser` says whose.
 */
export type Fill = { coin: string; px: number; sz: number; side: 'B' | 'A'; time: number; start: number; dir: string; closedPnl: number; fee: number; oid?: number; tid?: number; hash?: string; builderFee?: number; crossed?: boolean; feeToken?: string; liquidation?: { liquidatedUser: string; markPx: number | null; method: string } }

/** `size` is all that was ever added to the trip; `left`, on a trip still open, is what is still open of it. */
export type Trip = { coin: string; side: 'long' | 'short'; open: number; close: number | null; entry: number; exit: number | null; size: number; net: number; fees: number; fills: number; left?: number }

/** A fill on a position opened before the fills read: an add, or a close with what it realised (before fees). */
export type OlderFill = { coin: string; time: number; isClose: boolean; pnl: number }

/** A 0x address, 40 hex digits; null if it isn't one. */
export function walletOf(text: string): string | null {
  const m = /\b0x[0-9a-fA-F]{40}\b/.exec(text)
  return m ? m[0].toLowerCase() : null
}

/** "0x12ab…9f3c": how the desk shows an address. */
export const shortWallet = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`

/**
 * The request body for one window of fills. `aggregate` true (the trips' read): the parts of one order filled at one
 * moment come as one row; false (the 1:1 read): one row per fill. The two kinds of rows never go in one list.
 */
export function fillsRequest(user: string, startTime: number, endTime: number, aggregate = true) {
  return { type: 'userFillsByTime', user, startTime, endTime, aggregateByTime: aggregate }
}

const num = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN)

/** Whose liquidation a fill was, when it says so; undefined for any other fill. */
function liquidationOf(v: unknown): Fill['liquidation'] {
  if (typeof v !== 'object' || v === null) return undefined
  const o = v as Record<string, unknown>
  const px = num(o.markPx)
  return { liquidatedUser: typeof o.liquidatedUser === 'string' ? o.liquidatedUser.toLowerCase() : '', markPx: Number.isFinite(px) ? px : null, method: typeof o.method === 'string' ? o.method : '' }
}

const FILL_FIELDS = ['coin', 'px', 'sz', 'side', 'time', 'startPosition', 'closedPnl', 'fee', 'oid']

const fillRow = (x: unknown): Fill | null | 'skip' => {
  const o = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>
  if (typeof o.coin !== 'string' || o.coin === '') return null
  if (o.coin.startsWith('@') || o.coin.includes('/')) return 'skip'
  return o.side === 'A' || o.side === 'B' ? (parseFills([o])[0] ?? null) : null
}

/**
 * The fills of a short window, where one odd row of two would make the whole answer unreadable and hold back the good
 * one beside it: those that can be read, and how many cannot. Null when none can.
 */
export function someFillsIn(raw: unknown): { fills: Fill[]; dropped: number } | null {
  if (!Array.isArray(raw)) return null
  const rows = raw.map(fillRow)
  const fills = rows.filter((r): r is Fill => r !== null && r !== 'skip').sort((a, b) => a.time - b.time)
  return fills.length > 0 ? { fills, dropped: rows.filter(r => r === null).length } : null
}

/**
 * The same answer read as one that may say "could not be read" (hooks/shape.ts): a spot fill is not asked for, a row
 * without its side, price, size, time or the position before it cannot be read. Oldest first.
 */
export function fillsIn(raw: unknown): Answer<Fill> {
  const got = readRows<Fill>('hyperliquid.fills', raw, fillRow, FILL_FIELDS)
  return got.is === 'rows' ? { ...got, rows: got.rows.sort((a, b) => a.time - b.time) } : got
}

/** Perp fills from Hyperliquid's answer (spot fills, "@107" or "PURR/USDC", are left out), oldest first. */
export function parseFills(raw: unknown): Fill[] {
  if (!Array.isArray(raw)) return []
  const out: Fill[] = []
  for (const x of raw) {
    const o = (x ?? {}) as Record<string, unknown>
    const coin = typeof o.coin === 'string' ? o.coin : ''
    if (!coin || coin.startsWith('@') || coin.includes('/')) continue
    const f: Fill = { coin, px: num(o.px), sz: num(o.sz), side: o.side === 'A' ? 'A' : 'B', time: num(o.time), start: num(o.startPosition), dir: typeof o.dir === 'string' ? o.dir : '', closedPnl: num(o.closedPnl), fee: num(o.fee) }
    if (![f.px, f.sz, f.time, f.start].every(Number.isFinite) || f.px <= 0 || f.sz <= 0) continue
    if (!Number.isFinite(f.closedPnl)) f.closedPnl = 0
    if (!Number.isFinite(f.fee)) f.fee = 0
    // Kept only when sent; an id that is not a whole number JavaScript holds exactly is left out (it could match another).
    const oid = num(o.oid)
    const tid = num(o.tid)
    const builderFee = num(o.builderFee)
    if (Number.isSafeInteger(oid)) f.oid = oid
    if (Number.isSafeInteger(tid)) f.tid = tid
    if (typeof o.hash === 'string' && o.hash !== '') f.hash = o.hash
    if (o.builderFee !== undefined && o.builderFee !== null && Number.isFinite(builderFee)) f.builderFee = builderFee
    if (typeof o.crossed === 'boolean') f.crossed = o.crossed
    if (typeof o.feeToken === 'string' && o.feeToken !== '') f.feeToken = o.feeToken
    const liquidation = liquidationOf(o.liquidation)
    if (liquidation) f.liquidation = liquidation
    out.push(f)
  }
  return out.sort((a, b) => a.time - b.time)
}

/**
 * Fills joined to the kept ones with no repeats. Two rows that both carry a trade id are the same fill when the id and
 * side match (both sides of one trade share an id); otherwise when coin, time, side, price and size match. Only fresh
 * rows are checked against the kept ones, as before 1.5.6. The newest 10,000 stay.
 */
export function keepFills(kept: readonly Fill[], fresh: readonly Fill[]): Fill[] {
  const value = (f: Fill) => `${f.coin}|${f.time}|${f.side}|${f.px}|${f.sz}`
  const trade = (f: Fill) => `${f.tid}|${f.side}`
  const tids = new Set<string>()
  const values = new Set<string>()
  const untagged = new Set<string>()
  for (const f of kept) {
    values.add(value(f))
    if (f.tid === undefined) untagged.add(value(f))
    else tids.add(trade(f))
  }
  const isRepeat = (f: Fill) => (f.tid === undefined ? values.has(value(f)) : tids.has(trade(f)) || untagged.has(value(f)))
  return [...kept, ...fresh.filter(f => !isRepeat(f))].sort((a, b) => a.time - b.time).slice(-10_000)
}

/**
 * Round trips per coin: a trip opens when the position leaves zero and ends when it is back at zero; a fill that
 * flips the position ends one trip and opens the next (its fee split by size). Net = closed PnL minus fees; funding is
 * not in fills and not counted. A trip still open has close null. The first fills of a coin may start mid-position
 * (startPosition not zero): that part is left out, as its opening is older than the window read, and put in `older`.
 */
export function roundTrips(fills: readonly Fill[], older: OlderFill[] = []): Trip[] {
  const byCoin = new Map<string, Fill[]>()
  for (const f of fills) {
    const list = byCoin.get(f.coin)
    if (list) list.push(f)
    else byCoin.set(f.coin, [f])
  }
  const trips: Trip[] = []
  const flat = (x: number) => Math.abs(x) < 1e-12
  const open = (coin: string, f: Fill, size: number, side: 'long' | 'short', feeShare: number): Trip => ({ coin, side, open: f.time, close: null, entry: f.px, exit: null, size, net: -f.fee * feeShare, fees: f.fee * feeShare, fills: 1 })
  for (const [coin, list] of byCoin) {
    let cur: Trip | null = null
    // The exit is the size-weighted price of the closing fills, as the entry is of the opening ones.
    let outSz = 0
    let outPx = 0
    let held = 0
    for (const f of list) {
      const start = f.start
      const signed = f.side === 'B' ? f.sz : -f.sz
      const after = start + signed
      held = Math.abs(after)
      // Hyperliquid's startPosition is the truth: a trip that doesn't match it had fills outside the window.
      if (cur && (flat(start) || Math.sign(start) !== (cur.side === 'long' ? 1 : -1))) cur = null
      if (flat(start)) {
        cur = open(coin, f, Math.abs(after), after > 0 ? 'long' : 'short', 1)
        outSz = 0
        outPx = 0
        continue
      }
      const crosses = !flat(after) && Math.sign(after) !== Math.sign(start)
      const adds = Math.sign(signed) === Math.sign(start)
      const closeShare = crosses ? Math.abs(start) / f.sz : 1
      if (cur) {
        cur.fills++
        cur.net += f.closedPnl - f.fee * closeShare
        cur.fees += f.fee * closeShare
        if (adds) {
          cur.entry = (cur.entry * cur.size + f.px * f.sz) / (cur.size + f.sz)
          cur.size += f.sz
        } else {
          const q = Math.min(f.sz, Math.abs(start))
          outSz += q
          outPx += f.px * q
        }
        if (flat(after) || crosses) {
          cur.close = f.time
          cur.exit = outSz > 0 ? outPx / outSz : f.px
          trips.push(cur)
          cur = null
        }
      } else older.push({ coin, time: f.time, isClose: !adds, pnl: f.closedPnl })
      if (crosses) {
        cur = open(coin, f, Math.abs(after), after > 0 ? 'long' : 'short', 1 - closeShare)
        outSz = 0
        outPx = 0
      }
    }
    if (cur) trips.push({ ...cur, left: held })
  }
  return trips.sort((a, b) => a.open - b.open)
}

/** The fills roundTrips leaves out: on a position opened before the first fill read, until it is flat or flips. */
export function olderFills(fills: readonly Fill[]): OlderFill[] {
  const older: OlderFill[] = []
  roundTrips(fills, older)
  return older
}

/** Those fills in one line, per coin; `when` is what they were opened before ("these 90 days"). '' when there are none. */
export function olderText(older: readonly OlderFill[], when: string): string {
  if (older.length === 0) return ''
  const coins = new Map<string, OlderFill[]>()
  for (const x of older) {
    const list = coins.get(x.coin)
    if (list) list.push(x)
    else coins.set(x.coin, [x])
  }
  const rows = [...coins.entries()].sort((a, b) => b[1].length - a[1].length)
  const parts = rows.slice(0, 5).map(([coin, list]) => {
    const closes = list.filter(x => x.isClose)
    const adds = list.length - closes.length
    const words = [adds ? `${adds} add${adds === 1 ? '' : 's'}` : '', closes.length ? `${closes.length} close${closes.length === 1 ? '' : 's'}, realised ${usd(closes.reduce((a, x) => a + x.pnl, 0))} before fees` : '']
    return `${coin} ${words.filter(x => x !== '').join(' and ')}`
  })
  if (rows.length > 5) parts.push(`${rows.length - 5} more coin${rows.length === 6 ? '' : 's'}`)
  return `On positions opened before ${when}, so not counted here: ${parts.join(' · ')}.`
}

/** The size still open of a trip in words ("1.00"), when it is open and not the whole of it; else null. */
const leftOf = (t: Trip) => (t.close === null && t.left !== undefined && round(t.left) !== round(t.size) ? round(t.left) : null)

/** Pins for one coin: ▲ a long opening, ▼ a short opening, • a close at its price. The newest `max`. */
export function tripPins(trips: readonly Trip[], coin: string, max = 200): { t: number; dir: 'up' | 'down' | 'dot'; price?: number; label: string }[] {
  const out: { t: number; dir: 'up' | 'down' | 'dot'; price?: number; label: string }[] = []
  for (const tr of trips) {
    if (tr.coin !== coin) continue
    out.push({ t: tr.open, dir: tr.side === 'long' ? 'up' : 'down', label: leftOf(tr) ? `${tr.side} ${leftOf(tr)} open` : `${tr.side} ${round(tr.size)}` })
    if (tr.close !== null && tr.exit !== null) out.push({ t: tr.close, dir: 'dot', price: tr.exit, label: `${tr.net >= 0 ? '+' : '-'}$${Math.abs(tr.net).toFixed(0)}` })
  }
  return out.sort((a, b) => a.t - b.t).slice(-max)
}

const round = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 1 ? x.toFixed(2) : x.toPrecision(3))
const share = (x: number) => `${Math.round(x * 100)}%`
const usd = (x: number) => `${x >= 0 ? '+' : '-'}$${Math.abs(x).toLocaleString('en-US', { maximumFractionDigits: 0 })}`
const hours = (ms: number) => (ms >= 2 * 86_400_000 ? `${(ms / 86_400_000).toFixed(1)} days` : ms >= 3_600_000 ? `${(ms / 3_600_000).toFixed(1)} hours` : minutes(Math.round(ms / 60_000)))
const minutes = (m: number) => (m < 1 ? 'under a minute' : `${m} minute${m === 1 ? '' : 's'}`)

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const n = s.length
  if (n === 0) return NaN
  return n % 2 ? (s[(n - 1) / 2] as number) : ((s[n / 2 - 1] as number) + (s[n / 2] as number)) / 2
}

/** The trips in plain words: count, net, the share that made money (with its range), how long they ran, per coin. */
export function tripsText(trips: readonly Trip[], wallet: string, days: number, since?: string): string {
  const done = trips.filter(t => t.close !== null)
  const open = trips.length - done.length
  const head = `Trades of ${shortWallet(wallet)} ${since ? `since ${since}` : `over the last ${days} days`}: ${done.length} finished round trip${done.length === 1 ? '' : 's'}${open ? `, ${open} still open` : ''} (net = closed PnL after fees; funding not counted).`
  if (done.length < MIN_CASES) return `${head}\nUnder ${MIN_CASES} finished trips: no numbers yet.`
  const net = done.reduce((a, t) => a + t.net, 0)
  const fees = done.reduce((a, t) => a + t.fees, 0)
  const won = done.filter(t => t.net > 0).length
  const [lo, hi] = wilson(won, done.length)
  const lines = [head, `Net ${usd(net)} (fees ${usd(-fees)}). Made money ${share(won / done.length)} of the time [${share(lo)}–${share(hi)}]. Median time in a trade ${hours(median(done.map(t => (t.close as number) - t.open)))}.`]
  const coins = new Map<string, Trip[]>()
  for (const t of done) {
    const list = coins.get(t.coin)
    if (list) list.push(t)
    else coins.set(t.coin, [t])
  }
  const rows = [...coins.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 6)
  for (const [coin, list] of rows) {
    const w = list.filter(t => t.net > 0).length
    const n = list.reduce((a, t) => a + t.net, 0)
    lines.push(`- ${coin}: ${list.length} trip${list.length === 1 ? '' : 's'}, net ${usd(n)}${list.length >= MIN_CASES ? `, made money ${share(w / list.length)}` : ''}`)
  }
  const longs = done.filter(t => t.side === 'long')
  const shorts = done.filter(t => t.side === 'short')
  if (longs.length >= MIN_CASES && shorts.length >= MIN_CASES)
    lines.push(`Longs: net ${usd(longs.reduce((a, t) => a + t.net, 0))}, made money ${share(longs.filter(t => t.net > 0).length / longs.length)}. Shorts: net ${usd(shorts.reduce((a, t) => a + t.net, 0))}, made money ${share(shorts.filter(t => t.net > 0).length / shorts.length)}.`)
  return lines.join('\n')
}

const DAY = 86_400_000
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** A window's length in whole days, 1 to FILLS_DAYS; null when it is not a number. */
export function clampDays(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? Math.min(FILLS_DAYS, Math.max(1, Math.round(n))) : null
}

/** The window typed after /lab-trades: "week" (7), "month" (30), "3 days", "3d" or "today", also as "last week" or "the past 3 days"; null when the words are not one. */
export function daysOf(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/^(?:the\s+)?(?:this|last|past)\s+/, '')
  if (t === 'today' || t === 'day') return 1
  if (t === 'week') return 7
  if (t === 'month') return 30
  const m = /^(\d{1,4})\s*(?:d|days?)$/.exec(t)
  return m ? clampDays(Number(m[1])) : null
}

/** The round trips that closed from `from` to `to`, by close time; trips still open are left out. */
export function tripsIn(trips: readonly Trip[], from: number, to: number): Trip[] {
  return trips.filter(t => t.close !== null && t.close >= from && t.close <= to)
}

/** In UTC: "Tue" (with clock "Tue 09:00") within the 7 calendar days up to `end`, one of each weekday; else the date. */
function dayName(t: number, end: number, clock = false): string {
  const isRecent = t >= Math.floor(end / DAY) * DAY - 6 * DAY
  if (!isRecent) return clock ? day(t) : day(t).slice(0, 10)
  const name = WEEKDAYS[new Date(t).getUTCDay()] as string
  return clock ? `${name} ${day(t).slice(11)}` : name
}

/**
 * The trips closed in the last `days` days up to `end` (now, or bar replay's point), for "how did my week go?": count,
 * net after fees and the fees, the best and worst trip, per coin, the share that made money only from MIN_CASES trips,
 * and the trips still open. Each closed trip counts whole (its opening fee too), so nets and fees add up. `since` when
 * the read does not reach back to the window's start. `older` is olderText's line for the window, if any.
 */
export function windowText(trips: readonly Trip[], wallet: string, days: number, end: number, since?: string, older = ''): string {
  const span = since ? `since ${since}` : days === 1 ? 'in the last day' : `in the last ${days} days`
  const done = tripsIn(trips, end - days * DAY, end)
  const open = trips.filter(t => t.close === null)
  const count = (n: number) => `${n} trip${n === 1 ? '' : 's'}`
  const netOf = (list: readonly Trip[]) => list.reduce((a, t) => a + t.net, 0)
  const lines: string[] = []
  if (done.length === 0) lines.push(older === '' ? `No trades closed ${span}.` : `No round trip finished ${span}.`)
  else {
    const fees = done.reduce((a, t) => a + t.fees, 0)
    lines.push(`Trades of ${shortWallet(wallet)} closed ${span}: ${done.length} round trip${done.length === 1 ? '' : 's'}, net ${usd(netOf(done))} after fees (fees ${usd(-fees)}); funding not counted.`)
    const tag = (t: Trip) => `${t.coin} ${t.side} ${usd(t.net)} (${dayName(t.close as number, end)})`
    const best = done.reduce((a, t) => (t.net > a.net ? t : a))
    const worst = done.reduce((a, t) => (t.net < a.net ? t : a))
    lines.push(done.length === 1 ? `Only trip: ${tag(best)}.` : `Best: ${tag(best)}. Worst: ${tag(worst)}.`)
    const coins = new Map<string, Trip[]>()
    for (const t of done) {
      const list = coins.get(t.coin)
      if (list) list.push(t)
      else coins.set(t.coin, [t])
    }
    if (coins.size > 1) {
      const rows = [...coins.entries()].sort((a, b) => b[1].length - a[1].length)
      const parts = rows.slice(0, 6).map(([coin, list]) => `${coin} ${count(list.length)} ${usd(netOf(list))}`)
      const rest = rows.slice(6).flatMap(([, list]) => list)
      if (rest.length) parts.push(`${rows.length - 6} other coin${rows.length === 7 ? '' : 's'} ${count(rest.length)} ${usd(netOf(rest))}`)
      lines.push(`By coin: ${parts.join(' · ')}.`)
    }
    const won = done.filter(t => t.net > 0).length
    lines.push(done.length >= MIN_CASES ? `Made money: ${won} of ${done.length} trips (${share(won / done.length)}).` : `Under ${MIN_CASES} trips in this window, so no made-money share yet.`)
  }
  if (older !== '') lines.push(older)
  if (open.length) lines.push(`Still open: ${open.slice(0, 5).map(t => `${t.side} ${t.coin} since ${dayName(t.open, end, true)} UTC`).join(', ')}${open.length > 5 ? ` and ${open.length - 5} more` : ''}.`)
  return lines.join('\n')
}

export type Habit = { alert: TvAlert; trip: Trip | null; lagMs: number | null }

/** Each long or short alert on a coin you trade: taken (a trip opened its way within TAKEN_WITHIN of its candles) or skipped. */
export function alertHabits(alerts: readonly TvAlert[], trips: readonly Trip[], coinOf: (a: TvAlert) => string | null): Habit[] {
  const traded = new Set(trips.map(t => t.coin))
  const out: Habit[] = []
  for (const a of alerts) {
    if (a.side !== 'long' && a.side !== 'short') continue
    const coin = coinOf(a)
    if (!coin || !traded.has(coin)) continue
    const within = TAKEN_WITHIN * (INTERVALS[alertInterval(a)] ?? 3_600_000)
    const trip = trips.find(t => t.coin === coin && t.side === a.side && t.open >= a.at && t.open <= a.at + within) ?? null
    out.push({ alert: a, trip, lagMs: trip ? trip.open - a.at : null })
  }
  return out
}

/**
 * The alerts you took against the ones you skipped: how many, how late, and what each kind did 20 candles on (the
 * move in the alert's direction from `moveOf`, which reads the candles). One trade counts once: of several alerts it
 * answered, the first.
 */
export function habitsText(h: readonly Habit[], moveOf: (a: TvAlert) => number | null): string {
  if (h.length === 0) return 'No long or short TradingView alert on a coin this wallet trades yet.'
  const taken = h.filter(x => x.trip)
  const skipped = h.filter(x => !x.trip)
  const byTrip = new Map<Trip, Habit>()
  for (const x of taken) {
    const was = byTrip.get(x.trip as Trip)
    if (!was || x.alert.at < was.alert.at) byTrip.set(x.trip as Trip, x)
  }
  const once = [...byTrip.values()]
  const lines = [`Of ${h.length} long or short alerts on coins you trade, you took ${taken.length} and skipped ${skipped.length} (taken = a trip opened its way within ${TAKEN_WITHIN} of its candles).${once.length < taken.length ? ` The ${taken.length} taken led to ${once.length} trade${once.length === 1 ? '' : 's'}; below, each trade counts once.` : ''}`]
  if (once.length >= MIN_CASES) lines.push(`Median time from alert to your trade: ${hours(median(once.map(x => x.lagMs as number)))}.`)
  const mt = once.map(x => moveOf(x.alert)).filter((x): x is number => x !== null)
  const ms = skipped.map(x => moveOf(x.alert)).filter((x): x is number => x !== null)
  if (mt.length >= MIN_CASES && ms.length >= MIN_CASES) {
    const a = spread(mt)
    const b = spread(ms)
    lines.push(`20 candles on, in the alert's direction: taken ones median ${pct(a.median, 1)} (went its way ${share(a.up)}), skipped ones median ${pct(b.median, 1)} (${share(b.up)}).`)
  } else lines.push(`Taken vs skipped moves: ${mt.length} taken and ${ms.length} skipped graded so far; each side needs ${MIN_CASES}, so no numbers yet.`)
  const tripsTaken = once.map(x => x.trip as Trip).filter(t => t.close !== null)
  if (tripsTaken.length >= MIN_CASES) lines.push(`Trips that followed an alert: net ${usd(tripsTaken.reduce((s, t) => s + t.net, 0))}, made money ${share(tripsTaken.filter(t => t.net > 0).length / tripsTaken.length)}.`)
  return lines.join('\n')
}

/** The latest trips, newest first, one line each. */
export function tripList(trips: readonly Trip[], n = 8): string {
  return trips
    .slice(-n)
    .reverse()
    .map(t => `- ${day(t.open)} UTC · ${t.coin} ${t.side} ${round(t.size)} at ${t.entry.toPrecision(5)}${t.close !== null && t.exit !== null ? ` → ${t.exit.toPrecision(5)}, ${usd(t.net)}` : leftOf(t) ? ` · ${leftOf(t)} still open` : ' · open'}`)
    .join('\n')
}

/** The move 20 candles on from the first candle opening after the alert, in its direction (no funding: a quick read). */
export function moveAfter(a: TvAlert, candles: readonly Candle[], k = 20): number | null {
  const step = INTERVALS[alertInterval(a)] ?? 3_600_000
  if (isBefore(candles, a.at, step)) return null
  let i = actedAt(a, candles, step)
  if (i < 0 || i + k - 1 >= candles.length) return null
  const o = (candles[i] as Candle).o
  const c = (candles[i + k - 1] as Candle).c
  if (o <= 0) return null
  i = a.side === 'short' ? -1 : 1
  return i * (c / o - 1)
}
