// What the desk has read of the kept address (1.5.7, stream R2): the stop of a trade as far as it is known, and the fills
// that came since the last look. One reader for the list of open trades, the no-stop notice, the bell and the check.
// Memory only, but for the note `bellFrom` (a short number of the address, fill times and ids: no coin, size or price).
//
// This file holds the two memories of a window: the book of the trades (hooks/openbook.ts has its rules) and the fills
// read so far. Both go with the address and with each desk registered anew. The reads themselves, their beat and the
// messages are register.tsx's (stopWatch).

import type { EngineInterface } from 'claude-code'

import type { StopState, TroubleKind } from '../types'
import { BELL_FROM } from './bellstore'
import { HeldBack } from './budget'
import { DoorError, kindOfError } from './door'
import { fillsIn, someFillsIn } from './fills'
import type { Fill } from './fills'
import { readKind } from './kinds'
import type { SourceName } from './kinds'
import { freshBook, stopNow } from './openbook'
import type { TradeBook, Miss } from './openbook'
import { notReadable, rowsIn, withRows } from './shape'
import type { Answer } from './shape'
import { toldId } from './stopnotice'
import { trouble, troublesGone } from './troubles'
import type { TroubleEntry } from './troubles'

/** What the last reads say of the member's own trade on one coin. */
export type StopNow = {
  coin: string
  /** Its side at the last good read; null: nothing was open there, or it was never read (`at` 0). */
  side: 'long' | 'short' | null
  /** The last good read of both answers (ms); 0: never in this window, so nothing is known. */
  at: number
  /** Now. 'unread' as soon as the last read failed, or did not have the trade any more (then `kind` is null): `last` is what the good read before it said. */
  stop: StopState
  last: StopState | null
  /** Why it cannot be read, and since when; null and 0 while it can. */
  kind: TroubleKind | null
  failedAt: number
}

/** The stop of the member's own trade on `coin` (Hyperliquid's name), from memory: it reads nothing. */
// 1.5.7 stopState: R2
export function stopState(coin: string): StopNow {
  return stopNow(book, coin)
}

/** The one book of this window: the kept address's trades and resting orders as the reads follow them. */
let book: TradeBook = freshBook()
export const openBook = (): TradeBook => book

/** Another address, none, nobody who wants the reads, or a desk registered anew: nothing read before counts any more, and what was wrong with it holds no longer. */
export function newBook(of: string | null = null): void {
  book = freshBook(of)
  troublesGone(['hyperliquid.positions', 'hyperliquid.orders', 'hyperliquid.fills'])
  hand = null
  lastNote = null
}

/** When the member's trades were last read well (0: never in this window), and whether the last try failed: for the bell's foot and the check. */
export function tradesLook(): { at: number; isOff: boolean } {
  const main = book.dexes.get('')?.positions
  return { at: main?.okAt ?? 0, isOff: [...book.dexes.values()].some(b => b.positions.fails > 0) }
}

/** Hyperliquid's own price of each open trade's coin at the last good read, and when that was: known without any chart. */
export function tradePrices(): { prices: Record<string, number>; at: number } {
  const open = book.trades.filter(t => t.state === 'open' && t.mark !== null)
  return { prices: Object.fromEntries(open.map(t => [t.coin, t.mark as number])), at: open.length === 0 ? 0 : Math.min(...open.map(t => t.at)) }
}

/** Why a read brought nothing: the desk held it back itself, or the kind its door found (hooks/door.ts); an error of no door by the number in its words, else no answer came. */
export function readMiss(source: SourceName, err: unknown): Miss {
  if (err instanceof HeldBack) return { kind: 'busy', isOwn: true }
  if (err instanceof DoorError) return { kind: kindOfError(err), isOwn: false }
  const status = err instanceof Error ? /\banswered (\d{3})\b/.exec(err.message)?.[1] : undefined
  return { kind: readKind({ source, ...(status === undefined ? {} : { status: Number(status) }) }) ?? 'down', isOwn: false }
}
// (end of stopState)

/** The note `bellFrom`: up to where the fills of an address were read, so nothing is told twice. */
export type BellFrom = {
  /** Whose fills: the address as a short number (toldId of { key: address, entry: 0 }). */
  of: string
  /** The newest fill time read, and the fills at that very moment (fillName). */
  t: number
  ids: string[]
  /** The start of the first look's window (ms). */
  start: number
  /** This PC's time of the last good look: only for the words "while the desk was closed". */
  at: number
}

/** A fill's own name: coin, order and time, never this PC's clock. */
export const fillName = (f: Fill): string => `${f.coin}:${f.oid ?? ''}:${f.time}`

/** Whether a fill came after what was read: later, or at that very moment under a name not seen. */
export const isNewFill = (from: BellFrom, f: Fill): boolean => f.time > from.t || (f.time === from.t && !from.ids.includes(fillName(f)))

/**
 * The note after a good look at `now` that gave these fills. It never moves back. The first look (`from` null) began its
 * window at `start`: with no fills the note stands there, so the first trade ever is told whatever this PC's clock says.
 */
export function fromAfter(from: BellFrom | null, of: string, fills: readonly Fill[], start: number, now: number): BellFrom {
  const t0 = from?.t ?? (fills.length > 0 ? 0 : start)
  const t = Math.max(t0, ...fills.map(f => f.time))
  const ids = [...new Set([...(from && t === from.t ? from.ids : []), ...fills.filter(f => f.time === t).map(fillName)])]
  return { of, t, ids, start: from?.start ?? start, at: now }
}

/** One look at the address's fills, for the bell, for a closed trade's row and for how long a trade is open. */
export type FreshFills = {
  /** Whose (as BellFrom.of); null while no address is kept: then nothing was read. */
  of: string | null
  /** When it was read, and from which fill time on (ms); 0: not read. */
  at: number
  from: number
  /** Every fill from there on, oldest first. */
  answer: Answer<Fill>
  /** Those nobody has told yet (isNewFill), oldest first; empty at the first look at an address, whose old trades are never told. */
  news: Fill[]
  /** The answer was full (2,000 rows): the last hour was read once more, and fills between may be missing. */
  isCut: boolean
}

/**
 * The fills since the last look. The caller tells first (bellNote) and moves the note after (fromAfter), so a window that
 * dies in between loses nothing.
 */
// 1.5.7 freshFills: R2
export async function freshFills($: EngineInterface, ask?: FillsAsk): Promise<FreshFills> {
  if (!ask) return { of: null, at: 0, from: 0, answer: notReadable('hyperliquid.fills', 'lab'), news: [], isCut: false }
  const { wallet, now } = ask
  const of = addressId(wallet)
  // The address changed or went while its fills were read: how that read ended says nothing of the one kept now.
  const noted = async (e: Omit<TroubleEntry, 'source' | 'at'>): Promise<void> => {
    if (book.of === wallet) await trouble($, { source: 'hyperliquid.fills', at: now, ...e })
  }
  const unreadable = async (a: Answer<Fill>): Promise<Answer<Fill>> => {
    if (a.is === 'unreadable') await noted({ kind: a.kind, ...(a.seen ? { seen: a.seen } : {}) })
    return a
  }
  const failed = (answer: Answer<Fill>): FreshFills => ({ of, at: 0, from: 0, answer, news: [], isCut: false })
  // Read at every look: another window moves it too. Notes that refuse leave this window its own of the last look.
  const saved = await $.store.get(BELL_FROM).then(v => ({ note: bellFromOf(v, of) }), () => null)
  if (saved === null) noteUnreadAt = now
  const note = saved?.note ?? (lastNote?.of === of ? lastNote : null)
  const was = hand?.of === of ? hand : null
  // From where this window read to, or where the notes stand when that is earlier. The first look of a window goes
  // BACK_MS further back, so a trade's opening and the earlier parts of an order are at hand.
  const start = was ? Math.min(note?.t ?? was.upTo, was.upTo) : Math.min(note?.t ?? now, now) - BACK_MS
  let got: { fills: Fill[]; dropped: number; from: number }
  let isCut = false
  try {
    const page = async (from: number): Promise<{ fills: Fill[]; dropped: number; isFull: boolean } | Answer<Fill>> => {
      const raw = await ask.read(from, now + AHEAD_MS)
      const a = fillsIn(raw)
      const isFull = Array.isArray(raw) && raw.length >= PAGE_FULL
      if (a.is !== 'unreadable') return { fills: rowsIn(a) ?? [], dropped: a.is === 'rows' ? a.dropped : 0, isFull }
      const some = someFillsIn(raw)
      return some ? { ...some, isFull } : a
    }
    const first = await page(start)
    if ('is' in first) return failed(await unreadable(first))
    got = { ...first, from: start }
    // A full page holds the oldest rows and lacks the newest: what is new is asked for again from where the notes stand.
    let isFull = first.isFull
    if (isFull && note && note.t > start) {
      const near = await page(note.t)
      if ('is' in near) return failed(await unreadable(near))
      got = { fills: joined(got.fills, near.fills, note.t), dropped: got.dropped + near.dropped, from: start }
      isFull = near.isFull
    }
    if (isFull) {
      const last = await page(now - LAST_MS)
      if ('is' in last) return failed(await unreadable(last))
      got = { fills: joined(got.fills, last.fills, now - LAST_MS), dropped: got.dropped + last.dropped, from: start }
      isCut = true
    }
  } catch (err) {
    const miss = readMiss('hyperliquid.fills', err)
    await noted({ kind: miss.kind, ...(miss.isOwn ? { detail: 'own' } : {}) })
    return failed(notReadable('hyperliquid.fills', miss.kind))
  }
  // A row that could not be read may be the very fill a trade waits for: said, not passed over.
  await noted({ kind: got.dropped > 0 ? 'changed' : null })
  const fills = joined(was?.fills ?? [], got.fills, start).slice(-HAND_MOST)
  // An address changed while it was read: what came is not the new one's.
  if (book.of === wallet) hand = { of, from: was?.from ?? start, upTo: Math.max(start, fills.at(-1)?.time ?? 0), fills }
  return { of, at: now, from: was?.from ?? start, answer: withRows(fills, got.dropped), news: note ? fills.filter(f => isNewFill(note, f)) : [], isCut }
}

/** What freshFills needs to read: whose fills, this PC's time, and the way to Hyperliquid (register.tsx's post, which throws). */
export type FillsAsk = { wallet: string; now: number; read: (from: number, to: number) => Promise<unknown> }

/** The first look of a window goes this far back before what was told, and asks this far past this PC's clock, which may be slow. */
const BACK_MS = 7 * 86_400_000
const AHEAD_MS = 86_400_000
/** Hyperliquid gives this many rows at most, the oldest first; then the last hour is read once more. */
const PAGE_FULL = 2_000
const LAST_MS = 3_600_000
const HAND_MOST = 10_000

/** The fills this window has read of the address, oldest first, from `from` up to `upTo` (fill times). Memory only. */
let hand: { of: string; from: number; upTo: number; fills: Fill[] } | null = null

/** The note as this window last moved it, for notes that refuse; and the look at which they could not be read: that one moves nothing. */
let lastNote: BellFrom | null = null
let noteUnreadAt = 0

/** The address as a short number: notes never hold the address itself. */
export const addressId = (wallet: string): string => toldId({ key: wallet, entry: 0 })

/** The later answer holds everything from its start on, so it takes the place of what was read from there on before. */
const joined = (was: readonly Fill[], fresh: readonly Fill[], from: number): Fill[] => [...was.filter(f => f.time < from), ...fresh]

/** Older fills of the same address read for one trade's opening: they go in front of those at hand. */
export function olderFillsIn(wallet: string, fills: readonly Fill[], from: number): readonly Fill[] {
  if (hand?.of !== addressId(wallet)) return []
  if (from >= hand.from) return hand.fills
  hand = { ...hand, from, fills: joined(fills, hand.fills, hand.from) }
  return hand.fills
}

/** The note `bellFrom` as the store gives it; null for none, a damaged one, or another address's. */
export function bellFromOf(v: unknown, of: string): BellFrom | null {
  const o = (v ?? {}) as Partial<BellFrom>
  const isTime = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
  if (o.of !== of || !isTime(o.t)) return null
  return { of, t: o.t, ids: Array.isArray(o.ids) ? o.ids.filter((x): x is string => typeof x === 'string') : [], start: isTime(o.start) ? o.start : o.t, at: isTime(o.at) ? o.at : o.t }
}

/** Moves the note after a good look, once its news were told. It never moves back, also when another window was further. */
export async function fillsTold($: EngineInterface, got: FreshFills): Promise<void> {
  const rows = rowsIn(got.answer)
  if (got.of === null || rows === null || (lastNote === null && got.at === noteUnreadAt)) return
  const saved = await $.store.get(BELL_FROM).then(v => ({ v }), () => null)
  const was = (saved ? bellFromOf(saved.v, got.of) : null) ?? (lastNote?.of === got.of ? lastNote : null)
  const next = fromAfter(was, got.of, was ? rows.filter(f => f.time >= was.t) : rows, got.from, got.at)
  // The first look at a very busy address ends before its newest fills: those the next looks bring are old trades too, never told.
  lastNote = was === null && got.isCut && next.t < got.at - LAST_MS ? { ...next, t: got.at - LAST_MS, ids: [] } : next
  await $.store.set(BELL_FROM, lastNote).catch(() => undefined)
}
// (end of freshFills)
