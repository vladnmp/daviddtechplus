// The fifteen kinds of trouble (1.5.7): what each one is, whose side it is, how an answer is told to be one of them, and
// the one form every trouble is said in: "<what happened>, so <what is off for you>. <Whose side>. <What still works>.
// (<kind>)", then at most one "Next:". Pure: no `$`, no read of its own.
//
// "Could not be read" is a kind here, never "nothing there" (hooks/shape.ts holds the three-way answer).

import type { TroubleKind } from '../types'
import { fmtClock } from './data'

export type { TroubleKind } from '../types'

/** Whose side a trouble is: this PC, the member, the other side (an exchange, a data source), or us. */
export type TroubleSide = 'pc' | 'you' | 'them' | 'us'

/** Every kind with its side, in the order of the plan's table. */
export const KIND_SIDES: Readonly<Record<TroubleKind, TroubleSide>> = {
  internet: 'pc',
  clock: 'pc',
  files: 'pc',
  claude: 'pc',
  away: 'pc',
  key: 'you',
  words: 'you',
  down: 'them',
  busy: 'them',
  place: 'them',
  gone: 'them',
  changed: 'them',
  order: 'them',
  update: 'us',
  lab: 'us',
}
export const TROUBLE_KINDS = Object.keys(KIND_SIDES) as TroubleKind[]

export const isTroubleKind = (v: unknown): v is TroubleKind => typeof v === 'string' && Object.hasOwn(KIND_SIDES, v)

/**
 * Every source by its short name (the facts for the AI use it): the name a member reads, what is read there, and how
 * much it matters when several fail at once (1 an open trade, 2 money and alerts, 3 the chart, 4 tests, 5 extras).
 */
export const SOURCES = {
  'hyperliquid.positions': { name: 'Hyperliquid', what: 'positions', rank: 1 },
  'hyperliquid.orders': { name: 'Hyperliquid', what: 'orders', rank: 1 },
  program: { name: 'The live program', what: 'the program\'s own note', rank: 1 },
  exchange: { name: 'The test exchange', what: 'orders', rank: 1 },
  'hyperliquid.fills': { name: 'Hyperliquid', what: 'trades', rank: 2 },
  'hyperliquid.prices': { name: 'Hyperliquid', what: 'prices', rank: 2 },
  'tv.inbox': { name: 'The TradingView inbox', what: 'alerts', rank: 2 },
  notes: { name: 'This PC', what: 'the desk\'s saved notes', rank: 2 },
  'hyperliquid.candles': { name: 'Hyperliquid', what: 'candles', rank: 3 },
  'hyperliquid.status': { name: 'Hyperliquid', what: 'its clock', rank: 3 },
  'hyperliquid.funding': { name: 'Hyperliquid', what: 'funding', rank: 4 },
  'hyperliquid.book': { name: 'Hyperliquid', what: 'the order book', rank: 4 },
  'kraken.data': { name: 'Kraken', what: 'prices and candles', rank: 3 },
  'coinbase.data': { name: 'Coinbase', what: 'prices and candles', rank: 3 },
  'binance.data': { name: 'Binance', what: 'prices and candles', rank: 3 },
  'bybit.data': { name: 'Bybit', what: 'prices and candles', rank: 3 },
  'binance.candles': { name: 'Binance', what: 'candles', rank: 4 },
  'binance.funding': { name: 'Binance', what: 'funding', rank: 4 },
  'bybit.oi': { name: 'Bybit', what: 'open interest', rank: 4 },
  'deribit.dvol': { name: 'Deribit', what: 'the crypto fear gauge', rank: 4 },
  'fred.vix': { name: 'FRED', what: 'the stock fear gauge', rank: 4 },
  'daviddtech.connector': { name: 'DaviddTech+', what: 'the forecast range', rank: 5 },
  version: { name: 'GitHub', what: 'the newest version', rank: 5 },
  claude: { name: 'Claude Code', what: 'its own part', rank: 5 },
} as const satisfies Record<string, { name: string; what: string; rank: 1 | 2 | 3 | 4 | 5 }>
export type SourceName = keyof typeof SOURCES

/** One read of a source and what is known around it. Everything but `source` may be left out: what is not known decides nothing. */
export type SourceAnswer = {
  source: SourceName
  /** The answer's HTTP status; absent when none came (the read threw, or did not end in time). */
  status?: number
  /** The answer's text, as sent. */
  text?: string
  /** The source's own error number, as Binance (-1121), Bybit (10001), Deribit (-32602) or the test exchange (-2015) give it. */
  code?: number
  /** The desk's own meter held the read back: nothing was sent. */
  isHeld?: boolean
  /** The answer came, but its form is not the one the desk reads (hooks/shape.ts). */
  isOdd?: boolean
  /** The coin asked for, by the coin list alone: traded, or not any more. Never guessed from an empty answer. */
  coin?: 'traded' | 'gone'
  /** The fixed BTC question at the same source, asked at the same time: whether it was answered well. */
  isBtcFine?: boolean
  /** What every other source tried did meanwhile: at least one answered, all sent a web page, or none answered at all. */
  others?: 'answer' | 'page' | 'silent'
  /** For how long this source has sent a web page, in ms. */
  pageMs?: number
}

/** A web page from one source counts as "refuses from here" only after this long, while others answer. */
export const PAGE_IS_PLACE_MS = 10 * 60_000

const KEY_CODES = new Set([-2015, -2014, -1022])
const GONE_CODES: Partial<Record<SourceName, number>> = { 'binance.candles': -1121, 'binance.funding': -1121, 'bybit.oi': 10001, 'deribit.dvol': -32602 }
/** Bybit's own "too many" (by address or by PC) comes with a 200. */
const BUSY_CODES = new Set([10006, 10018])

/** Whether an answer's text is a web page, not data. */
export const isPage = (text: string | undefined): boolean => text !== undefined && /^\s*<(!doctype|html|head|body|\?xml)/i.test(text)

/**
 * The kind of trouble an answer is; null when it is a good one. `internet` only when every source tried is silent or
 * sends a page; `gone` only by the coin list or the source's own number; `changed` only when the fixed BTC question
 * fails too (or where there is none, on an odd form). A refusal that nothing explains is `down`: the least it can be.
 */
export function readKind(a: SourceAnswer): TroubleKind | null {
  if (a.isHeld) return 'busy'
  // Bybit says 0 when all is well.
  const code = a.code === 0 ? undefined : a.code
  if (a.status === undefined) return a.others === 'silent' || a.others === 'page' ? 'internet' : 'down'
  if (code !== undefined && KEY_CODES.has(code)) return 'key'
  if (a.status === 429 || a.status === 418 || (code !== undefined && a.source === 'bybit.oi' && BUSY_CODES.has(code))) return 'busy'
  if (a.status === 403 || a.status === 451) return 'place'
  if (a.status < 400 && isPage(a.text)) return a.others === 'page' || a.others === 'silent' ? 'internet' : a.others === 'answer' && (a.pageMs ?? 0) >= PAGE_IS_PLACE_MS ? 'place' : 'down'
  if (code !== undefined && GONE_CODES[a.source] === code) return 'gone'
  // An error number in an answer that says "fine" is as odd as a form the desk does not read.
  const isOdd = a.isOdd === true || (a.status < 400 && code !== undefined)
  if (a.status < 400 && !isOdd) return null
  // Hyperliquid answers a coin it no longer trades with "500 null", and a live one that way when it is down.
  if (a.coin === 'gone') return 'gone'
  if (a.status >= 500) return 'down'
  if (a.isBtcFine === true) return 'lab'
  if (a.isBtcFine === false || isOdd) return 'changed'
  return 'down'
}

/** The kind behind the word $.mcp.connect answers with; null for one that is no trouble (connected, or never added). */
export function connectorKind(word: string): TroubleKind | null {
  return word === 'auth' ? 'key' : word === 'disabled' || word === 'policy' || word === 'unapproved' ? 'claude' : word === 'failed' ? 'down' : null
}

/** What fills a trouble's words. Every sentence is given without its full stop. */
export type TroubleFill = {
  source?: SourceName
  /** After "so": what is off for the member ("your orders cannot be read"). */
  off?: string
  /** What still works, or what was kept ("Your other 2 alerts are checked as usual"). */
  works?: string
  /**
   * The kind's own detail (see TROUBLE_WORDS): "14 s behind" (clock), "the stop: the smallest order is now $20" (order),
   * the whole sentence (words, update). Two are switches: 'page' (internet: a web page came), 'own' (busy: our own meter).
   */
  detail?: string
  /** The coin's everyday name, for `gone`. */
  coin?: string
  /** The last good read (ms): "What you see is from 14:02 UTC." */
  okAt?: number
  /** The one next step, in place of the kind's own; '' for none. */
  next?: string
}

/** "14:02 UTC". */
export const clockWords = (at: number): string => `${fmtClock(at).slice(0, 5)} UTC`

type Said = { what: string; side: string; tail?: string; next?: string }
const X = (f: TroubleFill): string => (f.source ? SOURCES[f.source].name : 'The source')
const so = (f: TroubleFill, own = ''): string => ((f.off ?? own) === '' ? '' : `, so ${f.off ?? own}`)
/** What the page showed at the last good read. */
const seenAt = (f: TroubleFill): string => (f.okAt ? `What you see is from ${clockWords(f.okAt)}` : '')

/** Each kind's words: what happened with what is off, whose side it is, what else to know, and its next step. */
const TROUBLE_WORDS: Readonly<Record<TroubleKind, (f: TroubleFill) => Said>> = {
  internet: f => ({ what: `This PC ${f.detail === 'page' ? 'gets a web page where the answers of every source should be' : `cannot reach ${f.source ? X(f) : 'Hyperliquid'} or any other source`}${so(f, 'nothing live can be read')}`, side: f.detail === 'page' ? 'Your PC: most likely a login page of this network, or a filter' : 'Your PC: the internet line, a VPN or a login page', tail: seenAt(f), next: `ask Claude "why can this PC not reach ${f.source ? X(f) : 'Hyperliquid'}"` }),
  clock: f => ({ what: `This PC's clock is ${f.detail ?? 'not the same as'} Hyperliquid's${so(f, 'a candle can be judged a little early or late')}`, side: 'Your PC', next: 'ask Claude "set this PC\'s clock right"' }),
  files: f => ({ what: `That was not saved: ${f.detail ?? 'the desk\'s saved notes could not be written'}${so(f)}`, side: 'Your PC', tail: f.works === undefined ? 'It works in this window until you close it' : '', next: 'ask Claude "make room in the Lab\'s saved notes"' }),
  claude: f => ({ what: `Claude Code did not let the Lab ${f.detail ?? 'do that'}${so(f)}`, side: 'Claude Code\'s side', tail: f.works === undefined ? 'The rest of the desk works' : '', next: 'ask Claude "check the Lab desk\'s install"' }),
  away: f => ({ what: `The program was not running ${f.detail ?? 'for a while'}${so(f)}`, side: 'Your PC', next: 'ask Claude "why did the live program stop"' }),
  key: f =>
    f.source === 'daviddtech.connector'
      ? { what: `DaviddTech+ is added but signed out${so(f, 'no forecast range is drawn')}`, side: 'Your sign-in', tail: f.works === undefined ? 'The rest of the desk works' : '', next: 'ask Claude "sign me in to DaviddTech+ again"' }
      : { what: `${X(f)} no longer takes your key${so(f, 'no new trades are made')}`, side: 'Your key', next: 'ask Claude "help me set a new test key"' },
  words: f => ({ what: f.detail ?? 'Those words were not understood', side: '' }),
  down: f => ({ what: `${X(f)} does not answer${so(f)}`, side: 'Not your side', tail: 'The Lab tries again by itself' }),
  busy: f => ({ what: `${f.detail === 'own' ? `The Lab is pausing its own reads to stay under ${X(f)}'s limit` : `${X(f)} asked us to wait`}${so(f)}`, side: f.detail === 'own' ? '' : 'Not your side', tail: seenAt(f) || 'The Lab asks again by itself' }),
  place: f => ({ what: `${X(f)} refuses requests from here${so(f)}`, side: 'Waiting does not help', next: 'ask Claude "the same without deep"' }),
  gone: f => ({ what: `${X(f)} no longer trades ${f.coin ?? 'that coin'}${so(f, 'its price is frozen')}`, side: 'Not your side' }),
  changed: f => ({ what: `${X(f)} changed how it sends ${f.detail ?? (f.source ? SOURCES[f.source].what : 'its answers')}${so(f, 'the Lab cannot read that')}`, side: 'Not your side: the Lab needs an update', next: 'ask Claude "work around it until the update"' }),
  order: f => ({ what: `${X(f)} said no to ${f.detail ?? 'an order: a reason the program does not know'}`, side: '', next: 'ask Claude "what did the test exchange refuse"' }),
  update: f => ({ what: f.detail ?? 'Something here is older than the Lab needs', side: '', next: 'ask Claude "update the Lab desk"' }),
  lab: f => ({ what: `The Lab stopped on something it did not expect${f.detail ? ` while ${f.detail}` : ''}${so(f, 'nothing was counted or changed')}`, side: 'Our side', next: 'ask Claude "check the Lab desk"' }),
}

/**
 * A trouble as the member reads it: one line in the shared form, its kind in brackets at the end, and one "Next:" line
 * when there is a step to take. `next: ''` leaves the step out (a reply that has its own).
 */
export function troubleText(kind: TroubleKind, fill: TroubleFill = {}): string {
  const { what, side, tail, next } = TROUBLE_WORDS[kind](fill)
  const said = [what, side, fill.works ?? '', tail ?? ''].map(s => s.trim().replace(/\.$/, '')).filter(s => s !== '')
  const step = fill.next ?? next ?? ''
  return `${said.join('. ')}. (${kind})${step === '' ? '' : `\nNext: ${step}`}`
}

const SHORT: Readonly<Record<TroubleKind, (x: string, what: string) => string>> = {
  internet: () => 'No internet on this PC',
  clock: () => 'This PC\'s clock is off',
  files: () => 'The desk\'s notes cannot be saved',
  claude: () => 'Claude Code stopped a part of the desk',
  away: () => 'The live program was not running',
  key: x => (x === 'DaviddTech+' ? 'DaviddTech+ is signed out' : `${x} refuses your key`),
  words: () => 'Those words were not understood',
  down: x => `${x} does not answer`,
  busy: x => `${x} asked us to wait`,
  place: x => `${x} refuses requests from here`,
  gone: x => `${x} no longer trades a coin of yours`,
  changed: (x, what) => `${x}: ${what} can't be read`,
  order: x => `${x} said no to an order`,
  update: () => 'A newer Lab is out',
  lab: () => 'The Lab stopped on something',
}

/** The same in a few plain words, for a status line or a list's head: "Hyperliquid does not answer". */
export function troubleShort(kind: TroubleKind, source?: SourceName): string {
  return SHORT[kind](source ? SOURCES[source].name : 'The source', source ? SOURCES[source].what : 'an answer')
}
