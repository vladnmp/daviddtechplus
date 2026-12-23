// The plan check (1.5.6): a plan mark held against the wallet's real position and resting orders on Hyperliquid, read
// fresh: "Your BTC long matches your plan: …", or what differs, in plain words, with the time of the read. Also the
// "Resting orders" line of the position reply (every trigger on the position's closing side, with its size) and the
// entry filled in parts, from the 1:1 fills. It compares and says; nothing here acts on the exchange. Pure: no `$`.
//
// The rows are Hyperliquid's frontendOpenOrders shape (recorded 21 Dec 2026 from a public vault: coin, side, limitPx,
// sz, origSz, oid, orderType, isTrigger, triggerPx, triggerCondition, reduceOnly, isPositionTpsl, tif, cloid,
// children). That vault had plain limits only, so trigger rows are read as the documented shape and the app's own
// (position.ts): a position's own stop and take profit carry isPositionTpsl and size 0, meaning the whole position.
// The drawing keeps reading ordersOf (position.ts); a stop that is reduce-only or tied to the position reads the same
// in both.

import { fmtPrice } from './data'
import type { Fill } from './fills'
import { planSide } from './marks'
import { cmdOf, nameOf } from './markets'
import type { Position } from './position'
import { sameCoin } from './position'

/** An entry order or a fill this close to the plan's entry (0.1% of it) is at the entry. Chosen here, not Hyperliquid's. */
export const ENTRY_NEAR = 0.001
/** Two prices this close (0.01%) are the same price: Hyperliquid rounds a price to 5 significant figures. */
export const PRICE_SAME = 1e-4
/** Two sizes this close (a millionth) are the same size. */
export const SIZE_SAME = 1e-6
/** A held read older than this is not checked; its age is said instead (chart_read and the position reply). */
export const CHECK_FRESH_MS = 30_000
/** Resting orders named in the position reply at most; the rest are counted. */
export const MAX_RESTING = 6

/** One resting order of the wallet on the coin. */
export type OrderRow = {
  oid: number | null
  coin: string
  side: 'A' | 'B' | null
  /**
   * stop or take: a trigger on the position's closing side (by its order type, else by where it rests against the
   * price); entry: an order on the opening side that is not reduce-only (it would open or add); other: anything else
   * (a plain order on the closing side, a reduce-only order on the opening side, a trigger with no type and no price
   * to sort it by).
   */
  kind: 'stop' | 'take' | 'entry' | 'other'
  trigger: number | null
  limit: number | null
  /** The size still resting; null when the row gives none (a position's own stop: see isWhole). */
  size: number | null
  /** Tied to the position with no size of its own: it closes the whole position, whatever its size then. */
  isWhole: boolean
  /** Reduce-only, or tied to the position: it can only close. */
  isReduceOnly: boolean
  /** A stop-limit or take-profit-limit: it rests as a limit order once its trigger is reached, and may not fill. */
  isStopLimit: boolean
  isTrigger: boolean
  /** Orders that wait on this one (Hyperliquid's own field; not used in 1.5.6). */
  children: OrderRow[]
}

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)
const yes = (v: unknown) => v === true || v === 'true'
const isPrice = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0

/** As position.ts reads a trigger: its order type first, else under or over the price (the entry when there is none). */
function kindOf(type: string, px: number, side: 'long' | 'short' | null, ref: number | null): 'stop' | 'take' | 'other' {
  if (type.startsWith('take profit')) return 'take'
  if (type.startsWith('stop')) return 'stop'
  if (side === null || ref === null) return 'other'
  return (side === 'long' ? px < ref : px > ref) ? 'stop' : 'take'
}

function rowOf(x: unknown, coin: string, side: 'long' | 'short' | null, ref: number | null, parent: string | null): OrderRow | null {
  const o = (x ?? {}) as Record<string, unknown>
  // A row that waits on another may leave its coin out: it is the other's.
  const name = typeof o.coin === 'string' && o.coin !== '' ? o.coin : parent
  if (name === null || !sameCoin(name, coin)) return null
  const s = o.side === 'A' || o.side === 'B' ? o.side : null
  const type = typeof o.orderType === 'string' ? o.orderType.trim().toLowerCase() : ''
  const isTrigger = yes(o.isTrigger)
  const tp = num(o.triggerPx)
  const lp = num(o.limitPx)
  const sz = num(o.sz)
  const oid = num(o.oid)
  const isTied = yes(o.isPositionTpsl)
  const isReduceOnly = yes(o.reduceOnly) || isTied
  const trigger = isTrigger && isPrice(tp) ? tp : null
  const closing = side === null ? null : side === 'long' ? 'A' : 'B'
  // An order on the opening side opens or adds, unless it can only close; a trigger elsewhere is a stop or a take
  // profit (a row with no side is read as closing, as ordersOf reads it).
  const kind: OrderRow['kind'] = closing !== null && s !== null && s !== closing ? (isReduceOnly ? 'other' : 'entry') : trigger !== null ? kindOf(type, trigger, side, ref) : 'other'
  const children = Array.isArray(o.children) ? o.children.flatMap(c => rowOf(c, coin, side, ref, name) ?? []) : []
  return {
    oid: Number.isSafeInteger(oid) ? oid : null,
    coin: name,
    side: s,
    kind,
    trigger,
    limit: isPrice(lp) ? lp : null,
    size: isPrice(sz) ? sz : null,
    isWhole: isTied && !(sz > 0),
    isReduceOnly,
    isStopLimit: type === 'stop limit' || type === 'take profit limit',
    isTrigger,
    children,
  }
}

/**
 * Every resting order on `coin` from Hyperliquid's frontendOpenOrders answer, in its order, with its size. `side` is
 * the position's (else the plan's; null when neither is known): it tells the closing side from the opening one.
 * `price`, the price now, sorts triggers that carry no order type; with no price, `entry` does (as parsePosition).
 * Rows of other coins, and an answer that is not a list, give nothing.
 */
export function rowsOf(raw: unknown, coin: string, side: 'long' | 'short' | null, price: number | null, entry: number | null = null): OrderRow[] {
  if (!Array.isArray(raw)) return []
  const ref = isPrice(price) ? price : isPrice(entry) ? entry : null
  return raw.flatMap(x => rowOf(x, coin, side, ref, null) ?? [])
}

/** The price an order works at: its trigger, else its limit. */
const priceOf = (r: OrderRow) => r.trigger ?? r.limit

/** Whether any stop rests on the closing side (reduce-only or not). */
export function hasStop(rows: readonly OrderRow[]): boolean {
  return rows.some(r => r.kind === 'stop')
}

/** The stops and take profits that are not reduce-only: once the position closes, they would open the other way. */
export function looseRows(rows: readonly OrderRow[]): OrderRow[] {
  return rows.filter(r => (r.kind === 'stop' || r.kind === 'take') && !r.isReduceOnly)
}

/** "once the position closes it would open a short", for a long. */
export function wouldOpen(side: 'long' | 'short'): string {
  return `once the position closes it would open a ${side === 'long' ? 'short' : 'long'}`
}

/** A size as Hyperliquid gives it, without trailing zeros: "0.25", "1,200" (as position.ts says it). */
const sizeText = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 6 })

/** The prices joined: "45,235", "45,235 and 44,000", "45,235, 44,000 and 43,100" (each once). */
function prices(list: readonly number[]): string {
  const s = [...new Set(list)].map(fmtPrice)
  return s.length <= 1 ? (s[0] ?? '') : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}`
}

/** "0.25 and 0.25", "0.25, 0.1 and 0.1". */
function sizes(list: readonly number[]): string {
  const s = list.map(sizeText)
  return s.length <= 1 ? (s[0] ?? '') : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}`
}

const sum = (list: readonly OrderRow[]) => list.reduce((a, r) => a + (r.size ?? 0), 0)
const isNear = (a: number | null, b: number) => a !== null && Math.abs(a - b) <= ENTRY_NEAR * Math.abs(b)
const isSame = (a: number | null, b: number) => a !== null && Math.abs(a - b) <= PRICE_SAME * Math.abs(b)

/** The stops and take profits by trigger, nearest to `ref` first. */
function byNear(rows: readonly OrderRow[], kind: 'stop' | 'take', ref: number): OrderRow[] {
  return rows.filter(r => r.kind === kind && r.trigger !== null).sort((a, b) => Math.abs((a.trigger as number) - ref) - Math.abs((b.trigger as number) - ref))
}

/** " for the whole position", " for 0.25 BTC", or nothing when the rows give no size. */
function coverText(rows: readonly OrderRow[], coin: string): string {
  if (rows.some(r => r.isWhole)) return ' for the whole position'
  const s = sum(rows)
  return s > 0 ? ` for ${sizeText(s)} ${nameOf(coin)}` : ''
}

/**
 * The position reply's line of resting orders (1.5.6, L2): every trigger on the closing side, nearest to the entry
 * first, with its size, and named when it is not reduce-only. "Resting orders: stop 45,235 for 0.25 BTC · take profit
 * 49,005 for the whole position." Up to MAX_RESTING, then "and 2 more"; '' when none rests (the position words already
 * say "No resting stop on it.").
 */
export function restingLine(rows: readonly OrderRow[], p: Position): string {
  const list = rows.filter(r => (r.kind === 'stop' || r.kind === 'take') && r.trigger !== null).sort((a, b) => Math.abs((a.trigger as number) - p.entry) - Math.abs((b.trigger as number) - p.entry))
  if (list.length === 0) return ''
  const shown = list.slice(0, MAX_RESTING).map(r => `${r.kind === 'stop' ? 'stop' : 'take profit'} ${fmtPrice(r.trigger as number)}${coverText([r], p.coin)}${r.isReduceOnly ? '' : `, not reduce-only: ${wouldOpen(p.side)}`}`)
  const more = list.length - shown.length
  return `Resting orders: ${shown.join(' · ')}${more > 0 ? ` and ${more} more` : ''}.`
}

/** "14:02:11" on the same UTC day as `now`, else "2026-11-15 14:02:11". */
function clockOf(t: number, now: number): string {
  const iso = new Date(t).toISOString()
  return iso.slice(0, 10) === new Date(now).toISOString().slice(0, 10) ? iso.slice(11, 19) : `${iso.slice(0, 10)} ${iso.slice(11, 19)}`
}

/**
 * How the open position's entry filled, from the coin's 1:1 fills since `since` (the plan's time): "Your entry filled
 * in 3 parts, 0.4 BTC in all, the last at 14:02:11 UTC." The parts are the fills that opened or added to it since it
 * last left zero (or turned from the other side); '' for one part, or when that moment is not in the fills given.
 */
export function entryParts(fills: readonly Fill[], p: Position, since: number | undefined, now: number): string {
  const sign = p.side === 'long' ? 1 : -1
  const opens = p.side === 'long' ? 'B' : 'A'
  const mine = fills.filter(f => sameCoin(f.coin, p.coin) && (since === undefined || f.time >= since)).sort((a, b) => a.time - b.time)
  const after = (f: Fill) => f.start + (f.side === 'B' ? f.sz : -f.sz)
  let from = -1
  mine.forEach((f, k) => {
    if (Math.sign(f.start) !== sign && Math.sign(after(f)) === sign) from = k
  })
  if (from < 0) return ''
  let parts = 0
  let total = 0
  let last = 0
  for (const f of mine.slice(from)) {
    if (f.side !== opens) continue
    total += Math.sign(f.start) === sign ? f.sz : Math.abs(after(f))
    parts++
    last = f.time
  }
  return parts < 2 ? '' : `Your entry filled in ${parts} parts, ${sizeText(total)} ${nameOf(p.coin)} in all, the last at ${clockOf(last, now)} UTC.`
}

/** A plan mark as the check reads it: entry, stop and take profit; `size` in coins when the member gave one; `t` when it was drawn. */
export type PlanIn = { price: number; stop: number; take: number; size?: number; t?: number }

/**
 * What the check is given. `coin` is the plan's coin as Hyperliquid names it ("BTC", "xyz:GOLD"). `plan` is the one
 * checked (the newest), `second` a second plan on the coin checked on its own line, `others` how many plans on the
 * coin besides `plan`. `rows` come from rowsOf with the position's side (the plan's when there is no position).
 * `isFreshRead`: a read made for this check (chart_trades check); false for a held one (chart_read, the position
 * reply), which is checked only while under CHECK_FRESH_MS old. `fills`: the coin's 1:1 fills since the plan's time,
 * when read, for the "filled in parts" line.
 */
export type CheckIn = {
  coin: string
  plan: PlanIn
  others: number
  second?: PlanIn
  position: Position | null
  rows: readonly OrderRow[]
  read: { status: 'ok' | 'failed' | 'hung'; at: number }
  now: number
  isPractice: boolean
  hasWallet: boolean
  isFreshRead: boolean
  fills?: readonly Fill[]
}

export type Verdict = 'matches' | 'differs' | 'waiting' | 'none' | 'unread' | 'stale' | 'hidden' | 'nowallet'

/** The verdict, the reply's lines (never a "Next:" line), and the one command the reply's Next runs, bare. */
export type CheckOut = { verdict: Verdict; lines: string[]; next: string }

const CHECK_NEXT = '/lab-trades check'
/** The position reply's own practice words (positionRun), word for word: nothing live is said in practice. */
export const PRACTICE_LINE = 'Your open position waits while you practise: Practice (Replay) hides what is live. Press Back to live, then ask again.'
const SCREEN_LINE = "Your exchange's own screen shows the resting orders too."
const CLOSES_LINE = 'Only orders resting on your exchange close a trade.'

/** One plan against the read: its verdict and what it found (one or more sentences). */
function onePlan(i: CheckIn, plan: PlanIn, isTwo: boolean): { verdict: 'matches' | 'differs' | 'waiting' | 'none'; found: string[] } {
  const ref = isTwo ? 'this plan' : 'your plan'
  const Ref = isTwo ? 'This plan' : 'Your plan'
  const name = nameOf(i.coin)
  const p = i.position
  const side = planSide(plan)
  // A position the other way than the plan is said first: the rest is read against the position's side.
  if (p && p.side !== side) return { verdict: 'differs', found: [`Your ${name} position is a ${p.side}; ${ref} is a ${side}.`] }
  const gap = (r: OrderRow) => Math.abs((priceOf(r) ?? Infinity) - plan.price)
  const entries = i.rows.filter(r => r.kind === 'entry').sort((a, b) => (gap(a) === gap(b) ? 0 : gap(a) - gap(b)))
  const near = entries.filter(r => isNear(priceOf(r), plan.price))
  // The sizes in brackets: each one up to 3 orders, else the total.
  const sized = (list: readonly OrderRow[]) => (!list.every(r => r.size !== null) ? '' : list.length <= 3 ? ` (${sizes(list.map(r => r.size as number))} ${name})` : ` (${sizeText(sum(list))} ${name} in all)`)
  const repeat = near.length >= 2 ? [`${near.length === 2 ? 'Two' : near.length} entry orders rest near ${fmtPrice(plan.price)}${sized(near)}: one may be a repeat.`] : []
  // The prices in the list's order (nearest the plan's first): up to 3, then "and 5 more".
  const at = (list: readonly OrderRow[]) => {
    const px = [...new Set(list.map(priceOf).filter(isPrice))]
    return px.length > 3 ? `${px.slice(0, 3).map(fmtPrice).join(', ')} and ${px.length - 3} more` : prices(px)
  }
  const stops = byNear(i.rows, 'stop', plan.stop)
  const hit = stops.filter(r => isSame(r.trigger, plan.stop))
  // The stop: there (`none` says when it is not), at the plan's price and nowhere else, for the whole position,
  // reduce-only, and not behind the liquidation. Said while an entry still waits too: part of the position is open.
  const stopFaults = (p: Position, none: string): { differs: string[]; notes: string[] } => {
    const differs: string[] = []
    if (stops.length === 0) differs.push(none)
    else if (hit.length === 0) {
      const list = stops.slice(0, 3).map(r => r.trigger as number)
      differs.push(`Your ${list.length === 1 ? 'stop rests' : 'stops rest'} at ${prices(list)}; ${ref} says ${fmtPrice(plan.stop)}.`)
    } else if (!hit.some(r => r.isWhole) && sum(hit) < p.size * (1 - SIZE_SAME))
      differs.push(sum(hit) > 0 ? `Your stop at ${fmtPrice(plan.stop)} covers ${sizeText(sum(hit))} of your ${sizeText(p.size)} ${name}.` : `Your stop at ${fmtPrice(plan.stop)} gives no size.`)
    // Another stop off the plan's price is a difference too: it may close the trade before the plan's does.
    const off = stops.filter(r => !hit.includes(r))
    if (hit.length > 0 && off.length > 0) differs.push(`${off.length === 1 ? 'Another stop rests' : 'Other stops rest'} at ${at(off)}; ${ref} says ${fmtPrice(plan.stop)}.`)
    for (const r of stops.filter(r => !r.isReduceOnly).slice(0, 3)) differs.push(`Stop ${fmtPrice(r.trigger as number)} is not reduce-only: ${wouldOpen(p.side)}.`)
    // The liquidation against each stop that rests; when it comes after them all, against the plan's stop, unless one rests there.
    const liq = p.liquidation
    if (liq !== null) {
      const isBehind = (px: number) => (p.side === 'long' ? liq >= px : liq <= px)
      const mine = stops.find(r => isBehind(r.trigger as number))
      if (mine) differs.push(`Liquidation ${fmtPrice(liq)} comes before your stop ${fmtPrice(mine.trigger as number)}.`)
      else if (hit.length === 0 && isBehind(plan.stop)) differs.push(`Liquidation ${fmtPrice(liq)} comes before ${ref}'s stop ${fmtPrice(plan.stop)}.`)
    }
    const limited = hit.find(r => r.isStopLimit && r.limit !== null)
    return { differs, notes: limited ? [`Your stop is a stop-limit: ${fmtPrice(limited.trigger as number)}, limit ${fmtPrice(limited.limit as number)}.`] : [] }
  }
  // Until the tied orders of a waiting entry can be read, an entry order that waits never gives "matches".
  if (entries.length > 0) {
    const found: string[] = []
    const far = entries.filter(r => !isNear(priceOf(r), plan.price))
    const says = near.length === 0 ? `; ${ref} says ${fmtPrice(plan.price)}` : ''
    if (p) {
      const waits = sum(entries)
      found.push(`Entry still waiting: ${sizeText(waits)} of ${sizeText(p.size + waits)} ${name}. ${sizeText(p.size)} ${name} is open.`)
      if (near.length === 0) found.push(`${far.length === 1 ? 'It waits' : 'They wait'} at ${at(far)}; ${ref}'s entry is ${fmtPrice(plan.price)}.`)
      found.push(...repeat)
      const stop = stopFaults(p, 'No live stop on it.')
      found.push(...stop.differs, ...stop.notes)
    } else if (near.length >= 2) {
      found.push(...repeat)
      if (far.length > 0) found.push(`${far.length === 1 ? 'Another entry order rests' : 'Other entry orders rest'} at ${at(far)}${sized(far)}.`)
    } else if (entries.length === 1) found.push(`Entry still waiting at ${at(entries)}${sized(entries)}${says}.`)
    else found.push(`Entry orders still waiting at ${at(entries)}${sized(entries)}${says}.`)
    return { verdict: 'waiting', found }
  }
  if (!p) return { verdict: 'none', found: [`No open ${name} position now, and no entry order waiting for ${ref}${isTwo ? '' : ` from ${fmtPrice(plan.price)}`}.`] }
  const differs: string[] = []
  if (!isNear(p.entry, plan.price)) differs.push(`Your entry is ${fmtPrice(p.entry)}; ${ref} says ${fmtPrice(plan.price)}.`)
  if (plan.size !== undefined && plan.size > 0 && Math.abs(p.size - plan.size) > SIZE_SAME * plan.size) differs.push(`Your position is ${sizeText(p.size)} ${name}; ${ref} says ${sizeText(plan.size)} ${name}.`)
  const stop = stopFaults(p, `No resting stop on your ${name} ${p.side}. ${Ref}'s stop is ${fmtPrice(plan.stop)}.`)
  differs.push(...stop.differs)
  // The take profit: a trigger, or a reduce-only limit resting on the closing side, at the plan's price and nowhere else.
  const closing = p.side === 'long' ? 'A' : 'B'
  const takes = byNear(i.rows, 'take', plan.take)
  const toTake = (r: OrderRow) => Math.abs((priceOf(r) as number) - plan.take)
  const limits = i.rows.filter(r => r.kind === 'other' && !r.isTrigger && r.side === closing && r.limit !== null).sort((a, b) => toTake(a) - toTake(b))
  const options = [...takes, ...limits.filter(r => r.isReduceOnly)].sort((a, b) => toTake(a) - toTake(b))
  const taken = options.filter(r => isSame(priceOf(r), plan.take))
  if (options.length === 0) differs.push(`No resting take profit; ${ref}'s is ${fmtPrice(plan.take)}.`)
  else if (taken.length === 0) {
    const list = options.slice(0, 3).map(r => priceOf(r) as number)
    differs.push(`Your ${list.length === 1 ? 'take profit rests' : 'take profits rest'} at ${prices(list)}; ${ref} says ${fmtPrice(plan.take)}.`)
  } else if (!taken.some(r => r.isWhole) && sum(taken) < p.size * (1 - SIZE_SAME))
    differs.push(sum(taken) > 0 ? `Your take profit at ${fmtPrice(plan.take)} covers ${sizeText(sum(taken))} of your ${sizeText(p.size)} ${name}.` : `Your take profit at ${fmtPrice(plan.take)} gives no size.`)
  const off = options.filter(r => !taken.includes(r))
  if (taken.length > 0 && off.length > 0) differs.push(`${off.length === 1 ? 'Another take profit rests' : 'Other take profits rest'} at ${at(off)}; ${ref} says ${fmtPrice(plan.take)}.`)
  for (const r of takes.filter(r => !r.isReduceOnly).slice(0, 3)) differs.push(`Take profit ${fmtPrice(r.trigger as number)} is not reduce-only: ${wouldOpen(p.side)}.`)
  // A plain limit on the closing side is no take profit, but it closes the position where it rests: never "matches" over it.
  for (const r of limits.filter(r => !r.isReduceOnly).slice(0, 3)) differs.push(`A limit order${coverText([r], i.coin)} rests at ${fmtPrice(r.limit as number)}, not reduce-only: ${wouldOpen(p.side)}.`)
  if (differs.length > 0) return { verdict: 'differs', found: [...differs, ...stop.notes] }
  const entry = isSame(p.entry, plan.price) ? fmtPrice(p.entry) : `${fmtPrice(p.entry)} (${ref} ${fmtPrice(plan.price)})`
  const size = plan.size !== undefined && plan.size > 0 ? `, ${sizeText(p.size)} ${name}` : ''
  return { verdict: 'matches', found: [`Your ${name} ${p.side} matches ${ref}: entry ${entry}${size}, stop ${fmtPrice(plan.stop)}${coverText(hit, i.coin)}, take profit ${fmtPrice(plan.take)}.`, ...stop.notes] }
}

/** "Read 45 s ago: stop 45,235, take profit 49,005. A check reads it fresh." */
function staleLine(i: CheckIn, age: number): string {
  const ago = age < 120_000 ? `${Math.round(age / 1000)} s ago` : `${Math.round(age / 60_000)} min ago`
  const p = i.position
  if (!p) return `Read ${ago}: no open ${nameOf(i.coin)} position. A check reads it fresh.`
  const stops = byNear(i.rows, 'stop', p.entry).slice(0, 3).map(r => r.trigger as number)
  const takes = byNear(i.rows, 'take', p.entry).slice(0, 3).map(r => r.trigger as number)
  const stop = stops.length === 0 ? 'no resting stop' : `${new Set(stops).size === 1 ? 'stop' : 'stops'} ${prices(stops)}`
  const take = takes.length === 0 ? 'no take profit' : `${new Set(takes).size === 1 ? 'take profit' : 'take profits'} ${prices(takes)}`
  return `Read ${ago}: ${stop}, ${take}. A check reads it fresh.`
}

/**
 * The plan check (1.5.6, B1): the plan against the read, in plain words. In this order: hidden in practice, no address,
 * a read that failed or hung (never a held read instead), a held read too old to check (its age), then per plan: an
 * entry order still waiting (with what is wrong with the stop of the part that is open), no position, then side,
 * entry, size, stop (price, part, reduce-only, stop-limit, liquidation first) and take profit. "matches" only when
 * every compare passes on a fresh enough read, nothing waits, and no other order rests that would close the position.
 * Each reply ends with the read's time; a reply about an open position with no resting stop then says what closes a
 * trade and hands an alert at the plan's stop as its Next (never an order): the first plan on the position's side.
 * With no plan on that side the reply says the stop is missing and hands no alert: a stop drawn for a long says
 * nothing about a short.
 */
export function planCheck(i: CheckIn): CheckOut {
  if (i.isPractice) return { verdict: 'hidden', lines: [PRACTICE_LINE], next: '/lab-chart practice off' }
  if (!i.hasWallet) return { verdict: 'nowallet', lines: ['No address set yet.'], next: 'ask Claude "set my Hyperliquid address for the Lab"' }
  if (i.read.status !== 'ok') return { verdict: 'unread', lines: [`Could not read your position from Hyperliquid ${i.read.status === 'hung' ? 'in time' : 'just now'}.`], next: CHECK_NEXT }
  const age = i.now - i.read.at
  if (!i.isFreshRead && age > CHECK_FRESH_MS) return { verdict: 'stale', lines: [staleLine(i, age)], next: CHECK_NEXT }
  const plans = i.second ? [i.plan, i.second] : [i.plan]
  const isTwo = plans.length > 1
  const outs = plans.map(plan => onePlan(i, plan, isTwo))
  const first = outs[0] as ReturnType<typeof onePlan>
  const lines = isTwo ? outs.map((o, k) => `Plan from ${fmtPrice((plans[k] as PlanIn).price)}: ${o.found.join(' ')}`) : [...first.found]
  // An open position with no stop, and the plan on its side (none: onePlan compared nothing, so it is said here, once).
  const bare = i.position && !hasStop(i.rows) ? i.position : null
  const fits = bare ? plans.find(plan => planSide(plan) === bare.side) : undefined
  if (bare && !fits) lines.push(`No resting stop on your ${nameOf(i.coin)} ${bare.side}.`)
  const rest = i.others - (isTwo ? 1 : 0)
  if (rest > 0) lines.push(`${rest} more plan${rest === 1 ? '' : 's'} on ${nameOf(i.coin)} ${rest === 1 ? 'is' : 'are'} not checked.`)
  const parts = i.position && i.fills ? entryParts(i.fills, i.position, i.plan.t, i.now) : ''
  if (parts) lines.push(parts)
  if (outs.some(o => o.verdict !== 'none')) lines.push(SCREEN_LINE)
  lines.push(`Read ${new Date(i.read.at).toISOString().slice(11, 19)} UTC.`)
  const verdict = outs.every(o => o.verdict === 'matches') ? 'matches' : (outs.find(o => o.verdict !== 'matches') as ReturnType<typeof onePlan>).verdict
  if (!bare) return { verdict, lines, next: CHECK_NEXT }
  lines.push(fits ? `${CLOSES_LINE} The desk can tell you when price gets to ${fmtPrice(fits.stop)}, while Claude Code is open.` : CLOSES_LINE)
  return { verdict, lines, next: fits ? `/lab-alert ${cmdOf(i.coin)} ${String(Number(fits.stop.toPrecision(10)))}` : CHECK_NEXT }
}
