// The open troubles of this window (1.5.7): one entry for each source (and coin), filled by whoever reads that source,
// read by the health check, the bell and the list of open trades. Memory only: nothing here is saved, sent or said.

import type { EngineInterface } from 'claude-code'

import type { TroubleKind } from '../types'
import { SOURCES } from './kinds'
import type { SourceName } from './kinds'
import type { SeenFacts } from './shape'

/** What one read of a source came to. `kind` null: it was good. */
export type TroubleEntry = {
  source: SourceName
  kind: TroubleKind | null
  /** When it was read (ms); the clock is asked when it is left out. */
  at?: number
  /** For a trouble of one coin only (`gone`, one coin's orders): Hyperliquid's name for it. */
  coin?: string
  /** The kind's own detail, as troubleText takes it. */
  detail?: string
  seen?: SeenFacts
}

/** A trouble that is open: since its first bad read, with how many came in a row, and the last good read before it (0: none in this window). */
export type Trouble = {
  key: string
  source: SourceName
  kind: TroubleKind
  since: number
  lastAt: number
  okAt: number
  misses: number
  coin?: string
  detail?: string
  seen?: SeenFacts
}

/** The open troubles, and the last good read of each key. */
export type TroubleBook = { open: Trouble[]; okAt: Record<string, number> }

export const freshBook = (): TroubleBook => ({ open: [], okAt: {} })

/** One entry a source, or a source and coin. */
export const troubleKey = (source: SourceName, coin?: string): string => (coin === undefined ? source : `${source}:${coin}`)

/**
 * The book after one read: a good one closes the source's trouble, a bad one opens it or adds to its count (another kind
 * keeps `since`: it was off all the while). A read older than the last one noted changes nothing.
 */
export function bookAfter(book: TroubleBook, e: TroubleEntry, at: number): TroubleBook {
  const key = troubleKey(e.source, e.coin)
  const was = book.open.find(t => t.key === key)
  const okAt = book.okAt[key] ?? 0
  if (at < Math.max(okAt, was?.lastAt ?? 0)) return book
  const rest = book.open.filter(t => t.key !== key)
  if (e.kind === null) return { open: rest, okAt: { ...book.okAt, [key]: at } }
  const now: Trouble = {
    key,
    source: e.source,
    kind: e.kind,
    since: was?.since ?? at,
    lastAt: at,
    okAt,
    misses: (was?.misses ?? 0) + 1,
    ...(e.coin === undefined ? {} : { coin: e.coin }),
    ...(e.detail === undefined ? {} : { detail: e.detail }),
    ...(e.seen === undefined ? {} : { seen: e.seen }),
  }
  return { open: [...rest, now], okAt: book.okAt }
}

/** Worst first: an open trade, money and alerts, the chart, tests, extras; in each the oldest first. */
export const worstFirst = (list: readonly Trouble[]): Trouble[] => [...list].sort((a, b) => SOURCES[a.source].rank - SOURCES[b.source].rank || a.since - b.since)

let held = freshBook()

/** Notes what a read of a source came to (call it after good reads too: that is what closes a trouble). Gives the open trouble, or null. */
export async function trouble($: EngineInterface, entry: TroubleEntry): Promise<Trouble | null> {
  const at = entry.at ?? (await $.clock.now())
  held = bookAfter(held, entry, at)
  return held.open.find(t => t.key === troubleKey(entry.source, entry.coin)) ?? null
}

/** The troubles open now in this window, worst first. */
export const openTroubles = (): Trouble[] => worstFirst(held.open)

/** The last good read of a source in this window (ms); 0 for none: then nothing is known of it, good or bad. */
export const lastGood = (source: SourceName, coin?: string): number => held.okAt[troubleKey(source, coin)] ?? 0

/** The PC's clock was set back to `now`: what was noted "later" counts as noted now, or every read after it would be passed over as an older one. */
export function troublesBack(now: number): void {
  held = {
    open: held.open.map(t => ({ ...t, since: Math.min(t.since, now), lastAt: Math.min(t.lastAt, now), okAt: Math.min(t.okAt, now) })),
    okAt: Object.fromEntries(Object.entries(held.okAt).map(([key, at]) => [key, Math.min(at, now)])),
  }
}

/** Nobody reads these sources any more, or for another address: their open troubles go, of any coin, and nothing is known of them. */
export function troublesGone(sources: readonly SourceName[]): void {
  const isTheirs = (key: string): boolean => sources.some(s => key === s || key.startsWith(`${s}:`))
  held = { open: held.open.filter(t => !isTheirs(t.key)), okAt: Object.fromEntries(Object.entries(held.okAt).filter(([key]) => !isTheirs(key))) }
}

/** A desk registered anew starts with none (register). */
export function clearTroubles(): void {
  held = freshBook()
}

/**
 * Text that may be shown to the AI or copied out: links, addresses (wallet, internet, mail), long codes and the name in a
 * user folder taken out. It is for a source's rows and names, never a leave to print a source's own error text.
 */
export function cleanText(text: string): string {
  return text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)]+/gi, '(link)')
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '(mail)')
    .replace(/\b[A-Za-z]:[\\/]+Users[\\/]+[^\\/"'<>|:*?\r\n]+/gi, '~')
    .replace(/\/(home|Users)\/[^/\s"']+/g, '~')
    .replace(/\b0x[0-9a-fA-F]{4,}(…[0-9a-fA-F]+)?/g, '(address)')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, '(address)')
    .replace(/(?<![\w:])(?:[0-9a-fA-F]{1,4}:){4,7}[0-9a-fA-F]{1,4}(?![\w:])/g, '(address)')
    .replace(/(?<![\w])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{16,}/g, '(code)')
    .replace(/(?<![\w])[A-Za-z0-9_-]{28,}/g, '(code)')
}
