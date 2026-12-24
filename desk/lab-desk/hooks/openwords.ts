// What the Open trades list says, in every form (1.5.7, stream P): the line over the list, the rows under the chart, the
// side rail, one button a trade in a narrow pane, the terminal's lines, the full list, and the reply in the chat. The rows
// themselves come from hooks/openrows.ts. Pure: no `$`, no drawing; a pane draws the words given here as they are.
//
// Every form is chosen to fit its place: a cell that does not fit goes as a whole, in one order for the whole list, and
// a number is never cut. "Could not be read" always has words of its own, never an empty place.

import { INTERVALS, fmtTime } from './data'
import { clockWords, troubleShort } from './kinds'
import { cmdOf, nameOf } from './markets'
import { FULL_ROWS, isToLook, orderPrice, orderSide, programTrouble, rowName, isClosingLimit, isTakeOrder, stopsOf, stopsSaid, takesOf } from './openrows'
import { PLAY, PLAY_PRACTICE, playName } from './opentypes'
import type { CloseCause, OpenList, OpenOrder, OpenRead, Row } from './opentypes'
import { movePct } from './position'
import { wouldOpen } from './plancheck'

// ---- names of the parts --------------------------------------------------------------------------------------------

export const OPEN_TITLE = 'Open trades'
/** In a pane of 320 px and in the terminal. */
export const OPEN_SHORT = 'Open'
export const HISTORY_BUTTON = 'History'
/** What the History button asks the member's AI. */
export const HISTORY_ASK = 'Show my past trades, mine and play apart'
export const ADDRESS_BUTTON = 'Add my address'
export const OTHER_ADDRESS_BUTTON = 'Other address'
export const TROUBLE_BUTTON = 'What happened?'
export const TROUBLE_ASK = 'What happened to my live program, and is its play trade safe?'
export const BACK_BUTTON = '◀ Back to chart'
/** The row's own switch of the full list, with what is not shown: "+3 more". */
export const moreButton = (hidden: number): string => `+${hidden} more`
/** Under the full list, for the rows past its twelve. */
export const restLine = (hidden: number): string => `and ${hidden} more: ask "show my open trades"`

// ---- words with their look -----------------------------------------------------------------------------------------

/** ok and err: the pane's green and red; warn: its warning colour; play: the program's own colour. */
export type Tone = 'ok' | 'err' | 'warn' | 'play'
export type Bit = { text: string; tone?: Tone; isBold?: true; isDim?: true }
export type Words = Bit[]

export const plainWords = (w: readonly Bit[]): string => w.map(b => b.text).join('')
const size = (w: readonly Bit[] | null): number => (w === null ? 0 : w.reduce((n, b) => n + b.text.length, 0))

const say = (text: string): Words => [{ text }]
const dim = (text: string): Words => [{ text, isDim: true }]
/** Bold as well as coloured, so it does not lean on the colour alone. */
const warn = (text: string): Words => [{ text, tone: 'warn', isBold: true }]
const toned = (text: string, v: number): Words => (/[1-9]/.test(text) ? [{ text, tone: v > 0 ? 'ok' : 'err' }] : say(text))

const DOT = ' · '
const joined = (parts: readonly Words[]): Words => parts.flatMap((w, i) => (i === 0 ? w : [...dim(DOT), ...w]))

/** Parts on lines of `width`, broken between parts only. */
function wrapped(parts: readonly Words[], width: number): Words[] {
  const out: Words[] = []
  for (const w of parts) {
    const last = out[out.length - 1]
    if (last && size(last) + DOT.length + size(w) <= width) last.push(...dim(DOT), ...w)
    else out.push([...w])
  }
  return out
}

// ---- numbers -------------------------------------------------------------------------------------------------------

const grouped = (s: string): string => s.replace(/^\d+/, i => i.replace(/\B(?=(\d{3})+$)/g, ','))

/**
 * A price as it was set or filled: every digit that counts, at least two decimals under 10,000 ("1,513.80", "182.40",
 * "97,480", "1,519.31", "0.00001234"). The chart's own scale rounds to five figures; a stop here is the member's number.
 */
export function priceWords(p: number | null): string {
  if (p === null || !Number.isFinite(p) || p <= 0) return '-'
  if (p >= 10_000) return grouped(p.toFixed(Math.abs(p - Math.round(p)) < 0.005 ? 0 : 2))
  const top = Math.floor(Math.log10(p))
  const s = p.toFixed(Math.min(12, Math.max(2, 4 - top)))
  return grouped(s.replace(/(\.\d\d\d*?)0+$/, '$1'))
}

/** "+$18.00", "−$1,234.50", whole dollars from 10,000 on, "$0.00"; `isShort`: whole from 100 on, then "+$115k", "+$1.17M". */
export function moneyWords(v: number, isShort = false): string {
  const a = Math.abs(v)
  if (isShort && a >= 99_999.5) return `${v > 0 ? '+' : '−'}$${a >= 999_500 ? `${grouped((a / 1e6).toFixed(2))}M` : `${Math.round(a / 1e3)}k`}`
  const s = a >= (isShort ? 100 : 10_000) ? String(Math.round(a)) : a.toFixed(2)
  return Number(s) === 0 ? '$0.00' : `${v > 0 ? '+' : '−'}$${grouped(s)}`
}

/** A size in coins without trailing zeros: "0.0329", "1,250,000". */
export const sizeWords = (n: number): string => grouped(n.toFixed(8).replace(/\.?0+$/, ''))

/** How long: "36m", "5h", "1d 4h", "12d". */
export function lastedWords(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000)
  if (min < 1) return '<1m'
  if (min < 60) return `${min}m`
  if (min < 1_440) return `${Math.floor(min / 60)}h`
  const d = Math.floor(min / 1_440)
  const h = Math.floor((min % 1_440) / 60)
  return d >= 10 || h === 0 ? `${d}d` : `${d}d ${h}h`
}

const hhmm = (at: number): string => clockWords(at).slice(0, 5)
/** "14:02 UTC", on another day "22 Dec 14:02 UTC". */
export function momentWords(at: number, now: number): string {
  const isToday = Math.floor(at / 86_400_000) === Math.floor(now / 86_400_000)
  return isToday ? clockWords(at) : `${fmtTime(at, '1h').replace(/^\S+ /, '')} UTC`
}

/** "about +0.1%", "about even": a move worked out from another exchange's price. */
const aboutWords = (move: number): string => (Math.abs(move) < 0.1 ? 'about even' : `about ${move > 0 ? '+' : '−'}${Math.abs(move).toFixed(Math.abs(move) < 99.95 ? 1 : 0)}%`)

const awayWords = (px: number, price: number): string => {
  const a = (Math.abs(px - price) * 100) / price
  return a < 0.05 ? 'at the price now' : `${a >= 10 ? Math.round(a) : a.toFixed(1)}% away`
}

/** A reason said inside a line: "the test exchange refuses your key"; a name keeps its capital. */
const inLine = (why: string): string => why.replace(/^(The|No|Your|Too|It|Its|This|That) /, w => w.toLowerCase())

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

// ---- the cells of a trade ------------------------------------------------------------------------------------------

/** "long 2"; play money: "long play", its size is in the reply. */
function sideCell(r: Row, isSized: boolean): Words {
  const side = r.side ?? ''
  if (r.account !== '') return [{ text: `${side} ` }, { text: r.account, tone: 'play', isBold: true }]
  return say(isSized && r.size !== null ? `${side} ${sizeWords(r.size)}` : side)
}

/** The open result: money and move, or one text over both for play money. Play money has no colour: it is not won or lost. */
function resultCells(r: Row, isShort: boolean): { money: Words | null; move: Words; isSpan: boolean } {
  if (r.account === PLAY) return { money: r.move === null ? dim('-') : dim(r.isAbout ? aboutWords(r.move) : movePct(r.move)), move: [], isSpan: true }
  if (r.move === null) return { money: null, move: dim('-'), isSpan: false }
  return { money: r.money === null ? dim('-') : toned(moneyWords(r.money, isShort), r.money), move: toned(movePct(r.move), r.move), isSpan: false }
}

/** The stop that is reached before the others: from the orders themselves when they are at hand. */
const nextStop = (r: Row, px: number): number => {
  const first = stopsOf(r)[0]
  return (first ? orderPrice(first) : null) ?? px
}

/** How much of the stop is said: 'short' leaves out what stands beside its state or price, 'bare' the price too. */
type StopForm = 'full' | 'short' | 'bare'

/** The stop cell: it never says more than the desk knows, and always says something. */
export function stopCell(r: Row, form: StopForm = 'full'): Words {
  const s = r.stop
  if (s === null) return []
  const isShort = form !== 'full'
  if (form === 'bare' && s.is === 'stop' && s.count === 1) return say('stop set')
  switch (s.is) {
    case 'stop':
      return s.count > 1 ? say(isShort ? `${s.count} stops` : `${s.count} stops, first ${priceWords(nextStop(r, s.px))}`) : say(`stop ${priceWords(s.px)}`)
    case 'part':
      return isShort ? say('stop for part') : say(s.count > 1 ? `${s.count} stops for ${sizeWords(s.size)}, first ${priceWords(nextStop(r, s.px))}` : `stop ${priceWords(s.px)} for ${sizeWords(s.size)}`)
    case 'check':
      return warn(isShort ? 'check stop' : `check stop ${priceWords(s.px)}`)
    case 'none':
      // A play trade whose rule has no stop is no alarm.
      return r.account === PLAY ? dim('no stop') : warn('no stop')
    case 'new':
      return dim('stop: reading')
    case 'unread':
      return dim('stop not read')
    case 'watched':
      return say(`stop ${priceWords(s.px)}`)
    case 'unset':
      return warn(isShort ? 'stop not set' : 'stop not set yet')
    case 'kept':
      return say(isShort ? 'stop still rests' : 'stop still at the exchange')
    case 'unwatched':
      return warn('stop not watched now')
    case 'asked':
      return warn(isShort ? 'no answer' : 'order not answered')
  }
}

/** The liquidation price stands beside a stop that is missing or that would come too late: then it is the price that counts. */
const liqCell = (r: Row): Words | null => (r.liquidation !== null && r.account !== PLAY && (r.stop?.is === 'none' || (r.stop?.is === 'check' && r.stop.why === 'late')) ? dim(`liq ${priceWords(r.liquidation)}`) : null)

/** Dim beside a stop that was not read: the orders came in one answer, so this one is of an older read as well. */
const takeCell = (r: Row): Words | null => (r.take ? (r.stop?.is === 'unread' && r.account !== PLAY ? dim : say)(`take profit ${priceWords(r.take.px)}`) : null)

/** "+2 orders", or "+2" where room is short: the resting orders no cell names; `isTakeOut`: its take profit is one of them. */
function moreCell(r: Row, isTakeOut: boolean, isPlus: boolean): Words | null {
  if (r.account === PLAY) return null
  const n = r.more + (isTakeOut && r.take ? 1 : 0)
  return n > 0 ? dim(isPlus ? `+${n}` : `+${plural(n, 'order')}`) : null
}

/** "ends by 14:07": the rule's latest end; past it by more than a minute it is said so. */
const endsCell = (r: Row, now: number): Words | null => (r.endsBy === null ? null : now > r.endsBy + 60_000 ? warn(`was to end ${hhmm(r.endsBy)}`) : dim(`ends by ${hhmm(r.endsBy)}`))

/** How long it is open; of a play trade its end counts, and a "1m" beside it would read as its timeframe. */
const ageCell = (r: Row, now: number): Words | null => (r.account === PLAY || r.since === null || r.since > now + 60_000 ? null : dim(lastedWords(now - r.since)))

/**
 * One resting order by name: "long order 1 at 1,515.20", "closing order 1 at 1,480.00", "stop 1,500.00 for 0.5". With no
 * trade open, a stop or take profit left behind is called what it is, and which way it goes only when it could open a trade.
 */
export function orderWords(o: OpenOrder, r: Pick<Row, 'side' | 'size' | 'entry'>): string {
  const px = orderPrice(o)
  const at = px === null ? ', price not read' : ` at ${priceWords(px)}`
  const many = o.size === null ? '' : ` ${sizeWords(o.size)}`
  // A stop or a take profit says its size only when it closes a part.
  const part = o.size !== null && !o.isWhole && r.size !== null && o.size < r.size * (1 - 1e-6) ? ` for ${sizeWords(o.size)}` : ''
  if (r.side !== null) {
    if (px !== null && isTakeOrder(o, r.side, r.entry)) return `take profit ${priceWords(px)}${part}`
    if (px !== null && o.kind === 'stop') return `stop ${priceWords(px)}${part}`
    if (isClosingLimit(o, r.side)) return `closing order${many}${at}`
    if (o.isReduceOnly) return `order${many}${at}`
  }
  const side = o.isReduceOnly && r.side === null ? 'closing' : orderSide(o)
  const what = r.side !== null ? 'order' : o.kind === 'stop' ? 'stop order' : o.kind === 'take' ? 'take profit order' : 'order'
  return `${side === null || (side === 'closing' && what !== 'order') ? what : `${side} ${what}`}${many}${at}`
}

/** The last price known of a stop that was not read now. */
const lastStop = (r: Row): number | null => (r.stop?.is === 'unread' ? (r.stop.px ?? (stopsOf(r)[0] ? orderPrice(stopsOf(r)[0] as OpenOrder) : null)) : null)

/** The resting orders that neither the stop cell nor the take profits name. */
function restOf(r: Row): OpenOrder[] {
  const stops = new Set(stopsOf(r).slice(0, stopsSaid(r.stop, r.orders)))
  const takes = new Set(takesOf(r))
  return r.orders.filter(o => !stops.has(o) && !takes.has(o))
}

// ---- rows that are one text ----------------------------------------------------------------------------------------

const CAUSES: Readonly<Record<CloseCause, string>> = { stop: 'at the stop', take: 'at the take profit', limit: 'by your limit order', liquidated: '', hand: 'by hand', rule: 'by the rule', time: 'time up', unknown: '' }

/** What orders with no trade open are together: ones that can only close open nothing, so they have no side. */
const orderWord = (list: readonly OpenOrder[], side: 'long' | 'short' | null): string => (list.length > 0 && list.every(o => o.isReduceOnly) ? 'closing order' : side === null ? 'order' : `${side} order`)

/** Orders that go one way: "long order 40 at 30.50", "3 long orders, 30.50 to 28.00", "2 short orders at 35.00". */
function orderGroup(list: readonly OpenOrder[], side: 'long' | 'short' | null, isSized = true): string {
  const one = list[0]
  const word = orderWord(list, side)
  if (list.length === 1 && one) return orderWords(isSized ? one : { ...one, size: null }, { side: null, size: null, entry: null })
  // As they are met when the price comes closer: a long's from the highest down, a short's from the lowest up.
  const px = list.flatMap(o => orderPrice(o) ?? []).sort((a, b) => (side === 'long' ? b - a : a - b))
  const from = px[0]
  const to = px[px.length - 1]
  if (from === undefined || to === undefined) return `${list.length} ${word}s`
  return from === to ? `${list.length} ${word}s at ${priceWords(from)}` : `${list.length} ${word}s, ${priceWords(from)} to ${priceWords(to)}`
}

/** A row without cells, as parts to join with " · ": the longest form in front, the last one fits any place. */
function wholeForms(r: Row, now: number): Words[][] {
  if (r.kind === 'others') {
    const n = r.more
    return [[dim(`${n} more ${n === 1 ? 'order on a market' : 'orders on markets'} the desk does not chart`)], [dim(`${n} more ${n === 1 ? 'order' : 'orders'}, no chart here`)], [dim(`+${plural(n, 'order')}`)]]
  }
  if (r.kind === 'orders') {
    const [longs, shorts, odd] = (['long', 'short', null] as const).map(s => r.orders.filter(o => orderSide(o) === s)) as [OpenOrder[], OpenOrder[], OpenOrder[]]
    const groups = ([[longs, 'long'], [shorts, 'short'], [odd, null]] as const).filter(([g]) => g.length > 0)
    const all = groups.map(([g, s]) => say(orderGroup(g, s)))
    const px = r.orders.length === 1 && r.orders[0] ? orderPrice(r.orders[0]) : null
    const count = say(plural(r.orders.length, orderWord(r.orders, r.side)))
    return [...(px !== null && r.price !== null ? [[...all, dim(awayWords(px, r.price))]] : []), all, ...(r.orders.length === 1 ? [[say(orderGroup(r.orders, r.side, false))]] : [[say(orderGroup(r.orders, r.side))]]), [count]]
  }
  if (r.kind === 'trade' && r.state === 'closed') {
    const e = r.end
    const verb = e?.cause === 'liquidated' ? 'liquidated' : 'closed'
    const side = [...sideCell(r, false)]
    const head = (when: string): Words => [...side, { text: ` ${verb}${when}` }]
    const money = e && e.money !== null ? [toned(moneyWords(e.money), e.money)] : []
    const why = e && CAUSES[e.cause] !== '' ? [say(CAUSES[e.cause])] : []
    const at = e ? ` ${hhmm(e.at)}` : ''
    return [[head(at), ...money, ...why], [head(at), ...money], [head(''), ...money], [head('')]]
  }
  if (r.kind === 'trade' && r.state === 'checking') return [[sideCell(r, true), dim('not in the last read, checking')], [sideCell(r, false), dim('not in the last read')], [sideCell(r, false), dim('checking')]]
  const v = r.program
  if (r.kind === 'trade' && v && !v.isRunning) {
    const how = v.state.status === 'stopped' ? 'stopped' : 'not running'
    const side = sideCell(r, false)
    return [
      [side, warn(`program ${how} since ${momentWords(v.state.beat, now)}`), stopCell(r)],
      [side, warn(`${how} since ${hhmm(v.state.beat)}`), stopCell(r)],
      [side, warn(how), stopCell(r)],
      [side, warn(how), stopCell(r, 'short')],
      // One of the two: a stop that still rests is good news and may go, any other state of it may not.
      ...(r.stop?.is === 'kept' ? [] : [[side, stopCell(r)]]),
      [side, warn(how)],
    ]
  }
  if (r.kind === 'program' && v) {
    const s = v.state
    const who: Words = [{ text: `${s.rule.interval} ` }, { text: r.account, tone: 'play', isBold: true }]
    if (r.stop?.is === 'asked') return [[who, warn('order sent, no answer yet'), warn('a trade may be open')], [who, warn('order not answered')], [who, warn('no answer')]]
    if (!v.isRunning) {
      const how = s.status === 'stopped' ? 'stopped' : 'not running'
      return [[who, dim(`program ${how} since ${momentWords(s.beat, now)}`)], [who, dim(`${how} since ${hhmm(s.beat)}`)], [who, dim(how)]]
    }
    const bad = programTrouble(v)
    if (bad !== '') return [[who, warn(`trouble: ${inLine(bad)}`)], [who, warn('trouble')]]
    const step = INTERVALS[s.rule.interval] ?? 0
    const last = s.last ? `${hhmm(s.last.t + step)} close: ${s.last.isHit ? (s.last.isJustClosed ? 'met, right after a trade' : 'met') : 'not met'}` : null
    return [...(last === null ? [] : [[who, say('waiting'), dim(last)]]), [who, say('waiting')]]
  }
  return []
}

/** A trade with its cells side by side; every other row is one text (wholeForms). */
const isCelled = (r: Row): boolean => r.kind === 'trade' && r.state === 'open' && (r.program === null || r.program.isRunning)

/** The longest form that fits on one line of `width`. */
function wholeOn(r: Row, width: number, now: number): Words {
  const forms = wholeForms(r, now).map(joined)
  return forms.find(w => size(w) <= width) ?? forms[forms.length - 1] ?? []
}

// ---- forms ---------------------------------------------------------------------------------------------------------

/** One cell; `width` in columns, null for the row's last one, which takes what it needs. */
export type Cell = { words: Words; width: number | null; isRight: boolean }
export type FormRow = {
  row: Row
  /** The coin's everyday name, for its button; '' for a line without one. */
  label: string
  /** The whole row is dim: of an older read, closed, or not in the last read. */
  isDim: boolean
  /** The program has a trouble: the pane puts TROUBLE_BUTTON beside it. */
  isTrouble: boolean
  cells: Cell[]
  /** The dim lines under it (rail and full list). */
  under: Words[]
}
/** Rows with one set of columns: the coin's place, then the cells, `gap` columns between all of them. */
export type Form = { labelWidth: number; gap: number; rows: FormRow[] }

const GAP = 2
/** A desktop button's px from its label, and a column's px: the numbers hooks/register.tsx measured in the app. */
const BUTTON_PX = (label: string) => label.length * 7.2 + 18
const COLUMN_PX = 7.7
/** Room behind the coin's button for the mark of the chart's own coin. */
const MARK = 1

/** Columns the coin's place takes: a button with its mark on the desktop, the plain name in the terminal. */
const labelWidthOf = (rows: readonly Row[], isTerm: boolean): number => Math.max(3, ...rows.filter(r => r.coin !== '').map(r => (isTerm ? nameOf(r.coin).length : Math.ceil(BUTTON_PX(nameOf(r.coin)) / COLUMN_PX) + MARK)))

type Parts = { cells: (Words | null)[]; isSpan: boolean }

/**
 * Cells on shared columns. A column is as wide as its widest cell that has something behind it (a number column: as its
 * widest at all), so a row's last cell may run on over empty places. `at`: where money stands, with the move behind it;
 * a play trade's one text goes over both. Returns the cells and the widest row.
 */
function columnsOf(list: readonly Parts[], at: number, gap = GAP): { cells: Cell[][]; total: number } {
  const lastOf = (p: Parts) => p.cells.reduce((n, c, i) => (size(c) > 0 ? i : n), -1)
  const count = Math.max(0, ...list.map(p => p.cells.length))
  const isRight = (i: number) => i === at || i === at + 1
  const widths = Array.from({ length: count }, (_, i) => Math.max(0, ...list.map(p => (isRight(i) ? (p.isSpan ? 0 : size(p.cells[i] ?? null)) : i < lastOf(p) ? size(p.cells[i] ?? null) : 0))))
  const both = () => (widths[at] ?? 0) + ((widths[at] ?? 0) > 0 && (widths[at + 1] ?? 0) > 0 ? gap : 0) + (widths[at + 1] ?? 0)
  const need = Math.max(0, ...list.filter(p => p.isSpan).map(p => size(p.cells[at] ?? null)))
  if (need > both()) widths[(widths[at] ?? 0) > 0 ? at : at + 1] = (widths[(widths[at] ?? 0) > 0 ? at : at + 1] ?? 0) + need - both()
  let total = 0
  const cells = list.map(p => {
    const last = Math.max(lastOf(p), p.isSpan ? at : -1)
    const out: Cell[] = []
    for (let i = 0; i <= last; i++) {
      const words = p.cells[i] ?? []
      if (p.isSpan && i === at) {
        out.push({ words, width: both(), isRight: true })
        i++
      } else if ((widths[i] ?? 0) > 0 || size(words) > 0) out.push({ words, width: i === last && !isRight(i) ? null : (widths[i] ?? 0), isRight: isRight(i) })
    }
    total = Math.max(total, out.reduce((n, c) => n + gap + (c.width ?? size(c.words)), 0))
    return out
  })
  return { cells, total }
}

type Plan = { isSized: boolean; hasTake: boolean; hasLiq: boolean; isPlus: boolean; hasEnds: boolean; isShortMoney: boolean; stop: StopForm; hasMove: boolean; gap: number; hasMoney: boolean; hasCount: boolean }
const RICH: Plan = { isSized: true, hasTake: true, hasLiq: true, isPlus: false, hasEnds: true, isShortMoney: false, stop: 'full', hasMove: true, gap: GAP, hasMoney: true, hasCount: true }
/** What goes when a line is too long, one after the other: under the chart, and in the terminal. */
const PANE_STEPS: Partial<Plan>[] = [{ isSized: false }, { hasTake: false }, { isPlus: true }, { hasLiq: false }, { hasEnds: false }, { isShortMoney: true }, { stop: 'short' }, { hasMove: false }, { stop: 'bare' }, { gap: 1 }, { hasMoney: false }, { hasCount: false }]
const TERM_STEPS: Partial<Plan>[] = [{ hasTake: false }, { isPlus: true }, { hasLiq: false }, { hasEnds: false }, { isSized: false }, { isShortMoney: true }, { stop: 'short' }, { hasMove: false }, { stop: 'bare' }, { gap: 1 }, { hasMoney: false }, { hasCount: false }]

function lineParts(r: Row, p: Plan, now: number): Parts {
  const { money, move, isSpan } = p.hasMoney ? resultCells(r, p.isShortMoney) : { money: null, move: null, isSpan: false }
  const liq = p.hasLiq ? liqCell(r) : null
  const isBad = programTrouble(r.program) !== ''
  // At the very narrowest a trouble says enough: how its stop stands is in the full list.
  const stop = isBad && !p.hasCount ? [] : stopCell(r, p.stop)
  return {
    isSpan,
    cells: [sideCell(r, p.isSized), money, p.hasMove || money === null ? move : null, liq ? [...stop, ...dim(DOT), ...liq] : stop, p.hasTake ? takeCell(r) : null, isBad ? warn('trouble') : r.account === PLAY ? (p.hasEnds ? endsCell(r, now) : null) : p.hasCount ? moreCell(r, !p.hasTake, p.isPlus) : null],
  }
}

const rowLook = (r: Row): Pick<FormRow, 'row' | 'label' | 'isDim' | 'isTrouble'> => ({ row: r, label: nameOf(r.coin), isDim: r.isOld || r.state !== 'open', isTrouble: programTrouble(r.program) !== '' })
const oneCell = (words: Words): Cell[] => [{ words, width: null, isRight: false }]

/** One line a row, its columns chosen once for the whole list: the richest set that keeps every row within `columns`. */
function lineForm(rows: readonly Row[], columns: number, now: number, isTerm: boolean): Form {
  const labelWidth = labelWidthOf(rows, isTerm)
  const celled = rows.filter(isCelled)
  let plan = RICH
  let made = columnsOf(celled.map(r => lineParts(r, plan, now)), 1, plan.gap)
  for (const step of isTerm ? TERM_STEPS : PANE_STEPS) {
    if (labelWidth + made.total <= columns) break
    plan = { ...plan, ...step }
    made = columnsOf(celled.map(r => lineParts(r, plan, now)), 1, plan.gap)
  }
  return {
    labelWidth,
    gap: plan.gap,
    rows: rows.map(r => {
      const i = celled.indexOf(r)
      return { ...rowLook(r), under: [], cells: i >= 0 ? (made.cells[i] ?? []) : oneCell(wholeOn(r, r.coin === '' ? columns : columns - labelWidth - plan.gap, now)) }
    }),
  }
}

/** The list under the chart (480 to 899 px): one line a trade, the coin as its button. `columns`: the pane's own width. */
export const paneForm = (rows: readonly Row[], columns: number, now: number): Form => lineForm(rows, columns, now, false)

/** The rows under the terminal's one line: text, no buttons. */
export const termForm = (rows: readonly Row[], columns: number, now: number): Form => lineForm(rows, columns, now, true)

/** Most lines under a row's own line: in the rail and in the full list. */
export const UNDER_LINES = 2

/**
 * The first set of parts that stands on `UNDER_LINES` lines of `width`, each part whole on its line; with those of `extra`
 * (the entry, the age) that cost no line of their own.
 */
function underOf(sets: (Words | null)[][], extra: (Words | null)[], width: number): Words[] {
  const made = sets.map(set => set.filter((w): w is Words => size(w) > 0))
  let fit = made.find(set => set.every(w => size(w) <= width) && wrapped(set, width).length <= UNDER_LINES) ?? []
  const lines = Math.max(1, wrapped(fit, width).length)
  for (const w of extra) if (size(w) > 0 && wrapped([...fit, w as Words], width).length <= lines) fit = [...fit, w as Words]
  return wrapped(fit, width)
}

/** A row that is one text, over its line and the ones under it: as many parts as stand there. */
function wholeTall(r: Row, width: number, under: number, now: number): { cells: Cell[]; under: Words[] } {
  for (const parts of wholeForms(r, now)) {
    const on: Words[] = []
    const rest = [...parts]
    while (rest[0] && size(joined([...on, rest[0]])) <= width) on.push(rest.shift() as Words)
    if (on.length > 0 && rest.every(w => size(w) <= under) && wrapped(rest, under).length <= UNDER_LINES) return { cells: oneCell(joined(on)), under: wrapped(rest, under) }
  }
  return { cells: oneCell(wholeOn(r, width, now)), under: [] }
}

const troubleCell = (r: Row, isShort: boolean): Words | null => {
  const bad = programTrouble(r.program)
  return bad === '' ? null : warn(isShort ? 'trouble' : `trouble: ${inLine(bad)}`)
}

/**
 * The rail beside the chart (320 px, 42 columns): the coin's button with side, size and result at the right edge, and
 * under it, dim, its stop, take profit, other orders and age, two lines at most.
 */
export function railForm(rows: readonly Row[], columns: number, now: number): Form {
  const labelWidth = labelWidthOf(rows, false)
  const room = columns - labelWidth - GAP
  const celled = rows.filter(isCelled)
  // Money and move line up at the right edge; a size too long for its line goes in that row alone.
  const made = (isShort: boolean, hasMove: boolean) =>
    columnsOf(celled.map(r => {
      const { money, move, isSpan } = resultCells(r, isShort)
      return { isSpan, cells: [null, money, hasMove || money === null ? move : null] }
    }), 1)
  const longest = Math.max(0, ...celled.map(r => size(sideCell(r, false))))
  const right = [made(false, true), made(true, true), made(true, false)].find((m, i) => i === 2 || longest + m.total <= room) as { cells: Cell[][]; total: number }
  return {
    labelWidth,
    gap: GAP,
    rows: rows.map(r => {
      const i = celled.indexOf(r)
      if (i < 0) return { ...rowLook(r), ...wholeTall(r, r.coin === '' ? columns : room, columns, now) }
      const result = right.cells[i] ?? []
      const taken = result.reduce((n, c) => n + GAP + (c.width ?? 0), 0)
      const side = size(sideCell(r, true)) <= room - taken ? sideCell(r, true) : sideCell(r, false)
      const [stop, liq, take, ends, age] = [stopCell(r), liqCell(r), takeCell(r), endsCell(r, now), ageCell(r, now)]
      return {
        ...rowLook(r),
        cells: [{ words: side, width: room - taken, isRight: false }, ...result],
        under: underOf([
          [stop, liq, troubleCell(r, false), take, moreCell(r, false, false), ends],
          [stop, liq, troubleCell(r, true), take, moreCell(r, false, false), ends],
          [stop, liq, troubleCell(r, true), moreCell(r, true, false)],
          [stopCell(r, 'short'), moreCell(r, true, false)],
          [stopCell(r, 'short')],
        ], [age], columns),
      }
    }),
  }
}

/** The stop with what is wrong with it, for the full list. */
function stopDetail(r: Row): Words {
  if (r.stop?.is === 'check') return [...stopCell(r), ...dim(r.stop.why === 'late' ? ', past the liquidation price' : `, could open a new ${r.side === 'long' ? 'short' : 'long'}`)]
  if (r.stop?.is === 'watched') return [...stopCell(r), ...dim(', watched by the program')]
  const last = lastStop(r)
  if (last !== null) return [...stopCell(r), ...dim(`, it was ${priceWords(last)}`)]
  return stopCell(r)
}

/**
 * The full list, which stands in the chart's place: every row on one line with its entry and age, and under it its stop,
 * take profits and each other order by name, two lines at most; what does not fit is counted. In the terminal the engine
 * puts the row's key in front ("1: "), so its lines are given three columns less, and stand three columns in.
 */
export function fullForm(rows: readonly Row[], columns: number, now: number, isTerm: boolean): Form {
  const key = isTerm ? 3 : 0
  const labelWidth = labelWidthOf(rows, isTerm)
  const width = columns - key
  const celled = rows.filter(isCelled)
  type Full = { isSized: boolean; hasFrom: boolean; hasAge: boolean; isShortMoney: boolean; hasMove: boolean; gap: number }
  const from = (r: Row): Words | null => (r.entry === null ? null : dim(`from ${priceWords(r.entry)}`))
  const parts = (r: Row, p: Full): Parts => {
    const { money, move, isSpan } = resultCells(r, p.isShortMoney)
    // Here a play trade says its size too: this list has every cell.
    const side = r.account === PLAY && p.isSized && r.size !== null ? [...sideCell(r, false), { text: ` ${sizeWords(r.size)}` }] : sideCell(r, p.isSized)
    return { isSpan, cells: [side, p.hasFrom ? from(r) : null, money, p.hasMove || money === null ? move : null, p.hasAge ? ageCell(r, now) : null] }
  }
  let plan: Full = { isSized: true, hasFrom: true, hasAge: true, isShortMoney: false, hasMove: true, gap: GAP }
  let made = columnsOf(celled.map(r => parts(r, plan)), 2)
  for (const step of [{ hasAge: false }, { hasFrom: false }, { isSized: false }, { isShortMoney: true }, { hasMove: false }, { gap: 1 }] as Partial<Full>[]) {
    if (labelWidth + made.total <= width) break
    plan = { ...plan, ...step }
    made = columnsOf(celled.map(r => parts(r, plan)), 2, plan.gap)
  }
  return {
    labelWidth,
    gap: plan.gap,
    rows: rows.map(r => {
      const i = celled.indexOf(r)
      if (i < 0) return { ...rowLook(r), ...wholeTall(r, r.coin === '' ? width : width - labelWidth - plan.gap, width, now) }
      const takes = takesOf(r)
      const names = takes.length > 0 ? takes.map(o => say(orderWords(o, r))) : [takeCell(r)]
      const others = restOf(r).map(o => say(orderWords(o, r)))
      const entry = plan.hasFrom ? null : from(r)
      const age = plan.hasAge ? null : ageCell(r, now)
      const lines: (Words | null)[] = [stopDetail(r), liqCell(r)]
      return {
        ...rowLook(r),
        cells: made.cells[i] ?? [],
        under: underOf([
          [...lines, troubleCell(r, false), ...names, ...others, endsCell(r, now)],
          [...lines, troubleCell(r, false), takeCell(r), moreCell(r, false, false), endsCell(r, now)],
          [...lines, troubleCell(r, true), takeCell(r), moreCell(r, false, false), endsCell(r, now)],
          [stopCell(r), liqCell(r), troubleCell(r, true), moreCell(r, true, false)],
          [stopCell(r, 'short'), moreCell(r, true, false)],
          [stopCell(r, 'short')],
        ], [entry, age], width),
      }
    }),
  }
}

/** A form's row as one run of words with its columns filled up: a terminal line, or a line to read. */
export function flatRow(form: Form, r: FormRow): Words {
  const fill = (n: number): Words => (n > 0 ? [{ text: ' '.repeat(n) }] : [])
  const out: Words = r.label === '' ? [] : [{ text: r.label }, ...fill(form.labelWidth - r.label.length)]
  for (const c of r.cells) {
    if (out.length > 0) out.push(...fill(form.gap))
    const pad = c.width === null ? 0 : c.width - size(c.words)
    out.push(...(c.isRight ? [...fill(pad), ...c.words] : [...c.words, ...fill(pad)]))
  }
  // Nothing behind the last word.
  while (out.length > 0 && (out[out.length - 1] as Bit).text.trim() === '') out.pop()
  return out
}

/**
 * One trade as one button (a pane under 480 px): "BTC short +$18.00 no stop". Coin, side and money; the stop unless it
 * is in order or still being read. `columns`: the widest label there is room for. '' for the line that counts orders
 * without a chart: that is no button.
 */
export function rowButton(r: Row, columns: number, now: number): string {
  if (r.kind === 'others') return ''
  const name = nameOf(r.coin)
  const fit = (forms: string[]): string => forms.find(s => s.length <= columns) ?? forms[forms.length - 1] ?? name
  const p = (w: readonly (string | null)[]) => w.filter(x => x !== null && x !== '').join(' ')
  const side = plainWords(sideCell(r, false))
  if (isCelled(r)) {
    const isInOrder = r.stop === null || r.stop.is === 'stop' || r.stop.is === 'watched' || r.stop.is === 'new' || (r.stop.is === 'none' && r.account === PLAY)
    const stop = isInOrder ? null : plainWords(stopCell(r, 'short'))
    const bad = programTrouble(r.program) === '' ? null : 'trouble'
    const money = (isShort: boolean) => (r.account === PLAY ? (r.move === null ? null : plainWords(resultCells(r, false).money ?? [])) : r.money === null ? null : moneyWords(r.money, isShort))
    return fit([p([name, side, money(false), bad ?? stop]), p([name, side, money(true), bad ?? stop]), p([name, side, bad ?? stop]), p([name, side])])
  }
  if (r.kind === 'orders') return fit([...(r.orders.length === 1 ? [p([name, orderGroup(r.orders, r.side, false).replace(' at ', ' ')])] : []), p([name, plural(r.orders.length, orderWord(r.orders, r.side))])])
  if (r.kind === 'trade' && r.state === 'closed') {
    const verb = r.end?.cause === 'liquidated' ? 'liquidated' : 'closed'
    return fit([p([name, side, verb, r.end && r.end.money !== null ? moneyWords(r.end.money) : null]), p([name, side, verb])])
  }
  if (r.kind === 'trade' && r.state === 'checking') return fit([p([name, side, 'checking'])])
  const forms = wholeForms(r, now).map(parts => p([name, ...parts.map(plainWords)]))
  return fit(forms.length > 1 ? forms.slice(1) : forms)
}

// ---- the line over the list ----------------------------------------------------------------------------------------

/** What the list is drawn from: the structure, its rows (listRows), this PC's time, and whether practice is on. */
export type OpenLook = { list: OpenList | null; rows: readonly Row[]; now: number; isPractice?: boolean }

/**
 * What there is to show: 'practice' (one line, no rows), 'reading', 'noaddress' (ADDRESS_BUTTON), 'failed' (never read
 * well, or nothing was open then), 'empty' (OTHER_ADDRESS_BUTTON: a wrong address looks the same), or a 'list'.
 */
export type OpenState = 'practice' | 'reading' | 'noaddress' | 'failed' | 'empty' | 'list'

const isBad = (r: OpenRead): boolean => r.state === 'failed' || (r.state === 'held' && r.okAt === 0)

export function openState(look: OpenLook): OpenState {
  const { list, rows } = look
  if (look.isPractice) return 'practice'
  if (!list) return 'reading'
  if (list.positions.state === 'off') return 'noaddress'
  if (rows.some(r => r.account !== PLAY)) return 'list'
  if (isBad(list.positions) || isBad(list.orders)) return 'failed'
  if (list.positions.state === 'reading' || list.orders.state === 'reading') return 'reading'
  return 'empty'
}

const AGE_FROM = 60_000
/** From here on the age of a read says more than the sum, where both do not fit. */
const STALE_FROM = 5 * 60_000
/** "read 2 min ago" once a read is a minute old; '' before, and while the last read was good. */
function agoWords(r: OpenRead, now: number, what = 'read'): string {
  const ms = now - r.okAt
  if (r.state !== 'held' || r.okAt === 0 || ms < AGE_FROM) return ''
  return ms < 3_600_000 ? `${what} ${Math.floor(ms / 60_000)} min ago` : `${what} at ${momentWords(r.okAt, now)}`
}

/** The member's own trades open now: closed ones are not, one that is being checked still counts. */
const ownTrades = (rows: readonly Row[]): Row[] => rows.filter(r => r.kind === 'trade' && r.account !== PLAY && r.state !== 'closed')

/** The one sum of the member's own open results; a sum over some of them says so, and none is ever made up. */
function sumWords(trades: readonly Row[]): Words {
  const known = trades.flatMap(r => (r.money === null ? [] : [r.money]))
  if (known.length === 0) return dim('result not known')
  const sum = known.reduce((a, v) => a + v, 0)
  return [...toned(moneyWords(sum), sum), ...(known.length < trades.length ? dim(` for ${known.length} of ${trades.length}`) : [])]
}

/** How the stops of the member's own trades stand, worst in front: never silent, and "on all" only when every one covers its trade. */
function stopsWords(all: readonly Row[]): Words[] {
  const n = all.length
  // One that was not in the last read is neither open nor closed for sure, so nothing is said of its stop.
  const trades = all.filter(r => r.state === 'open')
  const of = (is: string) => trades.filter(r => (r.stop?.is ?? 'unread') === is).length
  const said = (k: number, one: string, many = one) => (n === 1 ? one : `${k} ${k === 1 ? one : many}`)
  const [none, check, unread, fresh, part] = [of('none'), of('check'), of('unread'), of('new'), of('part')]
  const out: Words[] = []
  if (none > 0) out.push(warn(said(none, 'no stop')))
  if (check > 0) out.push(warn(said(check, 'check stop')))
  if (unread > 0) out.push(dim(unread === n && n > 1 ? 'stops not read' : said(unread, 'stop not read', 'stops not read')))
  if (fresh > 0) out.push(dim(fresh === n && n > 1 ? 'stops: reading' : said(fresh, 'stop: reading', 'stops: reading')))
  if (part > 0) out.push(say(said(part, 'stop for part', 'stops for part')))
  if (trades.length < n) out.push(dim(said(n - trades.length, 'checking')))
  return out.length > 0 ? out : [dim(n === 1 ? 'stop set' : 'stops on all')]
}

/**
 * The line over the list, in the longest form that fits `columns`: "Open trades 3 · 6 orders · +$62.80 · 1 no stop". The
 * orders go before the word "trades"; money and the stops stay. `isTerm`: the terminal says "Open 3" (from 80 columns on
 * the long word). `lines: 2`: the rail's two lines, money and stops on their own.
 */
export function headLines(look: OpenLook, columns: number, how: { isTerm?: boolean; lines?: 1 | 2 } = {}): Words[] {
  const title = (text: string, isShort = false): Words => [{ text: isShort ? OPEN_SHORT : OPEN_TITLE, isBold: true }, { text }]
  const one = (...forms: Words[]): Words[] => [forms.find(w => size(w) <= columns) ?? (forms[forms.length - 1] as Words)]
  const state = openState(look)
  const { list, rows, now } = look
  if (state === 'practice') return one(title(': back when you leave practice'), title(': back after practice', true), title(': after practice', true))
  if (state === 'reading' || !list) return one(title(': reading…'), title(': reading…', true))
  if (state === 'noaddress') return one(title(rows.length > 0 ? ': play money' : ': none yet'))
  const age = agoWords(list.positions, now) || agoWords(list.orders, now, list.trades.length > 0 ? 'stops read' : 'orders read')
  if (state === 'empty') {
    const who = list.of ?? 'your address'
    // An answer of a while ago is no "now".
    if (age !== '') return one(title(`: ${who} had nothing open, ${age}`), say(`${who}: nothing open, ${age}`), title(`: none, ${age}`, true), say(`none, ${age}`), say('not read just now'))
    return one(title(`: ${who} has nothing open now`), say(`${who}: nothing open now`), title(': nothing now', true))
  }
  const trades = ownTrades(rows)
  const n = trades.length
  if (isBad(list.positions)) {
    // Hyperliquid's positions did not come: the rows are of the last good read, so no result and no word on the stops.
    const why = inLine(troubleShort(list.positions.kind ?? 'down', 'hyperliquid.positions'))
    const at = list.positions.okAt > 0 ? momentWords(list.positions.okAt, now) : null
    const count = n > 0 ? ` ${n}` : ''
    return one(
      [...title(count), ...dim(DOT), ...warn(why), ...(at ? dim(`${DOT}${n > 0 ? 'read' : 'nothing was open at'} ${at}`) : [])],
      [...title(count), ...dim(DOT), ...warn(why)],
      [...title(count, true), ...dim(DOT), ...warn(at ? `not read since ${at}` : 'not read yet')],
      [...title(count, true), ...dim(DOT), ...warn('not read')],
    )
  }
  const isOrdersBad = isBad(list.orders)
  const total = list.resting.length + list.others
  const orders = isOrdersBad ? (n > 0 ? null : warn('orders not read')) : total > 0 ? dim(plural(total, 'order')) : null
  const old = age === '' ? [] : [dim(age)]
  const isStale = age !== '' && now - Math.min(...[list.positions, list.orders].filter(r => r.state === 'held').map(r => r.okAt)) >= STALE_FROM
  const long = title(n > 0 ? ` ${n}` : ': none')
  const short = title(n > 0 ? ` ${n}` : ': none', true)
  const rest = orders ? [orders] : []
  if (n === 0) return one(joined([long, ...rest, ...old]), joined([short, ...rest, ...old]), ...(isStale ? [joined([...rest, ...old])] : []), joined([short, ...rest]), joined(rest.length > 0 ? rest : [short]))
  const live = trades.filter(r => r.state === 'open')
  const sum = live.length > 0 ? [sumWords(live)] : []
  const stops = stopsWords(trades)
  // Where they do not all fit, the lightest state goes before a heavier one, and the worst never goes.
  const fewer = (front: Words[]): Words[] => [...stops.map((_, i) => joined([...front, ...sum, ...stops.slice(0, stops.length - i), ...old])), ...(isStale ? [joined([...front, ...stops.slice(0, 1), ...old])] : []), joined([...front, ...sum, ...stops.slice(0, 1)]), joined([...front, ...stops.slice(0, 1)])]
  if (how.lines === 2) return [...one(joined([long, ...rest]), long), ...one(...fewer([]))]
  const isShortFirst = how.isTerm === true && columns < 80
  return one(
    ...(isShortFirst ? [joined([short, ...rest, ...sum, ...stops, ...old])] : [joined([long, ...rest, ...sum, ...stops, ...old]), joined([long, ...sum, ...stops, ...old])]),
    ...fewer([short]),
    joined(stops.slice(0, 1)),
  )
}

// ---- the reply -----------------------------------------------------------------------------------------------------

const capital = (s: string): string => s.replace(/^[a-z]/, c => c.toUpperCase())
const listed = (s: readonly string[]): string => (s.length <= 1 ? (s[0] ?? '') : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}`)
/** A ladder of orders is not read out: the nearest five, and how many more. */
const someOf = (said: readonly string[]): string => (said.length <= 6 ? said.join(', ') : `${said.slice(0, 5).join(', ')} and ${said.length - 5} more orders`)
const openFor = (r: Row, now: number): string => (r.since === null || r.since > now + 60_000 ? '' : now - r.since < 60_000 ? ' Open under a minute.' : ` Open ${lastedWords(now - r.since)}.`)

/** The stop of one of the member's own trades, with its other orders, in whole sentences. */
function ordersSaid(r: Row): string {
  const s = r.stop
  const takes = takesOf(r).map(o => orderWords(o, r))
  const rest = restOf(r).map(o => orderWords(o, r))
  const with_ = [...takes, ...rest]
  const also = with_.length > 0 ? ` ${capital(someOf(with_))}.` : ''
  if (s === null) return also
  const stops = stopsOf(r).slice(0, s.is === 'stop' || s.is === 'part' || s.is === 'check' ? s.count : 0).map(o => priceWords(orderPrice(o)))
  const at = (px: number) => (stops.length > 1 ? `Stops ${listed(stops)}` : `Stop ${priceWords(px)}`)
  switch (s.is) {
    case 'stop':
      return ` ${at(s.px)}${with_.length > 0 ? `, ${someOf(with_)}` : ''}.`
    case 'part':
      return ` ${at(s.px)} for ${sizeWords(s.size)}${r.size === null ? '' : ` of ${sizeWords(r.size)}`}: the rest has none.${also}`
    case 'check':
      return s.why === 'late'
        ? ` Its stop ${priceWords(s.px)} is past the liquidation price${r.liquidation === null ? '' : ` ${priceWords(r.liquidation)}`}, so it would come too late.${also}`
        : ` Its stop ${priceWords(s.px)} is not marked "reduce only": ${wouldOpen(r.side ?? 'long')}.${also}`
    case 'none':
      return ` No stop on Hyperliquid.${r.liquidation === null ? '' : ` Liquidation ${priceWords(r.liquidation)}.`}${also}`
    case 'new':
      return ` Its stop is still being read; ask again in a minute.${also}`
    default:
      return ` Its stop could not be read just now${lastStop(r) === null ? '' : `; the last one known is ${priceWords(lastStop(r))}`}.${also}`
  }
}

/** One row in whole sentences, without its number: for the reply and for what the AI says of one trade. */
export function rowSentence(r: Row, now: number): string {
  const name = rowName(r)
  if (r.kind === 'others') return `${r.more} more ${r.more === 1 ? 'order rests on a market' : 'orders rest on markets'} the desk does not chart.`
  if (r.kind === 'orders') {
    const one = r.orders.length === 1 ? r.orders[0] : undefined
    const px = one ? orderPrice(one) : null
    const away = px !== null && r.price !== null ? `, ${awayWords(px, r.price).replace(' away', ' from the price')}` : ''
    return `${name} ${one ? orderWords(one, { side: null, size: null, entry: null }) : someOf(r.orders.map(o => orderWords(o, { side: null, size: null, entry: null })))}${away}.${r.isOld ? '' : ` Nothing open on ${name}.`}`
  }
  if (r.state === 'closed') {
    const e = r.end
    if (!e) return `${name} closed. Its result is not read yet.`
    const why = CAUSES[e.cause]
    const money = e.money === null ? ' Its result is not known: the desk does not have all of its fills.' : ` ${moneyWords(e.money)} after fees${e.pct === null ? '' : ` (${movePct(e.pct)})`}.`
    return `${name} ${e.cause === 'liquidated' ? 'was liquidated' : 'closed'} ${momentWords(e.at, now)}${why === '' ? '' : ` ${why === 'time up' ? 'at its time limit' : why}`}, ${priceWords(e.px)}.${money}`
  }
  if (r.state === 'checking') return `${name} was not in the last read. The desk is checking whether it closed.`
  if (r.program) return programSentence(r, now)
  const head = `${name}${r.size === null ? '' : ` ${sizeWords(r.size)}`}`
  const now_ =
    r.entry === null
      ? '. Its entry price could not be read, so there is no result.'
      : r.isOld
        ? ` from ${priceWords(r.entry)}. This is from an older read, so there is no result now.`
        : r.move === null
          ? ` from ${priceWords(r.entry)}. Its price could not be read, so there is no result now.`
          : ` from ${priceWords(r.entry)}: ${r.money === null ? movePct(r.move) : `${moneyWords(r.money)} (${movePct(r.move)})`}.`
  return `${head}${now_}${ordersSaid(r)}${openFor(r, now)}`
}

/** The program's row in whole sentences; "play money" is said in the line over it, "play" here again. */
function programSentence(r: Row, now: number): string {
  const v = r.program
  if (!v) return ''
  const s = v.state
  const p = s.open
  const since = momentWords(s.beat, now)
  const how = s.status === 'stopped' ? `The program is stopped since ${since}.` : `The program is not running since ${since}.`
  const bad = programTrouble(v)
  const trouble = bad === '' ? '' : ` Trouble: ${inLine(bad)}.`
  if (!p) {
    const who = `${nameOf(r.coin)} ${s.rule.interval} play:`
    if (r.stop?.is === 'asked') return `${who} an order was sent and not answered yet, so a play trade may be open.${trouble}`
    if (!v.isRunning) return `${who} nothing open. ${how}`
    const step = INTERVALS[s.rule.interval] ?? 0
    const last = s.last ? ` At the ${momentWords(s.last.t + step, now)} close the rule was ${s.last.isHit ? (s.last.isJustClosed ? 'met, but a trade had just closed in that candle' : 'met') : 'not met'}.` : ''
    return `${who} waiting, nothing open.${last}${trouble}`
  }
  const head = `${nameOf(r.coin)} ${p.side} play${r.size === null ? '' : ` ${sizeWords(r.size)}`} from ${priceWords(r.entry)}.`
  const take = p.take === null ? null : priceWords(p.take)
  const px = p.stop === null ? null : priceWords(p.stop)
  const isHere = s.venue === 'practice'
  const stop = r.stop
  const rests =
    stop === null || stop.is === 'none'
      ? ` Its rule has no stop.${take && r.take ? ` Take profit ${take}.` : ''}`
      : stop.is === 'unset'
        ? ` Its stop ${px} does not rest at the exchange yet.${take && r.take ? ` Take profit ${take} rests there.` : ''}`
        : stop.is === 'kept'
          ? ` Its stop ${px} still rests at the exchange.`
          : stop.is === 'unwatched'
            ? ` Nothing watches its stop ${px} now.`
            : stop.is === 'unread'
              ? ` The program does not know whether its stop${px ? ` ${px}` : ''} rests.`
              : stop.is === 'asked'
                ? ' An order was sent and not answered yet.'
                : isHere || stop.is === 'watched'
                  ? ` The program watches its stop ${px}${take ? ` and take profit ${take}` : ''} itself.`
                  : take && r.take
                    ? ` Stop ${px} and take profit ${take} rest there.`
                    : ` Stop ${px} rests there.${take ? ` Take profit ${take} does not yet.` : ''}`
  if (!v.isRunning) return `${head} ${how}${rests}`
  const ends = r.endsBy === null ? '' : now > r.endsBy + 60_000 ? ` It was to end by ${momentWords(r.endsBy, now)}.` : ` Ends by ${momentWords(r.endsBy, now)}.`
  const result = r.move === null ? '' : r.isAbout ? ` ${capital(aboutWords(r.move))} by Hyperliquid's price; its own result is said when it closes.` : ` ${movePct(r.move)} now.`
  return `${head}${rests}${ends}${result}${trouble}`
}

/** The word the member types for a row: "BTC", "gold", "ETH play". */
export const rowWord = (r: Row): string => `${cmdOf(r.coin)}${r.account === '' ? '' : ` ${r.account}`}`

/**
 * The reply to "what do I have open" (/lab-trades open, chart_trades show "open"): the member's account with its sum,
 * each row under the number it has in the pane, then the program's play money apart. `isShown`: the pane shows the list
 * too. Ends with one step: the trade without a stop, else the one with a stop to check, else the top one.
 */
export function openReply(look: OpenLook, how: { isShown?: boolean } = {}): string {
  const { list, rows, now } = look
  const state = openState(look)
  if (state === 'practice') return 'You are practising, so your open trades wait: they are back when you leave practice.\nNext: /lab-chart practice off'
  const own = rows.filter(r => r.account !== PLAY)
  const play = rows.filter(r => r.account === PLAY)
  const trades = ownTrades(rows)
  const lines = [`Open now, ${clockWords(now)}. The desk only reads.`]
  const who = `Your Hyperliquid account${list?.of ? ` ${list.of}` : ''}`
  if (state === 'noaddress') lines.push('Your own trades: no address yet. The Lab needs your public Hyperliquid address (0x…) for them, and it can only read. No account? Practice and Test an idea work today.')
  else if (state === 'reading' || !list) lines.push(`${who}: still being read. Ask again in a few seconds.`)
  else if (state === 'empty') {
    const age = agoWords(list.positions, now) || agoWords(list.orders, now)
    lines.push(`${who} ${age === '' ? 'has nothing open now, and no resting orders' : `had nothing open and no resting orders, ${age}`}. If that is not right, it may be another address.`)
  }
  else {
    const total = list.resting.length + list.others
    const isOrdersBad = isBad(list.orders)
    const live = trades.filter(r => r.state === 'open')
    const sum = live.length === 0 ? '' : `, ${plainWords(sumWords(live))}`
    const count = `${trades.length === 0 ? 'no open trade' : plural(trades.length, 'trade')}${isOrdersBad ? '' : total === 0 ? ', no resting orders' : `, ${plural(total, 'order')}`}`
    if (isBad(list.positions)) {
      const why = inLine(troubleShort(list.positions.kind ?? 'down', 'hyperliquid.positions'))
      lines.push(list.positions.okAt > 0 ? `${who} could not be read just now: ${why}. At the last good read, ${momentWords(list.positions.okAt, now)}: ${count}.` : `${who} could not be read yet: ${why}. That does not mean that nothing is open; ask again in a minute.`)
    } else {
      const age = agoWords(list.positions, now) || agoWords(list.orders, now, 'orders read')
      lines.push(`${who}: ${count}${sum}${age === '' ? '' : `, ${age}`}.`)
    }
    // The first read of all failed: that is said, and there is nothing here to say it of.
    if (isOrdersBad && !(isBad(list.positions) && list.positions.okAt === 0)) {
      const left = rows.some(r => r.kind === 'orders' || (r.account !== PLAY && r.orders.length > 0)) ? '; the ones below are from an older read' : trades.length === 0 ? ', so there may be some' : ''
      lines.push(`Its orders could not be read just now${left}.${trades.length > 0 ? ' How the stops stand is not known now.' : ''}`)
    }
  }
  for (const r of own) lines.push(r.no > 0 ? `${r.no}. ${rowSentence(r, now)}` : `And ${rowSentence(r, now)}`)
  const v = play[0]?.program
  if (v) lines.push(`${v.state.venue === 'practice' ? PLAY_PRACTICE : playName(v.state)} (your program):`, ...play.map(r => `${r.no}. ${rowSentence(r, now)}`))
  const top = rows.find(r => isToLook(r) && r.stop?.is === 'none') ?? rows.find(isToLook) ?? own.find(r => r.kind === 'trade' && r.state === 'open') ?? rows.find(r => r.no > 0)
  if (how.isShown && top) lines.push(`The pane shows the same list. "Open ${rowWord(top)}" shows it on its chart.`)
  if (top) lines.push(`Next: /lab-trades open ${rowWord(top)}`)
  else if (state === 'noaddress' || state === 'empty') lines.push('Next: ask Claude "set my Hyperliquid address for the Lab"')
  return lines.join('\n')
}

/** The answer when the row asked for is not in the list: gone since it was shown, or never there; and what is open. */
export function rowMissing(found: { is: 'gone'; name: string } | { is: 'unknown'; word: string }, rows: readonly Row[]): string {
  const open = rows.filter(r => r.no > 0).slice(0, FULL_ROWS).map(r => `${r.no}. ${rowName(r)}`)
  const what = found.is === 'gone' ? `${found.name} is not in the list any more.` : `Nothing in the list is called "${found.word}".`
  const top = rows.find(r => r.no > 0)
  return `${what} ${open.length > 0 ? `In the list now: ${open.join(', ')}.` : 'The list is empty now.'}${top ? `\nNext: /lab-trades open ${rowWord(top)}` : ''}`
}
