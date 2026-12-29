// The test reply's extra lines (1.5.6): live-like fills priced from the order book now ("fill live", "size 1000"),
// the room a rule leaves for costs, the thin-market line, the unseen part without its 3 best trades, and the note when
// a history study already read the unseen part. Pure: no `$`, no reads. register.tsx reads the one order book (l2Book)
// and the store, and hands them here. Nothing here touches the judging: the luck line is the close fills' own.

import type { Candle } from '../types'
import type { Funding, PartResult, TestResult, Trade } from './honest'
import { MIN_UNSEEN, fundingBetween, partResult, runningTotal } from './honest'
import { MIN_CASES, pct } from './history'

/** How long the reply waits for the order book once the test math is done (it was asked for before the history read). */
export const BOOK_WAIT_MS = 1_500
/** The dollar size of one trade for live-like fills and the thin-market line, unless one is given. */
export const FILL_SIZE = 10_000
/** Live-like fills come a little after the close, so funding is counted from 1 s after the entry close to 1 s after the exit close. */
export const FUND_LAG_MS = 1_000
/** The side-of-book term, as a share of the half-spread: added when the fill goes against the last tick, taken off when it goes with it. */
export const SIDE_SHARE = 0.75
/** A fill never costs less than this share of the half-spread. */
export const MIN_SHARE = 0.25
/** The 3 best trades the D1 line leaves out. */
export const BEST_LEFT_OUT = 3

/** One price level of the book: its price and size in coins. */
export type Level = { px: number; sz: number }
/** The order book now: bids from the best down, asks from the best up, the mid and the half-spread as a share of the mid. */
export type Book = { coin: string; time: number; bids: Level[]; asks: Level[]; mid: number; half: number }

/**
 * Hyperliquid's l2Book answer as a book: `{coin, time, levels: [bids, asks]}`, each level `{px, sz, n}` with px and sz
 * as strings. Null for anything else (null for a coin it has no book for, '[]', a side with no levels, a crossed book).
 */
export function parseBook(raw: unknown): Book | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as { coin?: unknown; time?: unknown; levels?: unknown }
  if (!Array.isArray(o.levels) || o.levels.length < 2) return null
  const side = (xs: unknown): Level[] =>
    (Array.isArray(xs) ? xs : [])
      .map(l => {
        const x = (l && typeof l === 'object' ? l : {}) as { px?: unknown; sz?: unknown }
        return { px: Number(x.px), sz: Number(x.sz) }
      })
      .filter(l => Number.isFinite(l.px) && l.px > 0 && Number.isFinite(l.sz) && l.sz > 0)
  const bids = side(o.levels[0]).sort((a, b) => b.px - a.px)
  const asks = side(o.levels[1]).sort((a, b) => a.px - b.px)
  const bid = bids[0]
  const ask = asks[0]
  if (!bid || !ask || ask.px <= bid.px) return null
  const mid = (bid.px + ask.px) / 2
  const time = Number(o.time)
  return { coin: typeof o.coin === 'string' ? o.coin : '', time: Number.isFinite(time) ? time : 0, bids, asks, mid, half: (ask.px - bid.px) / 2 / mid }
}

/**
 * What an order of `usd` dollars costs walking these levels, as a share of the mid (the half-spread included): the
 * average fill price against the mid. Null when the levels hold less than `usd` (it does not fill in the book now).
 */
export function walkCost(levels: readonly Level[], usd: number, mid: number): number | null {
  if (!(usd > 0) || !(mid > 0)) return null
  let got = 0
  let qty = 0
  for (const l of levels) {
    const n = l.px * l.sz
    if (got + n >= usd) {
      qty += (usd - got) / l.px
      return Math.abs(usd / qty / mid - 1)
    }
    got += n
    qty += l.sz
  }
  return null
}

/** Dollars resting on one side of the book. */
export function depth(levels: readonly Level[]): number {
  return levels.reduce((p, l) => p + l.px * l.sz, 0)
}

/**
 * The side-of-book term for one fill at a candle's close: a buy after the close went down (or a sell after it went up)
 * goes against the last change, +0.75 of the half-spread; with it, -0.75; 0 when the close did not change.
 */
export function sideTerm(kind: 'buy' | 'sell', before: number, at: number, half: number): number {
  const d = Math.sign(at - before)
  if (!Number.isFinite(d) || d === 0) return 0
  const isAgainst = kind === 'buy' ? d < 0 : d > 0
  return (isAgainst ? 1 : -1) * SIDE_SHARE * half
}

/**
 * The trades again with live-like fills: each fill pays the book walk of its own side at `usd` (a long's entry and a
 * short's exit walk the asks, the others the bids) plus the side-of-book term at a close (none for a stop or take
 * profit inside the candle), never under a quarter of the half-spread; funding is counted 1 s later at both ends. The
 * open last trade pays its exit at the last close. `candles` are the ones the trades ran on. Null when either side of
 * the book holds less than `usd`. `cost`: the mean cost of a fill, as a share.
 */
export function liveTrades(trades: readonly Trade[], candles: readonly Candle[], funding: readonly Funding[], book: Book, usd: number, side: 'long' | 'short'): { trades: Trade[]; cost: number } | null {
  const buy = walkCost(book.asks, usd, book.mid)
  const sell = walkCost(book.bids, usd, book.mid)
  if (buy === null || sell === null) return null
  const step = candles.length > 1 ? (candles[1] as Candle).t - (candles[0] as Candle).t : 3_600_000
  const sign = side === 'long' ? 1 : -1
  const into: 'buy' | 'sell' = side === 'long' ? 'buy' : 'sell'
  const out: 'buy' | 'sell' = side === 'long' ? 'sell' : 'buy'
  const fillCost = (kind: 'buy' | 'sell', at: number, isClose: boolean): number => {
    const c = candles[at]
    const b = candles[at - 1]
    const term = isClose && c && b ? sideTerm(kind, b.c, c.c, book.half) : 0
    return Math.max(MIN_SHARE * book.half, (kind === 'buy' ? buy : sell) + term)
  }
  let sum = 0
  const live = trades.map(t => {
    const costIn = fillCost(into, t.i, true)
    const costOut = fillCost(out, t.j, t.why === undefined)
    sum += costIn + costOut
    const fund = -sign * fundingBetween(funding, t.t + step + FUND_LAG_MS, t.t2 + step + FUND_LAG_MS)
    return { ...t, funding: fund, ret: t.ret - t.funding + fund - costIn - costOut }
  })
  return { trades: live, cost: trades.length > 0 ? sum / (2 * trades.length) : 0 }
}

/** The unseen part with live-like fills, as the test's own unseen part is made (partResult on the same candles). */
export function liveUnseen(r: TestResult, candles: readonly Candle[], funding: readonly Funding[], book: Book, usd: number): { part: PartResult; cost: number } | null {
  const got = liveTrades(r.unseen.trades, candles, funding, book, usd, r.spec.side)
  return got ? { part: partResult(got.trades, candles, r.cut, candles.length, r.spec.side), cost: got.cost } : null
}

/** A whole number with commas: 19,257. */
const commas = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
/** Dollars as said: $10,000. */
export const usdText = (n: number) => `$${commas(n)}`
/** A cost a side to 3 decimals, as the fee is said ("0.012%"); a cost that rounds to nothing is "under 0.001%". */
export const sideText = (x: number) => (x * 100 < 0.0005 ? 'under 0.001%' : `${(x * 100).toFixed(3)}%`)
/** Dollars rounded to 2 figures, for "about $19,000". */
const about = (n: number) => {
  if (n < 100) return Math.round(n)
  const k = 10 ** (Math.floor(Math.log10(n)) - 1)
  return Math.round(n / k) * k
}

/** The largest round size (one figure, rounded down) that fills on both sides of the book now; 0 when not even $1 does. */
export function sizeThatFits(book: Book): number {
  const thin = Math.min(depth(book.bids), depth(book.asks))
  if (thin < 1) return 0
  const k = 10 ** Math.floor(Math.log10(thin))
  return Math.floor(thin / k) * k
}

/**
 * "Live-like fills, 0.011% a side worse (order book now, $10,000): unseen +1.7% instead of +2.1%." Under 10 unseen
 * trades the test holds its numbers back, so this line does too: the cost is the order book's, the result is not said.
 */
export function liveLine(close: PartResult, live: PartResult, cost: number, usd: number): string {
  if (close.n < MIN_CASES) return `Live-like fills, ${sideText(cost)} a side worse (order book now, ${usdText(usd)}); under ${MIN_CASES} unseen trades, no numbers.`
  return `Live-like fills, ${sideText(cost)} a side worse (order book now, ${usdText(usd)}): unseen ${pct(live.total, 1)} instead of ${pct(close.total, 1)}.`
}

/** "Live-like fills: $100,000 does not fill in the order book now (about $19,000 on the thinner side). Size 10000 fits." */
export function noFillLine(book: Book, usd: number): string {
  const thin = Math.min(depth(book.bids), depth(book.asks))
  const fits = sizeThatFits(book)
  return `Live-like fills: ${usdText(usd)} does not fill in the order book now (about ${usdText(about(thin))} on the thinner side).${fits >= 1 ? ` Size ${fits} fits.` : ''}`
}

/** The lines said when live-like fills are asked where there is no order book to read. */
export const LIVE_NOT_HERE = {
  practice: 'Live-like fills read the order book now, so they wait while Practice (Replay) is on.',
  deep: 'Live-like fills read Hyperliquid\'s order book, so they run without "deep".',
  file: 'Live-like fills need a Hyperliquid coin\'s order book; a candle file has none.',
  across: 'Live-like fills run on one coin at a time.',
  none: 'Live-like fills: no order book came back just now, so this reply has close fills only.',
} as const
/** Live-like fills asked on a test with no unseen trade. */
export const NO_UNSEEN = 'Live-like fills: no unseen trades to price.'
/** A size said without "fill live", where the market is not thin (a thin one is priced at that size). */
export const SIZE_ALONE = 'Size is for live-like fills: add fill live.'

/** "4 times", "1.5 times": how many fees a cost is. */
const times = (r: number) => (r >= 2 ? `${Math.round(r)} times` : `${r.toFixed(1)} times`)

/**
 * B13, the thin-market line, from the book now at `usd` (both sides walked, their mean): only when that costs more
 * than the fee a side, or when the book cannot fill `usd`. "" otherwise.
 * "Thin market now: a $10,000 order costs about 0.18% a side, 4 times the fee, from the order book now."
 */
export function thinLine(book: Book, usd: number, fee: number): string {
  const buy = walkCost(book.asks, usd, book.mid)
  const sell = walkCost(book.bids, usd, book.mid)
  if (buy === null || sell === null) {
    const thin = Math.min(depth(book.bids), depth(book.asks))
    return `Thin market now: a ${usdText(usd)} order does not fill in the order book now (about ${usdText(about(thin))} on the thinner side).`
  }
  const mean = (buy + sell) / 2
  if (!(mean > fee)) return ''
  return `Thin market now: a ${usdText(usd)} order costs about ${Number((mean * 100).toPrecision(2))}% a side${fee > 0 ? `, ${times(mean / fee)} the fee` : ''}, from the order book now.`
}

/**
 * B12, room for costs: the mean result over every trade, seen and unseen, halved (a trade pays two sides), to 3
 * decimals. "" at or below zero, and where the test gives no verdict (under 30 unseen trades, or not run).
 * "Room for costs on top of the fee: 0.012% a side across all 43 trades." The results have the fee and funding taken off.
 */
export function roomLine(r: TestResult): string {
  if (r.needs || r.unseen.n < MIN_UNSEEN) return ''
  const all = [...r.seen.trades, ...r.unseen.trades]
  if (all.length === 0) return ''
  const room = all.reduce((p, t) => p + t.ret, 0) / all.length / 2
  if (!(room > 0)) return ''
  return `Room for costs on top of the fee: ${sideText(room)} a side across all ${commas(all.length)} trades.`
}

/**
 * D1: the trades all together without their 3 best (the 3 highest results left out, the rest compounded in their own
 * order, as the test's own total is), and with them. Null under 30 trades, as the drop range.
 */
export function withoutBest(trades: readonly Trade[]): { without: number; with: number } | null {
  if (trades.length < MIN_UNSEEN) return null
  const best = new Set([...trades.keys()].sort((a, b) => (trades[b] as Trade).ret - (trades[a] as Trade).ret).slice(0, BEST_LEFT_OUT))
  let rest = 1
  let all = 1
  trades.forEach((t, k) => {
    all = runningTotal(all, t.ret)
    if (!best.has(k)) rest = runningTotal(rest, t.ret)
  })
  return { without: rest - 1, with: all - 1 }
}

/** "Without its 3 best trades: -1.2% all together (with them +4.3%)." */
export function bestLine(b: { without: number; with: number }): string {
  return `Without its ${BEST_LEFT_OUT} best trades: ${pct(b.without, 1)} all together (with them ${pct(b.with, 1)}).`
}

/** D2: the history studies kept, per coin and interval ("BTC 1h"): the condition (as parseCondition writes it), the last candle read, when. */
export type Studied = Record<string, { c: string; t: number; at: number }[]>
/** At most this many studies per coin and interval, and this many coins and intervals; the oldest go first. */
export const STUDIED_PER = 20
export const STUDIED_WHERE = 30

/** The kept studies as saved, anything else left out. */
export function studiedFrom(raw: unknown): Studied {
  const out: Studied = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [where, rows] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(rows)) continue
    const ok = rows.filter((x): x is { c: string; t: number; at: number } => !!x && typeof x === 'object' && typeof (x as { c?: unknown }).c === 'string' && Number.isFinite((x as { t?: unknown }).t) && Number.isFinite((x as { at?: unknown }).at))
    if (ok.length > 0) out[where] = ok.map(x => ({ c: x.c, t: x.t, at: x.at }))
  }
  return out
}

/** One more study kept (the same condition there again replaces the older one), within the caps. */
export function studiedAdd(s: Studied, where: string, row: { c: string; t: number; at: number }): Studied {
  const out: Studied = { ...s, [where]: [...(s[where] ?? []).filter(x => x.c !== row.c), row].slice(-STUDIED_PER) }
  const wheres = Object.keys(out).sort((a, b) => Math.max(...(out[a] ?? []).map(x => x.at)) - Math.max(...(out[b] ?? []).map(x => x.at)))
  for (const w of wheres.slice(0, Math.max(0, wheres.length - STUDIED_WHERE))) delete out[w]
  return out
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * The peek note: a study of this same entry condition on this coin and interval that read up to the unseen part's
 * start or later (the newest such). Not a try: a note only. "" when there is none.
 * "On 12 Dec you studied what came after rsi < 30 on BTC 1h, the unseen part included."
 */
export function peekNote(s: Studied, where: string, cond: string, cutT: number, said: string, words: string): string {
  const hit = (s[where] ?? []).filter(x => x.c === cond && x.t >= cutT).sort((a, b) => b.at - a.at)[0]
  if (!hit) return ''
  const d = new Date(hit.at)
  return `On ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ''} you studied what came after ${words} on ${said}, the unseen part included.`
}

/**
 * "fill live", "fill close" and "size 1000" ("size $1,000", "size 10k") said anywhere in a typed test, taken out (the
 * first of each, with a comma next to it: "hold 3, fill live, size 1000"), so the coin named last and the interval at
 * the end still read. A malformed one ("size abc", "fill fast") stays in the words, for the stray-word guard. The words
 * come back as they were when there is neither.
 */
export function fillWords(text: string): { text: string; fill?: 'live' | 'close'; size?: number } {
  let s = ` ${text} `
  let fill: 'live' | 'close' | undefined
  let size: number | undefined
  const f = /(?:\s*,\s*|\s+)fill\s+(live|close)(?=[\s,.!?]|$)(?:\s*,)?/i.exec(s)
  if (f) {
    fill = (f[1] ?? '').toLowerCase() === 'live' ? 'live' : 'close'
    s = `${s.slice(0, f.index)} ${s.slice(f.index + f[0].length)}`
  }
  const z = /(?:\s*,\s*|\s+)size\s+\$?(\d[\d,]*(?:\.\d+)?)\s*(k)?(?=[\s.!?]|,(?!\d)|$)(?:\s*,)?/i.exec(s)
  if (z) {
    size = Number((z[1] ?? '').replace(/,/g, '')) * (z[2] ? 1000 : 1)
    s = `${s.slice(0, z.index)} ${s.slice(z.index + z[0].length)}`
  }
  if (fill === undefined && size === undefined) return { text }
  return { text: s.replace(/\s+/g, ' ').trim(), ...(fill ? { fill } : {}), ...(size !== undefined ? { size } : {}) }
}

/** A size as asked (a number, or words like "$1,000"): dollars; null when not given; 'bad' when it is no amount above 0. */
export function sizeOf(v: unknown): number | null | 'bad' {
  if (v === undefined || v === null || v === '') return null
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[$,\s]/g, '')) : NaN
  return Number.isFinite(n) && n >= 1 && n <= 1e9 ? n : 'bad'
}
