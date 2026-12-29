// The doors to the outside (1.5.7): what an answer from Hyperliquid, a history source or the TradingView inbox was, as
// one of the kinds of trouble (hooks/kinds.ts), and which coins Hyperliquid still trades. The reads themselves are made
// in hooks/register.tsx (post, deepGet, feedRead); each hands its answer in here. Memory only: nothing is saved.
//
// "Could not be read" is never "nothing there", and a coin is gone only when the list of coins says so.

import type { EngineInterface } from 'claude-code'

import type { Candle, TroubleKind } from '../types'
import { HeldBack } from './budget'
import { candleRows, coinListOf } from './data'
import type { CoinList } from './data'
import { isPage, readKind } from './kinds'
import type { SourceAnswer, SourceName } from './kinds'
import { brokerParts, isBrokerCoin, venueOf } from './venues'
import type { BrokerId } from './venues'
import { isMarket, nameOf } from './markets'
import { rowsIn } from './shape'
import { openTroubles, trouble, troublesBack } from './troubles'

/** A read that brought nothing the desk can use, with its kind; the words are the ones the desk has always said of it. */
export class DoorError extends Error {
  readonly kind: TroubleKind
  readonly source: SourceName
  constructor(kind: TroubleKind, source: SourceName, message: string) {
    super(message)
    this.kind = kind
    this.source = source
  }
}

// ---- how long an answer is waited for -------------------------------------------------------------------------------

/** An answer is waited for this long: one that never comes would hold up the command and every later read of that coin. */
const ANSWER_MS = 20_000
/**
 * So long after that no further read waits for the same source: one time limit for a whole command, not one for each of
 * its reads. Not when the source answered another read meanwhile: then that one question hangs, not the source.
 */
const HUSH_MS = 10_000
const hushAt = new Map<string, number>()
const heardAt = new Map<string, number>()
/** A command that still waits after this long says so. */
const WORD_MS = 2_000
/** The reads open now: whose answer is waited for, and since when. */
const readingNow = new Set<{ by: string; at: number }>()

/** Notes a read as open; the function it gives back ends it. */
export function nowReading(by: string, at: number): () => void {
  const mine = { by, at }
  readingNow.add(mine)
  return () => void readingNow.delete(mine)
}

/** One read of a source's address with that limit (`isPatient`: without it); throws when nothing came. */
export async function fetched($: EngineInterface, by: string, url: string, init: Parameters<EngineInterface['http']['fetch']>[1], isPatient = false): ReturnType<EngineInterface['http']['fetch']> {
  const now = await $.clock.now()
  const since = hushAt.get(by)
  if (!isPatient && since !== undefined && Math.abs(now - since) < HUSH_MS) throw new Error(`${by} did not answer in time`)
  const done = nowReading(by, now)
  try {
    const got = isPatient ? { value: await $.http.fetch(url, init) } : await inTime($, $.http.fetch(url, init), ANSWER_MS)
    if (got === null) {
      if ((heardAt.get(by) ?? -Infinity) < now) hushAt.set(by, await $.clock.now())
      throw new Error(`${by} did not answer in time`)
    }
    hushAt.delete(by)
    heardAt.set(by, await $.clock.now())
    return got.value
  } finally {
    done()
  }
}

/** Runs what a member asked for; when a read of it still waits after two seconds, one short line says whose answer it is. */
export async function withWord<T>($: EngineInterface, run: () => Promise<T>): Promise<T> {
  let timer: { cancel: () => void } | null = null
  const look = async (): Promise<void> => {
    const now = await $.clock.now()
    const slow = [...new Set([...readingNow].filter(x => now - x.at >= WORD_MS - 100).map(x => x.by))]
    if (slow.length > 0) $.ui.toast(`Still reading from ${slow.join(' and ')}, this can take a little while.`)
    else if (timer) timer = $.clock.after(WORD_MS / 2, () => void look().catch(() => undefined))
  }
  timer = $.clock.after(WORD_MS, () => void look().catch(() => undefined))
  try {
    return await run()
  } finally {
    ;(timer as { cancel: () => void } | null)?.cancel()
    timer = null
  }
}

/** The kind behind an error a read threw: the door's own, `busy` for one the desk held back itself, else `down`. */
export const kindOfError = (err: unknown): TroubleKind => (err instanceof DoorError ? err.kind : err instanceof HeldBack ? 'busy' : 'down')

// ---- what each address did lately ----------------------------------------------------------------------------------

type Try = { at: number; how: 'answer' | 'page' | 'silent'; /** Since when only web pages came, or null. */ pageFrom: number | null }
/** The last answer of each address (host), for telling "this source is silent" from "this PC has no internet". */
let tries = new Map<string, Try>()
/** What another address did counts this long. */
export const OTHERS_MS = 3 * 60_000

/** The address a source lives at: all of Hyperliquid's are one. */
const hostOf = (source: SourceName): string => source.split('.')[0] as string

function noteTry(source: SourceName, how: Try['how'], at: number): void {
  const was = tries.get(hostOf(source))
  tries.set(hostOf(source), { at, how, pageFrom: how === 'page' ? (was?.pageFrom ?? at) : null })
}

/** What every other address did in the last minutes: one answered, all sent a web page, none answered; undefined when none was asked. */
function othersOf(source: SourceName, now: number): SourceAnswer['others'] {
  const rest = [...tries].filter(([host, t]) => host !== hostOf(source) && now - t.at < OTHERS_MS).map(([, t]) => t.how)
  if (rest.length === 0) return undefined
  return rest.includes('answer') ? 'answer' : rest.includes('page') ? 'page' : 'silent'
}

// ---- the list of coins ---------------------------------------------------------------------------------------------

/** The last list of each dex and the one before it. */
let lists: { main: CoinList[]; xyz: CoinList[] } = { main: [], xyz: [] }

/** The PC's clock was set back to `now`: what was read "later" counts as read just before, or every list after it would be passed over as an old one. */
export function clockBack(now: number): void {
  const capped = (l: CoinList): CoinList => (l.at < now ? l : { ...l, at: now - 1 })
  lists = { main: lists.main.map(capped), xyz: lists.xyz.map(capped) }
  for (const [host, t] of tries) if (t.at > now) tries.delete(host)
  for (const good of goodCoins.values()) for (const [coin, at] of good) if (at > now) good.delete(coin)
  troublesBack(now)
  // Whether it is right now is for the next two answers to say (noteClock).
  pcClock.last = null
}

// ---- this PC's clock ------------------------------------------------------------------------------------------------

/** Off by more than this, the clock is worth a word unasked: closes and reached prices are then looked for at the wrong time. */
export const CLOCK_OFF_MS = 60_000
/** Two answers in a row must say the same, give or take this: one that lay about while the PC slept says nothing of its clock. */
const CLOCK_SAME_MS = 15_000
/** How far the PC was ahead of Hyperliquid (behind: below 0) at the last answer, and once two agreed that it is off (0: it is not, or not known). */
let pcClock: { last: number | null; off: number } = { last: null, off: 0 }

/**
 * Compares the PC's clock with the time an answer of Hyperliquid carries (its `date`; none: nothing is known). True when what is
 * known of it changed. One that took long says nothing: its time is the one it was made at, and a PC that slept meanwhile gets
 * all that were on their way at once, so two that agree would call a right clock wrong.
 */
export async function noteClock($: EngineInterface, date: string | undefined, askedAt?: number): Promise<boolean> {
  const theirs = Date.parse(date ?? '')
  if (!Number.isFinite(theirs)) return false
  const at = await $.clock.now()
  if (askedAt !== undefined && Math.abs(at - askedAt) > CLOCK_SAME_MS) return false
  const { last, off: was } = pcClock
  pcClock.last = at - theirs
  if (last === null || Math.abs(last - pcClock.last) > CLOCK_SAME_MS) return false
  pcClock.off = Math.abs(pcClock.last) > CLOCK_OFF_MS ? pcClock.last : 0
  if ((was !== 0) === (pcClock.off !== 0)) return false
  await trouble($, { source: 'hyperliquid.status', kind: pcClock.off === 0 ? null : 'clock', at, ...(pcClock.off === 0 ? {} : { detail: clockOffWords() ?? '' }) })
  return true
}

/** "2 h ahead of", "5 min behind" (then: Hyperliquid's); null while the PC's clock is right or not known. */
export function clockOffWords(): string | null {
  const min = Math.round(Math.abs(pcClock.off) / 60_000)
  if (min === 0) return null
  const long = min < 90 ? `${min} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`
  return pcClock.off > 0 ? `${long} ahead of` : `${long} behind`
}

/** Takes in a list of coins as it came (metaAndAssetCtxs); one that cannot be read changes nothing. */
export function noteList(raw: unknown, at: number, isXyz = false): void {
  const list = coinListOf(raw, at, isXyz)
  if (!list) return
  const key = isXyz ? 'xyz' : 'main'
  // Two looks: a coin missing once may be a list made while it was read.
  if (list.at > (lists[key][0]?.at ?? -Infinity)) lists[key] = [list, ...lists[key]].slice(0, 2)
}

/**
 * Whether Hyperliquid trades a coin, by its own list alone: `gone` when the list marks it so, or when it is missing from
 * two whole lists in a row; null when that is not known (no list yet, a list cut short, missing only once).
 */
export function coinState(coin: string): 'traded' | 'gone' | null {
  // Hyperliquid's lists say nothing of another broker's coin.
  if (isBrokerCoin(coin)) return null
  const [now, before] = lists[isMarket(coin) ? 'xyz' : 'main']
  if (!now) return null
  if (now.gone.has(coin)) return 'gone'
  if (now.names.has(coin)) return 'traded'
  return now.isWhole && before?.isWhole && !before.names.has(coin) ? 'gone' : null
}

/** When the list that would hold a coin was last read (0: never), and whether it was missing there. */
export function coinLook(coin: string): { at: number; isMissing: boolean } {
  if (isBrokerCoin(coin)) return { at: 0, isMissing: false }
  const now = lists[isMarket(coin) ? 'xyz' : 'main'][0]
  return { at: now?.at ?? 0, isMissing: now !== undefined && !now.names.has(coin) }
}

// ---- Hyperliquid ---------------------------------------------------------------------------------------------------

const INFO_SOURCES: Readonly<Record<string, SourceName>> = {
  metaAndAssetCtxs: 'hyperliquid.prices',
  allMids: 'hyperliquid.prices',
  candleSnapshot: 'hyperliquid.candles',
  fundingHistory: 'hyperliquid.funding',
  l2Book: 'hyperliquid.book',
  clearinghouseState: 'hyperliquid.positions',
  frontendOpenOrders: 'hyperliquid.orders',
  orderStatus: 'hyperliquid.orders',
  userFills: 'hyperliquid.fills',
  userFillsByTime: 'hyperliquid.fills',
  exchangeStatus: 'hyperliquid.status',
}
/** Noted by whoever reads the open trades and the member's fills, which knows more than whether an answer came. */
const NOT_HERE: ReadonlySet<SourceName> = new Set(['hyperliquid.positions', 'hyperliquid.orders', 'hyperliquid.fills'])

/** What a request to the info address asks for, and the coin it is about. */
export function askOf(body: string): { source: SourceName; coin: string | null } {
  try {
    const o = JSON.parse(body) as { type?: unknown; coin?: unknown; req?: { coin?: unknown } } | null
    const coin = o?.req?.coin ?? o?.coin
    return { source: INFO_SOURCES[String(o?.type)] ?? 'hyperliquid.prices', coin: typeof coin === 'string' ? coin : null }
  } catch {
    return { source: 'hyperliquid.prices', coin: null }
  }
}

/** The coins each source gave good rows for, and when; a coin whose read failed since is taken out. */
let goodCoins = new Map<SourceName, Map<string, number>>()

/**
 * Whether a bad read is one coin's own: the source gave good rows for another coin in the last minutes, and has not
 * failed for that one since. Its reader says it; for the source it is no trouble (it would open and close in turn).
 */
function isOneCoin(source: SourceName, coin: string | null, kind: TroubleKind, at: number): boolean {
  if (coin === null) return false
  const good = goodCoins.get(source)
  good?.delete(coin)
  return (kind === 'down' || kind === 'changed') && [...(good?.values() ?? [])].some(t => at - t < OTHERS_MS)
}

const noteGood = (source: SourceName, coin: string, at: number): void => void goodCoins.set(source, (goodCoins.get(source) ?? new Map<string, number>()).set(coin, at))

/** The sources whose rows are read here (candlesIn, pricesIn): only that closes `changed` for them. */
const ROWS_HERE: ReadonlySet<SourceName> = new Set(['hyperliquid.candles', 'hyperliquid.prices'])

/**
 * Notes how a read of a source went. A good answer closes what an earlier one opened, but not `changed` where the rows
 * are read here: whether they can be is known only then. A coin that is gone is no trouble of the source.
 */
async function noteDoor($: EngineInterface, source: SourceName, kind: TroubleKind | null, at: number, coin: string | null = null): Promise<void> {
  if (NOT_HERE.has(source) || kind === 'gone') return
  if (kind !== null && isOneCoin(source, coin, kind, at)) return
  // Candles are good once their rows are read (candlesIn); the rest once they came.
  if (kind === null && coin !== null && source !== 'hyperliquid.candles') noteGood(source, coin, at)
  if (kind === null && ROWS_HERE.has(source) && openTroubles().some(t => t.source === source && t.coin === undefined && t.kind === 'changed')) return
  await trouble($, { source, kind, at })
}

/** The JSON of one answer from the info address, or a DoorError with its kind. */
export async function infoAnswer($: EngineInterface, body: string, status: number, text: string, at: number): Promise<unknown> {
  const { source, coin } = askOf(body)
  let raw: unknown
  let isBroken = false
  if (status < 300) {
    try {
      raw = JSON.parse(text) as unknown
    } catch {
      isBroken = true
    }
  }
  const page = isPage(text)
  noteTry(source, page ? 'page' : 'answer', at)
  const from = tries.get(hostOf(source))?.pageFrom
  const state = coin === null ? null : coinState(coin)
  // Cut short or empty, it is a bad moment of theirs, never another form (that is for who reads the rows to say).
  const kind = readKind({ source, status, text, others: othersOf(source, at), ...(state ? { coin: state } : {}), ...(from == null ? {} : { pageMs: at - from }) }) ?? (status < 300 && !isBroken ? null : 'down')
  await noteDoor($, source, kind, at, coin)
  if (kind === null) return raw
  const what = kind === 'gone' && coin !== null ? `Hyperliquid no longer trades ${nameOf(coin)}` : status >= 300 ? `Hyperliquid answered ${status}` : page ? 'Hyperliquid answered with a web page' : 'Hyperliquid sent a broken answer'
  throw new DoorError(kind, source, what)
}

/** A read of the info address that broke off or never came: `internet` when every other source is silent too, else `down`. */
export async function infoSilent($: EngineInterface, body: string, err: unknown, at: number): Promise<DoorError> {
  const { source, coin } = askOf(body)
  noteTry(source, 'silent', at)
  const kind = readKind({ source, others: othersOf(source, at) }) ?? 'down'
  await noteDoor($, source, kind, at, coin)
  return new DoorError(kind, source, err instanceof Error ? err.message : String(err))
}

/** The candles of an answer: none is a good answer (a quiet coin); rows that cannot be read are `changed`, never "none". */
export async function candlesIn($: EngineInterface, raw: unknown, coin: string, at: number): Promise<Candle[]> {
  const got = candleRows(raw)
  const rows = rowsIn(got)
  // A broker's answer was read and noted at its own door (brokerNote): nothing here is Hyperliquid's.
  const broker = brokerParts(coin)
  if (broker) {
    if (rows === null) throw new DoorError('changed', `${broker.id}.data`, `${venueOf(coin)} sent candles the desk cannot read`)
    return rows
  }
  if (rows === null && coinState(coin) === 'gone') throw new DoorError('gone', 'hyperliquid.candles', `Hyperliquid no longer trades ${nameOf(coin)}`)
  if (rows !== null) noteGood('hyperliquid.candles', coin, at)
  if (rows !== null || !isOneCoin('hyperliquid.candles', coin, 'changed', at)) await trouble($, { source: 'hyperliquid.candles', kind: rows === null ? 'changed' : null, at, ...(got.is === 'unreadable' && got.seen ? { seen: got.seen } : {}) })
  if (rows === null) throw new DoorError('changed', 'hyperliquid.candles', 'Hyperliquid sent candles the desk cannot read')
  return rows
}

/** The prices read into `market`, noted and given back: null, though an answer came, is an answer the desk cannot read. */
export async function pricesIn<T>($: EngineInterface, market: T | null, at: number): Promise<T | null> {
  await trouble($, { source: 'hyperliquid.prices', kind: market === null ? 'changed' : null, at })
  return market
}

/** Notes how a read of one of the other brokers went (hooks/brokers.ts): null a good answer; `isSilent`: none came at all. */
export async function brokerNote($: EngineInterface, id: BrokerId, kind: TroubleKind | null, at: number, isSilent = false): Promise<void> {
  const source: SourceName = `${id}.data`
  noteTry(source, isSilent ? 'silent' : 'answer', at)
  await noteDoor($, source, kind, at)
}

// ---- the history sources and the inbox -----------------------------------------------------------------------------

/** The source a plain address belongs to, or null for one the desk does not know. */
export function sourceOf(url: string): SourceName | null {
  const host = /^https?:\/\/([^/?#]+)/i.exec(url)?.[1]?.toLowerCase() ?? ''
  if (host.endsWith('binance.com')) return /fundingrate/i.test(url) ? 'binance.funding' : 'binance.candles'
  if (host.endsWith('bybit.com')) return 'bybit.oi'
  if (host.endsWith('deribit.com')) return 'deribit.dvol'
  if (host.endsWith('stlouisfed.org')) return 'fred.vix'
  return null
}

/** A source's own error number in its answer (Bybit's retCode, Binance's code, Deribit's error code). */
function codeOf(source: SourceName, text: string): number | undefined {
  const at = source === 'bybit.oi' ? /"retCode"\s*:\s*(-?\d+)/.exec(text) : source === 'deribit.dvol' ? /"error"\s*:\s*\{[^}]*"code"\s*:\s*(-?\d+)/.exec(text) : source.startsWith('binance.') ? /^\s*\{\s*"code"\s*:\s*(-?\d+)/.exec(text) : null
  return at ? Number(at[1]) : undefined
}

/** Notes how a read of a history source went (`status` null: it broke off). The text goes on to its reader as it came. */
export async function deepNote($: EngineInterface, url: string, status: number | null, text: string, at: number): Promise<void> {
  const source = sourceOf(url)
  if (source === null) return
  noteTry(source, status === null ? 'silent' : isPage(text) ? 'page' : 'answer', at)
  const from = tries.get(hostOf(source))?.pageFrom
  const code = codeOf(source, text)
  const kind = readKind({ source, others: othersOf(source, at), ...(status === null ? {} : { status, text }), ...(code === undefined ? {} : { code }), ...(from == null ? {} : { pageMs: at - from }) })
  await noteDoor($, source, kind, at)
}

/** Whether a source refuses requests from here (its last answer): waiting does not help, so nobody is told to. */
export const isRefusing = (source: SourceName): boolean => openTroubles().some(t => t.source === source && t.kind === 'place')

/** How a read of the TradingView inbox went, for the kind of its trouble: `status` null when none came. */
export async function inboxNote($: EngineInterface, status: number | null, text: string, isOdd: boolean, at: number): Promise<void> {
  noteTry('tv.inbox', status === null ? 'silent' : isPage(text) ? 'page' : 'answer', at)
  await trouble($, { source: 'tv.inbox', kind: readKind({ source: 'tv.inbox', others: othersOf('tv.inbox', at), ...(status === null ? {} : { status, text, isOdd }) }), at })
}

/** The inbox is not read any more (switched off, another link): what was wrong with it holds no longer. */
export async function inboxOver($: EngineInterface, at: number): Promise<void> {
  if (openTroubles().some(t => t.source === 'tv.inbox')) await trouble($, { source: 'tv.inbox', kind: null, at })
}

/** Whether an answer is our own server's "I do not know that link" (tvalerts.py), not any other 404 on the way there. */
export function isUnknownLink(status: number, text: string): boolean {
  if (status !== 404) return false
  try {
    const o = JSON.parse(text) as { ok?: unknown; error?: unknown } | null
    return o?.ok === false && typeof o.error === 'string' && /^unknown alert link\b/i.test(o.error)
  } catch {
    return false
  }
}

// ---- time ----------------------------------------------------------------------------------------------------------

/** A read waited for `ms` at most, so one that never ends holds up nothing after it: null when its time is over (it goes on by itself). */
export async function inTime<T>($: EngineInterface, read: Promise<T>, ms: number): Promise<{ value: T } | null> {
  // One that fails after its time is over is nobody's error any more.
  read.catch(() => undefined)
  let over: { cancel: () => void } | null = null
  try {
    return await Promise.race([
      read.then(value => ({ value })),
      new Promise<null>(done => {
        over = $.clock.after(ms, () => done(null))
      }),
    ])
  } finally {
    // The read came first: no timer is left waiting for it.
    ;(over as { cancel: () => void } | null)?.cancel()
  }
}

/** A saved note is waited for this long at most, to be read or to be saved; one that stayed silent is asked again after SILENT_REST_MS at the earliest. */
const NOTE_WAIT_MS = 2_000
const SILENT_REST_MS = 30_000
/** While one note is silent the whole store may be: the others are waited for this long, so a reply that reads many of them still comes in time. */
const NOTE_SHORT_MS = 300
/** The notes whose last read did not end in time, and when that was seen. */
const silentAt = new Map<string, number>()
/** The notes with a save that ran out of time and has not ended since, and when that was seen: while there is one, the store is stuck. */
const lateSaves = new Map<string, number>()

async function noteIn<T>($: EngineInterface, key: string, ask: () => Promise<T>): Promise<{ value: T } | null> {
  if (silentAt.size > 0) {
    const now = await $.clock.now()
    for (const [k, at] of silentAt) if (Math.abs(now - at) >= SILENT_REST_MS) silentAt.delete(k)
    if (silentAt.has(key)) return null
  }
  const asked = ask().then(value => ({ value }), () => null)
  const got = await inTime($, asked, silentAt.size > 0 ? NOTE_SHORT_MS : NOTE_WAIT_MS)
  if (got) return got.value
  silentAt.set(key, await $.clock.now())
  return null
}

/**
 * A saved note as it is now (`value` undefined when there is none), or null when it could not be read just now: the store
 * refused, or did not answer in time (then no hook waits for it again for a while). Nothing is saved over it then.
 */
export async function readNote($: EngineInterface, key: string): Promise<{ value: unknown } | null> {
  return noteIn($, key, () => $.store.get(key))
}
/** The same for a note whose absence and whose failed read mean the same to who asks: undefined. */
export async function noteValue($: EngineInterface, key: string): Promise<unknown> {
  return (await readNote($, key))?.value
}
/**
 * Saves a note, or takes it out (dropNote): whether that is known to be done. Waited for as a read is, so no reply waits
 * for a save that never ends; that one may still land, and until it does the others are waited for a moment alone. Once it
 * has, each has its full time again: a save that is done is not said to have failed because one before it was slow.
 */
export async function saveNote($: EngineInterface, key: string, value: Parameters<EngineInterface['store']['set']>[1]): Promise<boolean> {
  return isSaved($, key, $.store.set(key, value))
}
export async function dropNote($: EngineInterface, key: string): Promise<boolean> {
  return isSaved($, key, $.store.delete(key))
}
/** Whether a save that ran out of time has not ended yet: the store is stuck, it did not refuse. */
export const isStoreStuck = (): boolean => lateSaves.size > 0
async function isSaved($: EngineInterface, key: string, save: Promise<unknown>): Promise<boolean> {
  const done = save.then(() => true, () => false)
  if (lateSaves.size > 0) {
    const now = await $.clock.now()
    for (const [k, at] of lateSaves) if (Math.abs(now - at) >= SILENT_REST_MS) lateSaves.delete(k)
    if (lateSaves.has(key)) return false
  }
  const got = await inTime($, done, lateSaves.size > 0 ? NOTE_SHORT_MS : NOTE_WAIT_MS)
  if (got) return got.value
  const at = await $.clock.now()
  lateSaves.set(key, at)
  void done.then(() => {
    if (lateSaves.get(key) === at) lateSaves.delete(key)
  })
  return false
}
/** The names of all saved notes; null when they could not be read just now. */
export async function noteKeys($: EngineInterface): Promise<string[] | null> {
  return (await noteIn($, ' all', () => $.store.keys()))?.value ?? null
}

/** A desk registered anew knows nothing of the reads before. */
export function clearDoors(): void {
  silentAt.clear()
  lateSaves.clear()
  goodCoins = new Map()
  tries = new Map()
  lists = { main: [], xyz: [] }
  pcClock = { last: null, off: 0 }
}
