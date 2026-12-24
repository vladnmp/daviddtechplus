// The bell's notes (1.5.7, stream B): the one door every other part of the desk tells its news to. What happened comes in
// as facts, never as words: the words, the rows, the pop-ups and the counting are the bell's.
//
// Z1: the types are final, bellNote is empty. Until B fills it, it keeps nothing and says so ('unsaved').

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { BellKept, BellLook, BellRow, CloseCause, PriceAlert, TroubleKind } from '../types'
import type { TvAlert } from './live'

export type { BellKept, BellKind, BellLook, BellRow } from '../types'

/** One note a row: this and its name. */
export const BELL_KEY = 'bell:'
/** The other notes: names already shown, up to where the fills were read (hooks/openreads.ts, BellFrom), the switches that are off. */
export const BELL_SEEN = 'bellSeen'
export const BELL_FROM = 'bellFrom'
export const BELL_OFF = 'bellOff'
/** Every note of the bell, for the tour, the reset and another address. */
export const isBellKey = (key: string): boolean => /^bell/.test(key)

// An atom works only in the file it is declared in (hooks/opentypes.ts says why): the other files ask through these.
const bellLook = atom({ plugin: 'lab-desk', key: 'bellLook' } as const, null, { shape: 'bellLook-1' })
const bellRows = atom({ plugin: 'lab-desk', key: 'bellRows' } as const, null, { shape: 'bellRows-1' })

/** The list that stands still while it is open; null: none kept. Which page of it shows is the view's (viewNow). */
export async function bellLookNow($: EngineInterface): Promise<BellLook | null> {
  return read($, bellLook)
}
export async function setBellLook($: EngineInterface, next: BellLook | null): Promise<boolean> {
  if (JSON.stringify(await read($, bellLook)) === JSON.stringify(next)) return false
  await update($, bellLook, () => next)
  return true
}

/** The rows as last read from the notes; null before any. Kept anew only when the text differs. */
export async function bellRowsNow($: EngineInterface): Promise<BellKept[] | null> {
  return read($, bellRows)
}
export async function setBellRows($: EngineInterface, next: BellKept[] | null): Promise<boolean> {
  if (JSON.stringify(await read($, bellRows)) === JSON.stringify(next)) return false
  await update($, bellRows, () => next)
  return true
}

/** The trade a piece of news is about: Hyperliquid's coin name, its side, and the source's own time (a fill's), never this PC's clock. */
type OfTrade = { coin: string; side: 'long' | 'short'; at: number }
/** The fill behind it: its order's number (null when Hyperliquid sent none), the size and the price of the whole order so far. */
type OfFill = { oid: number | null; size: number; px: number }
/** What was resting with it right after. 'unread' and 'new' are not "no stop yet". */
type SetWith = { stop: number | null; take: number | null; isStopKnown: boolean }

/** A trade that ended: money after fees without funding, `pct` and `openedAt` null while its opening fill was not found (then `money` is before the opening fee). */
export type BellClosed = OfTrade & OfFill & { cause: CloseCause; money: number | null; pct: number | null; openedAt: number | null }

/**
 * One piece of news. By R2: closed, liquidated, part (an order closed a part), filled (a resting order opened a trade or
 * added to it), opened (by a market order), nostop, loose (a stop that could open a new trade), nearliq. By R1: alert, tv,
 * link (the TradingView link was renewed), dead (an alert that can never come), unchecked (alerts are not checked). The
 * program's rows, a lasting problem and the end of what still holds are the bell's own, from the desk's live state.
 */
export type BellEvent =
  | (BellClosed & { kind: 'closed' })
  | (BellClosed & { kind: 'liquidated' })
  | (OfTrade & OfFill & { kind: 'part'; cause: CloseCause; money: number | null; /** The trade's size before it. */ of: number })
  | (OfTrade & OfFill & SetWith & { kind: 'filled'; /** The order's full size; null when not known. */ orderSize: number | null; /** The trade it added to, as it was then; null: it opened one. */ total: { size: number; entry: number } | null })
  | (OfTrade & OfFill & SetWith & { kind: 'opened' })
  /** `id`: the short number of the first notice for this trade (stopnotice.ts, toldId); it goes on when the trade is added to. */
  | (OfTrade & { kind: 'nostop'; id: string; liquidation: number | null })
  | (OfTrade & { kind: 'loose'; id: string; stops: number[] })
  | (OfTrade & { kind: 'nearliq'; id: string; price: number; liquidation: number })
  /** `price` when it was reached, null for a condition; `isMissed`: found by looking back, while the desk was closed. */
  | { kind: 'alert'; alert: PriceAlert; at: number; price: number | null; isMissed?: true }
  | { kind: 'tv'; alert: TvAlert; at: number }
  | { kind: 'dead'; alert: PriceAlert; at: number; why: 'gone' | 'words' }
  /** `isOver`: it holds no more (a new link was set; the alerts are checked again). */
  | { kind: 'link'; at: number; isOver?: true }
  | { kind: 'unchecked'; at: number; why: TroubleKind; isOver?: true }

/**
 * What became of a piece of news. 'tell': new, and kept; 'known': this or another window has it already, so it is not
 * said again; 'unsaved': new, but not kept (the notes refused), so it is said all the same; 'off': switched off.
 */
export type BellSaid = 'tell' | 'known' | 'unsaved' | 'off'

/**
 * Tells the bell what happened: all the news of one look in one call, so many closes make one pop-up. One answer for
 * each, in order. Who says it aloud:
 * - nostop, loose, alert, link, dead, unchecked: their caller, at once and before this call, as today or as the plan says;
 *   the answer changes nothing for them.
 * - tv: its caller, after this call, unless it is 'known'.
 * - closed, liquidated, part, filled, opened, nearliq: the bell itself; the caller says nothing.
 * It never throws, and in practice nobody calls it.
 */
// 1.5.7 bellNote: B
export async function bellNote($: EngineInterface, event: BellEvent | readonly BellEvent[]): Promise<BellSaid[]> {
  void $
  return (Array.isArray(event) ? (event as readonly BellEvent[]) : [event as BellEvent]).map((): BellSaid => 'unsaved')
}
// (end of bellNote)

/** Whether a note is a row of the bell (another version's or a damaged one is left alone, never shown). */
export function isBellRow(v: unknown): v is BellRow {
  const o = (v ?? {}) as Partial<BellRow>
  return o.v === 1 && typeof o.kind === 'string' && typeof o.at === 'number' && Number.isFinite(o.at) && Array.isArray(o.words) && o.words.length === 3 && o.words.every(w => typeof w === 'string')
}
