// Levels, zones, notes, trend lines, Fibonacci retracements and plans on the chart: what /lab-mark and Claude's chart
// tool draw. Pure: no `$`.

import type { Candle, Mark } from '../types'
import { INTERVALS, fmtPrice } from './data'
import { candleStep } from './draw'
import { stopFill } from './honest'
import { percentFrom, percentWords } from './typed'

/** At most this many marks per coin; the oldest go first. */
export const MAX_MARKS = 12
const MAX_LABEL = 40

/** "65000", "65k", "1.2m", "64,500", "$64,500" → a number, or null. */
export function priceOf(word: string): number | null {
  const m = /^[$]?(-?[\d,]*\.?\d+)([km]?)[$]?$/i.exec(word.trim())
  if (!m) return null
  const n = Number((m[1] ?? '').replace(/,/g, ''))
  if (!Number.isFinite(n) || n <= 0) return null
  const unit = (m[2] ?? '').toLowerCase()
  return unit === 'k' ? n * 1e3 : unit === 'm' ? n * 1e6 : n
}

/** A mark's price as typed: 65000 → "65,000", 0.0125 stays; other prices as the chart shows them. */
export function fmtMark(p: number): string {
  return Number.isInteger(p) ? String(p).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : fmtPrice(p)
}

function cleanLabel(s: string): string {
  return s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, MAX_LABEL)
}

/** TradingView's default retracement levels. */
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const

/** Each fib level's price: 0 at the end, 1 at the start, as TradingView draws a retracement from start to end. */
export function fibPrices(m: Mark): { r: number; price: number }[] {
  const from = m.price
  const to = m.price2 ?? m.price
  return FIB_LEVELS.map(r => ({ r, price: to + (from - to) * r }))
}

/** A trend line's price at time `t`: straight through its two points, in time (markets that never close). */
export function trendAt(m: Mark, t: number): number | null {
  if (m.t === undefined || m.t2 === undefined || m.price2 === undefined || m.t2 === m.t) return null
  return m.price + ((m.price2 - m.price) * (t - m.t)) / (m.t2 - m.t)
}

/** How far back the automatic trend line and fib look: about one screen of candles. */
const AUTO_SPAN = 120

/**
 * Swing lows (or highs) as ta.pivotlow(span, span) finds them: a candle whose low is below the `span` candles
 * before it and not above the `span` after it. Indexes in order.
 */
export function swings(c: readonly Candle[], side: 'low' | 'high', span = 5): number[] {
  const out: number[] = []
  const v = (k: Candle) => (side === 'low' ? k.l : -k.h)
  for (let i = span; i < c.length - span; i++) {
    const here = v(c[i] as Candle)
    let ok = true
    for (let k = i - span; k < i && ok; k++) if (v(c[k] as Candle) <= here) ok = false
    for (let k = i + 1; k <= i + span && ok; k++) if (v(c[k] as Candle) < here) ok = false
    if (ok) out.push(i)
  }
  return out
}

/** The trend line through the last two swing lows (or highs) of the recent candles, or null when there are fewer. */
export function autoTrend(coin: string, candles: readonly Candle[], side: 'low' | 'high'): Mark | null {
  const c = candles.slice(-AUTO_SPAN)
  const s = swings(c, side)
  const i1 = s[s.length - 2]
  const i2 = s[s.length - 1]
  if (i1 === undefined || i2 === undefined) return null
  const a = c[i1] as Candle
  const b = c[i2] as Candle
  const p = (k: Candle) => (side === 'low' ? k.l : k.h)
  return { coin, kind: 'trend', price: p(a), t: a.t, price2: p(b), t2: b.t, label: side === 'low' ? 'lows' : 'highs' }
}

/** A retracement over the recent swing: from the low to the high when the high came last, else high to low. */
export function autoFib(coin: string, candles: readonly Candle[]): Mark | null {
  const c = candles.slice(-AUTO_SPAN)
  if (c.length < 2) return null
  let hi = 0
  let lo = 0
  c.forEach((k, i) => {
    if (k.h > (c[hi] as Candle).h) hi = i
    if (k.l < (c[lo] as Candle).l) lo = i
  })
  const H = (c[hi] as Candle).h
  const L = (c[lo] as Candle).l
  if (H === L) return null
  // The times of its two ends: practice hides a fib whose swing ends later than its point.
  const t = (c[Math.min(hi, lo)] as Candle).t
  const t2 = (c[Math.max(hi, lo)] as Candle).t
  return hi > lo ? { coin, kind: 'fib', price: L, price2: H, label: 'fib', t, t2 } : { coin, kind: 'fib', price: H, price2: L, label: 'fib', t, t2 }
}

/** Words that say what a level or a zone is, typed before its price; the plain ones ("level", "zone") are no label. */
const MARK_WORD = /^(?:support|resistance|demand|supply|range|high|low|top|bottom|pivot|target|stop|entry|breakout|retest)$/i
const MARK_FILL = /^(?:level|line|zone|area|box|at|around|near|from|between|the|a|an|my|of|price)$/i

/** A number written as an amount of money, and the words an order's size stands before. */
const SIZE = /^\$|[km]\$?$/i
const SIZE_WORD = /^(?:bids?|asks?|walls?|size|orders?|contracts?|lots?|coins?)$/i
/** "2.05 2 touches": a small count and what is counted, the member's note even where 2 is a price of the coin too. */
const COUNTED = /^(?:1 (?:touch|test|retest|bounce|tap|hit|day|week|month|hour|candle|bar)|\d{1,2} (?:touches|tests|retests|bounces|taps|hits|times|days|weeks|months|hours|candles|bars))$/i
const AVERAGE = /^(?:[esrwhd]ma|vwma|smma|ma|moving)$/i
const PERIOD = /^(?:minute|hour|day|week|month|year|candle|bar|period)s?$/i
const MONTH = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i
const FIB = /^(?:23\.6|38\.2|50|61\.8|70\.5|78\.6|88\.6|100|127\.2|161\.8|0?\.(?:236|382|5|618|65|705|786|886)|1\.(?:272|618))$/

/**
 * Whether the number behind the price `a` counts what stands after it ("200 ema", "52 week low", "61.8 fib", "28 nov") and
 * is no second price. "55 58 day range" is a zone: before a day, a week and the like a number close to the price is a price (`isFar` false: any number is).
 */
function isCounted(a: number, [n = '', unit = '', next = '']: readonly string[], isFar = true): boolean {
  if (COUNTED.test(`${n} ${unit}`) || /^percent$/i.test(unit)) return true
  if (/^(?:fibo?|fibonacci|retrace(?:ment)?)$/i.test(unit)) return FIB.test(n)
  if (!/^\d{1,3}$/.test(n)) return false
  if (AVERAGE.test(unit)) return true
  if (MONTH.test(unit)) return Number(n) <= 31
  return PERIOD.test(unit) && (n === '52' || AVERAGE.test(next) || /^(?:average|avg|mean)$/i.test(next) || (isFar && Math.max(a, Number(n)) > 1.25 * Math.min(a, Number(n))))
}

/**
 * Everyday words as the forms parseMark draws: "support at 48000" -> "48000 support", "48000-49000", "48k to 49k" and
 * "between 48000 and 49000" -> "48000 49000", "long 50000 sl 48000 tp 55000" -> "plan long 50000 ...". With a word it does
 * not know before the price, or a second price of its own behind it, the text stays as typed and is refused: no line is drawn from a guess.
 */
export function plainMark(text: string): string {
  const said = text.trim().replace(/\s+/g, ' ')
  // The $ of a price goes; one in the note behind it stays ("98000 $500k sell wall").
  const t = /^(?:long|short|entry|enter|plan|position|fibo?|fibonacci)\b/i.test(said) ? said.replace(/\$(?=\d)/g, '') : said
  if (/^(?:long|short|entry|enter)\b/i.test(t) && /\b(?:stop|sl)\b/i.test(t) && /\b(?:take|tp|target)\b/i.test(t)) return `plan ${t.replace(/\b(?:enter|entry)(?: at)?\b/i, 'entry')}`
  const N = String.raw`\$?\d[\d,]*(?:\.\d+)?[km]?`
  const m = new RegExp(String.raw`^((?:[A-Za-z]+ )*?)(${N})(?: ?(-|–|—|to|and) ?(${N}))?(?= |$)(.*)$`, 'i').exec(t)
  if (!m) return t
  const [, before = '', a = '', join = '', b = '', rest = ''] = m
  const words = before.trim().split(' ').filter(w => w !== '')
  const isFib = /^(?:fib|fibo|fibonacci)$/i.test(words[0] ?? '')
  if (isFib) return b !== '' && words.length === 1 ? `${words[0]} ${a} ${b}${rest}` : t
  if (!words.every(w => MARK_WORD.test(w) || MARK_FILL.test(w))) return t
  // "48000 and 49000" may be two lines; only "between" makes a zone of it.
  if (join.toLowerCase() === 'and' && !words.some(w => /^between$/i.test(w))) return t
  if (words.length > 0 && /(?:\band\b|\bor\b|,).*\d/i.test(rest)) return t
  const label = words.filter(w => MARK_WORD.test(w)).join(' ')
  // "demand 48000 49000" is the zone "48000 49000 demand"; "support 48000 2 touches" stays a level with its note.
  const [, second = '', after = ''] = b === '' && label !== '' ? (/^ (\S+)(.*)$/.exec(rest) ?? []) : []
  const [from, to] = [priceOf(a), priceOf(second)]
  const two = to === null ? null : parseMark('', `${a}${rest}`)
  // A smaller number far from the price ("48000 2", "48000 2024") is the note's, in the place it was typed.
  if (from !== null && to !== null && two && ('error' in two ? to > from : two.kind === 'zone')) return `${a} ${second} ${label}${after}`
  // Two prices joined ("55-58 day range") are a zone whatever is counted behind them; the "to" says so to parseMark.
  const counted = [b, ...rest.trim().split(' ')]
  // "55 - 200 ema", "140 - 52 week low": a dash on its own before what is surely a count begins the note.
  if (/^[-–—]$/.test(join) && t.includes(`${a} ${join} `) && isCounted(priceOf(a) ?? 0, counted, false)) return `${a}${label === '' ? '' : ` ${label}`} ${b}${rest}`
  const isJoined = b !== '' && isCounted(priceOf(a) ?? 0, counted)
  return `${a}${b === '' ? '' : ` ${isJoined ? 'to ' : ''}${b}`}${label === '' ? '' : ` ${label}`}${rest}`
}

/**
 * /lab-mark's words: "65000 resistance" is a level, "58000 60000 demand" a zone, "fib 58000 65000" a retracement
 * (or "fib" alone over the recent swing), "trend lows" / "trend highs" the line through the last two swings.
 * Anything else gives an error that shows the forms.
 */
export function parseMark(coin: string, text: string, candles: readonly Candle[] = [], drawnAt?: number): Mark | { error: string } {
  const words = text.trim().split(/\s+/).filter(w => w !== '')
  // "55 to 58 day range": two prices said to be the two ends.
  const isEnds = /^to$/i.test(words[1] ?? '') && priceOf(words[0] ?? '') !== null && priceOf(words[2] ?? '') !== null
  if (isEnds) words.splice(1, 1)
  const head = (words[0] ?? '').toLowerCase()
  if (head === 'plan' || head === 'position') return parsePlan(coin, words.slice(1).join(' '), candles, drawnAt)
  if (head === 'fib' || head === 'fibo' || head === 'fibonacci') {
    const from = priceOf(words[1] ?? '')
    const to = priceOf(words[2] ?? '')
    if (from !== null && to !== null && from !== to) return { coin, kind: 'fib', price: from, price2: to, label: cleanLabel(words.slice(3).join(' ')) || 'fib' }
    if (words.length > 1) return { error: 'Fib: two prices, start then end: /lab-mark fib 58000 65000, or /lab-mark fib for the recent swing.' }
    return autoFib(coin, candles) ?? { error: 'Not enough candles for a fib yet; try again when the chart has loaded.' }
  }
  if (head === 'trend' || head === 'trendline') {
    const side = /^(highs?|top|tops|resistance)$/i.test(words[1] ?? '') ? 'high' : 'low'
    return autoTrend(coin, candles, side) ?? { error: candles.length === 0 ? 'Not enough candles for a trend line yet; try again when the chart has loaded.' : `No two swing ${side}s in the recent candles yet; try a longer timeframe.` }
  }
  const a = priceOf(words[0] ?? '')
  if (/^\$?(?:-\$?[\d.]|0+(?:\.0*)?$|\.0+$)/.test(words[0] ?? '')) return { error: `Give a price over zero, so not ${words[0]}: /lab-mark 65000 resistance.` }
  if (a === null)
    return { error: 'Give a price: /lab-mark 65000 resistance, two prices for a zone: /lab-mark 58000 60000 demand, or /lab-mark fib, /lab-mark trend lows, /lab-mark plan 47120 stop 45235 take 49005.' }
  if (/^(?:and|or|&)$/i.test(words[1] ?? '') && words.slice(2).some(w => priceOf(w) !== null)) return { error: 'Two prices in one: a zone is /lab-mark 58000-60000, two levels are typed one at a time.' }
  const b = priceOf(words[1] ?? '')
  // "48000 2 touches" is a level with a note, and "1.5 48000" no zone anybody means.
  const isFar = b !== null && Math.max(a, b) > 10 * Math.min(a, b)
  // "98000 $500k sell wall", "98000 400000 bid": an order's size is the member's note, no second price.
  const isSize = b !== null && !isEnds && (isCounted(a, words.slice(1, 4)) || (words.length > 2 && Math.max(a, b) > 1.5 * Math.min(a, b) && (SIZE_WORD.test(words[2] ?? '') || (SIZE.test(words[1] ?? '') && !SIZE.test(words[0] ?? '')))))
  if (isFar && !isSize && (words.length === 2 || b > a)) return { error: `A zone from ${words[0]} to ${words[1]}? Type both prices in full: /lab-mark 58000 60000 demand.` }
  if (b !== null && !isFar && !isSize) return { coin, kind: 'zone', price: Math.min(a, b), price2: Math.max(a, b), label: cleanLabel(words.slice(2).join(' ')) }
  return { coin, kind: 'level', price: a, label: cleanLabel(words.slice(1).join(' ')) }
}

/** Said beside a price more than five times away from the one now: a slip of the finger, and nowhere in the picture. '' else. */
export function farWords(price: number, now: number | undefined): string {
  if (now === undefined || !(now > 0) || Math.max(price, now) <= 5 * Math.min(price, now)) return ''
  return `${fmtMark(price)} is far from the price now (${fmtMark(now)}).`
}

/** The form a plan is typed in, shown when one does not read. */
export const PLAN_FORM = '/lab-mark plan 47120 stop 45235 take 49005 (long: the stop under the entry; short: over it)'

/**
 * "47120 stop 45235 take 49005" (also "long from 47120 sl 45235 tp 49005", "take profit", "stop loss"): a plan from
 * the last candle shown, drawn at `drawnAt` (the moment now; see Mark.at). Long or short is read from where the stop
 * sits; a side word that says otherwise, a take profit on the stop's side or a missing price is refused with the form.
 */
export function parsePlan(coin: string, text: string, candles: readonly Candle[], drawnAt?: number): Mark | { error: string } {
  const asked = percentWords(` ${text.toLowerCase()} `.replace(/\btake[\s-]*profit\b|\btp\b|\btarget\b/g, ' take ').replace(/\bstop[\s-]*loss\b|\bsl\b/g, ' stop '))
  // "1% stop 2% take": the number stands before its word.
  const t = /\b(?:stop|take)[\s.]*$/.test(asked) ? asked.replace(/(\d+(?:\.\d+)?%?)\s+(stop|take)\b/g, '$2 $1') : asked
  // A price as typed: 47120, 47,120, 47.5k; a comma or full stop after it ends the sentence, not the number.
  const N = String.raw`(\d+(?:,\d{3})*(?:\.\d+)?[km]?)(?![\d.,]*%)`
  const num = (re: RegExp) => {
    const m = re.exec(t)
    return m ? priceOf(m[1] ?? '') : null
  }
  const far = (word: string) => new RegExp(String.raw`\b${word}\s+(?:at\s+)?(\d+(?:\.\d+)?)%`).exec(t)?.[1]
  const stopPct = far('stop')
  const takePct = far('take')
  let stop = num(new RegExp(String.raw`\bstop\s+(?:at\s+)?` + N))
  let take = num(new RegExp(String.raw`\btake\s+(?:at\s+)?` + N))
  // The entry leads ("47120 stop ...", "long from 47120 ..."), or follows "from" or "entry" later on.
  const entry = num(new RegExp(String.raw`^\s*(?:(?:long|short)\s+)?(?:(?:from|at|entry|in)\s+)?` + N)) ?? num(new RegExp(String.raw`\b(?:from|entry)\s+` + N))
  const said = /\blong\b/.test(t) ? 'long' : /\bshort\b/.test(t) ? 'short' : null
  const last = candles[candles.length - 1]
  // "stop 1%" sits that far from the entry, on the side the plan's own words or its other price say.
  if (entry !== null && (stopPct !== undefined || takePct !== undefined)) {
    const side = said ?? (stop !== null ? (stop < entry ? 'long' : 'short') : take !== null ? (take > entry ? 'long' : 'short') : null)
    if (side === null) return { error: `Long or short? With the stop and the take profit in percent, say which.\nNext: /lab-mark plan long ${t.trim().replace(/\s+/g, ' ')}` }
    if (stopPct !== undefined) stop = percentFrom(entry, side === 'long' ? -Number(stopPct) : Number(stopPct))
    if (takePct !== undefined) take = percentFrom(entry, side === 'long' ? Number(takePct) : -Number(takePct))
  }
  const under = stop !== null && stop <= 0 ? 'stop' : take !== null && take <= 0 ? 'take profit' : null
  if (under) return { error: `A price can't fall by 100% or more, so there is no ${under} there: ${PLAN_FORM}.` }
  if (entry === null || stop === null || take === null) return { error: `A plan needs an entry, a stop and a take profit: ${PLAN_FORM}.` }
  const bad = planError(entry, stop, take)
  if (bad) return { error: `${bad}: ${PLAN_FORM}.` }
  if (said !== null && said !== planSide({ price: entry, stop })) return { error: `A ${said} plan's stop sits ${said === 'long' ? 'under' : 'over'} the entry: ${PLAN_FORM}.` }
  if (!last) return { error: 'The chart has no candles yet; try again when it has loaded.' }
  return { coin, kind: 'plan', price: entry, stop, take, t: last.t, label: 'plan', ...drawnOf(drawnAt) }
}

/** The moment a plan was drawn, as the mark keeps it: only a real time. */
function drawnOf(drawnAt: number | undefined): { at?: number } {
  return drawnAt !== undefined && Number.isFinite(drawnAt) ? { at: drawnAt } : {}
}

/** Why three prices make no plan, or null: the stop and the take profit sit on either side of the entry. */
function planError(entry: number, stop: number, take: number): string | null {
  if (stop === entry || take === entry) return 'The stop and the take profit each sit away from the entry'
  if ((stop < entry) === (take < entry)) return 'The stop and the take profit sit on opposite sides of the entry'
  return null
}

/** A plan's side: long when its stop sits under the entry. */
export function planSide(m: { price: number; stop?: number }): 'long' | 'short' {
  return (m.stop ?? 0) < m.price ? 'long' : 'short'
}

/** How far a price sits from the entry: "4.0%" from 1% on, "0.35%" under it. */
function farPct(price: number, entry: number): string {
  const a = (Math.abs(price - entry) * 100) / entry
  return `${a.toFixed(a < 1 ? 2 : 1)}%`
}

/**
 * A plan's words on the chart, as the open position's: "Take profit 49,005 · +4.0%", "Entry 47,120",
 * "Stop 45,235 · −4.0%" (the move the person's way, so the take profit is always + and the stop −).
 */
export function planTags(m: Mark): { entry: string; stop: string; take: string } {
  const e = m.price
  return {
    entry: `Entry ${fmtMark(e)}`,
    stop: m.stop === undefined ? '' : `Stop ${fmtMark(m.stop)} · −${farPct(m.stop, e)}`,
    take: m.take === undefined ? '' : `Take profit ${fmtMark(m.take)} · +${farPct(m.take, e)}`,
  }
}

/**
 * How a plan went: started before the candles given, so not known from them ('old', with an interval that reaches back
 * to it in `see`), entry not reached ('wait'), neither yet ('open'), which was reached first and on which candle, or
 * 'unsure': the entry and `inside` on one candle in an order it cannot tell, or, without `inside`, the entry on the
 * candle the plan starts inside, before that start or after it.
 * `isNew`: a plan drawn now that no candle has opened since, so nothing counts yet.
 */
export type PlanOutcome = { kind: 'old' | 'wait' | 'open' | 'stop' | 'take' | 'unsure'; t?: number; isBoth?: boolean; isNew?: boolean; see?: string; inside?: 'stop' | 'take' | 'both' }

/** The desk's chart intervals, shortest first. */
const CHART_INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d', '1w']

/**
 * How a plan went on the candles given, as the test fills a stop and a take profit: 'wait' while no candle from its
 * start has reached the entry; then the first candle through the stop or the take profit ('stop', 'take'), with
 * `isBoth` when one candle went through both (stopFill's rule decides it: the side nearer the candle's open; one that
 * opened through a level reached that one first); 'open' when neither yet. The candle that reached the entry counts
 * when the order inside it is certain: price passes the entry before anything on its other side, what it closed past
 * came after the entry too, and a candle that opened at the entry, or gapped through it, was in from its open; else
 * 'unsure', and no later candle settles it. A start before the first candle is 'old': these candles cannot say. A
 * plan drawn now (`at`) counts from the first candle that opens at or after that moment, so nothing from before it was
 * drawn counts, on any interval; one given a time, from the candle that holds it: when that candle opened before it,
 * what came before the plan is not told apart, so a stop or a take profit inside it is 'unsure', and an entry inside it
 * is read both ways, reached there and not reached until later: said when both end the same, else 'unsure' too. Only
 * the candles given are read, so bar replay never leaks.
 */
export function planOutcome(m: Mark, candles: readonly Candle[]): PlanOutcome {
  if (m.stop === undefined || m.take === undefined || candles.length === 0) return { kind: 'wait' }
  const side = planSide(m)
  const e = m.price
  const step = candleStep(candles)
  const start = m.at ?? m.given ?? m.t
  if (start !== undefined && start < (candles[0] as Candle).t) {
    // Another interval holds another stretch: the first longer one whose candles, as many, reach back to the start.
    const span = (candles[candles.length - 1] as Candle).t + step - start
    const see = step > 0 ? CHART_INTERVALS.find(k => (INTERVALS[k] ?? 0) > step && (INTERVALS[k] ?? 0) * candles.length >= span) : undefined
    return { kind: 'old', ...(see ? { see } : {}) }
  }
  let from = 0
  if (m.at !== undefined) {
    const at = m.at
    from = candles.findIndex(c => c.t >= at)
    if (from < 0) return { kind: 'wait', isNew: true }
  } else if (start !== undefined && step > 0) {
    from = candles.findIndex(c => c.t + step > start)
    if (from < 0) return { kind: 'wait' }
  }
  const hits = (c: Candle) => ({ stop: stopFill(side, c, m.stop, undefined) !== null, take: stopFill(side, c, undefined, m.take) !== null })
  // In from the open of candle `i`: the first one through the stop or the take profit.
  const inFrom = (i: number): PlanOutcome => {
    for (const c of candles.slice(i)) {
      const hit = stopFill(side, c, m.stop, m.take)
      if (!hit) continue
      const { stop, take } = hits(c)
      return { kind: hit.why, t: c.t, ...(stop && take && hit.price !== c.o ? { isBoth: true } : {}) }
    }
    return { kind: 'open' }
  }
  // Not in yet at the open of candle `first`: the entry is looked for from there on.
  const enterFrom = (first: number): PlanOutcome => {
    let opened = -1
    let isIn = false
    for (let i = first; i < candles.length && opened < 0; i++) {
      const c = candles[i] as Candle
      const prev = i > from ? (candles[i - 1] as Candle).c : null
      // Inside the candle, or gapped through between the last close and this open (in from the open, then).
      const isGap = prev !== null && (prev - e) * (c.o - e) <= 0
      if ((c.l <= e && e <= c.h) || isGap) opened = i
      isIn = isGap || c.o === e
    }
    if (opened < 0) return { kind: 'wait' }
    const own = candles[opened] as Candle
    const isPart = start !== undefined && own.t < start
    if (isPart || !isIn) {
      const { stop, take } = hits(own)
      // Over the entry on the take profit's side, under it on the stop's.
      const over = (p: number) => (side === 'long' ? p - e : e - p)
      if (!isPart && stop && !take && (over(own.o) > 0 || over(own.c) <= over(m.stop ?? e))) return { kind: 'stop', t: own.t }
      if (!isPart && take && !stop && (over(own.o) < 0 || over(own.c) >= over(m.take ?? e))) return { kind: 'take', t: own.t }
      if (stop || take) return { kind: 'unsure', t: own.t, inside: stop && take ? 'both' : stop ? 'stop' : 'take' }
    }
    if (!isPart) return inFrom(opened)
    // Touched before the plan's start or after it: what holds both ways is said, side and candle, and nothing else.
    const [a, b] = [inFrom(opened + 1), enterFrom(opened + 1)]
    return a.kind === b.kind && a.t === b.t && a.isBoth === b.isBoth ? a : { kind: 'unsure', t: own.t }
  }
  return enterFrom(from)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A candle's time as the chart's trades say it: "13 Dec 21:00" (UTC), the day alone on daily candles. */
function candleTime(t: number, candles: readonly Candle[]): string {
  const d = new Date(t)
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ''}`
  return candleStep(candles) >= 86_400_000 ? day : `${day} ${d.toISOString().slice(11, 16)}`
}

/**
 * The plan's outcome in words: "Price reached the stop first (13 Dec 21:00)", "... the take profit first ...",
 * "Neither reached yet", "Entry not reached yet", "Counts from the next candle" (drawn now, no candle since), "Both
 * inside one candle (13 Dec 21:00): counted as the stop, the side nearer that candle's open", "Entry and stop inside
 * one candle (13 Dec 21:00): which came first is not known", "Entry reached in its first candle (13 Dec 21:00): before
 * or after the plan's start is not known", "started before these candles; see it on 4h".
 */
export function planOutcomeText(o: PlanOutcome, candles: readonly Candle[]): string {
  if (o.kind === 'wait') return o.isNew ? 'Counts from the next candle' : 'Entry not reached yet'
  if (o.kind === 'old') return `started before these candles${o.see ? `; see it on ${o.see}` : ''}`
  if (o.kind === 'open' || o.t === undefined) return 'Neither reached yet'
  const which = o.kind === 'stop' ? 'the stop' : 'the take profit'
  const at = candleTime(o.t, candles)
  if (o.kind === 'unsure' && !o.inside) return `Entry reached in its first candle (${at}): before or after the plan's start is not known`
  if (o.kind === 'unsure') return `${o.inside === 'both' ? 'Entry, stop and take profit' : o.inside === 'stop' ? 'Entry and stop' : 'Entry and take profit'} inside one candle (${at}): which came first is not known`
  return o.isBoth ? `Both inside one candle (${at}): counted as ${which}, the side nearer that candle's open` : `Price reached ${which} first (${at})`
}

/**
 * The reply to a plan drawn: "Plan drawn on BTC: long from 47,120. Stop 45,235, 4.0% below. Take profit 49,005, 4.0%
 * above: 1.0 times as far as the stop. Just a drawing: a trade closes with an order resting on your exchange." The ratio is said here only, never
 * painted. The outcome is added when there is one to tell (a start in the past, or an entry not reached yet); a plan
 * drawn now with no candle opened since has nothing to tell yet.
 */
export function planWords(m: Mark, name: string, candles: readonly Candle[]): string {
  const stop = m.stop ?? m.price
  const take = m.take ?? m.price
  const where = (p: number) => (p < m.price ? 'below' : 'above')
  const ratio = Math.abs(take - m.price) / Math.abs(stop - m.price)
  const o = planOutcome(m, candles)
  const told = o.kind === 'open' || o.isNew ? '' : ` ${planOutcomeText(o, candles)}.`
  return (
    `Plan drawn on ${name}: ${planSide(m)} from ${fmtMark(m.price)}. Stop ${fmtMark(stop)}, ${farPct(stop, m.price)} ${where(stop)}. ` +
    `Take profit ${fmtMark(take)}, ${farPct(take, m.price)} ${where(take)}: ${ratio.toFixed(1)} times as far as the stop.${told} Just a drawing: a trade closes with an order resting on your exchange.`
  )
}

/** A time given as ms or ISO text (UTC when no zone is written), or NaN. */
function timeOf(raw: unknown): number {
  if (typeof raw !== 'string' && typeof raw !== 'number') return Number.NaN
  return typeof raw === 'number' ? raw : Date.parse(raw.endsWith('Z') || /[+-]\d\d:?\d\d$/.test(raw) ? raw : raw + 'Z')
}

/** The candle that holds a time given as ms or ISO text (UTC when no zone is written), or undefined. */
function candleAt(raw: unknown, candles: readonly Candle[]): Candle | undefined {
  const t = timeOf(raw)
  if (!Number.isFinite(t)) return undefined
  let k: Candle | undefined
  for (const c of candles) if (c.t <= t) k = c
  return k
}

/** Whether a time given has not come yet: after the last candle has ended, and after `now` (absent: not told). */
export const isToCome = (raw: unknown, candles: readonly Candle[], now?: number): boolean => now !== undefined && timeOf(raw) > now && timeOf(raw) >= lastEnd(candles)

/** When the last candle ends (the time after it is in the future); never with fewer than two candles. */
function lastEnd(candles: readonly Candle[]): number {
  const last = candles[candles.length - 1]
  const prev = candles[candles.length - 2]
  return last && prev ? last.t + (last.t - prev.t) : Infinity
}

/**
 * What Claude's chart tool sends: { kind?, price, to?, label?, time?, time2?, swing?, stop?, take? } → a mark, or null
 * when it does not fit. kind "plan" takes price (the entry), stop and take, from time (else, or with a time still to
 * come, from the last candle, drawn at `drawnAt`: see Mark.at). kind "fib" takes price → to (or the recent swing
 * without them); kind "trend" takes two points (time, price) and (time2, to), or swing "lows" / "highs" for the line
 * through the last two swings.
 */
export function markFrom(coin: string, raw: unknown, candles: readonly Candle[], drawnAt?: number): Mark | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : typeof v === 'string' ? priceOf(v) : null)
  const price = num(o.price)
  // A plan's stop or take profit as "2%": read as /lab-mark reads it.
  if (price !== null && [o.stop, o.take].some(v => typeof v === 'string' && /%\s*$/.test(v))) {
    const plan = parsePlan(coin, `${price} stop ${String(o.stop)} take ${String(o.take)}`.replace(/-(?=\d)/g, ''), candles, drawnAt)
    return 'error' in plan ? null : markFrom(coin, { ...o, kind: 'plan', stop: plan.stop, take: plan.take }, candles, drawnAt)
  }
  const to = num(o.to)
  const label = typeof o.label === 'string' ? cleanLabel(o.label) : ''
  if (o.kind === 'fib') {
    if (price !== null && to !== null && price !== to) return { coin, kind: 'fib', price, price2: to, label: label || 'fib' }
    // One price alone is not the recent swing.
    if (o.price !== undefined || o.to !== undefined) return null
    const auto = autoFib(coin, candles)
    return auto ? { ...auto, label: label || auto.label } : null
  }
  if (o.kind === 'plan' || (o.stop !== undefined && o.take !== undefined)) {
    // From the candle that holds its time, else the last one shown (and the moment drawn); long or short by where the stop sits.
    const stop = num(o.stop)
    const take = num(o.take)
    const isNow = o.time === undefined
    const k = isNow ? candles[candles.length - 1] : candleAt(o.time, candles)
    if (price === null || stop === null || take === null || !k || planError(price, stop, take) !== null) return null
    const given = timeOf(o.time)
    // A time still to come, or after the last candle has ended (no candle holds it): drawn now, as with no time.
    const isAhead = !isNow && (given >= (drawnAt ?? Infinity) || (k === candles[candles.length - 1] && given >= k.t + candleStep(candles)))
    const start = isNow ? drawnOf(drawnAt) : isAhead ? drawnOf(Math.min(given, drawnAt ?? given)) : given > k.t ? { given } : {}
    return { coin, kind: 'plan', price, stop, take, t: k.t, label: label || 'plan', ...start }
  }
  if (o.kind === 'trend') {
    if (o.swing === 'lows' || o.swing === 'highs') {
      const auto = autoTrend(coin, candles, o.swing === 'highs' ? 'high' : 'low')
      return auto ? { ...auto, label: label || auto.label } : null
    }
    const a = candleAt(o.time, candles)
    const b = candleAt(o.time2, candles)
    if (!a || !b || price === null || to === null) return null
    // A point after the last candle sits on the last one, its price moved along the line, so the slope stays as drawn.
    const end = lastEnd(candles)
    const [ta, tb] = [timeOf(o.time), timeOf(o.time2)]
    if (a.t === b.t) {
      // From the last candle into the future: the line starts one candle back, its price moved back along it.
      const prev = candles[candles.length - 2]
      if (!prev || (ta >= end) === (tb >= end)) return null
      const [now, p0, far, p1] = ta >= end ? [b.t, to, ta, price] : [a.t, price, tb, to]
      return { coin, kind: 'trend', price: p0 + ((p1 - p0) * (prev.t - now)) / (far - now), t: prev.t, price2: p0, t2: now, label }
    }
    const pa = ta >= end && tb < end ? to + ((price - to) * (a.t - b.t)) / (ta - b.t) : price
    const pb = tb >= end && ta < end ? price + ((to - price) * (b.t - a.t)) / (tb - a.t) : to
    const [p, q] = a.t < b.t ? [[a, pa], [b, pb]] as const : [[b, pb], [a, pa]] as const
    return { coin, kind: 'trend', price: p[1], t: p[0].t, price2: q[1], t2: q[0].t, label }
  }
  if (o.time !== undefined) {
    // The note sits on the candle that holds that time.
    const k = candleAt(o.time, candles)
    // One that has not come has no candle yet: never on today's, as if it had happened.
    if (!k || isToCome(o.time, candles, drawnAt)) return null
    return { coin, kind: 'note', price: price ?? k.h, t: k.t, label: label || 'note' }
  }
  if (price === null || (o.kind === 'zone' && (to === null || to === price))) return null
  if (to !== null && to !== price) return { coin, kind: 'zone', price: Math.min(price, to), price2: Math.max(price, to), label }
  return { coin, kind: 'level', price, label }
}

/**
 * Where a note is drawn: the open time (ms) of its candle among these candles, whose length is `chartStep`. A note keeps
 * the candle it was put on (`t`) and, from Claude's chart tool, that chart's candle length (`step`). On a shorter chart
 * it sits on the candle inside that longer one whose low to high holds the note's price (the first, when more do), so
 * it points at the price it pointed at; when none holds it (a price given outside the candle), on the one with the
 * highest high. On the same or a longer chart, or with no known `step`, it is `t`, as 1.5.3 drew it; also when no
 * candle holds the price and the longer candle starts before the first candle given (the one it points at may be
 * earlier). Only the candles given are read, so bar replay hides what it hides. Stored times never change: the note's
 * words and lists still say `t`.
 */
export function noteAt(m: Mark, candles: readonly Candle[], chartStep: number): number | undefined {
  const t = m.t
  const step = m.step
  if (t === undefined || m.kind !== 'note' || typeof step !== 'number' || !Object.values(INTERVALS).includes(step) || !(chartStep > 0) || step <= chartStep) return t
  let top: Candle | undefined
  for (const c of candles) {
    if (c.t < t) continue
    if (c.t >= t + step) break
    if (c.l <= m.price && m.price <= c.h) return c.t
    if (!top || c.h > top.h) top = c
  }
  return top && (candles[0] as Candle).t <= t ? top.t : t
}

/**
 * The same mark drawn again: it replaces the old one rather than adding a copy. A plan is the same only with the same
 * stop and take profit too, so a second plan from one entry is a mark of its own.
 */
export const sameMark = (a: Mark, b: Mark) =>
  a.coin === b.coin && a.kind === b.kind && a.price === b.price && a.price2 === b.price2 && a.t === b.t && a.t2 === b.t2 && (a.kind !== 'plan' || (a.stop === b.stop && a.take === b.take))

/** The list with these marks added, keeping MAX_MARKS per coin (the oldest of that coin go first). */
export function addMarks(all: readonly Mark[], add: readonly Mark[]): Mark[] {
  let list = [...all]
  for (const m of add) {
    list = list.filter(x => !sameMark(x, m))
    list.push(m)
    const mine = list.filter(x => x.coin === m.coin)
    if (mine.length > MAX_MARKS) {
      const drop = mine[0]
      list = list.filter(x => x !== drop)
    }
  }
  return list
}

const when = (t: number | undefined) => new Date(t ?? 0).toISOString().slice(0, 16).replace('T', ' ')

/**
 * "level 65,000 resistance", "zone 58,000–60,000 demand", "note 2026-11-24 08:00 breakout",
 * "trend line 1,650 (2026-11-24 08:00) → 1,700 (2026-11-25 00:00) lows, now 1,712" (with `now`),
 * "fib 1,600 → 1,800: 0.382 1,723.6 · 0.5 1,700 · 0.618 1,676.4", "plan (just a drawing) long from 47,120, stop
 * 45,235, take profit 49,005, from 2026-12-13 21:00" (with `candles`: and how it went on them).
 */
export function markText(m: Mark, now?: number, candles?: readonly Candle[]): string {
  const tail = m.label ? ` ${m.label}` : ''
  if (m.kind === 'plan') {
    // A plan drawn now counts from the moment drawn; one given a time, from that time.
    const start = m.at ?? m.given ?? m.t
    const from = start === undefined ? '' : `, from ${new Date(start).toISOString().slice(0, 16).replace('T', ' ')}`
    const how = candles && candles.length > 0 ? `: ${planOutcomeText(planOutcome(m, candles), candles)}` : ''
    return `plan (just a drawing) ${planSide(m)} from ${fmtMark(m.price)}, stop ${fmtMark(m.stop ?? m.price)}, take profit ${fmtMark(m.take ?? m.price)}${from}${how}`
  }
  if (m.kind === 'trend') {
    const at = now === undefined ? null : trendAt(m, now)
    return `trend line ${fmtMark(m.price)} (${when(m.t)}) → ${fmtMark(m.price2 ?? m.price)} (${when(m.t2)})${tail}${at === null ? '' : `, now ${fmtPrice(at)}`}`
  }
  if (m.kind === 'fib') {
    const key = fibPrices(m).filter(x => x.r === 0.382 || x.r === 0.5 || x.r === 0.618)
    return `fib ${fmtMark(m.price)} → ${fmtMark(m.price2 ?? m.price)}: ${key.map(x => `${x.r} ${fmtMark(x.price)}`).join(' · ')}`
  }
  if (m.kind === 'zone') return `zone ${fmtMark(m.price)}–${fmtMark(m.price2 ?? m.price)}${tail}`
  if (m.kind === 'note') return `note ${when(m.t)}${tail}`
  return `level ${fmtMark(m.price)}${tail}`
}
