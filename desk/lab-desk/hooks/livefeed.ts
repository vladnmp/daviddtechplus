// The trades of the member's own program (a separate Node program that trades one rule on a practice account or on
// Binance's test exchange, play money): it writes lab-charts/live/state.json, the desk only reads that file and draws
// what it says. Pure: no `$`, no file read, no network. Nothing here can start, stop or place anything.
import { INTERVALS, fmtClock, fmtPrice } from './data'
import { isTroubleKind } from './kinds'
import { nameOf } from './markets'
import type { PositionLook } from './position'
import { resultPct } from './tester'
import type { Candle, LiveClose, LiveHealth, LiveOpen, LiveState, LiveTrade, Mark } from '../types'

// 1.5.7 the program's file, take-up: R2
/** The program's state file, in the working folder. */
export const LIVE_FILE = 'lab-charts/live/state.json'
/** How often the desk checks the file while the program runs and the chart is open. */
export const LIVE_MS = 2_000
/** While it does not run, or without the chart, a file the desk follows is looked at this often: the bell and the list read what it says. */
export const LIVE_SLOW_MS = 30_000
/** The program writes at least every 2 s; a file whose beat is older than this is a program that is not running. */
export const LIVE_FRESH_MS = 15_000
/** A file larger than this is not the program's (it keeps its own under 64 KB). */
export const LIVE_MAX_BYTES = 262_144
/** A trade older than this when the desk first sees it is drawn, never said in a toast. */
export const LIVE_NEWS_MS = 120_000
/** How long a new trade's toast waits for its stop to rest, so it can say so. */
export const LIVE_REST_MS = 4_000
/** The colour of the program's trades: apart from the test's blue, the member's own purple and the alerts' orange. */
export const LIVE_INK = '#c98a00'
/** The same colour to the eye for a closed trade's own pin and span: the chart gives those a grey arrow, as it does a test's trade. */
const LIVE_TRADE_INK = '#c98a01'
const MAX_TRADES = 200
const MAX_TROUBLES = 20

const SIDES = new Set(['long', 'short'])
const WHY = new Set(['stop', 'take', 'rule', 'hold', 'hand'])

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const above = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n > 0 ? n : null
}
/** A time in ms that a clock can say, with a week's room for the close of the candle it opens; null for anything else. */
const timeOf = (v: unknown): number | null => {
  const n = above(v)
  return n !== null && n < 8.64e15 - 604_800_000 ? n : null
}
/** One line of plain words, no control characters, cut at `max`. */
const words = (v: unknown, max: number): string =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : ''

/** The open time of the candle a time is in; a week's candles do not start at the epoch, so theirs is kept as it came. */
function openOf(t: number, interval: string): number {
  const step = INTERVALS[interval] ?? 0
  return step > 0 && step <= 86_400_000 ? Math.floor(t / step) * step : t
}

function tradeOf(v: unknown, interval: string): LiveTrade | null {
  const o = obj(v)
  if (!o) return null
  const n = above(o.n)
  const t = timeOf(o.t)
  const px = above(o.px)
  if (n === null || t === null || px === null || typeof o.side !== 'string' || !SIDES.has(o.side)) return null
  const out: LiveTrade = { n, side: o.side as 'long' | 'short', size: above(o.sz) ?? 0, t: openOf(t, interval), at: timeOf(o.at) ?? t, px, fee: num(o.fee) ?? 0, isByHand: o.by === 'hand' }
  const sent = num(o.close_to_sent_ms)
  const answer = num(o.sent_to_answer_ms)
  if (sent !== null && sent >= 0) out.sentMs = sent
  if (answer !== null && answer >= 0) out.answerMs = answer
  const t2 = timeOf(o.t2)
  const px2 = above(o.px2)
  if (t2 === null || px2 === null) return out
  const move = ((out.side === 'long' ? 1 : -1) * (px2 - px) * 100) / px
  const fee2 = num(o.fee2) ?? 0
  const net = num(o.net_usd) ?? ((out.side === 'long' ? 1 : -1) * (px2 - px) * out.size - out.fee - fee2)
  out.close = {
    t: Math.max(out.t, openOf(t2, interval)),
    at: timeOf(o.at2) ?? t2,
    px: px2,
    fee: fee2,
    why: (typeof o.why2 === 'string' && WHY.has(o.why2) ? o.why2 : 'rule') as LiveClose['why'],
    net,
    pct: num(o.net_pct) ?? move,
  }
  return out
}

function openTradeOf(v: unknown, interval: string): LiveOpen | null {
  const o = obj(v)
  if (!o) return null
  const entry = above(o.entry)
  const at = timeOf(o.at) ?? timeOf(o.t)
  if (entry === null || at === null || typeof o.side !== 'string' || !SIDES.has(o.side)) return null
  return {
    side: o.side as 'long' | 'short',
    size: above(o.sz) ?? 0,
    entry,
    t: openOf(timeOf(o.t) ?? at, interval),
    at,
    stop: above(o.stop),
    take: above(o.take),
    isStopResting: o.stop_resting === true,
    isTakeResting: o.take_resting === true,
  }
}

const STOP_WORDS = new Set(['resting', 'watched here', 'not placed', 'not known', 'asked'])

/**
 * What a newer program says of its own state (its `health` part, version 1); null for today's file, which has none, and
 * for a part of another version or shape: then the rest of the file decides, as before. A stop word the desk does not
 * know is never taken for "nothing open": with a trade open it is 'not known'. A trouble it cannot read is left out.
 */
function healthOf(v: unknown, isOpen: boolean): LiveHealth | null {
  const o = obj(v)
  if (!o || o.v !== 1) return null
  const day = obj(o.day)
  const dayLimit = above(day?.limit_usd)
  return {
    version: words(o.version, 24),
    stop: typeof o.stop === 'string' && STOP_WORDS.has(o.stop) ? (o.stop as LiveHealth['stop']) : isOpen ? 'not known' : null,
    dayLimit,
    dayUsed: dayLimit === null ? null : num(day?.used_usd),
    troubles: (Array.isArray(o.troubles) ? (o.troubles as unknown[]) : [])
      .map(x => ({ kind: obj(x)?.kind, source: words(obj(x)?.source, 40), t: timeOf(obj(x)?.t) }))
      .filter((x): x is LiveHealth['troubles'][number] => isTroubleKind(x.kind) && x.t !== null)
      .slice(-MAX_TROUBLES),
  }
}

/**
 * The program's state from its file's text; null for anything else (half a file, another shape, another version). Strict
 * only on what the desk cannot do without (whose file, which venue, its beat, the coin and timeframe); a trade that
 * cannot be read is left out, everything else has a plain default.
 */
export function readState(text: string): LiveState | null {
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown
  } catch {
    return null
  }
  const o = obj(raw)
  const rule = obj(o?.rule)
  if (!o || !rule || o.v !== 1 || o.program !== 'lab-live') return null
  if (o.venue !== 'practice' && o.venue !== 'testnet') return null
  const beat = timeOf(o.beat)
  const coin = words(rule.coin, 24)
  const interval = words(rule.interval, 4)
  if (beat === null || !/^[A-Za-z0-9:]{1,24}$/.test(coin) || INTERVALS[interval] === undefined) return null
  const side = rule.side === 'short' ? 'short' : 'long'
  const last = obj(o.last_close)
  const lastT = timeOf(last?.t)
  const trades = (Array.isArray(o.trades) ? (o.trades as unknown[]) : [])
    .slice(-MAX_TRADES)
    .map(x => tradeOf(x, interval))
    .filter((x): x is LiveTrade => x !== null)
  const open = openTradeOf(o.position, interval)
  const health = healthOf(o.health, open !== null)
  return {
    venue: o.venue,
    isFake: o.venue === 'testnet' && typeof o.exchange === 'string' && /\bfake\b/i.test(o.exchange),
    isOnChart: o.on_chart === true,
    started: timeOf(o.started) ?? beat,
    beat,
    status: o.status === 'in_trade' || o.status === 'stopped' || o.status === 'error' ? o.status : 'watching',
    note: words(o.note, 240),
    rule: { words: words(rule.words, 120), coin, interval, side, stopPct: above(rule.stop_pct), takePct: above(rule.take_pct), hold: above(rule.hold) },
    usd: above(o.size_usd),
    last: last && lastT !== null ? { t: lastT, isHit: last.hit === true, isJustClosed: last.just_closed === true, numbers: words(last.numbers, 80) } : null,
    open,
    trades,
    events: (Array.isArray(o.events) ? (o.events as unknown[]) : [])
      .map(x => ({ t: timeOf(obj(x)?.t) ?? 0, text: words(obj(x)?.text, 160) }))
      .filter(x => x.t > 0 && x.text !== '')
      .slice(-5),
    ...(health ? { health } : {}),
  }
}

/** Whether the program is running: it said so within LIVE_FRESH_MS and did not say it stopped. */
export function isLive(s: LiveState, now: number): boolean {
  return s.status !== 'stopped' && now - s.beat <= LIVE_FRESH_MS
}

/** Whether two reads look the same on screen: everything but the beat. */
export function isSameLook(a: LiveState | null, b: LiveState | null): boolean {
  return a === b || (a !== null && b !== null && JSON.stringify({ ...a, beat: 0, events: 0 }) === JSON.stringify({ ...b, beat: 0, events: 0 }))
}
// (end of the program's file, take-up)

// 1.5.7 the program's words and drawing: F
import { candleIndexAt, candleStep } from './draw'
import { playName } from './opentypes'
/** The program's account by its full name ("Practice account, play money"), in the names every list and reply uses. */
export const venueWords = (s: LiveState): string => playName(s)
/** The account in one word, for a narrow row: the one its rows and the chart's tags have. */
const PLAY_SHORT = 'Play'

/** What is wrong now, in the program's own words ("the 14:05:00 UTC close could not be read"); '' while all is well. */
export function troubleOf(s: LiveState): string {
  if (s.status !== 'error') return ''
  const said = /\bTrouble: (.+)$/.exec(s.note)?.[1] ?? s.note
  return said.replace(/[.\s]+$/, '') || 'something is wrong'
}

/** The program's note without what its account's name in front says already (the venue, play money) and without its trouble (said on its own). */
const noteOf = (s: LiveState): string => s.note.replace(/\s*\bTrouble: .+$/, '').replace(/^(practice account|(binance )?test exchange|fake exchange)[^:.]*:\s*/i, '').replace(/^play money\.?$/i, '').replace(/, play money(?=\.|$)/i, '').trim().replace(/^[a-z]/, c => c.toUpperCase())

/** A fill's price to the cent (the chart rounds to five figures): "1,482.30", "97,123.40", "0.012345". */
export function fillPrice(p: number): string {
  if (!(p >= 10)) return fmtPrice(p)
  const [i, f] = p.toFixed(2).split('.')
  return `${(i ?? '0').replace(/\B(?=(\d{3})+$)/g, ',')}.${f ?? '00'}`
}

/** "+0.21%", "−0.65%", "0.00%". */
export function pctWords(p: number): string {
  const s = Math.abs(p).toFixed(2)
  return Number(s) === 0 ? '0.00%' : `${p > 0 ? '+' : '−'}${s}%`
}

/** "+$0.21", "−$12.40", "$0.00". */
export function usdWords(v: number): string {
  const s = Math.abs(v).toFixed(2)
  return Number(s) === 0 ? '$0.00' : `${v > 0 ? '+' : '−'}$${s.replace(/\B(?=(\d{3})+\.)/g, ',')}`
}

/** The open trade's move the member's way at `price`, in percent. */
export function openMove(p: LiveOpen, price: number): number {
  return ((p.side === 'long' ? 1 : -1) * (price - p.entry) * 100) / p.entry
}

/** How a trade closed, in the desk's words for a trade ("closed at the stop"). */
export function whyWords(why: LiveClose['why']): string {
  return why === 'stop' ? 'closed at the stop' : why === 'take' ? 'closed at the take profit' : why === 'hold' ? 'closed after its hold time' : why === 'hand' ? 'closed by hand' : 'closed by the rule'
}

const sideName = (s: LiveState, side: 'long' | 'short') => `${nameOf(s.rule.coin)} ${side}`

/** The rule as typed, with its side once: "long when rsi < 30". */
export function ruleWords(s: LiveState): string {
  const w = s.rule.words
  if (w === '') return `${s.rule.side} by its rule`
  return new RegExp(`\\b${s.rule.side}\\b`, 'i').test(w) ? w : `${s.rule.side} when ${w}`
}

/** What a chart of this coin draws: closed trades with the legend's words for them, and the open one's look. */
export type LiveDraw = {
  marks: Mark[]
  named: { name: string; ink: string; marks: Mark[]; of?: number; step?: number; lab?: 'trades'; older?: boolean; forms?: readonly string[]; also?: readonly Mark[]; note?: string }[]
  open: (PositionLook & { owner: 'Play' }) | null
}

/** The exchange a play trade was filled on, when that is not the chart's own; null on the practice account (Hyperliquid's prices). */
const filledOn = (s: LiveState): string | null => (s.venue === 'practice' ? null : s.isFake ? 'the fake exchange' : 'Binance test')

/**
 * Whether a fill can be this coin's: the program's list may go back to another coin, and its rows do not name it. Held
 * against the candle it was filled in, with room for another exchange's price; with that candle not here, against all
 * the candles, more loosely (time has passed). Not a limit for how far a fill may be drawn from its price.
 */
function isHere(x: { at: number; px: number }, candles: readonly Candle[], step: number, isOnChart: boolean): boolean {
  const c = candles[candleIndexAt(candles, x.at, step)]
  const isOwn = c !== undefined && x.at < c.t + step
  const room = isOwn && isOnChart ? 1.1 : 2
  const lo = c ? c.l : candles.reduce((a, k) => Math.min(a, k.l), Infinity)
  const hi = c ? c.h : candles.reduce((a, k) => Math.max(a, k.h), 0)
  return x.px * room >= lo && x.px <= hi * room
}

/**
 * The program's trades as a chart of its coin draws them, on any timeframe. Each fill is known by its own moment, so it
 * goes on the candle that holds it on the chart in view, whatever that chart's timeframe is called (while another one
 * loads, the candles are still the old ones); the picture pulls it into that candle's high to low and the words keep
 * the true price. A fill in a candle the chart does not hold yet waits for it: a way in is not drawn, and with the way
 * out to come the trade has its arrow alone: no result stands without its candle, and none reads as still open.
 *
 * Closed trades: entry, exit and result, with the arrow in LIVE_INK. The open one, while the program runs: an arrow at
 * its entry, and where the venue's prices are the chart's (`isOnChart`) its entry, stop and take profit as lines at
 * their true prices across the whole chart (zones from the entry would put their words over the trades just before it).
 */
export function drawLive(s: LiveState | null, coin: string, _interval: string, candles: readonly Candle[], isRunning: boolean): LiveDraw {
  const first = candles[0]
  const last = candles[candles.length - 1]
  if (!s || s.rule.coin !== coin || !first || !last) return { marks: [], named: [], open: null }
  const step = candleStep(candles)
  /** Where the candles end: a later fill has none yet. */
  const end = last.t + Math.max(1, step)
  const on = filledOn(s)
  const pin = (side: 'long' | 'short', at: number, px: number, label: string, short: string): Mark => ({ coin, kind: 'pin', price: px, t: at, label, short, ink: LIVE_INK, dir: side === 'long' ? 'up' : 'down' })
  const openPin = (x: { side: 'long' | 'short'; at: number }, px: number) => pin(x.side, x.at, px, `Play · ${x.side} from ${fillPrice(px)}`, `Play ${x.side}`)
  // Two trades by hand can start in one candle, where the chart has room for one result: it keeps the first given, so
  // of two at the very same moment the newer one comes first, as everywhere else on the chart.
  const closed = s.trades
    .filter((x): x is LiveTrade & { close: LiveClose } => x.close !== undefined && x.at < end)
    .filter(x => isHere(x, candles, step, s.isOnChart) && isHere(x.close, candles, step, s.isOnChart))
    .sort((a, b) => a.at - b.at || b.n - a.n)
  const p = isRunning ? s.open : null
  const own: Mark[] = []
  const late: Mark[] = []
  for (const x of closed) {
    if (x.close.at >= end) {
      late.push(pin(x.side, x.at, x.px, '', ''))
      continue
    }
    const ret = x.close.pct / 100
    own.push(pin(x.side, x.at, x.px, `${fillPrice(x.px)} → ${fillPrice(x.close.px)} · ${resultPct(ret)}`, resultPct(ret)), {
      coin, kind: 'span', price: 0, t: x.at, t2: Math.max(x.at, x.close.at), label: '', ink: LIVE_INK, trade: ret > 0 ? 'won' : 'lost',
      info: { no: x.n, of: closed.length, side: x.side, entry: x.px, exit: x.close.px, ret, how: whyWords(x.close.why), play: { on } },
    })
  }
  if (p && p.at < end) late.push(openPin(p, p.entry))
  const isOlder = closed.length > 0 && closed.every(x => x.close.at < first.t)
  const about = { name: 'Play trades', ink: LIVE_INK, step: INTERVALS[s.rule.interval] ?? 0, lab: 'trades' as const }
  // One line in the legend. With fills of another exchange it says whose the candles are, once one of them is in view.
  const far = on === null ? {} : { forms: [`Play trades on ${on} · candles: Hyperliquid, prices in the labels`, 'Play trades · candles: Hyperliquid, prices in the labels', 'Play · candles: Hyperliquid', 'Play trades'], also: late, note: 'Play trades on Hyperliquid candles' }
  const isNamed = own.length > 0 || (on !== null && late.length > 0)
  return {
    marks: [...own, ...late],
    named: !isNamed ? [] : isOlder && late.length === 0 ? [{ ...about, marks: [], older: true }] : [{ ...about, marks: own, of: closed.filter(x => x.close.at < end).length, ...far }],
    open: p && s.isOnChart ? { side: p.side, entry: p.entry, stops: p.stop === null ? [] : [p.stop], takes: p.take === null ? [] : [p.take], liquidation: null, from: null, owner: 'Play' } : null,
  }
}

/** The program's marks with the chart's other ones: over them, so its own arrows are seen. */
export function withProgram(others: readonly Mark[], own: readonly Mark[]): Mark[] {
  return [...others, ...own]
}

/**
 * The open trade as plain level marks in the program's colour and words, for a chart that already draws the member's own
 * open position (its look is taken): "Play long entry", "Play stop", "Play take profit".
 */
export function openLevels(s: LiveState): Mark[] {
  const p = s.open
  if (!p || !s.isOnChart) return []
  const level = (price: number | null, label: string): Mark[] => (price === null ? [] : [{ coin: s.rule.coin, kind: 'level', price, label: `Play ${label}`, ink: LIVE_INK }])
  return [...level(p.entry, `${p.side} entry`), ...level(p.stop, 'stop'), ...level(p.take, 'take profit')]
}

/**
 * The newest candle (its open) the chart must hold for what the program did last: the one after the close it judged, or
 * the one a fill happened in. On the rule's timeframe, else on `interval`, the one the chart shows.
 */
export function newestCandle(s: LiveState, interval = s.rule.interval): number {
  const step = INTERVALS[s.rule.interval] ?? 0
  // A week's candles do not start at the epoch, so there the candle the rule was judged on has to do.
  const holds = (at: number, t: number) => ((INTERVALS[interval] ?? 0) > 86_400_000 ? t : openOf(at, interval))
  return Math.max(0, s.last ? openOf(s.last.t + step, interval) : 0, s.open ? holds(s.open.at, s.open.t) : 0, ...s.trades.map(x => (x.close ? holds(x.close.at, x.close.t) : holds(x.at, x.t))))
}

/** "stop 1,474.90 resting", "take profit 1,497.10"; '' without one. */
function restWords(what: string, price: number | null, isResting: boolean): string {
  return price === null ? '' : `${what} ${fillPrice(price)}${isResting ? ' resting' : ''}`
}

/**
 * The pane's one line about the program, the longest form first: the venue, the rule, the open trade with its result
 * now and what rests, or that it waits. On another chart: where the trade is and how to open it. `price` is the
 * chart's last price on the program's own coin; null leaves the result out.
 */
export function programLine(s: LiveState, coin: string, interval: string, price: number | null, isRunning: boolean): string[] {
  const v = venueWords(s)
  const vs = PLAY_SHORT
  const p = s.open
  const from = (x: LiveOpen) => `${x.side} from ${fillPrice(x.entry)}`
  if (!isRunning) {
    const how = s.status === 'stopped' ? 'the program is stopped' : 'the program is not running'
    const was = p ? ` It was ${from(p)}.` : ''
    return [`${v}: ${how}.${was} /lab-trades live lists its trades.`, `${vs}: ${how}.${was}`, `${vs}: ${how}.`]
  }
  const bad = troubleOf(s)
  if (bad !== '' && !p) return [`${v}: trouble: ${bad}. /lab-trades live says more.`, `${vs}: trouble: ${bad}`, `${vs}: trouble, see /lab-trades live`, `${vs}: trouble`]
  const at = `${nameOf(s.rule.coin)} ${s.rule.interval}`
  if (s.rule.coin !== coin)
    return p
      ? [`${v}: ${nameOf(s.rule.coin)} ${from(p)} is open on the ${at} chart. /lab-trades live opens it.`, `${vs}: ${nameOf(s.rule.coin)} ${from(p)} is open on the ${at} chart. /lab-trades live opens it.`, `${vs}: ${nameOf(s.rule.coin)} ${p.side} open on ${at}. /lab-trades live`, `${vs}: ${p.side} open on ${at}`]
      : [`${v}: watching ${at}, no open trade. /lab-trades live opens it.`, `${vs}: watching ${at}. /lab-trades live`, `${vs}: watching ${at}`]
  // Its trades are drawn on every timeframe of its coin; on another one than its rule's the line says which that is.
  const rule = `${ruleWords(s)}${s.rule.interval === interval ? '' : `, on ${s.rule.interval}`}`
  if (p) {
    // The result now only where the chart's price is the venue's too.
    const move = price !== null && price > 0 && s.isOnChart ? `, ${pctWords(openMove(p, price))} now` : ''
    const rest = [restWords('stop', p.stop, p.isStopResting), restWords('take profit', p.take, p.isTakeResting)].filter(x => x !== '')
    // Both resting is said once: one row in the pane.
    const both = p.stop !== null && p.take !== null && p.isStopResting && p.isTakeResting ? [`stop ${fillPrice(p.stop)}, take profit ${fillPrice(p.take)} resting`] : rest
    const stop = rest[0] === undefined ? '' : ` · ${rest[0]}`
    const tail = bad === '' ? '' : ` · trouble: ${bad}`
    const short = bad === '' ? '' : ' · trouble'
    return [
      `${[v, rule, `${from(p)}${move}`, ...both].join(' · ')}${tail}`,
      `${[v, `${from(p)}${move}`, ...both].join(' · ')}${tail}`,
      `${[vs, `${from(p)}${move}`, ...both].join(' · ')}${tail}`,
      `${vs} · ${from(p)}${move}${stop}${short}`,
      `${vs} · ${p.side}${move}${stop}${short}`,
      `${vs} · ${p.side}${move}${short}`,
    ]
  }
  const last = s.last ? `last close ${fmtClock(s.last.t + (INTERVALS[s.rule.interval] ?? 0)).slice(0, 5)} UTC: ${s.last.isHit ? (s.last.isJustClosed ? 'met, but a trade had just closed; the next close counts' : 'the rule was met') : 'not met'}` : 'waiting for the next close'
  const nums = s.last && s.last.numbers !== '' && !s.last.isJustClosed ? ` (${s.last.numbers})` : ''
  return [`${v} · ${rule} · watching, no open trade · ${last}${nums}`, `${v} · ${rule} · watching · ${last}`, `${vs} · ${rule} · watching · ${last}`, `${vs} · watching · ${last}`, `${vs} · watching, no open trade`, `${vs} · watching`]
}

/** One trade opened or closed, as a toast: said once by its key; `isWaiting` while its stop is not resting yet. */
export type LiveNews = { key: string; at: number; text: string; isOpen: boolean; isWaiting: boolean }

/** Every open and close the state holds, oldest first, each with its words. */
export function liveNews(s: LiveState): LiveNews[] {
  const v = venueWords(s)
  const p = s.open
  const out: LiveNews[] = []
  const opened = (side: 'long' | 'short', px: number, at: number, isByHand: boolean, own: LiveOpen | null) => {
    const stop = own && own.stop !== null ? `, stop ${fillPrice(own.stop)} ${own.isStopResting ? 'resting' : 'not resting yet'}` : ''
    out.push({ key: `in ${at}`, at, isOpen: true, isWaiting: own !== null && own.stop !== null && !own.isStopResting, text: `${v}: ${sideName(s, side)} opened${isByHand ? ' by hand' : ''} at ${fillPrice(px)}${stop}` })
  }
  for (const x of s.trades) {
    const own = p && !x.close && Math.abs(x.at - p.at) < 5_000 ? p : null
    opened(x.side, x.px, x.at, x.isByHand, own)
    if (x.close) out.push({ key: `out ${x.close.at}`, at: x.close.at, isOpen: false, isWaiting: false, text: `${v}: ${sideName(s, x.side)} ${whyWords(x.close.why)}, ${fillPrice(x.close.px)}: ${usdWords(x.close.net)} after fees (${pctWords(x.close.pct)})` })
  }
  // An open trade the list does not have yet.
  if (p && !s.trades.some(x => !x.close && Math.abs(x.at - p.at) < 5_000)) opened(p.side, p.entry, p.at, false, p)
  return out.sort((a, b) => a.at - b.at)
}

/** In practice replay a live price would give the practice away: one plain line without it. */
export function quietNews(s: LiveState, isOpen: boolean): string {
  return `${venueWords(s)}: a trade ${isOpen ? 'opened' : 'closed'} while you practise; /lab-trades live shows it when you are done.`
}

const msWords = (ms: number) => (ms >= 1_000 ? `${(ms / 1_000).toFixed(1)} s` : `${Math.round(ms)} ms`)
/** "22 Dec 14:05:02". */
const atWords = (t: number) => `${new Date(t).toUTCString().slice(5, 11).replace(/^0/, '')} ${fmtClock(t)}`

/** One trade as a row of the list: in, out, why, fee, net, and how long from the candle's close to the order. */
function tradeRowOf(x: LiveTrade): string {
  const into = `${x.n}. ${x.side} in ${atWords(x.at)} at ${fillPrice(x.px)}${x.isByHand ? ' by hand' : ''}`
  const times = [x.sentMs !== undefined ? `close to order ${msWords(x.sentMs)}` : '', x.answerMs !== undefined ? `answer after ${msWords(x.answerMs)}` : ''].filter(w => w !== '').join(', ')
  const speed = times === '' ? '' : ` · ${times}`
  if (!x.close) return `${into} · still open${speed}`
  const c = x.close
  return `${into} · out ${fmtClock(c.at)} at ${fillPrice(c.px)} · ${whyWords(c.why)} · fees $${(x.fee + c.fee).toFixed(2)} · net ${usdWords(c.net)} (${pctWords(c.pct)})${speed}`
}

/** What there is to say with no state file, or one that cannot be read. */
export const LIVE_NONE = `No live program here yet: there is no ${LIVE_FILE} in this folder. The desk draws the play trades of a program that writes this file, and only reads it. Such a program does not come with the Lab.`
export const LIVE_UNREADABLE = `${LIVE_FILE} could not be read. It is the file your program writes; if the program runs, its own window says more.`

/** /lab-trades live and the tool: status, rule, the open trade, the last trades, in plain lines. `price`: the coin's price now. */
export function liveText(s: LiveState, now: number, price: number | null, rows = 5): string {
  const v = venueWords(s)
  const age = Math.max(0, Math.round((now - s.beat) / 1_000))
  const isRunning = isLive(s, now)
  const bad = troubleOf(s)
  const status = !isRunning
    ? s.status === 'stopped'
      ? `the program is stopped (${atWords(s.beat)} UTC)`
      : `the program is not running (last heard ${atWords(s.beat)} UTC)`
    : `the program is running, ${bad !== '' ? 'with trouble' : s.open ? 'in a trade' : 'watching, no open trade'} (heard ${age} s ago)`
  const note = noteOf(s)
  const lines = [`${v}: ${status}.${note === '' ? '' : ` ${note.replace(/[.\s]+$/, '')}.`}`, ...(bad === '' ? [] : [`Trouble now: ${bad}.`])]
  const r = s.rule
  // Only what the rule's own words do not say already ("rsi < 30 stop 1% take 2% hold 30 long").
  const isSaid = (what: RegExp) => what.test(r.words)
  const extra = [r.stopPct !== null && !isSaid(/\bstop\b/i) ? `stop ${r.stopPct}%` : '', r.takePct !== null && !isSaid(/\btake\b/i) ? `take profit ${r.takePct}%` : '', r.hold !== null && !isSaid(/\bhold\b/i) ? `out after ${r.hold} candles at the latest` : '', s.usd !== null ? `$${s.usd.toLocaleString('en-US')} a trade` : ''].filter(x => x !== '')
  lines.push(`Rule: ${ruleWords(s)}, on ${nameOf(r.coin)} ${r.interval}${extra.length > 0 ? `, ${extra.join(', ')}` : ''}.`)
  if (s.open) {
    const p = s.open
    const has = price !== null && price > 0 && s.isOnChart && isRunning
    const move = has ? `, ${pctWords(openMove(p, price as number))} now` : ''
    const rest = (what: string, at: number | null, is: boolean) => (at === null ? ` No ${what}.` : ` ${what[0]?.toUpperCase()}${what.slice(1)} ${fillPrice(at)}${is ? ', resting' : ', not resting'}.`)
    lines.push(`${isRunning ? 'Open now' : 'Open when last heard'}: ${sideName(s, p.side)}${p.size > 0 ? ` ${p.size}` : ''} from ${fillPrice(p.entry)}, ${atWords(p.at)} UTC${move}.${rest('stop', p.stop, p.isStopResting)}${rest('take profit', p.take, p.isTakeResting)}`)
  } else lines.push('Open now: nothing.')
  if (s.last) lines.push(`Last close judged: ${atWords(s.last.t + (INTERVALS[r.interval] ?? 0))} UTC, ${s.last.isHit ? (s.last.isJustClosed ? 'the rule was met, but a trade had just closed in that candle; the next close counts' : 'the rule was met') : 'the rule was not met'}${s.last.numbers === '' ? '' : ` (${s.last.numbers})`}.`)
  const closed = s.trades.filter(x => x.close)
  if (s.trades.length === 0) lines.push('No trades yet.')
  else {
    const shown = s.trades.slice(-rows).reverse()
    lines.push(`${s.trades.length <= rows ? 'Trades' : `Last ${shown.length} of ${s.trades.length} trades`}, newest first (UTC):`, ...shown.map(tradeRowOf))
    if (closed.length > 0) lines.push(`${closed.length} closed ${closed.length === 1 ? 'trade' : 'trades'}: ${closed.filter(x => (x.close as LiveClose).net > 0).length} won, net ${usdWords(closed.reduce((a, x) => a + (x.close as LiveClose).net, 0))} after fees.`)
  }
  if (!s.isOnChart) lines.push("Its prices are not the same as this chart's: each trade sits on its own candle, and its label has the price it got.")
  return lines.join('\n')
}

/** chart_read's one line while a program runs. */
export function liveReadLine(s: LiveState, price: number | null): string {
  const p = s.open
  const what = p ? `${p.side} open from ${fillPrice(p.entry)}${price !== null && price > 0 && s.isOnChart ? `, ${pctWords(openMove(p, price))} now` : ''}${p.stop !== null ? `, stop ${fillPrice(p.stop)}${p.isStopResting ? ' resting' : ' not resting'}` : ''}` : 'watching, no open trade'
  return `Their own program trades a rule live on ${nameOf(s.rule.coin)} ${s.rule.interval} (${venueWords(s)}): ${what}. chart_trades with live "show" has its trades; the desk only reads it.`
}
// (end of the program's words and drawing)
