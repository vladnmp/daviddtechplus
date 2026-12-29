// TradingView alerts on the desk: the feed from DaviddTech+ (each alert the member's TradingView sent to their
// private link), the alerts kept on this PC, their pins, and the alert scorecard: what came after each alert, 5, 20
// and 50 candles on, with the real funding, next to any candle. Under 10 cases there are no numbers.
// Pure: no `$`.

import type { Candle, Market } from '../types'
import { INTERVALS, fmtClock, resolveCoin } from './data'
import type { Funding } from './honest'
import { fundingBetween } from './honest'
import { afterStudy, day, parseCondition, pct, spread, MIN_CASES } from './history'
import type { Spread } from './history'
import { BROKERS, baseAt, brokerKey, brokerName, pairOf } from './venues'
import type { BrokerId } from './venues'

/** Alerts kept on this PC (the server keeps 30 days; the scorecard needs longer). */
export const MAX_KEPT = 2000
/** How often the desk asks for new alerts: an alert shows within about this long. */
export const FEED_MS = 10_000
/** How often a window that reads no link looks, on this PC only, whether another window has set one. */
export const REST_MS = 60_000
/** The feed without an answer for this long is said as not read; a shorter gap is nobody's worry. */
export const FEED_DUE_MS = 180_000
/** A read of the feed that takes longer hangs: the next one passes it over. */
export const FEED_HUNG_MS = 15_000
/** Candles after an alert the scorecard looks at. */
export const STEPS = [5, 20, 50] as const
export const MAX_PINS_SHOWN = 200
/** Orange that reads on the dark and the light panel alike (about 3:1 or more on both). */
export const ALERT_INK = '#ef6c00'
export const ALERT_LAYER = 'tv alerts'

export type DplusAt = { symbol: string; days: number; as_of: string; lean: string; chance_up: number; range80: [number, number] }

/** One alert as the feed gives it (``tvalerts.parse_alert`` on the server), `at` = when it arrived (ms). */
export type TvAlert = {
  id: string
  at: number
  name?: string
  ticker?: string
  exchange?: string
  interval?: string
  side?: 'long' | 'short' | 'close'
  price?: number
  rule?: string
  note?: string
  coin?: string
  symbol?: string
  dplus?: DplusAt
}

const str = (v: unknown, n = 200): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, n) : undefined)

/** The alerts in a feed answer (`{ ok, alerts: [...] }`), each checked field by field; junk is dropped. */
export function parseFeed(raw: unknown): TvAlert[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { alerts?: unknown }).alerts) ? ((raw as { alerts: unknown[] }).alerts) : []
  const out: TvAlert[] = []
  for (const x of list) {
    const o = (x ?? {}) as Record<string, unknown>
    const id = str(o.id, 16)
    const at = typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : null
    if (!id || at === null || !/^[0-9a-f]+$/.test(id)) continue
    const a: TvAlert = { id, at }
    for (const k of ['name', 'ticker', 'exchange', 'interval', 'rule', 'note', 'coin', 'symbol'] as const) {
      const v = str(o[k])
      if (v) a[k] = v
    }
    if (o.side === 'long' || o.side === 'short' || o.side === 'close') a.side = o.side
    if (typeof o.price === 'number' && o.price > 0) a.price = o.price
    const d = o.dplus as Record<string, unknown> | undefined
    if (d && typeof d.lean === 'string' && Array.isArray(d.range80) && d.range80.length === 2 && typeof d.chance_up === 'number')
      a.dplus = { symbol: String(d.symbol ?? ''), days: Number(d.days ?? 5), as_of: String(d.as_of ?? ''), lean: d.lean, chance_up: d.chance_up, range80: [Number(d.range80[0]), Number(d.range80[1])] }
    out.push(a)
  }
  return out
}

/** The feed address from what the person pasted: the webhook link or the feed link itself. Null if it isn't one. */
export function feedUrlOf(text: string): string | null {
  const m = /https:\/\/[A-Za-z0-9.-]+(?::\d+)?\/tv\/[0-9a-f]{20}[A-Za-z0-9_-]{24}/.exec(text) ?? /http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/tv\/[0-9a-f]{20}[A-Za-z0-9_-]{24}/.exec(text)
  return m ? `${m[0]}/recent` : null
}

/** The feed address with the cursor: only alerts after the last one kept, or with none kept, those that came later than `since`. */
export function feedQuery(url: string, lastId: string | null, since = 0): string {
  return lastId ? `${url}?after=${lastId}` : since > 0 ? `${url}?since=${since}` : url
}

/** One alert: its number and its time. Each account numbers its alerts from 1, so the number alone is not one alert once the link is another account's. */
export const alertKey = (a: TvAlert): string => `${a.id} ${a.at}`

/** The kept list with new alerts added (no repeats), newest last, at most MAX_KEPT. */
export function keepAlerts(kept: readonly TvAlert[], fresh: readonly TvAlert[]): TvAlert[] {
  const seen = new Set(kept.map(alertKey))
  return [...kept, ...fresh.filter(a => !seen.has(alertKey(a)))].sort((a, b) => a.at - b.at).slice(-MAX_KEPT)
}

/** How far a feed was read: whose it is (the part of the link the screen shows, the same when the link is renewed) and the last number read; null: none yet. */
export type FeedCursor = {
  of: string
  id: string | null
  /** The next read brings in alerts from before this time that are no news (another account's, or read before): without a word, in the next session too. */
  quietTo?: number
}
export const accountOf = (link: string): string => /\/tv\/([0-9a-f]{20})/.exec(link)?.[1] ?? ''
export function cursorOf(raw: unknown): FeedCursor | null {
  const o = (raw ?? {}) as Record<string, unknown>
  if (typeof o.of !== 'string') return null
  return { of: o.of, id: typeof o.id === 'string' && /^[0-9a-f]{1,16}$/.test(o.id) ? o.id : null, ...(typeof o.quietTo === 'number' && o.quietTo > 0 ? { quietTo: o.quietTo } : {}) }
}

export function lastId(kept: readonly TvAlert[]): string | null {
  let best: string | null = null
  for (const a of kept) if (best === null || parseInt(a.id, 16) > parseInt(best, 16)) best = a.id
  return best
}

/** The Hyperliquid perp an alert is about, checked against the live list; null when it isn't one. */
export function alertCoin(a: TvAlert, market: Market | null): string | null {
  if (!a.coin) return null
  return market ? resolveCoin(market, a.coin) : a.coin
}

/** The exchange an alert names, without TradingView's mark for late data ("COINBASE_DLY"). */
const exchangeOf = (a: TvAlert): string => (a.exchange ?? '').replace(/_DLY?$/i, '').toUpperCase()

/**
 * The pair an alert was made on, where it is one of a broker the desk reads ("KRAKEN" and "BTCEUR" -> "kraken:BTC/EUR",
 * "BYBIT" and "SOLUSDT.P" -> "bybit:SOL/USDT"); null for any other. A perp at Kraken or Coinbase is not the spot pair.
 */
export function alertPair(a: TvAlert): string | null {
  const id = exchangeOf(a).toLowerCase() as BrokerId
  if (!Object.hasOwn(BROKERS, id) || !a.ticker || (/(?:\.P|PERP)$/i.test(a.ticker) && !BROKERS[id].isPerp)) return null
  const { base, quote } = pairOf(a.ticker)
  return quote !== null && BROKERS[id].quotes.includes(quote) ? brokerKey({ id, base: baseAt(id, base), quote }) : null
}

/** Whether an alert belongs on a coin's chart: the pair it was made on, or the coin at Hyperliquid. */
export const isAlertOn = (a: TvAlert, coin: string, market: Market | null): boolean => alertPair(a) === coin || alertCoin(a, market) === coin

/** What an alert is about and in which money: "BTC/EUR Kraken" and " EUR"; dollars are said by nobody. */
function alertWhere(a: TvAlert): { name: string; money: string } {
  const { base, quote } = a.ticker ? pairOf(a.ticker) : { base: '', quote: null }
  const money = a.coin && quote !== null && !quote.startsWith('USD') ? ` ${quote}` : ''
  const own = brokerName(alertPair(a) ?? '')
  if (own !== null) return { name: own, money }
  const at = exchangeOf(a)
  const said = at === '' || at === 'HYPERLIQUID' ? '' : ` ${at.length > 5 ? at[0] + at.slice(1).toLowerCase() : at}`
  if (a.coin && quote !== null && (said !== '' || money !== '')) return { name: `${base.toUpperCase()}/${quote}${said}`, money }
  return { name: a.coin ?? a.ticker ?? '?', money: '' }
}

/** Whether a group's alerts were made on another exchange's prices than the Hyperliquid candles they are graded on. */
export const isElsewhere = (g: Group): boolean => g.alerts.some(a => alertWhere(a).name !== (a.coin ?? a.ticker ?? '?'))

/** How long a candle of an interval as typed is ("45m", "3h", "2d", "1M"), or null. */
function lengthOf(interval: string): number | null {
  const m = /^(\d{1,4})([mhdwM])$/.exec(interval)
  const unit = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 7 * 86_400_000, M: 30 * 86_400_000 }[m?.[2] ?? '']
  return m && unit !== undefined && Number(m[1]) > 0 ? Number(m[1]) * unit : null
}

/** The interval whose candles an alert is graded on: its own, or the nearest there is ("3h" on 4h, "45m" on 1h); 1h when it says none. */
export function alertInterval(a: TvAlert): string {
  if (a.interval && INTERVALS[a.interval]) return a.interval
  const own = a.interval ? lengthOf(a.interval) : null
  if (own === null) return '1h'
  const far = (iv: string) => Math.abs(Math.log((INTERVALS[iv] as number) / own))
  return Object.keys(INTERVALS).reduce((best, iv) => (far(iv) < far(best) ? iv : best), '1h')
}

/** The chart an alert came from, when the Lab has no candles of its length: "3h"; else null. */
const otherChart = (a: TvAlert): string | null => (a.interval && !INTERVALS[a.interval] && lengthOf(a.interval) !== null ? a.interval : null)

const SIDE_WORD = { long: 'long', short: 'short', close: 'close' } as const

/** "RSI dip · SOL 4h · long at 151.2", "RSI dip · BTC/EUR Kraken 1h · long at 45400 EUR" */
export function alertLine(a: TvAlert): string {
  const at = alertWhere(a)
  const price = a.price ? `at ${a.price}${at.money}` : ''
  const what = [a.name ?? a.rule ?? 'alert', `${at.name}${a.interval ? ` ${a.interval}` : ''}`, a.side ? `${SIDE_WORD[a.side]} ${price}`.trim() : price]
  return what.filter(Boolean).join(' · ')
}

/** "DaviddTech+ 5 days: slightly upward, 56% up, 80% range -6.0% to +7.5%" */
export function dplusLine(d: DplusAt): string {
  return `DaviddTech+ ${d.days} days: ${d.lean}, ${Math.round(d.chance_up * 100)}% up, 80% range ${d.range80[0] >= 0 ? '+' : ''}${d.range80[0].toFixed(1)}% to ${d.range80[1] >= 0 ? '+' : ''}${d.range80[1].toFixed(1)}%`
}

/** An alert this much older than now says when it came: it reached the feed while the desk was not reading. */
export const LATE_MS = 2 * 60_000

/** A time as the desk says it: "14:02 UTC"; a day or more before now, with its date. */
export function utcWords(at: number, now: number): string {
  return `${now - at < 86_400_000 ? fmtClock(at).slice(0, 5) : day(at)} UTC`
}

/** When an alert came and how long ago: "came 12:01 UTC, 2 h ago". */
export function cameWords(at: number, now: number): string {
  const min = Math.round((now - at) / 60_000)
  const ago = min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`
  return `came ${utcWords(at, now)}, ${ago} ago`
}

/** What the toast says for a new alert; told at `now` more than LATE_MS after it came, with when that was. */
export function toastText(a: TvAlert, now?: number): string {
  return `TradingView: ${alertLine(a)}${a.dplus ? ` · ${dplusLine(a.dplus)}` : ''}${now !== undefined && now - a.at > LATE_MS ? ` · ${cameWords(a.at, now)}` : ''}`
}

/** Pins for the chart's coin and interval: ▲ long, ▼ short, • close or no side, the newest MAX_PINS_SHOWN. */
export function alertPins(kept: readonly TvAlert[], coin: string, interval: string, market: Market | null): { t: number; dir: 'up' | 'down' | 'dot'; price?: number; label: string }[] {
  return kept
    .filter(a => isAlertOn(a, coin, market) && alertInterval(a) === interval)
    .slice(-MAX_PINS_SHOWN)
    .map(a => ({ t: a.at, dir: a.side === 'long' ? 'up' : a.side === 'short' ? 'down' : 'dot', ...(a.side !== 'long' && a.side !== 'short' && a.price && (alertWhere(a).money === '' || alertPair(a) === coin) ? { price: a.price } : {}), label: (a.name ?? a.rule ?? 'alert').slice(0, 24) }) as const)
}

// ---------------------------------------------------------------------------
// The scorecard
// ---------------------------------------------------------------------------

/**
 * One group: the same alert name on the same coin and interval. `side`: the side every long or short alert in it says,
 * null when they differ or none says one; `rule`: the first one an entry carries (a close's rule is the way out), and
 * `ruleSide` that entry's side.
 */
export type Group = { key: string; name: string; coin: string | null; interval: string; /** The chart it came from, when that is another than the one it is graded on ("3h"). */ chart?: string; side: 'long' | 'short' | 'close' | null; rule: string | null; ruleSide: 'long' | 'short' | null; alerts: TvAlert[] }

export function groupAlerts(kept: readonly TvAlert[], market: Market | null): Group[] {
  const by = new Map<string, Group>()
  for (const a of kept) {
    const coin = alertCoin(a, market)
    const interval = alertInterval(a)
    const name = a.name ?? a.rule ?? 'alert'
    const chart = otherChart(a)
    const key = `${name.toLowerCase()}|${coin ?? a.ticker ?? '?'}|${chart ?? interval}`
    const g = by.get(key) ?? { key, name, coin, interval, ...(chart !== null ? { chart } : {}), side: null, rule: null, ruleSide: null, alerts: [] }
    g.alerts.push(a)
    if (a.rule && a.side !== 'close' && !g.rule) {
      g.rule = a.rule
      g.ruleSide = a.side ?? null
    }
    by.set(key, g)
  }
  for (const g of by.values()) {
    const sides = new Set(g.alerts.map(a => a.side).filter(x => x === 'long' || x === 'short'))
    g.side = sides.size === 1 ? ([...sides][0] ?? null) : null
  }
  return [...by.values()].sort((x, y) => y.alerts.length - x.alerts.length)
}

/** The sign an alert is graded in: +1 long or no side (the move up), -1 short. A close is not graded (scoreGroup). */
const signOf = (a: TvAlert) => (a.side === 'short' ? -1 : 1)

/** Index of the first candle that opens at or after `t` (the alert is graded from there), or -1. */
export function firstOpenAfter(candles: readonly Candle[], t: number): number {
  let lo = 0
  let hi = candles.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((candles[mid] as Candle).t < t) lo = mid + 1
    else hi = mid
  }
  return lo < candles.length ? lo : -1
}

/** How far an alert's price may stand from the last close and still be that close: another exchange's price differs a little. */
const SAME_CLOSE = 0.001
/**
 * The candle an alert is graded from, -1 when none has opened yet: the first that opens after it arrived. One sent at a
 * close arrives a moment later, in the first minute of the next candle (a tenth of it, on short ones), and its price is
 * still that close: the candle just opened is the first it could be acted on. Without this an alert of a daily close, two
 * seconds late, would be graded from the next day. A price that has moved already, or none said, is no proof of a close:
 * graded from that candle's open it would be given a move that came before it.
 */
export function actedAt(a: Pick<TvAlert, 'at' | 'price'>, candles: readonly Candle[], step: number): number {
  const i = firstOpenAfter(candles, a.at)
  const n = i < 0 ? candles.length : i
  const open = candles[n - 1]
  const before = candles[n - 2]
  const isAtClose = a.price !== undefined && open !== undefined && before !== undefined && open.t - before.t === step && a.at - open.t <= Math.min(60_000, step / 10) && Math.abs(a.price / before.c - 1) <= SAME_CLOSE
  return isAtClose ? n - 1 : i
}

/** An alert that came before the candle it would be graded from is held (`step`: a candle's length): too old to grade. */
export function isBefore(candles: readonly Candle[], t: number, step: number): boolean {
  const first = candles[0]
  return first !== undefined && t <= first.t - step
}

/** The move from the open of candle i to the close of candle i+k-1, in the alert's direction, with funding. */
function moveAt(candles: readonly Candle[], funding: readonly Funding[], i: number, k: number, sign: number, step: number): number | null {
  const a = candles[i]
  const b = candles[i + k - 1]
  if (!a || !b || a.o <= 0) return null
  return sign * (b.c / a.o - 1) - sign * fundingBetween(funding, a.t, b.t + step)
}

/** Any candle's middle move and share its way. */
type Base = { median: number; up: number }

/** Any candle where a `shorts` share of the cases were shorts: the long moves and the short moves weighed by that share. */
function mixBase(long: readonly number[], short: readonly number[], shorts: number): Base {
  const all = [...long.map(x => ({ x, w: (1 - shorts) / long.length })), ...short.map(x => ({ x, w: shorts / short.length }))].sort((a, b) => a.x - b.x)
  let sum = 0
  const i = all.findIndex(m => (sum += m.w) >= 0.5 - 1e-9)
  const mid = all[i]?.x ?? NaN
  // Half of the weight ends right on this move (as many longs as shorts): the middle of it and the next, as in spread.
  return { median: sum > 0.5 + 1e-9 ? mid : (mid + (all[i + 1]?.x ?? mid)) / 2, up: all.reduce((s, m) => s + (m.x > 0 ? m.w : 0), 0) }
}

export type Step = { k: number; cases: number[]; open: number; stats: Spread | null; base: Base }

/**
 * `count`: the alerts there were to grade; `left`: what was left out, in words ("12 closes"), '' for nothing; `side`:
 * what they say, in words; `way`: the share's word, 'their way' when some are graded on the move up and some on the
 * move down; `isFundingPart`: not all of the funding could be read (set by the reader).
 */
export type Score = { group: Group; count: number; left: string; side: string; way: 'up' | 'down' | 'their way'; isFundingPart?: boolean; graded: number; steps: Step[]; dplus: { agree: number[]; against: number[]; k: number } | null; backtest: { k: number; n: number; median: number; up: number } | null; from: number; to: number }

/**
 * The scorecard of one group on its coin's closed candles: for each of STEPS, every alert graded from the first
 * candle it could be acted on (actedAt), alerts at least k candles apart (five alerts in a row count as one), the move
 * in the alert's direction with funding; and the same for any candle in the same stretch, with the same share of longs
 * and shorts as the cases. Closes are ways out, not entries: they are left out of both, and so are alerts from before
 * the candles held.
 */
export function scoreGroup(g: Group, candles: readonly Candle[], funding: readonly Funding[]): Score {
  const step = INTERVALS[g.interval] ?? 3_600_000
  const entries = g.alerts.filter(a => a.side !== 'close').sort((a, b) => a.at - b.at)
  const sorted = entries.filter(a => !isBefore(candles, a.at, step))
  const closes = g.alerts.length - entries.length
  const old = entries.length - sorted.length
  const left = [closes > 0 ? `${closes} close${closes === 1 ? '' : 's'}` : '', old > 0 ? `${old} from before the candles at hand` : ''].filter(x => x !== '').join(' and ')
  const has = (x: TvAlert['side']) => sorted.some(a => a.side === x)
  const side = has('short') ? (has('long') ? 'long and short' : has(undefined) ? 'short, some with no side' : 'short') : has('long') ? 'long' : ''
  const way = !has('short') ? 'up' : side === 'short' ? 'down' : 'their way'
  const steps: Step[] = []
  let graded = 0
  for (const k of STEPS) {
    const cases: number[] = []
    let shorts = 0
    let open = 0
    let next = 0
    for (const a of sorted) {
      const i = actedAt(a, candles, step)
      if (i < 0 || i + k - 1 >= candles.length) {
        open++
        continue
      }
      if (i < next) continue
      const m = moveAt(candles, funding, i, k, signOf(a), step)
      if (m === null) continue
      cases.push(m)
      if (signOf(a) < 0) shorts++
      next = i + k
    }
    graded = Math.max(graded, cases.length)
    // Any candle over the stretch the alerts cover (from a week before the first, to the last): the yardstick.
    const i0 = Math.max(0, firstOpenAfter(candles, (sorted[0]?.at ?? 0) - 7 * 86_400_000))
    const last = actedAt(sorted.at(-1) ?? { at: 0 }, candles, step)
    const anyMove = (sign: number) => {
      const base: number[] = []
      for (let i = i0; i + k - 1 < candles.length && (last < 0 || i <= last); i++) {
        const m = moveAt(candles, funding, i, k, sign, step)
        if (m !== null) base.push(m)
      }
      return base
    }
    const base = shorts === 0 ? spread(anyMove(1)) : shorts === cases.length ? spread(anyMove(-1)) : mixBase(anyMove(1), anyMove(-1), shorts / cases.length)
    steps.push({ k, cases, open, stats: cases.length >= MIN_CASES ? spread(cases) : null, base })
  }
  return { group: g, count: sorted.length, left, side, way, graded, steps, dplus: dplusSplit(sorted, candles, funding, step), backtest: null, from: sorted[0]?.at ?? 0, to: sorted.at(-1)?.at ?? 0 }
}

/** DaviddTech+ leaned the alert's way (upward for long, downward for short), or against it; null when neutral or none. */
export function dplusAgrees(a: TvAlert): boolean | null {
  if (!a.dplus || !a.side || a.side === 'close') return null
  const up = /upward/.test(a.dplus.lean) && !/downward/.test(a.dplus.lean)
  const down = /downward/.test(a.dplus.lean)
  if (!up && !down) return null
  return a.side === 'long' ? up : down
}

/**
 * The moves after alerts where DaviddTech+ leaned the same way vs against, over the step closest to its 5 days: of the
 * cases graded at that step, so alerts closer together than it count once here too.
 */
function dplusSplit(sorted: readonly TvAlert[], candles: readonly Candle[], funding: readonly Funding[], step: number): Score['dplus'] {
  if (!sorted.some(a => a.dplus)) return null
  const days = sorted.find(a => a.dplus)?.dplus?.days ?? 5
  const want = (days * 86_400_000) / step
  const k = [...STEPS].sort((x, y) => Math.abs(x - want) - Math.abs(y - want))[0] as number
  const agree: number[] = []
  const against: number[] = []
  let next = 0
  for (const a of sorted) {
    const i = actedAt(a, candles, step)
    if (i < next || i + k - 1 >= candles.length) continue
    const m = moveAt(candles, funding, i, k, signOf(a), step)
    if (m === null) continue
    next = i + k
    const v = dplusAgrees(a)
    if (v !== null) (v ? agree : against).push(m)
  }
  return { agree, against, k }
}

/** The backtest of the group's rule on the same candles, k candles on: the history lab's "what happened after". */
export function backtestOf(rule: string, candles: readonly Candle[], k: number, side: 'long' | 'short' | 'close' | null): Score['backtest'] {
  const c = parseCondition(rule)
  if ('error' in c) return null
  const a = afterStudy(c, candles, k)
  if (!a.stats) return { k, n: a.cases.length, median: NaN, up: NaN }
  const sign = side === 'short' ? -1 : 1
  const s = spread(a.cases.map(x => sign * x.ret))
  return { k, n: s.n, median: s.median, up: s.up }
}

const share = (x: number) => `${Math.round(x * 100)}%`
const range = (s: Spread) => `${share(s.upLo)}–${share(s.upHi)}`

/** The plain words for one step: the median, middle half, share in the alert's direction, and any candle's. */
function stepRow(s: Step, dirWord: string): string {
  if (!s.stats) return `  ${String(s.k).padStart(2)} on: ${s.cases.length} case${s.cases.length === 1 ? '' : 's'}${s.open ? `, ${s.open} still open` : ''}: no numbers under ${MIN_CASES}`
  const st = s.stats
  return `  ${String(s.k).padStart(2)} on: median ${pct(st.median, 1)} (middle half ${pct(st.p25, 1)} to ${pct(st.p75, 1)}), ${dirWord} ${share(st.up)} [${range(st)}] · any candle ${pct(s.base.median, 1)}, ${dirWord} ${share(s.base.up)}`
}

/** What the alerts are held against, in words. */
const anyOf = (sc: Score) => `any candle${sc.way === 'their way' ? ' with the same share of longs and shorts' : ''}`
const leftOut = (sc: Score) => (sc.left === '' ? '' : ` (${sc.left} left out)`)

/** Whether the alert's share range sits above any candle's share at the 20-candle step ("any candle" of the same mix, as the head says). */
export function scoreVerdict(sc: Score): string | null {
  const s = sc.steps.find(x => x.k === 20) ?? sc.steps[0]
  if (!s?.stats) return null
  if (s.stats.upLo > s.base.up) return `Clearly better than any candle at ${s.k} on, live.`
  if (s.stats.upHi < s.base.up) return `Clearly worse than any candle at ${s.k} on, live.`
  return `At ${s.k} on it is not yet apart from any candle: could be chance so far.`
}

/** "4h", or "3h, graded on 4h candles". */
const frameWords = (g: Group): string => (g.chart ? `${g.chart} (graded on ${g.interval} candles)` : g.interval)

/** The scorecard of one group, in full. */
export function scoreText(sc: Score): string {
  const g = sc.group
  const dirWord = sc.way
  if (sc.count === 0) return `${g.name} · ${g.coin} ${frameWords(g)}: nothing to grade${leftOut(sc)}.`
  const fund = sc.isFundingPart ? 'Hyperliquid was busy, so not all funding is counted' : 'funding counted'
  const lines = [`${g.name} · ${g.coin} ${frameWords(g)}${sc.side ? ` · ${sc.side}` : ''}: ${sc.count} alert${sc.count === 1 ? '' : 's'} from ${day(sc.from)} to ${day(sc.to)} UTC${leftOut(sc)}, ${sc.graded} graded${isElsewhere(g) ? " on Hyperliquid's candles" : ''} (at each step, alerts closer together than that count once; ${fund}, no fees${dirWord === 'their way' && sc.steps.some(s => s.stats) ? '; any candle here has the same share of longs and shorts' : ''}).`]
  for (const s of sc.steps) lines.push(stepRow(s, dirWord))
  const v = scoreVerdict(sc)
  if (v) lines.push(`  ${v}`)
  if (sc.dplus) {
    const { agree, against, k } = sc.dplus
    if (agree.length >= MIN_CASES && against.length >= MIN_CASES) {
      const a = spread(agree)
      const b = spread(against)
      lines.push(`  With DaviddTech+ leaning the same way (${agree.length}): median ${pct(a.median, 1)}, ${dirWord} ${share(a.up)}; leaning against (${against.length}): median ${pct(b.median, 1)}, ${dirWord} ${share(b.up)} (${k} on).`)
    } else lines.push(`  DaviddTech+ leaned the same way ${agree.length} times and against ${against.length}: ${Math.max(agree.length, against.length) < MIN_CASES ? `under ${MIN_CASES} each` : `one side under ${MIN_CASES}`}, too few to compare yet.`)
  }
  if (sc.backtest) {
    const b = sc.backtest
    const live = sc.steps.find(x => x.k === b.k)?.stats
    // Longs and shorts together: the rule is one of the two, so it is read its own alert's way and not against both.
    const way = g.ruleSide === 'short' ? 'down' : 'up'
    const isOwn = way !== dirWord
    if (b.n < MIN_CASES || !Number.isFinite(b.median)) lines.push(`  Backtest of the rule "${g.rule}": ${b.n} cases in this history, under ${MIN_CASES}: no numbers.`)
    // A short's median is its own gain, so its share is said as "their way": "median -5.9%, down 0%" reads as two sides.
    else lines.push(`  Backtest of the rule "${g.rule}"${isOwn ? ` (${way === 'down' ? 'short' : 'long'})` : ''} on the same history, ${b.k} on: median ${pct(b.median, 1)}, ${isOwn && way === 'down' ? 'their way' : way} ${share(b.up)} over ${b.n} cases${isOwn ? '' : ` · live: ${live ? `median ${pct(live.median, 1)}, ${dirWord} ${share(live.up)}` : `under ${MIN_CASES} cases yet`}`}.`)
  }
  return lines.join('\n')
}

/** One short line per group for the summary. */
export function scoreRow(sc: Score): string {
  const g = sc.group
  const s = sc.steps.find(x => x.k === 20)
  if (sc.count === 0) return `${g.name} · ${g.coin} ${frameWords(g)}: nothing to grade${leftOut(sc)}`
  const head = `${g.name} · ${g.coin} ${frameWords(g)}: ${sc.count} fired${leftOut(sc)}`
  const n = s?.cases.length ?? 0
  if (!s?.stats) return `${head}, ${n} case${n === 1 ? '' : 's'} 20 on: no numbers under ${MIN_CASES}`
  return `${head}, 20 on: median ${pct(s.stats.median, 1)}, ${sc.way} ${share(s.stats.up)} vs ${anyOf(sc)} ${share(s.base.up)}`
}

/** Alerts the desk can't grade: not a crypto coin on Hyperliquid (stocks, currency pairs, or a ticker it can't read). */
export function ungradedLine(groups: readonly Group[]): string | null {
  const off = groups.filter(g => g.coin === null)
  if (off.length === 0) return null
  const n = off.reduce((a, g) => a + g.alerts.length, 0)
  const names = off.map(g => `${g.name} (${g.alerts[0]?.ticker ?? '?'})`).join(', ')
  // Said of the ones that came with a range alone.
  const ranged = off.reduce((a, g) => a + g.alerts.filter(x => x.dplus).length, 0)
  const keeps = ranged === 0 ? '' : ranged < n ? ` ${ranged} of them came with a DaviddTech+ forecast range and keep${ranged === 1 ? 's' : ''} it.` : n === 1 ? ' It keeps the DaviddTech+ forecast range it came with.' : ' Each keeps the DaviddTech+ forecast range it came with.'
  return `${n} alert${n === 1 ? '' : 's'} not graded here, not a crypto coin on Hyperliquid: ${names}.${keeps}`
}

/** The latest alerts, newest first, one line each. */
export function listText(kept: readonly TvAlert[], n = 10): string {
  if (kept.length === 0) return 'No TradingView alerts yet.'
  return kept
    .slice(-n)
    .reverse()
    .map(a => `- ${day(a.at)} UTC · ${alertLine(a)}${a.dplus ? ` · ${dplusLine(a.dplus)}` : ''}`)
    .join('\n')
}
