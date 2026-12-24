// The no-resting-stop notice (1.5.6): which open positions of the kept address have no stop resting on Hyperliquid,
// said once for each, when it has been open 2 minutes or more and two reads in a row found none. It states what rests on
// the exchange and nothing else; the reads, the toast and the store are register.tsx's (stopWatch). Pure: no `$`.
//
// Of a position told, only a short fingerprint is kept on this PC (never its coin, size, price or address): your open
// position is never kept or saved.

import { fmtPrice } from './data'
import { seedOf } from './honest'
import { nameOf } from './markets'
import { coinIsRead } from './openbook'
import { looseRows, rowsOf, wouldOpen } from './plancheck'
import { isSamePosition, openPositions, parsePosition, positionKey } from './position'

/** How long a position must have been open, as the desk's own reads saw it, before the notice. */
export const OPEN_MS = 2 * 60_000
/** Reads in a row that must find the same before it is said. */
export const READS_IN_ROW = 2

/** What the notice says of a position: no stop rests on it, or one rests that is not reduce-only. */
export type NoticeKind = 'none' | 'loose'

/** One open position in a read, and what rests on its closing side; `stops`: the stops that are not reduce-only, nearest to the entry first. */
export type OpenNow = { key: string; coin: string; side: 'long' | 'short'; size: number; entry: number; found: NoticeKind | 'ok'; stops: number[] }

/**
 * A position as the reads followed it: its dex ('' for crypto), when it was first and last read, how many reads in a row
 * found the same (a read that failed is none: it neither counts nor starts the row again), and the notices told that chart_read has not said yet.
 */
export type Seen = OpenNow & { dex: string; firstAt: number; at: number; inRow: number; unsaid: NoticeKind[] }

/**
 * A position the notice was said for, as kept on this PC: its fingerprint, its dex, and which of the two was said.
 * `row` (1.5.7): the bell's name of the first notice ("nostop:1x2y3z"); the fingerprint moves with an add, this does not.
 */
export type Told = { id: string; dex: string; kinds: NoticeKind[]; row?: string }

/** Whether Hyperliquid's two answers can be read at all; one that cannot is a failed read, never "no stop". */
export function isReadable(state: unknown, orders: unknown): boolean {
  return Array.isArray((state as { assetPositions?: unknown } | null)?.assetPositions) && Array.isArray(orders)
}

/**
 * Every open position in a wallet's read of one dex ('' the main one), with what rests on it. `priceOf` (the price now)
 * sorts a trigger that carries no order type; without a price the entry does, as the chart reads it. A coin whose row,
 * or one of whose orders, cannot be read is left out (coinIsRead says which). Null when the answers cannot be read.
 */
export function openNow(wallet: string, dex: string, state: unknown, orders: unknown, priceOf: (coin: string) => number | null): OpenNow[] | null {
  if (!isReadable(state, orders)) return null
  return openPositions(state).flatMap(o => {
    // A row read from the markets' dex may come without its prefix.
    const coin = dex !== '' && !o.coin.includes(':') ? `${dex}:${o.coin}` : o.coin
    const p = parsePosition(state, [], coin)
    const is = coinIsRead(state, orders, coin)
    if (!p || !is.position || !is.orders) return []
    const rows = rowsOf(orders, coin, p.side, priceOf(coin), p.entry).filter(r => r.kind === 'stop')
    const near = (a: number, b: number) => Math.abs(a - p.entry) - Math.abs(b - p.entry)
    const stops = [...new Set(looseRows(rows).flatMap(r => (r.trigger === null ? [] : [r.trigger])))].sort(near)
    return [{ key: positionKey(wallet, p), coin, side: p.side, size: p.size, entry: p.entry, found: rows.length === 0 ? ('none' as const) : stops.length > 0 ? ('loose' as const) : ('ok' as const), stops }]
  })
}

/**
 * The positions followed after a read of one dex at `at`: those of the other dex as they were, this dex's as read now. The
 * same position (isSamePosition: an add or a partial close) keeps its first read and its count in a row; one gone from
 * the read is dropped, so opened again it is a new one. `isKept` (1.5.7): one that is not in this read but not known to
 * be closed either (gone for one read, or its row could not be read) is followed on, its count begun again.
 */
export function seenAfter(was: readonly Seen[], dex: string, now: readonly OpenNow[], at: number, isKept: (p: Seen) => boolean = () => false): Seen[] {
  const mine = now.map((p): Seen => {
    const prev = was.find(x => x.dex === dex && x.key === p.key && isSamePosition(x, p))
    return { ...p, dex, firstAt: prev?.firstAt ?? at, at, inRow: prev && prev.found === p.found ? prev.inRow + 1 : 1, unsaid: prev?.unsaid ?? [] }
  })
  const kept = was.filter(x => x.dex === dex && !mine.some(p => p.key === x.key) && isKept(x)).map(x => ({ ...x, inRow: 0 }))
  return [...was.filter(x => x.dex !== dex), ...mine, ...kept]
}

/** A position's fingerprint: the address, coin, side and entry as one short number, not to be read back. */
export function toldId(p: { key: string; entry: number }): string {
  return seedOf(`${p.key}|${p.entry}`).toString(36)
}

/**
 * The notices told, after a read of one dex: a told position whose entry moved with an add keeps its notice under the new
 * fingerprint; one closed (or changed while the desk was off) goes. Those of the other dex stay. `was` and `now` are the
 * positions followed before and after the read.
 */
export function toldAfter(told: readonly Told[], was: readonly Seen[], now: readonly Seen[], dex: string): Told[] {
  const mine = now.filter(x => x.dex === dex)
  return told.flatMap(t => {
    if (t.dex !== dex) return [t]
    const before = was.find(x => x.dex === dex && toldId(x) === t.id)
    const same = before ? mine.find(x => x.key === before.key && isSamePosition(before, x)) : mine.find(x => toldId(x) === t.id)
    return same ? [{ ...t, id: toldId(same) }] : []
  })
}

const isTold = (told: readonly Told[], p: Seen) => told.some(t => t.dex === p.dex && t.id === toldId(p) && t.kinds.some(k => k === p.found))

/** The biggest position first, by its size at its entry. */
const byWorth = (a: OpenNow, b: OpenNow) => b.size * b.entry - a.size * a.entry

/** The positions to say now: found the same READS_IN_ROW reads in a row, open OPEN_MS or more, not told before. */
export function dueNotices(seen: readonly Seen[], told: readonly Told[]): Seen[] {
  return seen.filter(p => p.found !== 'ok' && p.inRow >= READS_IN_ROW && p.at - p.firstAt >= OPEN_MS && !isTold(told, p)).sort(byWorth)
}

/** The told list with these positions' notices added. */
export function toldWith(told: readonly Told[], due: readonly Seen[]): Told[] {
  const out = told.map(t => ({ ...t, kinds: [...t.kinds] }))
  for (const p of due) {
    if (p.found === 'ok') continue
    const had = out.find(t => t.dex === p.dex && t.id === toldId(p))
    if (had) had.kinds.push(p.found)
    else out.push({ id: toldId(p), dex: p.dex, kinds: [p.found], row: `nostop:${toldId(p)}` })
  }
  return out
}

/** The bell's short number of a told position: of the first notice for it, whatever was added since. */
export function toldRow(told: readonly Told[], p: OpenNow & { dex: string }): string {
  const t = told.find(x => x.dex === p.dex && x.id === toldId(p))
  return t?.row?.replace(/^\w+:/, '') ?? toldId(p)
}

/** The told list as the store gives it, junk dropped. */
export function toldFrom(saved: unknown): Told[] {
  if (!Array.isArray(saved)) return []
  return (saved as unknown[]).flatMap(x => {
    const o = (x ?? {}) as Partial<Told>
    const kinds = Array.isArray(o.kinds) ? o.kinds.filter((k): k is NoticeKind => k === 'none' || k === 'loose') : []
    return typeof o.id === 'string' && typeof o.dex === 'string' && kinds.length > 0 ? [{ id: o.id, dex: o.dex, kinds, ...(typeof o.row === 'string' ? { row: o.row } : {}) }] : []
  })
}

/** Two told lists as one, each position once with every notice told for it (this session's, and the one kept on this PC). */
export function toldMerged(a: readonly Told[], b: readonly Told[]): Told[] {
  const out: Told[] = []
  for (const t of [...a, ...b]) {
    const had = out.find(x => x.dex === t.dex && x.id === t.id)
    if (had) Object.assign(had, { kinds: [...new Set([...had.kinds, ...t.kinds])], ...(had.row === undefined && t.row !== undefined ? { row: t.row } : {}) })
    else out.push({ ...t, kinds: [...t.kinds] })
  }
  return out
}

/** The followed positions after these were told now: chart_read has them still to say. */
export function withUnsaid(seen: readonly Seen[], due: readonly Seen[]): Seen[] {
  return seen.map(p => (p.found !== 'ok' && due.some(x => x.dex === p.dex && x.key === p.key) ? { ...p, unsaid: [...p.unsaid, p.found] } : p))
}

/** What chart_read says: the notices told in this session, not said by it yet, that still hold on a read at most `keepMs` old. */
export function toReadOut(seen: readonly Seen[], now: number, keepMs: number): Seen[] {
  return seen.filter(p => now - p.at <= keepMs && p.unsaid.some(k => k === p.found)).sort(byWorth)
}

/** The followed positions once chart_read has said these. */
export function withSaid(seen: readonly Seen[], said: readonly Seen[]): Seen[] {
  return seen.map(p => (said.some(x => x.dex === p.dex && x.key === p.key) ? { ...p, unsaid: p.unsaid.filter(k => k !== p.found) } : p))
}

/** The prices joined, three at most: "45,235", "45,235 and 44,000", "46,000, 45,235, 44,000 and 2 more". */
function prices(list: readonly number[]): string {
  const s = list.slice(0, 3).map(fmtPrice)
  if (list.length > 3) return `${s.join(', ')} and ${list.length - 3} more`
  return s.length <= 1 ? (s[0] ?? '') : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}`
}

/**
 * The notice for these positions, one text however many: "Your BTC long has no stop on Hyperliquid.", "Your BTC long and
 * 2 more have no stop on Hyperliquid.", "Your BTC long's stop at 45,235 is not reduce-only: once the position closes it would open a
 * short." ('' for none.)
 */
export function noticeText(list: readonly OpenNow[]): string {
  const none = list.filter(p => p.found === 'none')
  const loose = list.filter(p => p.found === 'loose')
  const who = (p: OpenNow) => `Your ${nameOf(p.coin)} ${p.side}`
  const out: string[] = []
  const a = none[0]
  if (a) out.push(none.length === 1 ? `${who(a)} has no stop on Hyperliquid.` : `${who(a)} and ${none.length - 1} more have no stop on Hyperliquid.`)
  const b = loose[0]
  if (b) {
    const isOne = b.stops.length === 1
    out.push(`${who(b)}'s ${isOne ? 'stop' : 'stops'} at ${prices(b.stops)} ${isOne ? 'is' : 'are'} not reduce-only: ${isOne ? wouldOpen(b.side) : wouldOpen(b.side).replace(' it ', ' they ')}.`)
    if (loose.length > 1) out.push(`${loose.length - 1} more of your positions ${loose.length === 2 ? 'has' : 'have'} a stop like that.`)
  }
  return out.join(' ')
}

/** The reply after the notice was turned on or off (/lab-trades notice on|off, chart_trades notice); `hasWallet`: an address is kept. */
export function noticeSetText(isOn: boolean, hasWallet: boolean): string {
  if (!isOn) return 'No-stop notice off. /lab-trades notice on turns it back on.\nNext: /lab-trades notice on'
  const on = 'No-stop notice on: the desk tells you once when a position of yours has no stop on Hyperliquid.'
  // The plan check's own words and Next while no address is kept (hooks/plancheck.ts).
  return hasWallet ? `${on} /lab-trades notice off stops it.\nNext: /lab-trades check` : `${on} No address set yet.\nNext: ask Claude "set my Hyperliquid address for the Lab"`
}
