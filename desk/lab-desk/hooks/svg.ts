// The desk's desktop chart as one SVG, TradingView-style: a panel with a solid grid, volume, candles,
// indicators over price and in panes under it, a legend that follows the hovered candle (CSS only, the
// frame runs no script), the last price, and the DaviddTech+ range. Pure: no `$`.

import type { Candle, Fan, Mark, OpenOrder, TradeInfo } from '../types'
import { fmtPct, fmtPrice, fmtTime } from './data'
import { fmtMark, noteAt } from './marks'
import type { Ghost, Palette } from './draw'
import type { FitWith, Geo, Inks } from './dragview'
import { clearDates, dateRoom } from './dragview'
import { PALETTES, candleIndexAt, candleStep, fmtTick, ghostRange, niceTicks } from './draw'
export { fmtTick, niceTicks } from './draw'
import { fanAt, fanRange } from './forecast'
import type { Study } from './indicators'
import { compareStudy, fmtCompact, fmtStudy, plainName, tail } from './indicators'
import { fibPrices, planOutcome, planOutcomeText, planSide, planTags } from './marks'
import { intervalWord } from './layers'
import { SCALE_REACH } from './inview'
import { nameOf } from './markets'
import { TRADE_INK } from './fills'
import { ALERT_INK } from './live'
import { LIVE_INK, fillPrice } from './livefeed'
import type { PositionLook } from './position'
import { sameCoin } from './position'
import { whenWords } from './reach'
import { resultWords, inks as textInks, spreadTags, textWidth } from './tester'

export type Theme = 'dark' | 'light'

export type DeskInput = {
  candles: readonly Candle[]
  /** Candles back from the last one that the legend shows; 0 is the last. */
  cursor: number
  fan: Fan | null
  palette?: Palette
  /** Studies computed over all of `candles`, in the order added. */
  studies?: readonly Study[]
  theme?: Theme
  /** Levels, zones and notes for this coin. */
  marks?: readonly Mark[]
  /** Units per candle: smaller shows more candles (zoomed out). Default DEFAULT_PITCH. */
  pitch?: number
  /** Another coin's candles for the Compare line (same interval). */
  compare?: { coin: string; candles: readonly Candle[]; from: number } | null
  /** Paths ahead (moments like now), drawn right of the candles when no DaviddTech+ range shows. */
  ghost?: Ghost | null
  /** The desk's live chart (not a save, a card, a replay or a chart scrolled back): a soft pulse at the last close. */
  live?: boolean
  /** Drawing width (default W): the desktop pane passes its own, so the chart fills it. */
  width?: number
  /** Height of the price pane (default PRICE_H). */
  priceH?: number
  /** Height of each pane under the price, px; the default 96. */
  lowerH?: number
  /** Leave the coin and interval out of the corner: the desktop pane names them above the chart. */
  bare?: boolean
  /** Fill the frame it sits in, stretched to it: the desktop pane's frame is as wide as the pane. */
  fluid?: boolean
  /** Fluid, and `pitch` is deskPitch's answer already: the chart is drawn at it, not chosen again. */
  fitted?: boolean
  /** Practice: the last candle is the one just guessed, marked right, wrong or flat (it closed at the same price). */
  reveal?: { mark: 'right' | 'wrong' | 'flat' }
  /**
   * Claude's pins and spans by plain name ("Past test trades"), in the colour they are drawn in: the legend names each
   * after the lines, without values, when one of its own marks (else a pin or span of that colour) is on the candles shown.
   * `step`: the candle length the layer was made on, when known: its pins on longer candles than that merge, one arrow a
   * candle ("x3"), and its trades' hover line names it ("Trade 14 on 1h"). `lab`: a Lab layer placed by its
   * candle closes, a test's or the Swarm's trades or past cases and look-alikes: the legend says its interval when the
   * chart's differs (" · 1h"), and `older` when all its marks are before the candles held.
   */
  named?: readonly NamedMarks[]
  /** Looking back: the chart ends this many candles before the newest (0, the live chart). */
  back?: number
  /** Set by pastInput: the chart ends before the newest candle, so it says PAST and draws no last price. */
  past?: boolean
  /**
   * The member's open position on this coin, read from Hyperliquid for the wallet set with /lab-trades: drawn on the
   * live chart only, never a mark (not kept, not in a save, an export or the test picture), and never in practice.
   */
  position?: DrawnPosition | null
  /** The member's resting orders that would open a trade or add to one (entryLines), with or without a position; like it never in practice, never in a save. */
  orders?: readonly OrderLine[]
  /**
   * The trade in focus (TradeFocus, the 1.5.4 contract): its key as tradeKey makes it, `${t}:${t2}:${no}` with the
   * stored times, the same on every interval. That trade is drawn last at full strength with its "Trade 9" tag, its
   * zones and lines, its result label and its readout at rest; it alone widens the price scale; the other trades go
   * quiet. Undefined or null: no trade picked, every trade as before the pick.
   */
  pickedKey?: string | null
  /**
   * The candle width (px) a picked long trade is framed at (TradeFocus): over 0 it is drawn at that pitch instead of
   * `pitch` (the member's own zoom, kept for when the pick ends); 0 or undefined keeps `pitch`.
   */
  framePitch?: number
  /**
   * The chart the hand moves (1.5.7): px from the right side of the last candle to the price scale. Over 0 there is room
   * right of it, under 0 that part of it is cut off; 'auto', the room of the range or the paths ahead. Given, the candles
   * fill the chart to its left edge (one cut there is drawn too), the prices fit those at least partly in view, the range
   * begins behind the last candle at its own width and is cut at the price scale, and the picture is a whole number of
   * 20 px rows tall.
   */
  gap?: number | 'auto'
  /** The price scale set by hand: its lowest and highest price, instead of the ones that fit. */
  range?: { lo: number; hi: number }
  /** The picture under the hand: no hover (the module over it has the crosshair), at the width a candle given. */
  plain?: boolean
  /** A picture saved as a file: its words name no button, as whoever opens it has none. */
  isFile?: boolean
  /** The price scale's width in px (scaleWidth), so it stays the same wherever the chart is moved. */
  scaleW?: number
}

/** One line of the picture, for the module that moves the chart: its study's id, the name and the colours it is drawn in. */
export type DrawnLine = { id: string; name: string; pane: 0 | 1 | 2; inks: string[]; isHist: boolean[]; sides?: [string, string]; isAlways?: true }

/** A price drawn right across the chart (the open position, an order, a level, a plan, a zone's edge, a Fibonacci level): it counts in the price scale, in the picture as in the module that moves the chart. */
export type DrawnFlat = { p: number; ink: string; tag: string }

/** The picture's own numbers (dragview.ts, Geo, without the range's width), its lines and its prices right across. A drawing made again fills them again. */
export type PictureNumbers = Omit<Geo, 'now'> & { lines: DrawnLine[]; flat: DrawnFlat[]; fits?: FitWith[] }

/**
 * One entry of the legend's pins and spans (see DeskInput.named). 1.5.7, for the program's trades: `forms`, what it says
 * instead of a count while one of its marks is in view, the longest first; `also`, marks that put it in view and are
 * not counted (its open trade's arrow); `note`, the terminal's words for it. 1.5.12: `hint`, with none of its marks in
 * view the legend still says it is there and which button brings the nearest in, as a test's trades do by themselves.
 */
export type NamedMarks = { name: string; ink: string; marks?: readonly Mark[]; of?: number; step?: number; lab?: 'trades' | 'cases'; older?: boolean; inMenu?: boolean; hint?: boolean; forms?: readonly string[]; also?: readonly Mark[]; note?: string }

/**
 * A fill's price as its mark is drawn: pulled into the high to low of the candle it is drawn on, so no mark stands beside
 * its candle (a fill of another exchange, an average of several fills). For its place alone: what is said is the price.
 */
export function onCandle(price: number, c: { h: number; l: number }): number {
  return Math.min(c.h, Math.max(c.l, price))
}

/**
 * Whether a dot is a fill (the member's own way out, a TradingView close at that chart's price) and belongs on its
 * candle. A dot in any other colour was put at its price on purpose, by the member or their AI, and stays there.
 */
export function isFillDot(m: Mark): boolean {
  return m.kind === 'pin' && m.dir === 'dot' && (m.ink === TRADE_INK || m.ink === ALERT_INK)
}

/** The colour of the member's resting orders: the line in their trades' own purple, the words in a shade that reads on the panel. */
const ORDER_TEXT = { dark: '#ce93d8', light: '#8e24aa' } as const
/** An open position's look and whose it is, before "stop" and "take profit": "Your" when absent; "Play" for the member's own program (drawLive). */
export type DrawnPosition = PositionLook & { owner?: 'Play' }

/** Resting orders that would open a trade or add to one, as the chart draws them: a thin dashed line. `count` at one price and side. */
export type OrderLine = { side: 'long' | 'short'; price: number; count: number }

/**
 * The account's resting orders on `coin` that a chart draws as dashed lines: those that would open a trade or add to
 * one. Left out: what can only close (reduce-only), and with a trade open (`isHeld`) its stops and take profits, which
 * have lines or words of their own. An order without a price or a side is not drawn; the list counts it.
 */
export function entryLines(resting: readonly OpenOrder[], coin: string, isHeld: boolean): OrderLine[] {
  const out: OrderLine[] = []
  for (const o of resting) {
    const price = o.trigger ?? o.limit
    if (!sameCoin(o.coin, coin) || o.isReduceOnly || o.side === null || price === null || !(price > 0) || !Number.isFinite(price)) continue
    if (isHeld && (o.kind === 'stop' || o.kind === 'take')) continue
    const side = o.side === 'B' ? 'long' : 'short'
    const same = out.find(x => x.side === side && x.price === price)
    if (same) same.count++
    else out.push({ side, price, count: 1 })
  }
  return out
}

/** "Your long order 1,515.2", "Your 3 long orders 1,515.2": an order line's words. */
export function orderWords(o: OrderLine): string {
  return `Your ${o.count > 1 ? `${o.count} ` : ''}${o.side} order${o.count > 1 ? 's' : ''} ${fmtPrice(o.price)}`
}

/** Orders drawn at most, the nearest to the price now first: a ladder of fifty would hide the candles. The list has them all. */
export const MAX_ORDER_LINES = 4

/** The orders a chart draws, of those it was given: the nearest to `price`. */
export function ordersShown(orders: readonly OrderLine[], price: number): OrderLine[] {
  return [...orders].sort((a, b) => Math.abs(a.price - price) - Math.abs(b.price - price)).slice(0, MAX_ORDER_LINES)
}

/** A Lab trade's key, as register.tsx's tradeKey makes it: its stored entry and exit times and its number. */
export function tradeKeyOf(m: Mark): string {
  return `${m.t}:${m.t2}:${m.info?.no}`
}

/** The pitch an input is drawn at before any fit: the frame's for a picked trade (framePitch over 0), else its own. */
function pitchIn(input: { pitch?: number; framePitch?: number }): number | undefined {
  return input.framePitch !== undefined && input.framePitch > 0 ? input.framePitch : input.pitch
}

/** Every series of a study cut to its first `count` values (the candles up to where the chart ends). */
function head(study: Study, count: number): Study {
  const cut = <T>(a: readonly T[]) => a.slice(0, Math.max(0, count))
  return { ...study, series: study.series.map(s => ({ ...s, values: cut(s.values) })), side: study.side ? cut(study.side) : undefined }
}

/**
 * The chart looking back: the candles and every study end `back` candles before the newest, and nothing about now
 * shows (no range, paths ahead, pulse or practice mark). Marks stay as they are: they are placed by time.
 */
export function pastInput<T extends { candles: readonly Candle[]; studies?: readonly Study[]; fan: Fan | null; ghost?: Ghost | null; cursor: number; marks?: readonly Mark[] }>(input: T, back: number): T & { past?: boolean } {
  const end = Math.max(1, input.candles.length - Math.max(0, Math.round(back)))
  if (end >= input.candles.length) return input
  // A plan made after the last candle shown is not on this stretch: no box, no tags, no words, no room on the scale.
  const until = (input.candles[end - 1] as Candle).t + candleStep(input.candles)
  const marks = input.marks?.some(m => m.kind === 'plan') ? { marks: input.marks.filter(m => m.kind !== 'plan' || (m.at ?? m.given ?? m.t ?? 0) < until) } : {}
  return { ...input, ...marks, candles: input.candles.slice(0, end), ...(input.studies ? { studies: input.studies.map(s => head(s, end)) } : {}), fan: null, ghost: null, live: false, reveal: undefined, back: 0, past: true }
}

/**
 * The chart bar's buttons as the desktop pane labels them, Earlier, Later, out, in and Now: under 480 px the arrows
 * alone. One source for the pane's buttons and the picture's words ("press Earlier", "press ◀"); no width is wide.
 */
export function chartBarLabels(width?: number): readonly [string, string, string, string, string] {
  return width !== undefined && width < 480 ? ['◀', '▶', '−', '+', 'Now'] : ['◀ Earlier', 'Later ▶', '−', '+', 'Now']
}

/** The word the picture says for a chart bar button: its label without the arrow ("Earlier"), or the arrow alone under 480 px. */
export function pressWord(dir: 'earlier' | 'later', width?: number): string {
  const [earlier, later] = chartBarLabels(width)
  const label = dir === 'earlier' ? earlier : later
  return label.replace(/\s*[◀▶]\s*/g, '') || label
}

/** The desktop pane's picker of lines and layers: "Show on chart", "Show" under 480 px. The plain chart's words name it so. */
export function showPickerLabel(width?: number): string {
  return width !== undefined && width < 480 ? 'Show' : 'Show on chart'
}

/**
 * Which way the nearest of a layer's marks lies from the candles from `from` up to (not at) `to`, by where each is drawn:
 * 'earlier' (left of them), 'later' (right of them, looking back), or null when one is among them or there are none.
 */
export function awayWord(marks: readonly Mark[], from: number, to: number): 'earlier' | 'later' | null {
  let left = Infinity
  let right = Infinity
  for (const m of marks) {
    if (m.t === undefined) continue
    const a = m.drawT ?? m.t
    const b = m.kind === 'span' ? (m.drawT2 ?? m.t2 ?? a) : a
    if (b < from) left = Math.min(left, from - b)
    else if (a >= to) right = Math.min(right, a - to)
    else return null
  }
  return left === Infinity && right === Infinity ? null : left <= right ? 'earlier' : 'later'
}

/** Candles in view at this width and pitch with nothing beside them (a chart looking back): for paging and zoom. */
export function viewCount(candles: readonly Candle[], width = W, pitch = DEFAULT_PITCH): number {
  return plotOf({ candles, cursor: 0, fan: null, width, pitch }).n
}

/**
 * Where the candles go across the chart: the price scale fits the longest price it shows, the DaviddTech+ range or the
 * paths ahead take their room at the right, and the plot left holds `n` candles a pitch apart. One place, so the
 * drawing and every count of the candles drawn agree.
 */
function plotOf(input: DeskInput) {
  const PITCH = Math.max(2, Math.min(40, pitchIn(input) ?? DEFAULT_PITCH))
  const VW = Math.max(280, Math.round(input.width ?? W))
  let topPrice = 0
  for (const c of input.candles.slice(-300)) topPrice = Math.max(topPrice, c.h)
  const SCALE = input.scaleW ?? Math.max(SCALE_MIN, Math.ceil(Math.max(fmtPrice(topPrice).length, fmtPrice(input.candles.at(-1)?.c ?? 0).length) * CH + 18))
  const plotRight = VW - SCALE
  const hasFan = input.fan !== null && input.candles.length > 0
  const ghost = !hasFan && input.ghost && input.candles[input.ghost.anchor] ? input.ghost : null
  // Paths ahead keep the candles' own spacing, so ten candles ahead look ten candles long.
  const ghostAhead = ghost ? ghost.median.length - (input.candles.length - 1 - ghost.anchor) : 0
  const fanW = hasFan ? Math.max(Math.round(plotRight * 0.22), Math.min(160, Math.round(plotRight * 0.3))) : ghost && ghostAhead > 0 ? Math.min(Math.round(plotRight * 0.3), Math.max(100, ghostAhead * PITCH + 14)) : 0
  // Moved by hand, the last candle ends `gap` before the price scale, and one more candle than fits is drawn: the lines
  // run on over the left edge.
  const hasGap = input.gap !== undefined
  const plotW = typeof input.gap === 'number' ? plotRight - input.gap : plotRight - fanW
  return { PITCH, VW, SCALE, plotRight, hasFan, ghost, ghostAhead, fanW, plotW, hasGap, n: Math.max(1, hasGap ? Math.ceil(plotW / PITCH - 1e-6) + 1 : Math.floor(plotW / PITCH)) }
}

/** The price scale's width (px) that holds every price of these candles: one width wherever the chart is moved to. */
export function scaleWidth(candles: readonly Candle[]): number {
  let most = 0
  for (const c of candles) most = Math.max(most, fmtPrice(c.h).length, fmtPrice(c.l).length)
  return Math.max(SCALE_MIN, Math.ceil(most * CH + 18))
}

/** Px of the chart left of the price scale, and those the range or the paths ahead take there at Now. */
export function plotRoom(input: DeskInput): { right: number; ahead: number } {
  const { plotRight, fanW } = plotOf(input)
  return { right: plotRight, ahead: fanW }
}

/**
 * Room for candles in the chart `back` candles back, with nothing at its right (0: the live chart without its range).
 * The candles alone decide it (the scale fits the prices shown), so the studies are left as they are.
 */
function roomAt(whole: DeskInput, back: number): number {
  const end = Math.max(1, whole.candles.length - Math.max(0, Math.round(back)))
  return plotOf({ candles: end < whole.candles.length ? whole.candles.slice(0, end) : whole.candles, cursor: 0, fan: null, width: whole.width, pitch: pitchIn(whole) }).n
}

/** The candles deskSvg draws for this input (looking back too), at its pitch as given: for a fluid chart, deskPitch's. */
export function deskCount(whole: DeskInput): number {
  // As pastInput cuts the candles: at least one stays.
  const end = Math.max(1, whole.candles.length - Math.max(0, Math.round(whole.back ?? 0)))
  if (end >= whole.candles.length) return Math.min(whole.candles.length, plotOf(whole).n)
  return Math.min(end, roomAt(whole, whole.candles.length - end))
}

/**
 * The farthest look back at the input's pitch: the oldest candle held at the chart's left edge, the chart still full.
 * The scale's width moves with the prices shown, so the room is measured where the chart would end.
 */
export function deskFarthest(whole: DeskInput): number {
  const len = whole.candles.length
  let back = Math.max(0, len - roomAt(whole, 0))
  for (let k = 0; k < 4; k++) {
    const next = Math.max(0, len - roomAt(whole, back))
    if (next === back) break
    back = next
  }
  while (back > 0 && roomAt(whole, back) > len - back) back--
  while (back + 1 < len && roomAt(whole, back + 1) <= len - back - 1) back++
  return back
}

/** Candles left of a long trade's entry when the chart frames it by its entry. */
export const FRAME_EDGE = 3

/**
 * The index of the candle at the right edge of `n` candles that put candle `mid` in their middle; with `span` (the
 * times a trade is drawn from and to) and a trade too long for them, its entry FRAME_EDGE candles in from the left.
 */
export function frameRight(candles: readonly Candle[], mid: number, n: number, span?: readonly [number, number]): number {
  if (span) {
    const i1 = Math.max(0, candles.findLastIndex(k => k.t <= span[0]))
    const i2 = Math.max(i1, candles.findLastIndex(k => k.t <= span[1]))
    if (i2 - i1 + 1 > n - 2 * FRAME_EDGE) return i1 - FRAME_EDGE + n - 1
  }
  return mid + Math.floor(n / 2)
}

/**
 * The look back that puts the candle at time `t` in the middle of the candles drawn (0: it shows in the live chart),
 * capped at the farthest look back. `span`, the times a trade is drawn from and to: one too long for the candles
 * drawn (it would leave under `FRAME_EDGE` candles each side) is framed by its entry instead, that many candles in from the
 * left edge, so the way in always shows.
 */
export function deskCentre(whole: DeskInput, t: number, span?: readonly [number, number]): number {
  const len = whole.candles.length
  const i = Math.max(0, whole.candles.findLastIndex(k => k.t <= t))
  const backFor = (n: number) => Math.max(0, len - 1 - Math.min(len - 1, frameRight(whole.candles, i, n, span)))
  let back = backFor(roomAt(whole, 0))
  for (let k = 0; k < 3; k++) {
    const next = backFor(Math.min(len - back, roomAt(whole, back)))
    if (next === back) break
    back = next
  }
  return Math.min(deskFarthest(whole), back)
}

const THEMES = {
  dark: { panel: '#16181c', grid: '#23272e', text: '#9198a1', bright: '#d1d4dc', cross: '#9198a1' },
  light: { panel: '#fafafa', grid: '#e9ecf0', text: '#6b7280', bright: '#1f2937', cross: '#6b7280' },
} as const

/**
 * Indicator inks in slot order; slots 5 and 6 are Supertrend's below / above price, 7 and 8 the fifth and sixth line
 * study's. The third is blue, not orange: next to the first (dark gold) an orange read as the same line. Its lines are
 * dashed, and the fan sits right of the candles. The last two: a green and a magenta (classic), Tol's green and a grey
 * (colorblind), each at least 3:1 on both panels and apart from the candle colors.
 */
export const INKS = {
  classic: ['#b8860b', '#a46bf5', '#3d8fd9', '#8d8d99', '#7f9a2e', '#e0559a', '#389a46', '#c13fc9'],
  colorblind: ['#8c8c00', '#9b6fe0', '#cc6677', '#aa4499', '#009e73', '#c45fa0', '#1b8a3e', '#8a8a8a'],
} as const

/** The ink each line study wears, in the order added: the first four slots, then the last two (Supertrend keeps 5 and 6). */
export const INK_SLOTS = [0, 1, 2, 3, 6, 7] as const

export const W = 720
const LEGEND = 28
const PRICE_H = 300
const LOWER_H = 96
const TIME_H = 26
/** Px under the legend a position's or plan's tags keep beyond 16 a tag: their margins at the pane's top and bottom. */
export const TAG_ROOM = 24
/** The price scale's least width; a long price widens it. */
const SCALE_MIN = 72
/** Units per candle at the default zoom; DeskInput.pitch changes it. */
export const DEFAULT_PITCH = 8
/** The chart's words and numbers: a plain sans, big enough to read without leaning in. */
const FS = 13
const CH = 7.4 // about one character at FS
/** Small labels: Fibonacci levels, pins, shaded spans, the range's name. */
const FS_S = 12
const CH_S = 6.9
const SANS = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
export const MAX_SVG = 131_072

export function svgHeight(lower: number, priceH = PRICE_H, lowerH = LOWER_H): number {
  return LEGEND + priceH + lowerH * lower + TIME_H
}

/** What skeletonSvg draws: the words, and the chart's own size so the frame keeps the chart's room. */
export type SkeletonInput = {
  /** "Loading candles…", or the trouble in plain words. */
  words: string
  /** A trouble (the words in the bright ink), not a wait. */
  isError?: boolean
  theme?: 'dark' | 'light'
  /** As the chart's: the drawing width (default W), the price pane's height, each lower pane's and how many. */
  width?: number
  priceH?: number
  lowerH?: number
  lower?: number
  /** Fill the frame it sits in, stretched to it, as the desktop chart does. */
  fluid?: boolean
}

/**
 * The chart's frame while its candles load or when they could not be read: the panel, the price grid and the price
 * scale's edge, the lower panes' tops and the time band, empty, with the words centred over the price pane (wrapped
 * to its width; a trouble's first sentence bold). As tall as the chart it stands for, so nothing moves when the candles come. No script, no hover.
 */
export function skeletonSvg(o: SkeletonInput): string {
  const th = THEMES[o.theme ?? 'dark']
  const VW = Math.max(280, Math.round(o.width ?? W))
  const priceH = o.priceH ?? PRICE_H
  const lowerH = o.lowerH ?? LOWER_H
  const lower = Math.max(0, o.lower ?? 0)
  const H = svgHeight(lower, priceH, lowerH)
  const plotRight = VW - SCALE_MIN
  const pTop = LEGEND
  const pBot = LEGEND + priceH
  const bottom = pBot + lowerH * lower
  const box = o.fluid ? 'width="100%" height="100%" preserveAspectRatio="none"' : `width="${VW}" height="${H}"`
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${H}" ${box} font-family="${SANS}" font-size="${FS}">`]
  out.push(`<rect width="${VW}" height="${H}" rx="8" fill="${th.panel}"/>`)
  // The grid: price lines across, time lines down, every pane's top, the scale's edge and the time band's top.
  const rows = Math.max(3, Math.round(priceH / 60))
  const across = Array.from({ length: rows }, (_, k) => Math.round(pTop + ((k + 1) * priceH) / (rows + 1)) + 0.5)
  const down = Array.from({ length: Math.max(2, Math.floor(plotRight / 140)) }, (_, k) => Math.round((k + 1) * 140 - 70) + 0.5).filter(x => x < plotRight - 20)
  const d = [...across.map(y => `M0 ${y}H${plotRight}`), ...down.map(x => `M${x} ${pTop}V${bottom}`), ...Array.from({ length: lower }, (_, k) => `M0 ${pBot + lowerH * k + 0.5}H${VW}`), `M${plotRight + 0.5} ${pTop}V${bottom}`, `M0 ${bottom + 0.5}H${VW}`]
  out.push(`<path d="${d.join('')}" stroke="${th.grid}" stroke-width="1" fill="none"/>`)
  // The words, centred over the price pane, a line at most as wide as the plot.
  const room = Math.max(12, Math.floor((plotRight - 32) / CH))
  const lines: string[] = []
  for (const word of o.words.split(/\s+/).filter(Boolean)) {
    const lastLine = lines[lines.length - 1]
    if (lastLine !== undefined && lastLine.length + 1 + word.length <= room) lines[lines.length - 1] = `${lastLine} ${word}`
    else lines.push(word)
  }
  const mid = pTop + priceH / 2
  const y0 = mid - ((lines.length - 1) * 20) / 2 + 4.5
  const cx = f1(plotRight / 2)
  // A trouble's first sentence is bold, and only that: where it ends inside a line, the rest of the line is plain.
  let bold = o.isError ? (/^.*?[.!?](?=\s|$)/.exec(lines.join(' '))?.[0].length ?? lines.join(' ').length) : 0
  lines.forEach((line, k) => {
    const n = Math.max(0, Math.min(line.length, bold))
    bold -= line.length + 1
    const body = n > 0 && n < line.length ? `<tspan font-weight="600">${esc(line.slice(0, n))}</tspan>${esc(line.slice(n))}` : esc(line)
    out.push(`<text x="${cx}" y="${f1(y0 + k * 20)}" text-anchor="middle" fill="${o.isError ? th.bright : th.text}"${n >= line.length && n > 0 ? ' font-weight="600"' : ''}>${body}</text>`)
  })
  out.push('</svg>')
  return out.join('')
}

/** Units per candle that suit a chart this wide: about 9, between 50 and 130 candles across. */
export function autoPitch(width: number): number {
  const plot = Math.max(100, width - SCALE_MIN - 4)
  const n = Math.max(50, Math.min(130, plot / 9))
  return Math.round((plot / n) * 10) / 10
}

function hex(c: number): string {
  return '#' + c.toString(16).padStart(6, '0')
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const f1 = (n: number) => (Math.round(n * 10) / 10).toString()

/** A trade's result that rounds to nothing ("Flat 0.00%"): drawn muted. */
const isFlat = (ret: number) => /^Flat/.test(resultWords(ret))

/** A trade's take profit and stop prices from its entry; null where the rule had none. */
function levelsOf(info: TradeInfo): [number | null, number | null] {
  const sgn = info.side === 'long' ? 1 : -1
  return [info.take !== undefined ? info.entry * (1 + sgn * info.take) : null, info.stop !== undefined ? info.entry * (1 - sgn * info.stop) : null]
}

/** What positionLook needs of the chart it draws on. */
type PositionFrame = {
  Y: (p: number) => number
  xAt: (t: number) => number
  /** The candle a time falls on among the candles shown, or null. */
  candleAt: (t: number) => { x: number; c: Candle } | null
  markEnd: number
  pTop: number
  pBot: number
  panel: string
  bright: string
  up: string
  down: string
  good: string
  bad: string
  isLight: boolean
}

/**
 * The member's open position in the one trade look (taste, section 2), as the test's trades: the entry a 1 px line in
 * ink with a hollow dot and an arrow at the candle it opened on (under it long, over it short), their own stop and take
 * profit 1.5 px in the down and up colours with their zones from the open (only when it is known and the zone is 24 px
 * or wider), the liquidation price 1 px dashed in the down colour without a zone. The lines run from the open to where
 * the marks stop. Tags with the words and prices sit left of the open (right of it when it is too near the left, at
 * the left edge when it is not known or off the chart), apart by 16 px; the entry's is the one filled, the others sit on the panel's knockout. A price off the scale keeps its tag, pinned at the top or
 * bottom with an arrow, and the scale never stretches for it. `under`: inside the plot's clip; `over`: the tags.
 *
 * A plan (just a drawing) has the hollow dot alone at its start. Once its stop or take profit was reached it ends
 * there as a test's trade does: a filled dot and a dashed line from the start in that side's colour, its lines and
 * zones stopping at that candle. One drawn too near the right for its zones (just drawn) runs its lines across the
 * chart, its tags at the left edge, as an open position whose open is not known. `taken`: tags already drawn (the
 * open position's); this one's tags step left of them, else right, so none covers another. `boxes`: its own tags.
 *
 * `onScale`: tags that go on the price scale instead, as their prices alone (`scale`, drawn by the chart with the
 * others there): under 480 px every tag but the one in-plot label (`keepAnchor`: this look's entry keeps its tag);
 * from 480 px all of a plan's tags when those in the plot would cover the newest candles (right of `crowdX`).
 */
type TagBox = { x: number; y: number; w: number }
/** A position's or plan's price on the price scale: its price, its kind, and whether it is the member's own position. */
type ScaleTag = { price: number; kind: 'entry' | 'stop' | 'take' | 'liquidation' | 'order' | 'play'; isOwn: boolean; isPlay?: boolean }
/** No trade: what positionLook draws the member's orders with when none is open (or its open is off the chart). */
const NO_TRADE = { side: 'long' as const, entry: null, stops: [], takes: [], liquidation: null, from: null }
function positionLook(
  p: Omit<DrawnPosition, 'entry'> & { entry: number | null },
  f: PositionFrame,
  plan?: { entry: string; stop: string; take: string; exit?: { t: number; price: number; isTake: boolean } },
  taken: readonly TagBox[] = [],
  onScale?: { keepAnchor: boolean } | { crowdX: number },
  orders: readonly OrderLine[] = [],
): { under: string[]; over: string[]; boxes: TagBox[]; scale: ScaleTag[] } {
  const under: string[] = []
  const over: string[] = []
  const boxes: TagBox[] = []
  const scale: ScaleTag[] = []
  const xStart = p.from === null ? null : f.xAt(p.from)
  // Off the chart: a start right of the marks, or a plan that ended before the first candle shown.
  if ((xStart !== null && xStart > f.markEnd) || (plan?.exit && f.xAt(plan.exit.t) < 0)) return orders.length > 0 ? positionLook(NO_TRADE, f, undefined, taken, onScale, orders) : { under, over, boxes, scale }
  const exitAt = plan?.exit ? f.candleAt(plan.exit.t) : null
  const xEnd = exitAt && exitAt.x >= 0 && exitAt.x <= f.markEnd ? exitAt.x : f.markEnd
  // A plan just drawn: too little room right of its start for its zones.
  const isJustDrawn = !!plan && !exitAt && xStart !== null && f.markEnd - Math.max(0, xStart) < 24
  const xF = isJustDrawn ? null : xStart
  const x1 = xF === null ? 0 : Math.max(0, xF)
  const isIn = (price: number) => {
    const y = f.Y(price)
    return y >= f.pTop && y <= f.pBot
  }
  const yE = p.entry === null ? 0 : f.Y(p.entry)
  // Zones from the open to the nearest stop and take profit, under the lines.
  if (xF !== null && xEnd - x1 >= 24) {
    const op = f.isLight ? '.12' : '.16'
    const box = (price: number, fill: string) => {
      const y = f.Y(price)
      under.push(`<rect x="${f1(x1)}" y="${f1(Math.min(yE, y))}" width="${f1(xEnd - x1)}" height="${f1(Math.max(1, Math.abs(yE - y)))}" fill="${fill}" fill-opacity="${op}"/>`)
    }
    const take = p.takes[0]
    const stop = p.stops[0]
    if (take !== undefined) box(take, f.up)
    if (stop !== undefined) box(stop, f.down)
  }
  const line = (price: number, stroke: string, w: number, dash = '') => {
    if (!isIn(price)) return
    const y = w === 1 ? Math.round(f.Y(price)) + 0.5 : f.Y(price)
    under.push(`<line x1="${f1(x1)}" x2="${f1(xEnd)}" y1="${f1(y)}" y2="${f1(y)}" stroke="${stroke}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`)
  }
  for (const t of p.takes) line(t, f.up, 1.5)
  for (const s of p.stops) line(s, f.down, 1.5)
  if (p.liquidation !== null) line(p.liquidation, f.down, 1, '4 3')
  if (p.entry !== null) line(p.entry, f.bright, 1)
  // Resting orders open nothing yet: thin and dashed in the account's colour, across the whole chart.
  for (const o of orders) if (isIn(o.price)) under.push(`<line x1="0" x2="${f1(f.markEnd)}" y1="${f1(Math.round(f.Y(o.price)) + 0.5)}" y2="${f1(Math.round(f.Y(o.price)) + 0.5)}" stroke="${TRADE_INK}" stroke-width="1" stroke-dasharray="4 3"/>`)
  const at = p.from === null ? null : f.candleAt(p.from)
  if (at && at.x >= 0 && at.x <= f.markEnd) {
    const c = at.c
    // A plan opened nothing: its start has the hollow dot alone.
    if (!plan)
      under.push(
        p.side === 'long'
          ? `<path d="M${f1(at.x)} ${f1(f.Y(c.l) + 4)}l4 7h-8Z" fill="${f.bright}"/>`
          : `<path d="M${f1(at.x)} ${f1(f.Y(c.h) - 4)}l4 -7h-8Z" fill="${f.bright}"/>`,
      )
    // Where a plan ended: the trade look's exit, a dashed line from the start and a filled dot, in that side's colour.
    const ex = plan?.exit
    if (ex && exitAt && exitAt.x <= f.markEnd && isIn(ex.price) && p.entry !== null && isIn(p.entry)) {
      const col = ex.isTake ? f.up : f.down
      under.push(
        `<line x1="${f1(at.x)}" y1="${f1(yE)}" x2="${f1(exitAt.x)}" y2="${f1(f.Y(ex.price))}" stroke="${col}" stroke-width="1.2" stroke-dasharray="3 2"/>`,
        `<circle cx="${f1(exitAt.x)}" cy="${f1(f.Y(ex.price))}" r="2.6" fill="${col}"/>`,
      )
    }
    // A position's entry is an average once more was added, and may lie outside the candle it opened on: its dot sits on
    // that candle, its line stays at the price. A plan's dot is where the member drew it.
    const dotAt = p.entry === null ? null : plan ? p.entry : onCandle(p.entry, c)
    if (dotAt !== null && isIn(dotAt)) under.push(`<circle cx="${f1(at.x)}" cy="${f1(f.Y(dotAt))}" r="3" fill="${f.panel}" stroke="${f.bright}" stroke-width="1.3"/>`)
  }
  // The tags, apart; one off the scale is pinned at its edge with an arrow.
  type T = { y: number; s: string; ink: string; filled: boolean; arrow?: 'up' | 'down'; isAnchor?: boolean; x?: number; price: number; kind: ScaleTag['kind'] }
  const top = f.pTop + 9
  const bottom = f.pBot - 9
  const tagOf = (price: number, s: string, ink: string, kind: ScaleTag['kind'], filled = false): T => {
    const y = f.Y(price)
    return y < f.pTop ? { y: top, s, ink, filled, arrow: 'up', price, kind } : y > f.pBot ? { y: bottom, s, ink, filled, arrow: 'down', price, kind } : { y, s, ink, filled, price, kind }
  }
  // Play money's tags start with "Play" and give its prices to the cent, as its fills are said everywhere.
  const who = p.owner ?? 'Your'
  const say = p.owner ? fillPrice : fmtPrice
  const entry = p.entry
  const every: T[] = plan
    ? [
        ...(entry === null ? [] : [{ ...tagOf(entry, plan.entry, f.bright, 'entry', true), isAnchor: true }]),
        ...p.stops.map(s => tagOf(s, plan.stop, f.bad, 'stop')),
        ...p.takes.map(t => tagOf(t, plan.take, f.good, 'take')),
      ]
    : [
        ...(entry === null ? [] : [{ ...tagOf(entry, `${p.owner ? `${p.owner} entry` : 'Entry'} ${say(entry)}`, f.bright, 'entry', true), isAnchor: true }]),
        ...p.stops.map(s => tagOf(s, `${who} stop ${say(s)}`, f.bad, 'stop')),
        ...p.takes.map(t => tagOf(t, `${who} take profit ${say(t)}`, f.good, 'take')),
        ...(p.liquidation !== null ? [tagOf(p.liquidation, `Liquidation ${fmtPrice(p.liquidation)}`, f.bad, 'liquidation')] : []),
        ...orders.map(o => tagOf(o.price, orderWords(o), f.isLight ? ORDER_TEXT.light : ORDER_TEXT.dark, 'order')),
      ]
  const toScale = (ts: readonly T[]) => scale.push(...ts.map(t => ({ price: t.price, kind: t.kind, isOwn: !plan && t.kind !== 'order', ...(p.owner && t.kind !== 'order' ? { isPlay: true } : {}) })))
  // Under 480 px the price scale takes every tag but the one label left in the plot.
  const isNarrow = !!onScale && 'keepAnchor' in onScale
  const tags = isNarrow ? every.filter(t => onScale.keepAnchor && t.isAnchor) : every
  if (isNarrow) toScale(every.filter(t => !tags.includes(t)))
  if (tags.length === 0) return { under, over, boxes, scale }
  const widthOf = (t: T) => textWidth(t.s, FS_S, t.filled) + 12 + (t.arrow ? 10 : 0)
  let widest = Math.max(...tags.map(widthOf))
  // A plan's tags in short words (the prices alone; the reply has the rest).
  const shorten = (ts: T[]) => {
    for (const t of ts) t.s = t.s.replace(/ · .*$/, '')
  }
  // Right-aligned to end just left of the open (a plan's in short words when only those fit); else starting just right
  // of it, so the open's dot stays in view (a plan that ended: right of its end, so its exit stays in view too); else
  // (the open not known or off the chart) at the left edge.
  let right = xF !== null && xF - 8 - widest >= 4 ? xF - 8 : null
  if (right === null && plan && xF !== null && xF - 8 - Math.max(...tags.map(t => widthOf({ ...t, s: t.s.replace(/ · .*$/, '') }))) >= 4) {
    shorten(tags)
    widest = Math.max(...tags.map(widthOf))
    right = xF - 8
  }
  const from = plan?.exit && exitAt ? xEnd + 6 : xF === null ? null : xF + 8
  let after = right === null && xF !== null && xF >= 0 && from !== null && from + widest <= f.markEnd ? from : null
  const spread = spreadTags(tags, 16, top, bottom, true)
  const xOf = (t: T) => t.x ?? (right !== null ? right - widthOf(t) : after !== null ? after : 4)
  // Tags already drawn here (the open position's): this column steps left of them; with no room there it goes to the
  // left edge in its short words (the prices alone; the reply has the rest) and each tag takes the nearest free row
  // among theirs, so none covers another.
  const overlaps = (t: T, b: TagBox) => xOf(t) < b.x + b.w + 4 && xOf(t) + widthOf(t) + 4 > b.x
  const blocked = taken.filter(b => spread.some(t => Math.abs(t.y - b.y) < 16 && overlaps(t, b)))
  if (blocked.length > 0) {
    const leftOf = Math.min(...blocked.map(b => b.x)) - 6
    if (leftOf - widest >= 4) [right, after] = [leftOf, null]
    else {
      ;[right, after] = [null, 4]
      shorten(spread)
      // Top to bottom, each under the one before, so the stop and take profit stay on their sides of the entry.
      let prev = -Infinity
      for (const t of spread) {
        const near = taken.filter(b => overlaps(t, b)).map(b => b.y)
        const free = (y: number) => y >= top && y <= bottom && y >= prev + 16 && near.every(o => Math.abs(y - o) >= 16)
        const d = Array.from({ length: 241 }, (_, k) => (k % 2 === 1 ? (k + 1) / 2 : -k / 2)).find(k => free(t.y + k))
        if (d !== undefined) t.y += d
        else {
          // No free row (two pinned at one edge): just right of the tags on its row.
          const x = Math.max(...taken.filter(b => Math.abs(b.y - t.y) < 16 && overlaps(t, b)).map(b => b.x + b.w + 6))
          if (Number.isFinite(x) && x + widthOf(t) <= f.markEnd) t.x = x
        }
        prev = t.y
      }
    }
  }
  // A plan whose tags would cover the newest candles puts them all on the price scale.
  if (onScale && 'crowdX' in onScale && spread.some(t => xOf(t) + widthOf(t) > onScale.crowdX)) {
    toScale(every)
    return { under, over, boxes, scale }
  }
  for (const t of spread) {
    const w = widthOf(t)
    const x = xOf(t)
    boxes.push({ x, y: t.y, w })
    const ink = t.filled ? f.panel : t.ink
    // The entry's tag filled in ink; the others on the panel's knockout (as a level's label), so no line runs through.
    over.push(t.filled ? `<rect x="${f1(x)}" y="${f1(t.y - 8)}" width="${f1(w)}" height="16" rx="3" fill="${t.ink}"/>` : `<rect class="k" x="${f1(x)}" y="${f1(t.y - 8)}" width="${f1(w)}" height="16" rx="3"/>`)
    if (t.arrow) {
      const ax = x + 10
      over.push(t.arrow === 'up' ? `<path d="M${f1(ax)} ${f1(t.y - 4)}l4 7h-8Z" fill="${ink}"/>` : `<path d="M${f1(ax)} ${f1(t.y + 4)}l4 -7h-8Z" fill="${ink}"/>`)
    }
    over.push(`<text x="${f1(x + 6 + (t.arrow ? 10 : 0))}" y="${f1(t.y + 4)}" font-size="${FS_S}" fill="${ink}"${t.filled ? ' font-weight="600"' : ''}>${esc(t.s)}</text>`)
  }
  return { under, over, boxes, scale }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayOf = (t: number) => `${new Date(t).getUTCDate()} ${MONTHS[new Date(t).getUTCMonth()] ?? ''}`
const clockOf = (t: number) => new Date(t).toISOString().slice(11, 16)

/**
 * A trade on the chart in one line, for the hovered candle's readout: "Trade 14 · in 12 Dec 09:00 at 47,120 · out 21:00
 * at 47,101 · Lost 0.04% · closed by the rule"; `short`: "Trade 14 · Lost 0.04% · closed by the rule". Times in UTC,
 * days alone on daily candles. `made`, the interval the trade was made on when the chart's is another: the times are
 * that interval's candles, so it says so, once for the way in and the way out: "Trade 14 on 1h · in 12 Dec 09:00 at
 * 47,120 · out 21:00 at 47,101 · Lost 0.04% · closed by the rule"; `short`, which has no other time: "Trade 14 · 1h
 * candle of 12 Dec 09:00 · Lost 0.04% · closed by the rule"; `short` 'head', the first of two lines with tradePrices
 * under it: "Trade 14 on 1h · Lost 0.04% · closed by the rule". With the time `now` a day of another year says it
 * (chart_read; the pane's own line is measured, and leaves it out).
 */
export function tradeLine(info: TradeInfo, t: number, t2: number, isDaily: boolean, short: boolean | 'head' = false, made = '', now?: number): string {
  // The member's own program (play money) says so, and where it was filled when that is not the chart's exchange.
  const head = `${info.play ? 'Play trade' : 'Trade'} ${info.no}`
  const tail = `${resultWords(info.ret)} · ${info.how}`
  const on = info.play ? (info.play.on ? ` on ${info.play.on}` : '') : made ? ` on ${made}` : ''
  if (short === 'head') return `${head}${on} · ${tail}`
  if (short) return made ? `${head} · ${made} candle of ${whenWords(t, isDaily, now)} · ${tail}` : `${head} · ${tail}`
  return `${head}${on} · ${tradePrices(info, t, t2, isDaily, now)} · ${tail}`
}

/**
 * A trade's way in and out: "in 12 Dec 09:00 at 47,120 · out 21:00 at 47,101" (the day again only when it changed); a
 * trade still open says where it was when the test ran, as the test picture's Now: "in 12 Dec 09:00 at 47,120 · now at 47,101".
 * Both times are candles of the trade's own interval; the line over it says which when the chart's is another (tradeLine).
 * `now` as in tradeLine: "in 12 Dec 2025 09:00 at 47,120".
 */
export function tradePrices(info: TradeInfo, t: number, t2: number, isDaily: boolean, now?: number): string {
  const at = (x: number) => whenWords(x, isDaily, now)
  const say = info.play ? fillPrice : fmtPrice
  const into = `in ${at(t)} at ${say(info.entry)}`
  if (info.how === 'still open') return `${into} · now at ${say(info.exit)}`
  const out = isDaily || dayOf(t) !== dayOf(t2) || new Date(t).getUTCFullYear() !== new Date(t2).getUTCFullYear() ? at(t2) : clockOf(t2)
  return `${into} · out ${out} at ${say(info.exit)}`
}

/** How a trade closed in a word or two, for a list row: rule, stop, take profit, after 24 candles, still open. */
export function howShort(how: string): string {
  return how.replace(/^closed (by the |at the )?/, '')
}

/** A trade as a row of the Trades menu: "14 · 12 Dec 09:00 · Lost 0.04% · rule"; the day alone on daily candles; `short` (a narrow pane): without how it closed. */
export function tradeRow(info: TradeInfo, t: number, isDaily: boolean, short = false): string {
  return `${info.no} · ${isDaily ? dayOf(t) : `${dayOf(t)} ${clockOf(t)}`} · ${resultWords(info.ret)}${short ? '' : ` · ${howShort(info.how)}`}`
}

/** The trade stepped to, in one line: "Trade 12 of 14 · Lost 0.04% · closed at the stop"; in fewer `columns`, "· stop", then without how. */
export function tradeStep(info: TradeInfo, columns = Infinity): string {
  const head = `Trade ${info.no} of ${info.of} · ${resultWords(info.ret)}`
  return [`${head} · ${info.how}`, `${head} · ${howShort(info.how)}`].find(l => l.length <= columns) ?? head
}

/**
 * A span of candles in words, by their open times: "2 Dec 03:00 to 4 Dec 09:00"; days alone on daily candles. With the
 * time `now` a year that is not this one is said, once when both days are of it: "26 Jul to 10 Oct 2025".
 */
export function spanWords(t: number, t2: number, isDaily: boolean, now?: number): string {
  const isOneYear = new Date(t).getUTCFullYear() === new Date(t2).getUTCFullYear()
  return `${whenWords(t, isDaily, isOneYear ? undefined : now)} to ${whenWords(t2, isDaily, now)}`
}

const MIN = 60_000
const STEPS = [5, 15, 30, 60, 120, 180, 240, 360, 720, 1440, 2880, 4320, 5760, 10080, 20160, 43200].map(m => m * MIN)
/** Past 30 days a step: whole months, so a long weekly chart has ticks across all of it. */
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120]

export type TimeTick = { i: number; isDay: boolean; unit?: 'month' | 'year' }

/** Candle indexes where a round time falls (midnights first), at most six, for the time scale and grid. */
export function timeTicks(candles: readonly Candle[], max = 6): TimeTick[] {
  const first = candles[0]
  const last = candles[candles.length - 1]
  if (!first || !last) return []
  const span = Math.max(1, last.t - first.t)
  const step = STEPS.find(s => span / s <= max)
  const out: TimeTick[] = []
  if (step === undefined) {
    // The first candle of each month, quarter, half year or year. Their labels carry the year, so fewer of them.
    const monthOf = (t: number) => new Date(t).getUTCFullYear() * 12 + new Date(t).getUTCMonth()
    const months = monthOf(last.t) - monthOf(first.t)
    const room = Math.max(3, Math.floor(max * 0.75))
    const k = MONTH_STEPS.find(m => months / m <= room) ?? (MONTH_STEPS[MONTH_STEPS.length - 1] as number)
    for (let i = 1; i < candles.length; i++) {
      if (Math.floor(monthOf((candles[i - 1] as Candle).t) / k) !== Math.floor(monthOf((candles[i] as Candle).t) / k)) out.push({ i, isDay: true, unit: k >= 12 ? 'year' : 'month' })
    }
    return out.slice(-max)
  }
  for (let i = 1; i < candles.length; i++) {
    const a = Math.floor((candles[i - 1] as Candle).t / step)
    const b = Math.floor((candles[i] as Candle).t / step)
    if (b !== a) out.push({ i, isDay: (candles[i] as Candle).t % 86_400_000 === 0 || step >= 86_400_000 })
  }
  return out.slice(-max)
}

function tickLabel(t: number, interval: string, isDay: boolean, unit?: 'month' | 'year'): string {
  const d = new Date(t)
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] ?? ''
  if (unit === 'year') return String(d.getUTCFullYear())
  if (unit === 'month') return `${month} ${d.getUTCFullYear()}`
  if (isDay || interval === '1d' || interval === '1w') return `${d.getUTCDate()} ${month}`
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

/** "M x y L x y ..." over the non-null runs; `breakAt(i)` starts a new run (VWAP's day restarts). */
function pathOf(values: readonly (number | null)[], X: (i: number) => number, Y: (v: number) => number, breakAt?: (i: number) => boolean): string {
  let d = ''
  let pen = false
  values.forEach((v, i) => {
    if (v === null || v === undefined || !Number.isFinite(v)) {
      pen = false
      return
    }
    if (pen && breakAt?.(i)) pen = false
    d += `${pen ? 'L' : 'M'}${f1(X(i))} ${f1(Y(v))}`
    pen = true
  })
  return d
}

/** A filled area between two series over their shared non-null runs. */
function areaOf(a: readonly (number | null)[], b: readonly (number | null)[], X: (i: number) => number, Y: (v: number) => number): string {
  let d = ''
  let run: number[] = []
  const flush = () => {
    if (run.length > 1) {
      d += 'M' + run.map(i => `${f1(X(i))} ${f1(Y(a[i] as number))}`).join('L')
      d += 'L' + [...run].reverse().map(i => `${f1(X(i))} ${f1(Y(b[i] as number))}`).join('L') + 'Z'
    }
    run = []
  }
  a.forEach((v, i) => {
    if (v === null || v === undefined || b[i] === null || b[i] === undefined) flush()
    else run.push(i)
  })
  flush()
  return d
}

type Pane = { study: Study; y0: number; lo: number; hi: number; Y: (v: number) => number; labels: { v: number; text: string }[]; scale: Geo['lows'][number]['scale'] }

/** `from`: the first value that counts for the pane's scale (one drawn left of the chart does not). */
function lowerPane(study: Study, y0: number, paneH = LOWER_H, from = 0): Pane {
  let lo = Infinity
  let hi = -Infinity
  for (const s of study.series) for (const v of from > 0 ? s.values.slice(from) : s.values) if (v !== null && Number.isFinite(v)) {
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  if (!Number.isFinite(lo)) {
    lo = 0
    hi = 1
  }
  let labels: { v: number; text: string }[]
  const fixed = study.scale && Number.isFinite(study.scale.min) ? study.scale : null
  if (fixed) {
    // 0-100 oscillators (RSI, Stoch, Stoch RSI): the fixed scale and its guide levels.
    lo = fixed.min
    hi = fixed.max
    labels = [...fixed.levels].sort((a, b) => b - a).map(v => ({ v, text: String(v) }))
  } else if (study.kind === 'macd') {
    // Round ticks either side of zero: "10 / 0 / -10".
    const m = Math.max(Math.abs(lo), Math.abs(hi)) * 1.08 || 1
    const s = niceTicks(0, m * 0.92, 2).at(-1) || m * 0.8
    lo = -m
    hi = m
    labels = [s, 0, -s].map(v => ({ v, text: v === 0 ? '0' : fmtTick(v, s) }))
  } else {
    // A line that differs only by float noise (0.1 + 0.2 against 0.3) is flat: it gets a plain range around it.
    const isFlat = hi - lo <= Math.abs(hi) * 1e-9
    const pad = (isFlat ? 0 : (hi - lo) * 0.08) || Math.abs(hi) * 0.01 || 1
    lo -= pad
    hi += pad
    // Round ticks inside the pane ("40 / 20"); OBV in its short form ("1.2M").
    const ticks = niceTicks(lo + pad / 2, hi - pad / 2, 3)
    const step = (ticks[1] ?? 0) - (ticks[0] ?? 0) || Math.abs(ticks[0] ?? 1)
    labels = ticks.map(v => ({ v, text: study.kind === 'obv' ? fmtCompact(v) : fmtTick(v, step) }))
  }
  const top = y0 + 22
  const h = paneH - 30
  const Y = (v: number) => top + ((hi - v) / (hi - lo)) * h
  return { study, y0, lo, hi, Y, labels, scale: fixed ? 'fixed' : study.kind === 'macd' ? 'even' : 'own' }
}

export type SvgDetail = 'full' | 'no-hover-values' | 'no-hover'

/** Layer pins kept when a crowded chart must shrink to fit the frame: the newest. */
const MAX_PINS_SHOWN = 120

/**
 * The size a fluid chart's pitch is chosen at: a little under the 110,000 the full drawing keeps to, so a page further
 * back (other prices, other trades in view) still draws with every hover value.
 */
const FIT_SIZE = 107_000
/** The most characters a picture may have and keep its hover groups (deskSvg's own gate). */
const HOVER_SIZE = 110_000

/** The widenings a fluid chart tries, from its own pitch: about 10% apart, to three times as wide. */
const WIDER = [1, 1.1, 1.2, 1.3, 1.45, 1.6, 1.75, 1.9, 2.1, 2.3, 2.5, 2.75, 3]

/**
 * The pitch a fluid chart is drawn at, and its full drawing when the input is the very view it was chosen on. The
 * desktop's pane-wide chart shows fewer, wider candles when the full drawing is too big, so hovering still gives every
 * value. The live chart is fitted as drawn (with the DaviddTech+ range or paths ahead). A look back is fitted once for
 * every page, on all the candles without anything at the right (the most candles a page shows), so paging never
 * changes the pitch and the chart bar counts the candles drawn (deskCount).
 */
function fitOf(whole: DeskInput, interval: string, coin: string, fanLabel: string | null): { pitch: number | undefined; full: string | null } {
  if (!whole.fluid || whole.fitted) return { pitch: pitchIn(whole), full: null }
  const p0 = pitchIn(whole) ?? DEFAULT_PITCH
  const isLive = (whole.back ?? 0) <= 0
  const ref: DeskInput = isLive ? whole : { ...whole, back: 0, fan: null, ghost: null, reveal: undefined }
  const at = (p: number) => deskSvgAt({ ...ref, pitch: p, framePitch: 0 }, interval, coin, fanLabel, 'full')
  const first = at(p0)
  if (first.length <= FIT_SIZE) return { pitch: p0, full: isLive ? first : null }
  // The size goes about as the candles drawn, so the first try past the pane's own pitch is near the one that fits.
  const guess = (first.length / FIT_SIZE) * 0.92
  let pitch = p0
  /** The widest pitch drawn so far. */
  let tried = p0
  for (const k of WIDER.slice(1)) {
    const p = Math.round(p0 * k * 10) / 10
    if ((whole.width ?? W) / p < 60 || p > 40) break
    pitch = p
    if (k < guess && k !== WIDER.at(-1)) continue
    tried = p
    const svg = at(p)
    if (svg.length <= FIT_SIZE) return { pitch, full: isLive ? svg : null }
  }
  // Still too big at every width tried (a zoomed-out view of a chart with much on it; the list above stops at three
  // times the pitch asked and steps over the widths its guess rules out): wider still, up to 60 candles across, to
  // the first width whose full drawing fits, so a hovered candle always gives its values. When none fits, the pitch
  // stays where the list above left it.
  const widest = Math.min(40, Math.floor(((whole.width ?? W) / 60) * 10) / 10)
  for (let p = Math.max(tried * 1.1, p0 * guess); tried < widest; p *= 1.1) {
    const q = Math.min(widest, Math.round(p * 10) / 10)
    tried = q
    const svg = at(q)
    if (svg.length <= FIT_SIZE) return { pitch: q, full: isLive ? svg : null }
  }
  // Not even 60 candles across fit with every value (six indicators and two runs of trades): the first width from here
  // whose candles still keep their hover (the crosshair, the candle's own prices and its trades; the indicator values
  // stay in the legend), rather than a picture that answers no hover at all.
  for (let p = pitch; ; p *= 1.1) {
    const q = Math.min(widest, Math.round(p * 10) / 10)
    if (deskSvgAt({ ...ref, pitch: q, framePitch: 0 }, interval, coin, fanLabel, 'no-hover-values').length <= HOVER_SIZE) return { pitch: q, full: null }
    if (q >= widest) break
  }
  return { pitch, full: null }
}

/**
 * The pitch deskSvg draws this input at: a fluid chart's live view as drawn, and every page of a look back (any `back`
 * over 0) at one pitch of its own (see fitOf).
 */
export function deskPitch(whole: DeskInput, interval: string, coin: string, fanLabel: string | null): number {
  return fitOf(whole, interval, coin, fanLabel).pitch ?? DEFAULT_PITCH
}

/** The chart as an SVG document; falls back to less hover detail to stay under the frame's size limit. `numbers` is filled with the picture's own. */
export function deskSvg(whole: DeskInput, interval: string, coin: string, fanLabel: string | null, numbers?: Partial<PictureNumbers>): string {
  const at = (whole.back ?? 0) > 0 ? pastInput(whole, whole.back as number) : whole
  // The picture under the hand has no hover: it is drawn at the width asked for, never wider.
  const fit = whole.plain ? null : fitOf(whole, interval, coin, fanLabel)
  // Less detail comes only after the pitch is chosen, at that pitch: the candles drawn never change with it.
  const widest = fit && whole.fluid && !whole.fitted ? { ...at, pitch: fit.pitch, framePitch: 0 } : at
  if (fit) {
    const first = fit.full !== null && at === whole ? fit.full : deskSvgAt(widest, interval, coin, fanLabel, 'full')
    if (first.length <= HOVER_SIZE) return first
  }
  for (const detail of fit ? (['no-hover-values', 'no-hover'] as const) : (['no-hover'] as const)) {
    const svg = deskSvgAt(widest, interval, coin, fanLabel, detail, numbers)
    if (svg.length <= (detail === 'no-hover' ? MAX_SVG : HOVER_SIZE)) return svg
  }
  // Still too big: a chart crowded with layer pins drops their labels, then all but the newest pins; then the
  // indicators; last the pins and shaded spans themselves. Every step is measured, so the frame's limit always holds.
  const marks = widest.marks ?? []
  const bare = marks.map(m => (m.kind === 'pin' && m.label ? { ...m, label: '' } : m))
  const pinTimes = bare.filter(m => m.kind === 'pin').map(m => m.t ?? 0).sort((a, b) => b - a)
  const newest = (k: number): Mark[] => {
    const from = pinTimes[k - 1]
    if (from === undefined) return bare
    let ties = k - pinTimes.filter(t => t > from).length
    return bare.filter(m => m.kind !== 'pin' || (m.t ?? 0) > from || ((m.t ?? 0) === from && ties-- > 0))
  }
  const fewer = newest(MAX_PINS_SHOWN)
  const steps: DeskInput[] = [
    ...(bare.some((m, i) => m !== marks[i]) ? [{ ...widest, marks: bare }] : []),
    ...(fewer.length < bare.length ? [{ ...widest, marks: fewer }] : []),
    { ...widest, studies: [], marks: fewer },
  ]
  for (const step of steps) {
    const svg = deskSvgAt(step, interval, coin, fanLabel, 'no-hover', numbers)
    if (svg.length <= MAX_SVG) return svg
  }
  return deskSvgAt({ ...widest, studies: [], marks: marks.filter(m => m.kind !== 'pin' && m.kind !== 'span') }, interval, coin, fanLabel, 'no-hover', numbers)
}

/** The colours the chart wears, for the module that draws it while it is moved: see-through ones as they look on the panel. */
export function handInks(theme: Theme = 'dark', palette: Palette = PALETTES.classic): Inks {
  const th = THEMES[theme]
  const mix = (under: string, over: string, share: number): string =>
    '#' + [1, 3, 5].map(k => Math.round(parseInt(under.slice(k, k + 2), 16) * (1 - share) + parseInt(over.slice(k, k + 2), 16) * share).toString(16).padStart(2, '0')).join('')
  const [up, down, fan] = [hex(palette.up), hex(palette.down), hex(palette.fan)]
  const volume = theme === 'light' ? 0.13 : 0.22
  const band = mix(th.panel, fan, 0.18)
  return { bg: th.panel, grid: th.grid, text: th.text, bright: th.bright, cross: th.cross, up, down, volUp: mix(th.panel, up, volume), volDown: mix(th.panel, down, volume), band, bandIn: mix(band, fan, 0.34), upText: hex(palette.upText), downText: hex(palette.downText) }
}

/** The prices drawn right across the chart, the member's own first, each once: those the picture's scale makes room for. */
function flatPrices(input: DeskInput, orders: readonly OrderLine[], ink: { plain: string; up: string; down: string; zone: string; fib: string }): DrawnFlat[] {
  const got = new Map<number, string>()
  const add = (p: number | null | undefined, col: string): void => {
    if (typeof p === 'number' && Number.isFinite(p) && !got.has(p)) got.set(p, col)
  }
  const sides = (o: { entry: number; stops: readonly number[]; takes: readonly number[] }): void => {
    add(o.entry, ink.plain)
    for (const p of o.stops) add(p, ink.down)
    for (const p of o.takes) add(p, ink.up)
  }
  if (input.position) sides(input.position)
  for (const o of orders) add(o.price, TRADE_INK)
  const marks = input.marks ?? []
  for (const m of marks) if (m.kind === 'level') add(m.price, m.ink ?? ink.plain)
  for (const m of marks) if (m.kind === 'plan') sides({ entry: m.price, stops: m.stop === undefined ? [] : [m.stop], takes: m.take === undefined ? [] : [m.take] })
  for (const m of marks) if (m.kind === 'zone') for (const p of [m.price, m.price2]) add(p, ink.zone)
  for (const m of marks) if (m.kind === 'fib') for (const p of [m.price, m.price2]) add(p, ink.fib)
  return [...got].map(([p, col]) => ({ p, ink: col, tag: fmtMark(p) }))
}

export function deskSvgAt(input: DeskInput, interval: string, coin: string, fanLabel: string | null, detail: SvgDetail, numbers?: Partial<PictureNumbers>): string {
  const pal = input.palette ?? PALETTES.classic
  const isCb = pal === PALETTES.colorblind
  const inks = isCb ? INKS.colorblind : INKS.classic
  const th = THEMES[input.theme ?? 'dark']
  // The scale fits the longest price it shows; the range or the paths ahead take their room at the right.
  const { PITCH, VW, SCALE, plotRight, hasFan, ghost, fanW, plotW, hasGap, n } = plotOf(input)
  const BODY = Math.max(1, Math.round(PITCH * 0.7 * 10) / 10)
  const studies = input.studies ?? []
  const prices = studies.filter(s => s.pane === 'price')
  let PH = Math.max(160, Math.round(input.priceH ?? PRICE_H))
  const LH = Math.max(70, Math.round(input.lowerH ?? LOWER_H))
  const candles = input.candles.slice(-n)
  /** The first candle at least partly in view: moved by hand, one more is drawn left of the chart. */
  const v0 = hasGap ? Math.max(0, Math.min(candles.length - 1, Math.floor(candles.length - plotW / PITCH + 1e-6))) : 0
  const seen = v0 > 0 ? candles.slice(v0) : candles
  const cut = (s: Study) => tail(s, candles.length)
  // A line of Claude's own in a pane under the price that covers under a third of the candles shown (a running total
  // that starts near the right edge) would leave its pane nearly empty: its latest value goes in the legend instead.
  const isSparse = (s: Study) => s.id.startsWith('layer ') && (cut(s).series[0]?.values.filter(v => v !== null && v !== undefined && Number.isFinite(v)).length ?? 0) * 3 < candles.length
  const lowers = studies.filter(s => s.pane === 'lower' && !isSparse(s)).slice(0, 2)
  const sparse = studies.filter(s => s.pane === 'lower' && isSparse(s)).flatMap(s => {
    const v = (cut(s).series[0]?.values ?? []).filter((x): x is number => x !== null && x !== undefined && Number.isFinite(x)).at(-1)
    return v === undefined ? [] : [{ name: `${plainName(s)} ${fmtStudy(s, v, fmtPrice)}`, ink: s.ink ?? th.text, always: true }]
  })
  let H = svgHeight(lowers.length, PH, LH)
  // Compare: the other coin from its anchor candle, as a % line in its own ink.
  const cmp = input.compare ? compareStudy(input.compare.coin, input.candles, input.compare.candles, input.compare.from) : null
  const shownPrices = [...prices, ...(cmp ? [cmp] : [])].map(cut)
  // The legend has a band of its own over the candles, so it never sits on them. A saved chart's top row names the coin
  // and the candle's prices; in the desktop pane those come with the hovered time instead. Then the lines on the price
  // chart in plain words, side by side as they fit, each with room for its widest value so a hover never shifts them.
  const rowsY = (k: number) => 19 + 18 * k
  const hasHeadRow = !input.bare
  const legendText = (s: Study, i: number): string => {
    if (s.kind === 'supertrend') {
      const v = s.series[0]?.values[i]
      return v === null || v === undefined ? '…' : fmtStudy(s, v, fmtPrice)
    }
    const parts = s.series.map(se => se.values[i]).filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v))
    // A dim dot between values, so three numbers of one ink (the bands) do not run together.
    return parts.length === 0 ? '…' : parts.map(v => fmtStudy(s, v, fmtPrice)).join(' · ')
  }
  const valueW = (s: Study) => {
    let m = 1
    for (let i = 0; i < candles.length; i++) m = Math.max(m, legendText(s, i).length)
    return m * CH
  }
  const studyRows: { s: Study; name: string; x: number; y: number; nameW: number }[] = []
  let legendRows = hasHeadRow ? 1 : 0
  {
    let x = 6
    let row = legendRows
    // One name form for the whole legend: the short ones ("EMA 20") under 480 px, or when any whole name would not
    // fit the chart, so the names never mix the two forms.
    const isShort = VW < 480 || shownPrices.some(s => 14 + plainName(s).length * CH + 6 + valueW(s) > plotRight - 12)
    for (const s of shownPrices) {
      const vw = valueW(s)
      const name = isShort ? s.label : plainName(s)
      const nameW = 14 + name.length * CH + 6
      if (x > 6 && x + nameW + vw > plotRight - 8) {
        row++
        x = 6
      }
      studyRows.push({ s, name, x, y: rowsY(row), nameW })
      x += nameW + vw + 18
    }
    if (shownPrices.length > 0) legendRows = row + 1
    // One line a row (a narrow chart): the values line up in one column, after the widest name.
    if (studyRows.length > 1 && studyRows.every(r => r.x === 6)) {
      const widest = Math.max(...studyRows.map(r => r.nameW))
      if (studyRows.every(r => 6 + widest + valueW(r.s) <= plotRight - 8)) for (const r of studyRows) r.nameW = widest
    }
  }
  // Claude's pins and spans by name, after the lines (on a row of their own when the lines stack one a row): a swatch
  // and the name, no values, so they stay out of the value column and the hover. Only those drawn on these candles.
  const namedRows: { name: string; ink: string; x: number; y: number; isBare?: boolean; isWords?: boolean }[] = []
  // Each plan says how it went, in the plan's own words ("Plan, just a drawing · Neither reached yet"), its swatch in the
  // colour of what was reached first; wrapped to the chart's width rather than cut.
  const plans = (input.marks ?? []).filter(m => m.kind === 'plan')
  const planEntries = plans.map((m, k) => {
    const o = planOutcome(m, input.candles)
    // Started before the candles held (it counts from the moment drawn, else from its candle): how it went cannot be
    // told from these, and another interval holds another stretch, so it names one whose candles reach back to it.
    if (o.kind === 'old') return { name: `Plan from ${fmtMark(m.price)} · ${planOutcomeText(o, input.candles)}`, ink: th.bright, always: true, wrap: true }
    const ink = o.kind === 'stop' ? hex(pal.down) : o.kind === 'take' ? hex(pal.up) : th.bright
    // Under 480 px a short name, so the legend leaves the candles their room: "Plan 2 · 89,260 · reached take profit"
    // (chart_read says the rest: just a drawing, and when it was reached).
    if (VW < 480) {
      const head = `Plan${plans.length > 1 ? ` ${k + 1}` : ''} · ${fmtMark(m.price)}`
      const tails = o.kind === 'stop' ? [' · reached stop', ' · stop'] : o.kind === 'take' ? [' · reached take profit', ' · take profit'] : []
      // The longest form that stays on one row (a wrapped row could be cut off under the legend).
      const room = Math.max(8, Math.floor((plotRight - 28) / CH))
      return { name: [...tails.map(t => head + t), head].find(n => n.length <= room) ?? head, ink, always: true, wrap: true }
    }
    return { name: `Plan${plans.length > 1 ? ` from ${fmtMark(m.price)}` : ''}, just a drawing · ${planOutcomeText(o, input.candles)}`, ink, always: true, wrap: true }
  })
  // Under 480 px the position's stop, take profit and liquidation are prices on the price scale with no room for
  // words: the legend names each with its price.
  const pos = VW < 480 && !input.reveal ? input.position : undefined
  const sayPos = pos?.owner ? fillPrice : fmtPrice
  const orders = input.reveal ? [] : ordersShown(input.orders ?? [], input.candles.at(-1)?.c ?? 0)
  const posEntries = [
    ...(pos
      ? [{ name: [`${pos.owner ?? 'Your'} ${pos.side}`, ...(pos.stops.length > 0 ? [`stop ${pos.stops.map(sayPos).join(' and ')}`] : []), ...(pos.takes.length > 0 ? [`take profit ${pos.takes.map(sayPos).join(' and ')}`] : []), ...(pos.liquidation !== null ? [`liquidation ${fmtPrice(pos.liquidation)}`] : [])].join(' · '), ink: th.bright, always: true, wrap: true }].filter(e => e.name.includes(' · '))
      : []),
    ...(VW < 480 && orders.length > 0 ? [{ name: orders.length === 1 ? orderWords(orders[0] as OrderLine) : `Your orders: ${orders.map(o => `${o.side} ${fmtPrice(o.price)}`).join(' · ')}`, ink: TRADE_INK, always: true, wrap: true }] : []),
  ]
  // A chart with nothing on it says how to add something, in the pane's own words (the picker's label). A layer that
  // has nothing to show and says nothing (no marks, not the Lab's older layer) does not count.
  const isPlain = !!input.bare && !(hasGap && input.past) && studies.length === 0 && !cmp && (input.marks?.length ?? 0) === 0 && (input.named ?? []).every(e => !e.older && (e.marks?.length ?? 0) === 0) && !hasFan && !ghost && !input.position && orders.length === 0
  const plainEntries = isPlain ? [{ name: `Plain candles. Add lines with ${showPickerLabel(VW)}.`, ink: th.text, always: true, isWords: true }] : []
  if ((input.named?.length ?? 0) > 0 || sparse.length > 0 || planEntries.length > 0 || plainEntries.length > 0 || posEntries.length > 0) {
    const first = seen[0]
    const end = seen[seen.length - 1]
    const step = Math.max(1, candleStep(input.candles))
    // Where each is drawn (the candle its own interval puts it on), not its stored time.
    const isDrawn = (m: Mark) =>
      !!first && !!end && m.t !== undefined && (m.kind === 'pin' ? candleIndexAt(seen, m.drawT ?? m.t, step) >= 0 : m.kind === 'span' && m.t2 !== undefined && (m.drawT2 ?? m.t2) >= first.t && (m.drawT ?? m.t) < end.t + step)
    // A layer's own marks when given (two layers may share a colour), each still among those drawn (a crowded chart
    // drops some); else any pin or span of its colour.
    const drawn = (input.marks ?? []).filter(isDrawn)
    const keyOf = (m: Mark) => `${m.kind} ${m.t} ${m.ink ?? ''}`
    const keys = new Set(drawn.map(keyOf))
    /** A trade's span in view that starts left of it: its pin is off the chart, so the span alone says it is in view. */
    const startsLeft = (m: Mark) => m.kind === 'span' && !!m.trade && !!first && (m.drawT ?? m.t ?? 0) < first.t && keys.has(keyOf(m))
    const chartMs = candleStep(input.candles)
    const lastRow = studyRows[studyRows.length - 1]
    const isStacked = studyRows.length > 1 && studyRows.every(r => r.x === 6)
    let row = lastRow && !isStacked ? legendRows - 1 : legendRows
    let x = lastRow && !isStacked ? lastRow.x + lastRow.nameW + valueW(lastRow.s) + 18 : 6
    let usedRow = -1
    const entries: (NamedMarks & { always?: boolean; wrap?: boolean; isWords?: boolean })[] = [...plainEntries, ...sparse, ...(input.named ?? []), ...posEntries, ...planEntries]
    for (const e of entries) {
      if (e.wrap) {
        // On a row of its own, its words wrapped at spaces; the rows after the first line up under its words.
        const room = Math.max(8, Math.floor((plotRight - 28) / CH))
        const lines: string[] = []
        for (const w of e.name.split(' ')) {
          const prev = lines[lines.length - 1]
          if (prev !== undefined && prev.length + 1 + w.length <= room) lines[lines.length - 1] = `${prev} ${w}`
          else lines.push(w)
        }
        if (x > 6) row++
        let isCut = false
        lines.forEach((line, k) => {
          if (isCut || rowsY(row + k) + 9 > LEGEND + PH - 60) return void (isCut = true)
          namedRows.push({ name: line, ink: e.ink, x: 6, y: rowsY(row + k), ...(k > 0 ? { isBare: true } : {}) })
          usedRow = row + k
        })
        row = Math.max(row, usedRow + 1)
        x = 6
        continue
      }
      // A test's or the Swarm's trades none of which is in view still say they are there, and which button brings the
      // nearest one in, in the chart bar's own words: "Past test trades · none in view, press Earlier" (under 480 px
      // the button's arrow, "press ◀"). Not in practice: there the count is left out, so nothing tells what comes later.
      const isAlso = e.also?.some(m => keys.has(keyOf(m))) ?? false
      const isAway = (e.lab === 'trades' ? (e.of ?? 0) > 0 : e.hint === true) && (e.marks?.length ?? 0) > 0 && !isAlso && !e.marks?.some(m => keys.has(keyOf(m)))
      if (!e.always && !e.older && !isAway && !isAlso && !(e.marks ? e.marks.some(m => keys.has(keyOf(m))) : drawn.some(m => (m.ink ?? '') === e.ink))) continue
      // A test's trades say how many of them the chart shows: "Past test trades · 2 of 14 in view". A trade is in view
      // when its pin is (its entry), or its span runs into the chart from the left.
      const inSight = e.of !== undefined && e.marks ? e.marks.filter(m => (m.kind === 'pin' && keys.has(keyOf(m))) || startsLeft(m)).length : 0
      // A Lab layer made on another interval than the chart's says which, every layer the same way (" · 1h"); one
      // whose marks are all before the candles held says so instead of a count.
      const word = e.lab && e.step !== undefined && chartMs > 0 && e.step !== chartMs ? intervalWord(e.step) : ''
      const made = word ? ` · ${word}` : ''
      const away = isAway && first && end ? awayWord(e.marks ?? [], first.t, end.t + step) : null
      // All of them before these candles: said so, with the way to one where the pane lists them (`inMenu`: the Trades
      // menu above the chart).
      const olderForms = e.inMenu && !input.isFile ? [`${e.name}${made} · older than these candles, pick one in Trades`, `${e.name} · older, pick one in Trades`, `${e.name} · older, see Trades`, `${e.name} · older`] : [`${e.name}${made} · older than these candles`, `${e.name} · older`]
      // The chart the hand moves has no such button: the Trades menu brings one in.
      const awayForms = !away
        ? []
        : input.plain || input.isFile
          ? [...(e.inMenu && !input.isFile ? [`${e.name}${made} · none in view, pick one in Trades`, `${e.name} · none in view, pick one in Trades`] : [`${e.name}${made} · none in view`]), `${e.name} · none in view`]
          : [`${e.name}${made} · none in view, press ${pressWord(away, VW)}`, `${e.name} · none in view, press ${pressWord(away, VW)}`, `${e.name} · none, press ${pressWord(away, VW)}`, `${e.name} · press ${pressWord(away, VW)}`]
      const full = e.older
        ? (olderForms[0] as string)
        : away
          ? (awayForms[0] as string)
          : e.of !== undefined && e.of > 0
            ? `${e.name}${made} · ${inSight} of ${e.of} in view`
            : `${e.name}${made}`
      // A name wider than the chart is cut to fit, so it never reaches the price scale; the count goes first (the button
      // to press stays, the interval goes first).
      const room = Math.max(1, Math.floor((plotRight - 28) / CH))
      const said = away ? awayForms.find(f => f.length <= room) ?? full : e.older ? (olderForms.find(f => f.length <= room) ?? full) : full
      // The program's trades say whose the candles are instead of a count, in the longest words that fit.
      const plain = !e.older && !away && e.forms ? (e.forms.find(f => f.length <= room) ?? e.name) : said
      const name = plain.length <= room ? plain : e.name.slice(0, room)
      const w = 14 + name.length * CH
      if (x > 6 && x + w > plotRight - 8) {
        row++
        x = 6
      }
      // The candles keep their room under the legend (the price pane's top stops 60 px over its bottom): in a short,
      // crowded chart the names that would sit on them are left out.
      if (rowsY(row) + 9 > LEGEND + PH - 60) break
      namedRows.push({ name, ink: e.ink, x, y: rowsY(row), ...(e.isWords ? { isWords: true } : {}) })
      usedRow = row
      x += w + 18
    }
    if (usedRow >= 0) legendRows = usedRow + 1
  }
  /** Where the legend band ends and the candles begin. */
  const legendBottom = legendRows > 0 ? rowsY(legendRows - 1) + 9 : 8
  // A position's and a plan's price tags (16 px each) keep room under the legend, which stacks in a narrow chart: the
  // price pane grows rather than the tags covering one another. One plan counts: more plans than that crowd as before.
  const posTags = orders.length + (input.position && !input.reveal ? 1 + input.position.stops.length + input.position.takes.length + (input.position.liquidation !== null ? 1 : 0) : 0)
  const tagCount = posTags + Math.max(0, ...plans.map(m => 1 + (m.stop !== undefined ? 1 : 0) + (m.take !== undefined ? 1 : 0)))
  if (tagCount > 0 && legendBottom - LEGEND + TAG_ROOM + 16 * tagCount > PH) {
    PH = legendBottom - LEGEND + TAG_ROOM + 16 * tagCount
    H = svgHeight(lowers.length, PH, LH)
  }
  // Moved by hand, the module over the picture is a whole number of rows tall, and so is the picture.
  if (hasGap && H % 20 !== 0) {
    PH += 20 - (H % 20)
    H = svgHeight(lowers.length, PH, LH)
  }
  const cmpShown = shownPrices.find(s => s.pctOf !== undefined)
  const shownLowers = lowers.map(cut)
  const last = candles[candles.length - 1]
  const up = hex(pal.up)
  const down = hex(pal.down)
  const fanInk = hex(pal.fan)

  // Scale on the candles and the fan first; lines and levels near them widen it below. A long average far away never squashes the candles.
  let lo = Infinity
  let hi = -Infinity
  for (const c of seen) {
    lo = Math.min(lo, c.l)
    hi = Math.max(hi, c.h)
  }
  /** A line's values on the candles in view. */
  const inSight = (vs: readonly (number | null)[]) => (v0 > 0 ? vs.slice(v0) : vs)
  if (input.fan && last) {
    const [a, b] = fanRange(input.fan, last.c)
    lo = Math.min(lo, a)
    hi = Math.max(hi, b)
  }
  const gr = ghost && fanW > 0 ? ghostRange(ghost, input.candles) : null
  if (gr) {
    lo = Math.min(lo, gr[0])
    hi = Math.max(hi, gr[1])
  }
  // The Compare line counts in the scale, as on TradingView: both coins stay on screen.
  for (const v of inSight(cmpShown?.series[0]?.values ?? [])) {
    if (v === null || !Number.isFinite(v)) continue
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  // A level, zone or price line near the candles widens the scale to show it; one far away stays off the chart.
  if (Number.isFinite(lo)) {
    const reach = (hi - lo) * SCALE_REACH
    const [lo0, hi0] = [lo, hi]
    for (const s of shownPrices) {
      if (s.pctOf !== undefined) continue
      for (const se of s.series) for (const v of inSight(se.values)) {
        if (v === null || !Number.isFinite(v) || v < lo0 - reach || v > hi0 + reach) continue
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    }
    const t0 = seen[0]?.t ?? 0
    const t1 = seen[seen.length - 1]?.t ?? 0
    const s1 = Math.max(1, candleStep(input.candles))
    for (const m of input.marks ?? []) {
      // The picked trade's take profit and stop near the candles, when it is in view (where it is drawn): its zones show
      // whole. A trade made on shorter candles may start inside the last candle shown. The other trades never stretch
      // the scale, so the candles keep their height however many trades are in view.
      if (m.kind === 'span' && m.info && m.t !== undefined && m.t2 !== undefined && (m.drawT2 ?? m.t2) >= t0 && (m.drawT ?? m.t) < t1 + s1) {
        if (tradeKeyOf(m) === input.pickedKey) for (const p of levelsOf(m.info)) if (p !== null && p >= lo0 - reach && p <= hi0 + reach) {
          lo = Math.min(lo, p)
          hi = Math.max(hi, p)
        }
        continue
      }
      if (m.kind === 'note' || m.kind === 'pin' || m.kind === 'span') continue
      for (const p of m.kind === 'plan' ? [m.price, m.stop ?? m.price, m.take ?? m.price] : [m.price, m.price2 ?? m.price]) if (p >= lo - reach && p <= hi + reach) {
        lo = Math.min(lo, p)
        hi = Math.max(hi, p)
      }
    }
    for (const o of orders) if (o.price >= lo0 - reach && o.price <= hi0 + reach) {
      lo = Math.min(lo, o.price)
      hi = Math.max(hi, o.price)
    }
    // Moved by hand, the open position's prices count as any level does: the module that moves the chart fits so.
    if (hasGap && input.position) for (const p of [input.position.entry, ...input.position.stops, ...input.position.takes]) if (p >= lo - reach && p <= hi + reach) {
      lo = Math.min(lo, p)
      hi = Math.max(hi, p)
    }
  }
  if (!Number.isFinite(lo)) {
    lo = 0
    hi = 1
  }
  // Flat, or flat but for float noise: a plain range around the price.
  if (hi === lo || hi - lo <= Math.abs(hi) * 1e-9) {
    lo -= Math.abs(lo) * 0.001 || 1
    hi += Math.abs(hi) * 0.001 || 1
  }
  const pad = (hi - lo) * 0.06
  lo -= pad
  hi += pad
  if (input.range) [lo, hi] = [input.range.lo, input.range.hi]
  // The price pane's bottom stays put; its top moves under the legend band.
  const pBot = LEGEND + PH
  const pTop = Math.min(legendBottom, pBot - 60)
  const pH = pBot - pTop
  const Y = (p: number) => pTop + ((hi - p) / (hi - lo)) * pH
  const x0 = plotW - candles.length * PITCH
  const X = (i: number) => x0 + i * PITCH + PITCH / 2
  const bottom = H - TIME_H

  // Which ink each study wears: line studies take slots 1-4 in order, then 7 and 8; Supertrend wears 5 and 6.
  const inkOf = new Map<string, number>()
  let slot = 0
  for (const s of studies) if (s.kind !== 'supertrend') inkOf.set(s.id, INK_SLOTS[slot++ % INK_SLOTS.length] ?? 0)
  const ink = (s: Study) => s.ink ?? inks[inkOf.get(s.id) ?? 0] ?? inks[0]
  const isDashed = (s: Study) => !s.ink && !s.fill && s.series.length === 1 && (inkOf.get(s.id) === 2 || inkOf.get(s.id) === 3)
  // Candle length, and where the candles shown start among all of them: marks are placed by time.
  const stepMs = candleStep(input.candles)
  const off = input.candles.length - candles.length
  /**
   * Where a time falls, also off either edge: on its candle among all the candles (a trade starting left of the chart
   * keeps its place), as the candles and pins are placed, so a gap in the candles moves nothing; before the first
   * candle or after the last one, by time from that end (cut there by the pane's edge).
   */
  const xAt = (t: number): number => {
    const all = input.candles
    const first = all[0]
    const last = all[all.length - 1]
    const step = Math.max(1, stepMs)
    if (!first || !last) return X(0)
    if (t < first.t) return X(-off) - ((first.t - t) / step) * PITCH
    if (t >= last.t + step) return X(all.length - 1 - off) + ((t - last.t) / step) * PITCH
    return X(candleIndexAt(all, t, stepMs) - off)
  }
  /** The candles shown that a span from t to t2 covers, cut to the chart; null when it lies wholly off it. */
  const spanAt = (t: number, t2: number): [number, number] | null => {
    const first = candles[0]
    const end = candles[candles.length - 1]
    if (!first || !end || t2 < first.t || t >= end.t + Math.max(1, stepMs)) return null
    const a = t < first.t ? 0 : candleIndexAt(candles, t, stepMs)
    const b = t2 >= end.t + Math.max(1, stepMs) ? candles.length - 1 : candleIndexAt(candles, t2, stepMs)
    return a < 0 || b < a ? null : [a, b]
  }
  /** A time's candle among all the candles, to compare: before the first one, -Infinity; after the last one, Infinity. */
  const posOf = (t: number): number => {
    const j = candleIndexAt(input.candles, t, stepMs)
    return j >= 0 ? j : t < (input.candles[0]?.t ?? 0) ? -Infinity : Infinity
  }
  // ADX-like panes: the main line in the bright text color, +DI / -DI in the candle colors.
  const hasDi = (s: Study) => s.series.some(se => se.tone === 'up' || se.tone === 'down')
  const mainInk = (s: Study) => (hasDi(s) ? th.bright : ink(s))
  const seriesInk = (s: Study, se: Study['series'][number], v?: number): string => {
    const col = ink(s)
    if (se.style === 'hist') return (v ?? 0) >= 0 ? up : down
    if (se.tone === 'up') return up
    if (se.tone === 'down') return down
    if (se.tone === 'alt') return col === inks[3] ? inks[0] : inks[3]
    return mainInk(s)
  }
  /** The legend's values, each in its own line's color (Supertrend in the color of its side). */
  const legendSpans = (s: Study, i: number): string => {
    if (s.kind === 'supertrend') {
      const v = s.series[0]?.values[i]
      if (v === null || v === undefined) return `<tspan fill="${th.text}">…</tspan>`
      return `<tspan fill="${(s.side?.[i] ?? 1) === 1 ? inks[4] : inks[5]}">${esc(fmtStudy(s, v, fmtPrice))}</tspan>`
    }
    const parts = s.series
      .map(se => ({ se, v: se.values[i] }))
      .filter((x): x is { se: Study['series'][number]; v: number } => x.v !== null && x.v !== undefined && Number.isFinite(x.v))
    if (parts.length === 0) return `<tspan fill="${th.text}">…</tspan>`
    return parts.map(x => `<tspan fill="${seriesInk(s, x.se, x.v)}">${esc(fmtStudy(s, x.v, fmtPrice))}</tspan>`).join(`<tspan fill="${th.text}"> · </tspan>`)
  }

  const out: string[] = []
  // Fluid: as wide and tall as the frame, stretched to it; the pane draws it at about this size, so nothing looks stretched.
  const box = input.fluid ? 'width="100%" height="100%" preserveAspectRatio="none"' : `width="${VW}" height="${H}"`
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${H}" ${box} font-family="${SANS}" font-size="${FS}">`)
  out.push(
    `<style>text{font-variant-numeric:tabular-nums}.g{stroke:${th.grid};stroke-width:1}.t{fill:${th.text}}.b{fill:${th.bright}}.k{fill:${th.panel};fill-opacity:.86}.ko{fill:${th.panel}}` +
      `.h{display:none;pointer-events:none}.c:hover .h{display:inline}.c:hover~.def{display:none}.def{pointer-events:none}svg:has(.c:hover) .ta{opacity:.2}` +
      `.x{fill:none;stroke:${th.cross};stroke-dasharray:3 3}.hit{fill:${th.bright};fill-opacity:0}.c:hover .hit{fill-opacity:.05}.u{fill:${up};stroke:${up}}.d{fill:${down};stroke:${down}}` +
      `.xb{fill:${th.bright}}.h .xb{rx:3px}.xf{fill:${th.panel};font-weight:600}.m{text-anchor:middle}.ut{fill:${up}}.dt{fill:${down}}.q{font-size:12px}.q tspan{font-weight:600}` +
      `.ln{fill:none;stroke-width:1.5;stroke-linejoin:round}.r{pointer-events:none}svg:has(.c:hover) .rp{display:none}` +
      // The hovered candle's soft column and the fading time labels ease in and out, unless motion is reduced.
      `@media (prefers-reduced-motion:no-preference){.hit{transition:fill-opacity .12s}.ta{transition:opacity .12s}}</style>`,
  )
  out.push(`<clipPath id="pp"><rect x="0" y="${pTop}" width="${plotRight}" height="${pH}"/></clipPath>`)
  // Moved by hand, or with a price scale set by hand, candles run over the price pane's edges: cut there.
  const [cutIn, cutOut] = hasGap || input.range ? ['<g clip-path="url(#pp)">', '</g>'] : ['', '']
  const [lowIn, lowOut] = hasGap ? ['<g clip-path="url(#pl)">', '</g>'] : ['', '']
  if (hasGap && lowers.length > 0) out.push(`<clipPath id="pl"><rect x="0" y="${pBot}" width="${plotRight}" height="${H - TIME_H - pBot}"/></clipPath>`)
  out.push(`<rect width="${VW}" height="${H}" rx="8" fill="${th.panel}"/>`)

  // Grid: round prices across, round times down.
  /** Where each price label on the scale sits (its price's y), in the order drawn. */
  const scaleTicks: number[] = []
  /** Each price label of the scale with its place in `out`, drawn after the scale's tags are placed. */
  const axisLabels: { at: number; y: number; svg: string }[] = []
  const ticks = niceTicks(lo, hi, Math.max(5, Math.min(9, Math.round(pH / 48))))
  const tickStep = ticks.length > 1 ? (ticks[1] as number) - (ticks[0] as number) : Math.abs(hi - lo) || 1
  for (const p of ticks) {
    // A price too close to the chart's top or bottom edge would be cut by the pane under it: left out.
    if (Y(p) < pTop + 8 || Y(p) > pBot - 7) continue
    // Nor where the last price's tag sits on the scale, or the PAST tag over it.
    if ((!input.past && last && Math.abs(Y(p) - Y(last.c)) < 17) || (input.past && Y(p) < 36)) {
      out.push(`<line class="g" x1="0" x2="${plotRight}" y1="${f1(Y(p))}" y2="${f1(Y(p))}"/>`)
      continue
    }
    const y = f1(Y(p))
    // Each label in a group that knows its place (s0, s1…), so a hovered candle's price tag hides the ones it would sit on.
    // The label itself is filled in once the position's and plans' tags have their places on the scale (axisLabels):
    // one a tag sits on is left out, its grid line kept.
    out.push(`<line class="g" x1="0" x2="${plotRight}" y1="${y}" y2="${y}"/>`)
    axisLabels.push({ at: out.length, y: Y(p), svg: `<g class="s${scaleTicks.length}"><text class="t" x="${plotRight + 8}" y="${f1(Y(p) + 4.5)}">${esc(fmtTick(p, tickStep))}</text></g>` })
    out.push('')
    scaleTicks.push(Y(p))
  }
  const tt = timeTicks(candles, dateRoom(VW, seen.length * PITCH)).map(d => ({ ...d, x: X(d.i), text: tickLabel((candles[d.i] as Candle).t, interval, d.isDay, d.unit) }))
  // A label that would run past the chart's left edge or into the price scale keeps its grid line only, and so does one
  // that would touch another (a young coin, the start of practice).
  const clear = clearDates(tt.filter(d => d.x - (d.text.length * CH) / 2 >= 2 && d.x + (d.text.length * CH) / 2 <= plotRight - 2))
  for (const d of tt) {
    const { isDay, text: label } = d
    const x = f1(d.x)
    out.push(`<line class="g" x1="${x}" x2="${x}" y1="${pTop}" y2="${bottom}" stroke-opacity=".5"/>`)
    if (!clear.has(d)) continue
    // Faded while a candle is hovered, so the hovered time's tag reads alone, as on TradingView.
    out.push(`<text class="${isDay ? 'b' : 't'} ta" x="${x}" y="${H - 9}" text-anchor="middle">${esc(label)}</text>`)
  }
  out.push(`<line class="g" x1="${plotRight}" x2="${plotRight}" y1="0" y2="${bottom}"/><line class="g" x1="0" x2="${VW}" y1="${bottom}" y2="${bottom}"/>`)

  // Volume along the bottom of the price pane; softer on the light panel, where the same share reads heavier.
  let vmax = 0
  for (const c of seen) vmax = Math.max(vmax, c.v)
  /** Where the volume band starts: trades' zones are softer from there on, so the bars still read. */
  const volTop = vmax > 0 ? pBot - pH * 0.16 : pBot
  if (vmax > 0) {
    const vh = pH * 0.16
    const ups: string[] = []
    const downs: string[] = []
    candles.forEach((c, i) => {
      const h = (c.v / vmax) * vh
      if (h < 0.3) return
      ;(c.c >= c.o ? ups : downs).push(`M${f1(X(i) - BODY / 2)} ${f1(pBot - h)}h${BODY}v${f1(h)}h-${BODY}Z`)
    })
    const vo = input.theme === 'light' ? '.13' : '.22'
    out.push(`${cutIn}<path d="${ups.join('')}" fill="${up}" fill-opacity="${vo}"/><path d="${downs.join('')}" fill="${down}" fill-opacity="${vo}"/>${cutOut}`)
  }

  // Zones behind everything else in the price pane.
  const marks = input.marks ?? []
  const isLight = input.theme === 'light'
  // Marks stop where the DaviddTech+ range starts.
  const markEnd = hasFan ? Math.min(plotW, plotRight) : plotRight
  // Price tags for levels go on the scale, outside the price pane's clip.
  const tags: string[] = []
  out.push('<g clip-path="url(#pp)">')
  // Layer spans: a soft band across the price pane from the first candle to the last, its label at the top. A span
  // that runs off the chart keeps the part on it.
  for (const m of marks) if (m.kind === 'span' && !m.trade && m.t !== undefined && m.t2 !== undefined) {
    const at = spanAt(m.drawT ?? m.t, m.drawT2 ?? m.t2)
    if (!at) continue
    const [i1, i2] = at
    const x1 = X(i1) - PITCH / 2
    const x2 = X(i2) + PITCH / 2
    const sc = m.ink ?? inks[2]
    out.push(`<rect x="${f1(x1)}" y="${pTop}" width="${f1(Math.max(1, x2 - x1))}" height="${f1(pBot - pTop)}" fill="${sc}" fill-opacity="${isLight ? '.07' : '.09'}"/>`)
    if (m.label) out.push(`<text class="t" x="${f1(x1 + 4)}" y="${f1(pBot - 6)}" fill="${sc}" font-size="${FS_S}">${esc(m.label)}</text>`)
  }
  /** Zone names, drawn here under the candles (their place in `out`), once the places of the other tags are known. */
  const zoneNames: { at: number; text: string; y1: number; y2: number }[] = []
  for (const m of marks) if (m.kind === 'zone') {
    const y1 = Y(m.price2 ?? m.price)
    const y2 = Y(m.price)
    const zc = inks[1]
    out.push(`<rect x="0" y="${f1(y1)}" width="${markEnd}" height="${f1(Math.max(1, y2 - y1))}" fill="${zc}" fill-opacity="${isLight ? '.08' : '.1'}"/>`)
    out.push(`<path d="M0 ${f1(y1)}H${markEnd}M0 ${f1(y2)}H${markEnd}" stroke="${zc}" stroke-opacity=".35"/>`)
    zoneNames.push({ at: out.push('') - 1, text: `${m.label ? m.label + ' ' : ''}${fmtMark(m.price)}–${fmtMark(m.price2 ?? m.price)}`, y1, y2 })
  }
  out.push('</g>')

  // Price studies under the candles, clipped to the price pane. Two stacked fills turn muddy: a band wins.
  const hasBand = shownPrices.some(s => s.fill)
  out.push('<g clip-path="url(#pp)">')
  for (const s of shownPrices) {
    const col = ink(s)
    if (s.kind === 'supertrend') {
      const line = s.series[0]?.values ?? []
      const side = s.side ?? []
      for (const want of [1, -1] as const) {
        const vals = line.map((v, i) => (side[i] === want ? v : null))
        const closes = candles.map((c, i) => (side[i] === want ? c.c : null))
        const color = want === 1 ? inks[4] : inks[5]
        if (!hasBand) out.push(`<path d="${areaOf(vals, closes, X, Y)}" fill="${color}" fill-opacity=".06"/>`)
        out.push(`<path class="ln" d="${pathOf(vals, X, Y)}" stroke="${color}" stroke-width="2"/>`)
      }
      continue
    }
    if (s.fill) {
      const [a, b] = s.fill
      out.push(`<path d="${areaOf(s.series[a]?.values ?? [], s.series[b]?.values ?? [], X, Y)}" fill="${col}" fill-opacity="${isLight ? '.06' : '.08'}"/>`)
    }
    const dayBreak = s.kind === 'vwap' ? (i: number) => Math.floor((candles[i] as Candle).t / 86_400_000) !== Math.floor(((candles[i - 1] ?? candles[i]) as Candle).t / 86_400_000) : undefined
    s.series.forEach(se => {
      const isBasis = se.style === 'dash'
      const dash = isBasis ? ' stroke-dasharray="2 3" stroke-opacity=".7"' : isDashed(s) ? ' stroke-dasharray="5 3"' : ''
      const width = s.fill && !isBasis ? ' stroke-width="1"' : ''
      out.push(`<path class="ln" d="${pathOf(se.values, X, Y, dayBreak)}" stroke="${col}"${dash}${width}/>`)
    })
  }
  out.push('</g>')

  // The DaviddTech+ range to the right of the last candle, joined to it by a dot.
  if (input.fan && last && fanW > 0) {
    const fx = plotW
    const k = 24
    const pts = Array.from({ length: k + 1 }, (_, i) => fanAt(input.fan as Fan, last.c, i / k))
    const FX = (t: number) => f1(fx + t * (fanW - 6))
    if (cutIn) out.push(cutIn)
    const area = (a: 'p10' | 'p25', b: 'p90' | 'p75') =>
      pts.map(p => `${FX(p.x)},${f1(Y(p[b]))}`).join(' ') + ' ' + [...pts].reverse().map(p => `${FX(p.x)},${f1(Y(p[a]))}`).join(' ')
    out.push(`<line class="g" x1="${fx}" x2="${fx}" y1="${pTop}" y2="${pBot}"/>`)
    out.push(`<polygon points="${area('p10', 'p90')}" fill="${fanInk}" fill-opacity=".18"><title>80% range</title></polygon>`)
    out.push(`<polygon points="${area('p25', 'p75')}" fill="${fanInk}" fill-opacity=".34"><title>50% range</title></polygon>`)
    out.push(`<polyline points="${pts.map(p => `${FX(p.x)},${f1(Y(p.p50))}`).join(' ')}" fill="none" stroke="${fanInk}" stroke-opacity=".7"><title>middle path</title></polyline>`)
    out.push(`<circle cx="${f1(X(candles.length - 1))}" cy="${f1(Y(last.c))}" r="5" fill="${fanInk}" fill-opacity=".25"/><circle cx="${f1(X(candles.length - 1))}" cy="${f1(Y(last.c))}" r="2.5" fill="${fanInk}"/>`)
    // The whole label, smaller when the zone is narrow; just the horizon when even that does not fit.
    const fanText = fanLabel ? `DaviddTech+ · ${fanLabel}` : 'DaviddTech+ range'
    const room = Math.min(fanW, plotRight - fx) - 8
    // A narrow zone stacks the name over the horizon, so the range always says whose it is.
    const stacked = fanLabel !== null && fanText.length * CH_S > room && 'DaviddTech+'.length * CH_S <= room && fanLabel.length * CH_S <= room
    const [txt, size] = fanText.length * CH <= room ? [fanText, ''] : fanText.length * CH_S <= room ? [fanText, ` font-size="${FS_S}"`] : [(fanLabel ?? fanText).slice(0, Math.floor(room / CH_S)), ` font-size="${FS_S}"`]
    // The legend has its own band above, so the name sits at the zone's top.
    const fy = pTop + 15
    if (hasGap && (fanLabel ?? fanText).length * CH_S > room) {
      // Pulled mostly behind the price scale: no room for its name.
    } else if (stacked) {
      out.push(`<text class="t" x="${fx + 5}" y="${fy}" font-size="${FS_S}">DaviddTech+</text><text class="t" x="${fx + 5}" y="${fy + 14}" font-size="${FS_S}">${esc(fanLabel)}</text>`)
    } else out.push(`<text class="t" x="${fx + 5}" y="${fy}"${size}>${esc(txt)}</text>`)
    if (cutOut) out.push(cutOut)
  }

  // Paths ahead (moments like now): what came after each look-alike, thin, and their middle in the layer's ink.
  if (ghost && fanW > 0) {
    const anchor = input.candles[ghost.anchor] as Candle
    const ai = ghost.anchor - (input.candles.length - candles.length)
    const x0 = X(ai)
    const step = Math.max(1, Math.min(PITCH, (plotW + fanW - 8 - x0) / Math.max(1, ghost.median.length)))
    const pts = (p: readonly number[]) => [`${f1(x0)},${f1(Y(anchor.c))}`, ...p.map((v, s) => `${f1(x0 + (s + 1) * step)},${f1(Y(anchor.c * (1 + v)))}`)].join(' ')
    const ink = hex(ghost.ink)
    if (cutIn) out.push(cutIn)
    out.push(`<line class="g" x1="${plotW}" x2="${plotW}" y1="${pTop}" y2="${pBot}"/>`)
    out.push(`<g fill="none" stroke="${ink}" stroke-opacity=".3" stroke-width="1">${ghost.paths.map(p => `<polyline points="${pts(p)}"/>`).join('')}</g>`)
    out.push(`<polyline points="${pts(ghost.median)}" fill="none" stroke="${ink}" stroke-width="2" stroke-linejoin="round"><title>${esc(`middle of ${ghost.label}`)}</title></polyline>`)
    out.push(`<circle cx="${f1(x0)}" cy="${f1(Y(anchor.c))}" r="2.5" fill="${ink}"/>`)
    const room = Math.min(fanW, plotRight - plotW) - 8
    const txt = ghost.label.length * CH_S <= room ? ghost.label : 'look-alikes'.length * CH_S <= room ? 'look-alikes' : ''
    // Just over the highest path, so the name sits on what it names.
    // When the paths reach the top of the plot, the name goes under the lowest one instead.
    const all = [...ghost.median, ...ghost.paths.flat()]
    const above = Y(anchor.c * (1 + Math.max(...all))) - 6
    const ty = above >= pTop + 12 ? above : Math.min(pBot - 4, Y(anchor.c * (1 + Math.min(...all))) + 14)
    if (txt) out.push(`<text class="t" x="${plotW + 5}" y="${f1(ty)}" font-size="${FS_S}">${esc(txt)}</text>`)
    if (cutOut) out.push(cutOut)
  }

  // Candles: filled both ways (hollow up candles on the colorblind palette, a second cue beside the hue).
  const bodies = { u: [] as string[], d: [] as string[], uh: [] as string[] }
  const wicks = { u: [] as string[], d: [] as string[] }
  candles.forEach((c, i) => {
    const isUp = c.c >= c.o
    const x = X(i)
    const yt = Y(Math.max(c.o, c.c))
    const yb = Y(Math.min(c.o, c.c))
    wicks[isUp ? 'u' : 'd'].push(`M${f1(x)} ${f1(Y(c.h))}V${f1(Y(c.l))}`)
    const h = Math.max(1, yb - yt)
    const rect = `M${f1(x - BODY / 2)} ${f1(yt)}h${BODY}v${f1(h)}h-${BODY}Z`
    if (isUp && isCb && h > 3) bodies.uh.push(`M${f1(x - BODY / 2 + 0.75)} ${f1(yt + 0.75)}h${BODY - 1.5}v${f1(h - 1.5)}h-${BODY - 1.5}Z`)
    else bodies[isUp ? 'u' : 'd'].push(rect)
  })
  if (cutIn) out.push(cutIn)
  out.push(`<path d="${wicks.u.join('')}" stroke="${up}" fill="none"/><path d="${wicks.d.join('')}" stroke="${down}" fill="none"/>`)
  out.push(`<path d="${bodies.u.join('')}" fill="${up}"/><path d="${bodies.d.join('')}" fill="${down}"/>`)
  if (bodies.uh.length > 0) out.push(`<path d="${bodies.uh.join('')}" fill="${th.panel}" stroke="${up}" stroke-width="1.5"/>`)
  if (cutOut) out.push(cutOut)

  // Practice: the candle just guessed. A soft column on it, a short line at the close before it (higher or lower is
  // read against that line), and a ✓ or ✗ over it, or under it when there is no room above. Neutral ink only.
  if (input.reveal && candles.length >= 2) {
    const k = candles.length - 1
    const c = candles[k] as Candle
    const x = X(k)
    const yp = f1(Y((candles[k - 1] as Candle).c))
    out.push('<g class="rv" pointer-events="none">')
    out.push(`<rect x="${f1(x - PITCH / 2)}" y="${pTop}" width="${f1(PITCH)}" height="${pBot - pTop}" fill="${th.text}" fill-opacity=".13"/>`)
    out.push(`<line x1="${f1(X(k - 1) - PITCH / 2)}" x2="${f1(x + PITCH / 2)}" y1="${yp}" y2="${yp}" stroke="${th.text}" stroke-opacity=".6" stroke-width="1"/>`)
    if (input.reveal.mark !== 'flat') {
      // The room test the notes use: no room over the highest candle on the chart, so the mark goes under it.
      const y = Y(c.h) - 6
      const yb = Y(c.l) + 6
      const ty = y - 28 < pTop && yb + 28 <= pBot ? yb + 13 : Math.max(pTop + 14, y - 2)
      const glyph = input.reveal.mark === 'right' ? '✓' : '✗'
      out.push(`<text class="b m" x="${f1(x)}" y="${f1(ty)}" font-size="17" font-weight="700" stroke="${th.panel}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${glyph}</text>`)
    }
    out.push('</g>')
  }

  // Lab trades as the test picture draws one, one in focus and the rest quiet. A trade with its prices is placed by
  // time and price, so one that runs off either edge is cut there: a dashed line from the entry to the exit in the
  // result's colour (muted when it rounds to nothing), a hollow dot at the entry and a filled one at the exit. The
  // picked trade, or every trade when two or fewer are in view, also has its take profit and stop with
  // their zones (a hovered one's from 24 px wide) from the entry (with neither, the box from the entry to the exit), softer over the volume band, under
  // the lines; the other trades keep those for their hover (their readout's group, after the hover groups). With a
  // trade picked the others are drawn faded and it comes last at full strength, with its "Trade 9" tag. A trade that
  // went in and out inside one candle (made on shorter candles) is one upright stroke from its entry to its exit price
  // with the exit's dot. An older trade without its prices keeps the box between its entry and exit closes.
  const tradeMarks = marks.filter(m => m.kind === 'span' && m.trade && m.t !== undefined && m.t2 !== undefined)
  /** The candles shown a trade is drawn over (where its own interval puts it), or null when it lies off them. */
  const tradeSpan = (m: Mark): [number, number] | null => {
    const a = posOf((m.drawT ?? m.t) as number) - off
    const b = posOf((m.drawT2 ?? m.t2) as number) - off
    return b < 0 || a > candles.length - 1 ? null : [Math.max(0, a), Math.min(candles.length - 1, b)]
  }
  const infoTrades = tradeMarks.filter(m => m.info)
  const inView = infoTrades.filter(m => tradeSpan(m) !== null)
  const picked = input.pickedKey ? infoTrades.find(m => tradeKeyOf(m) === input.pickedKey) : undefined
  const isWhole = (m: Mark) => m === picked || inView.length <= 2
  /** A quiet trade's zones and lines, drawn in its readout's group, so they show while one of its candles is hovered. */
  const hoverShape = new Map<Mark, string>()
  /** The picked trade's "Trade 9" tag and the box its way from entry to exit runs in; placed once its readout is. */
  let pickTag: { x0: number; x1: number; y0: number; y1: number; svg: string } | null = null
  let pickPath: { x0: number; x1: number; y0: number; y1: number } | null = null
  if (tradeMarks.length > 0) {
    const fillOp = isLight ? '.12' : '.16'
    const quiet: string[] = []
    const focus: string[] = []
    /**
     * Where a fill is drawn: on the candle its time is in, wherever its price was (its words keep that). With that candle
     * not here (looking back, or before the first one held) no mark is drawn, but the way there is: for a play trade of
     * another exchange it heads for the nearest candle there is, not for a price no candle of this chart was at.
     */
    const fillY = (price: number, t: number, info: TradeInfo): number => {
      const all = input.candles
      const c = all[candleIndexAt(all, t, stepMs)] ?? (info.play?.on ? all[t < (all[0]?.t ?? 0) ? 0 : all.length - 1] : undefined)
      return Y(c ? onCandle(price, c) : price)
    }
    /** Trades of two lists in view (a test's and the Swarm's): each entry has the ring of its list's colour in the legend. */
    const isMixed = new Set(inView.filter(m => !m.info?.play).map(m => m.ink)).size > 1
    const isOneCandle = (m: Mark) => Number.isFinite(posOf((m.drawT ?? m.t) as number)) && posOf((m.drawT2 ?? m.t2) as number) <= posOf((m.drawT ?? m.t) as number)
    /** Play trades that went in and out inside one candle, by candle: from two on their one arrow says how many ("x5") and no stroke is drawn. */
    const playIn = new Map<number, number>()
    for (const m of infoTrades) if (m.info?.play && isOneCandle(m)) playIn.set(posOf((m.drawT ?? m.t) as number), (playIn.get(posOf((m.drawT ?? m.t) as number)) ?? 0) + 1)
    for (const m of tradeMarks) {
      const info = m.info
      const dst = m === picked ? focus : quiet
      // Where it is drawn: the candles the layer's own interval puts it on (drawT, drawT2), else its own times.
      const dT = (m.drawT ?? m.t) as number
      const dT2 = (m.drawT2 ?? m.t2) as number
      if (info) {
        const xIn = xAt(dT)
        const x2 = Math.max(xIn + 1, xAt(dT2))
        // With few candles there is empty space left of the first: a trade over before it is not drawn there, and one
        // that went in before it runs in from that candle's edge.
        const blankTo = off === 0 && X(0) > PITCH ? X(0) - PITCH / 2 : -Infinity
        if (x2 < blankTo) continue
        const x1 = Math.max(xIn, blankTo)
        if (x2 < -PITCH || x1 > plotRight + PITCH) continue
        // A dot belongs on a candle: one whose candle is left of the first shown is not drawn in the margin (the
        // zones, the levels and the line still run in from the left).
        const leftEdge = X(0) - PITCH / 2
        // Nor right of the last one: there is no candle for it to sit on (looking back, or not read yet).
        const rightEdge = X(candles.length - 1) + PITCH / 2
        const col = isFlat(info.ret) ? th.text : info.ret > 0 ? up : down
        const yFill = fillY(info.entry, dT, info)
        const yX = fillY(info.exit, dT2, info)
        const yE = xIn < x1 ? yFill + ((yX - yFill) * (x1 - xIn)) / (x2 - xIn) : yFill
        if (isOneCandle(m)) {
          if (x1 < leftEdge || x1 > rightEdge || (info.play && m !== picked && (playIn.get(posOf(dT)) ?? 0) > 1)) continue
          dst.push(`<line x1="${f1(x1)}" y1="${f1(yE)}" x2="${f1(x1)}" y2="${f1(yX)}" stroke="${col}" stroke-width="1.5"/><circle cx="${f1(x1)}" cy="${f1(yX)}" r="3" fill="${col}"/>`)
          continue
        }
        const [takeAt, stopAt] = levelsOf(info)
        const yIn = Y(info.entry)
        const shape: string[] = []
        // A zone goes to its own line, as TradingView's does: over the volume band softer, so the bars under it read.
        const box = (y: number, fill: string) => {
          const [lo, hi] = [Math.min(yIn, y), Math.max(yIn, y)]
          const mid = Math.max(lo, Math.min(hi, volTop))
          for (const [a, b, op] of [[lo, mid, fillOp], [mid, hi, isLight ? '.06' : '.08']] as const) if (b - a >= 1) shape.push(`<rect x="${f1(x1)}" y="${f1(a)}" width="${f1(x2 - x1)}" height="${f1(b - a)}" fill="${fill}" fill-opacity="${op}"/>`)
        }
        const level = (y: number, stroke: string, w: number) => shape.push(`<line x1="${f1(x1)}" x2="${f1(x2)}" y1="${f1(y)}" y2="${f1(y)}" stroke="${stroke}" stroke-width="${w}"/>`)
        // Its zones and its entry line stand at the true prices. A play trade filled outside these candles, on another
        // exchange, has none: they would float beside the candles, as its marks do not.
        const isAway = info.play !== undefined && (posOf(dT) < 0 || yFill !== yIn || yX !== Y(info.exit))
        // At rest also for a trade of a candle or two: a level without its zone would hang loose beside it.
        if (!isAway && (x2 - x1 >= 24 || isWhole(m))) {
          if (takeAt !== null) box(Y(takeAt), up)
          if (stopAt !== null) box(Y(stopAt), down)
          if (takeAt === null && stopAt === null) box(Y(info.exit), col)
        }
        if (takeAt !== null) level(Y(takeAt), up, 1.5)
        if (stopAt !== null) level(Y(stopAt), down, 1.5)
        if (!isAway) level(yIn, th.bright, 1)
        if (isWhole(m)) dst.push(...shape)
        else hoverShape.set(m, shape.join(''))
        dst.push(`<line x1="${f1(x1)}" y1="${f1(yE)}" x2="${f1(x2)}" y2="${f1(yX)}" stroke="${col}" stroke-width="1.5" stroke-dasharray="4 3"/>`)
        dst.push(`${xIn < leftEdge || x1 > rightEdge ? '' : `<circle cx="${f1(x1)}" cy="${f1(yE)}" r="3" fill="${th.panel}" stroke="${isMixed && m.ink ? m.ink : th.bright}" stroke-width="${isMixed ? 1.8 : 1.3}"/>`}${x2 < leftEdge || x2 > rightEdge ? '' : `<circle cx="${f1(x2)}" cy="${f1(yX)}" r="3" fill="${col}"/>`}`)
        if (m === picked) {
          // Its tag over the highest of what it draws, at its entry (under the lowest when there is no room over it).
          const ys = [yE, yX, ...(isWhole(m) ? [takeAt, stopAt].filter((p): p is number => p !== null).map(Y) : [])].filter(y => y >= pTop && y <= pBot)
          const words = `${info.play ? 'Play trade' : 'Trade'} ${info.no}`
          const w = textWidth(words, FS_S, true) + 12
          const top = Math.min(yE, yX, ...ys)
          // With no room over it (its zone runs off the top) the tag stays at the top of the pane over its entry: never
          // under the trade, where the readout at rest sits.
          const ty = Math.max(pTop + 2, top - 24)
          const tx = Math.max(4, Math.min(plotRight - 4 - w, x1 - w / 2))
          pickTag = { x0: tx, x1: tx + w, y0: ty, y1: ty + 16, svg: `<rect x="${f1(tx)}" y="${f1(ty)}" width="${f1(w)}" height="16" rx="8" fill="${th.bright}"/><text x="${f1(tx + 6)}" y="${f1(ty + 12)}" font-size="${FS_S}" font-weight="600" fill="${th.panel}">${esc(words)}</text>` }
          // Where its way from entry to exit runs, so its readout at rest keeps off it.
          pickPath = { x0: Math.max(0, x1) - 4, x1: Math.min(plotRight, x2) + 4, y0: Math.min(yE, yX) - 6, y1: Math.max(yE, yX) + 6 }
        }
        continue
      }
      // Placed among all the candles: a trade that starts left of the chart still runs from its own entry close, and
      // the pane's edge cuts it. One wholly off the chart is left out.
      const j1 = candleIndexAt(input.candles, dT, stepMs)
      const j2 = candleIndexAt(input.candles, dT2, stepMs)
      const end = input.candles[input.candles.length - 1]
      if (j1 >= 0 && j2 < 0 && end && dT2 >= end.t + Math.max(1, stepMs)) {
        // Its exit is right of the chart (looking back), so its close is not among these candles: it keeps the band,
        // cut at the chart's edge, as a trade the chart's edge cuts does.
        const at = spanAt(dT, dT2)
        if (!at) continue
        const bx1 = X(at[0]) - PITCH / 2
        const bx2 = X(at[1]) + PITCH / 2
        quiet.push(`<rect x="${f1(bx1)}" y="${pTop}" width="${f1(Math.max(1, bx2 - bx1))}" height="${f1(pBot - pTop)}" fill="${m.ink ?? inks[2]}" fill-opacity="${isLight ? '.07' : '.09'}"/>`)
        continue
      }
      if (j1 < 0 || j2 < 0 || j2 - off < 0) continue
      const x1 = X(j1 - off)
      const x2 = X(j2 - off)
      const y1 = Y((input.candles[j1] as Candle).c)
      const y2 = Y((input.candles[j2] as Candle).c)
      const col = m.trade === 'won' ? up : down
      quiet.push(`<rect x="${f1(x1)}" y="${f1(Math.min(y1, y2))}" width="${f1(Math.max(1, x2 - x1))}" height="${f1(Math.max(1, Math.abs(y2 - y1)))}" fill="${col}" fill-opacity="${fillOp}"/>`)
      quiet.push(`<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${col}" stroke-width="1.2" stroke-dasharray="3 2"/>`)
      quiet.push(`<circle cx="${f1(x1)}" cy="${f1(y1)}" r="2.6" fill="${th.panel}" stroke="${col}" stroke-width="1.3"/><circle cx="${f1(x2)}" cy="${f1(y2)}" r="2.6" fill="${col}"/>`)
    }
    out.push('<g clip-path="url(#pp)" pointer-events="none">')
    if (focus.length > 0 && quiet.length > 0) out.push('<g opacity=".5">', ...quiet, '</g>')
    else out.push(...quiet)
    out.push(...focus, '</g>')
  }
  // The member's open position, in the same look; never in practice. Plans (just a drawing) in that look too.
  const ti = textInks(input.theme ?? 'dark', pal)
  const frame: PositionFrame = {
    Y, xAt, markEnd, pTop, pBot, panel: th.panel, bright: th.bright, up, down, good: ti.good, bad: ti.bad, isLight,
    candleAt: t => {
      const i = candleIndexAt(candles, t, stepMs)
      const c = candles[i]
      return i < 0 || !c ? null : { x: X(i), c }
    },
  }
  // Under 480 px their tags go on the price scale, but for one label in the plot: the position's entry, else the
  // newest plan's. Wider, a plan whose tags would cover the newest candles (the last tenth, 12 at least) puts them there.
  const isNarrowTags = VW < 480
  const crowdX = X(Math.max(0, candles.length - Math.max(12, Math.ceil(candles.length / 10)))) - PITCH / 2
  // Resting orders far off the scale are left to the list of orders.
  const ordersIn = orders.filter(o => Y(o.price) >= pTop && Y(o.price) <= pBot)
  const posLook = !input.reveal && (input.position || ordersIn.length > 0) ? positionLook(input.position ?? NO_TRADE, frame, undefined, [], isNarrowTags ? { keepAnchor: true } : undefined, ordersIn) : null
  // Plans after it, each stepping around the tags drawn before it; with the position on the chart too, a plan's entry
  // says "Plan entry", so the two entries never read alike.
  const placed: TagBox[] = [...(posLook?.boxes ?? [])]
  const planLooks = plans.map((m, k) => {
    const o = planOutcome(m, input.candles)
    const tags = planTags(m)
    // A plan drawn now starts on the candle it was drawn in, on any interval (not the open of the longer candle it was
    // drawn on); one drawn at a time starts on that time's candle. Drawn after the newest candle held opened its
    // next one (that candle is not here yet): on the newest candle, never off the chart. Looking back, the chart ends
    // before the newest candle, so nothing is pulled onto it.
    const newest = input.past ? undefined : input.candles.at(-1)?.t
    const from = m.at !== undefined ? Math.max(m.t ?? 0, Math.min(m.at - 1, newest ?? m.at - 1)) : (m.given ?? m.t ?? null)
    const exit = (o.kind === 'stop' || o.kind === 'take') && o.t !== undefined ? { t: o.t, price: (o.kind === 'stop' ? m.stop : m.take) ?? m.price, isTake: o.kind === 'take' } : undefined
    const look = positionLook(
      { side: planSide(m), entry: m.price, stops: m.stop === undefined ? [] : [m.stop], takes: m.take === undefined ? [] : [m.take], liquidation: null, from },
      frame,
      { ...tags, entry: posLook ? tags.entry.replace(/^Entry/, 'Plan entry') : tags.entry, ...(exit ? { exit } : {}) },
      placed,
      isNarrowTags ? { keepAnchor: !posLook && k === plans.length - 1 } : { crowdX },
    )
    placed.push(...look.boxes)
    return look
  })
  for (const look of [...planLooks, ...(posLook ? [posLook] : [])]) if (look.under.length > 0) out.push('<g clip-path="url(#pp)" pointer-events="none">', ...look.under, '</g>')

  // Levels across the chart with their price on the scale, and notes above their candle.
  out.push('<g clip-path="url(#pp)">')
  const pinTexts: { t: number; x0: number; x1: number; y0: number; y1: number; svg: string; isTrade: boolean; isPicked?: boolean }[] = []
  /** The program's arrows (play money) with what each could say; their labels get a place once all the others have theirs. */
  const playPins: { m: Mark; t: number; own?: Mark; many: number; x: number; i: number; ly: number; py: number }[] = []
  // A Lab trade's own pin (on its entry's candle, in its layer's colour; the first pin there is the first trade there):
  // its arrow in a neutral ink, so it never reads as a win or a loss, and its result in the result's colour.
  const pinKey = (m: Mark) => `${posOf((m.drawT ?? m.t) as number)} ${m.ink ?? ''}`
  const tradesAtPin = new Map<string, Mark[]>()
  for (const m of infoTrades) tradesAtPin.set(pinKey(m), [...(tradesAtPin.get(pinKey(m)) ?? []), m])
  const pinsAt = new Map<string, number>()
  const resultInk = (ret: number) => (isFlat(ret) ? th.text : ret > 0 ? ti.good : ti.bad)
  /** The colours of the Lab's trades layers on this chart (a test's, the Swarm's). */
  const tradeInks = new Set((input.named ?? []).filter(e => e.lab === 'trades' && e.ink !== '').map(e => e.ink))
  /** Where the levels' own labels are, and the program's levels for the price scale. */
  const levelBoxes: { x0: number; x1: number; y0: number; y1: number }[] = []
  const playScale: ScaleTag[] = []
  /** Names of trend lines, and the places each may stand, best first: written after every other label has its place. */
  const trendNames: { text: string; w: number; spots: { x: number; y: number }[] }[] = []
  // Mark labels sit on the left edge. One that would cover another label or a tag of a plan or position moves past it,
  // else to its line's other side (`tops`, its own side first), and to the right end only after these and where the
  // legend stands: the newest candles are there. With every place taken it keeps its first.
  const tagBoxes = placed.map(b => ({ x0: b.x, x1: b.x + b.w, y0: b.y - 8, y1: b.y + 8 }))
  const spotOf = (w: number, h: number, tops: readonly number[], x0 = 4): { x: number; y: number } => {
    const right = Math.max(x0, markEnd - w - 4)
    const inWay = (x: number, y: number) => [...levelBoxes, ...tagBoxes].filter(b => b.x0 < x + w + 2 && x < b.x1 + 2 && y < b.y1 + 1 && y + h > b.y0 - 1)
    const isFree = (x: number, y: number) => (x === right || (y >= legendBottom && x + w <= markEnd)) && inWay(x, y).length === 0
    const rows = tops.filter(y => y >= pTop && y + h <= pBot)
    const all = [...rows.flatMap(y => [x0, Math.max(x0, ...inWay(x0, y).map(b => b.x1 + 6))].map(x => ({ x, y }))), ...rows.map(y => ({ x: right, y }))]
    const at = all.find(p => isFree(p.x, p.y)) ?? { x: x0, y: tops[0] ?? 0 }
    levelBoxes.push({ x0: at.x, x1: at.x + w, y0: at.y, y1: at.y + h })
    return at
  }
  for (const z of zoneNames) {
    if (z.y1 > pBot || z.y2 < pTop) continue
    // Inside its zone at the top, else just over or under it.
    const at = spotOf(z.text.length * CH, 15, [Math.max(z.y1, pTop) + 4, z.y1 - 17, z.y2 + 3], 6)
    out[z.at] = `<text class="b" x="${f1(at.x)}" y="${f1(at.y + 11)}" fill-opacity=".85">${esc(z.text)}</text>`
  }
  // Pins of a layer made on shorter candles than the chart's that land on one candle, pointing one way: one arrow
  // labelled with how many ("x3"), so they never pile up. Merged in the drawing only: each is still one trade elsewhere.
  const shorter = new Set((input.named ?? []).filter(e => e.step !== undefined && stepMs > 0 && e.step < stepMs).flatMap(e => (e.marks ?? []).filter(p => p.kind === 'pin').map(p => `${p.t} ${p.ink ?? ''}`)))
  const merged = new Map<Mark, { n: number; isLabelled: boolean; last: number }>()
  const mergedAway = new Set<Mark>()
  /** The program's own trades by the moment they went in: their arrows keep its colour and merge on any timeframe. */
  const playAt = new Map(infoTrades.filter(m => m.info?.play).map(m => [m.t as number, m] as const))
  for (const t of playAt.keys()) shorter.add(`${t} ${LIVE_INK}`)
  if (shorter.size > 0) {
    const heads = new Map<string, Mark>()
    for (const m of marks) {
      if (m.kind !== 'pin' || m.t === undefined || (m.dir !== 'up' && m.dir !== 'down') || !shorter.has(`${m.t} ${m.ink ?? ''}`)) continue
      const i = candleIndexAt(candles, m.drawT ?? m.t, stepMs)
      if (i < 0) continue
      const key = `${m.ink ?? ''} ${i} ${m.dir}`
      const head = heads.get(key)
      const group = head ? merged.get(head) : undefined
      if (!head || !group) {
        heads.set(key, m)
        merged.set(m, { n: 1, isLabelled: !!m.label, last: m.t })
        continue
      }
      group.n++
      group.last = Math.max(group.last, m.t)
      if (m.label) group.isLabelled = true
      mergedAway.add(m)
    }
  }
  for (const m of marks) {
    if (m.kind === 'level') {
      const y = Y(m.price)
      // The program's open trade beside the member's own position (openLevels): its colour, its price outlined on the scale.
      const isPlay = m.ink === LIVE_INK
      out.push(`<line x1="0" x2="${markEnd}" y1="${f1(y)}" y2="${f1(y)}" stroke="${isPlay ? LIVE_INK : th.bright}" stroke-opacity="${isPlay ? '.8' : '.45'}" stroke-dasharray="6 4"/>`)
      if (m.label) {
        const w = m.label.length * CH + 10
        const at = spotOf(w, 17, [y - 19, y + 2])
        out.push(`<rect class="k" x="${f1(at.x)}" y="${f1(at.y)}" width="${f1(w)}" height="17" rx="3"/><text class="b" x="${f1(at.x + 5)}" y="${f1(at.y + 13)}" fill-opacity=".9">${esc(m.label)}</text>`)
      }
      if (isPlay) playScale.push({ price: m.price, kind: 'play', isOwn: false })
      else if (y > pTop + 11 && y < pBot - 11)
        tags.push(`<rect x="${plotRight + 1}" y="${f1(y - 11)}" width="${SCALE - 3}" height="22" rx="3" fill="${th.bright}"/><text x="${plotRight + 7}" y="${f1(y + 4.5)}" font-weight="600" fill="${th.panel}">${esc(fmtMark(m.price))}</text>`)
    } else if (m.kind === 'trend' && m.t !== undefined && m.t2 !== undefined && m.price2 !== undefined && candles.length > 1) {
      // A ray through two candles, extended right like TradingView's trend line; points placed by time. Past a gap in
      // the candles (a market closed) a point keeps to its own candle: its candle's place plus how far into it.
      const first = candles[0] as Candle
      const step = (candles[1] as Candle).t - first.t || 1
      const xt = (t: number) => {
        const j = candleIndexAt(input.candles, t, stepMs)
        const c = input.candles[j]
        return c && c.t !== first.t + (j - off) * step ? xAt(t) + ((t - c.t) / Math.max(1, stepMs)) * PITCH : X(0) + ((t - first.t) / step) * PITCH
      }
      const x1 = xt(m.t)
      const x2 = xt(m.t2)
      if (x2 === x1) continue
      const y1 = Y(m.price)
      const y2 = Y(m.price2)
      const yEnd = y1 + ((y2 - y1) * (markEnd - x1)) / (x2 - x1)
      out.push(`<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(markEnd)}" y2="${f1(yEnd)}" stroke="${th.bright}" stroke-opacity=".8" stroke-width="1.5"/>`)
      out.push(`<circle cx="${f1(x1)}" cy="${f1(y1)}" r="2.5" fill="${th.bright}"/><circle cx="${f1(x2)}" cy="${f1(y2)}" r="2.5" fill="${th.bright}"/>`)
      if (m.label) {
        // The name stays in the plot: right of the second point when it fits, else left of it; a point off the chart
        // puts it where the line enters or leaves.
        const w = m.label.length * CH
        const ax = Math.max(4, Math.min(markEnd - 4, x2))
        const ay = y1 + ((y2 - y1) * (ax - x1)) / (x2 - x1)
        const [right, left] = [ax + 6, Math.max(4, ax - 6 - w)]
        const [near, far] = y2 > y1 ? [14, -6] : [-6, 14]
        const at = (x: number) => ay + ((y2 - y1) * (x + w / 2 - ax)) / (x2 - x1)
        const sides = right + w <= markEnd - 4 ? [right, left] : [left]
        trendNames.push({ text: m.label, w, spots: [...sides.map(x => ({ x, y: ay + near })), ...sides.map(x => ({ x, y: ay + far })), ...sides.map(x => ({ x, y: at(x) + (near > 0 ? 28 : -22) }))] })
      }
    } else if (m.kind === 'fib') {
      // TradingView's retracement levels across the chart, the 0.5-0.618 band tinted, each level named on the left.
      const lv = fibPrices(m)
      const gold = inks[0]
      const a = lv.find(x => x.r === 0.5)
      const b = lv.find(x => x.r === 0.618)
      if (a && b) out.push(`<rect x="0" y="${f1(Math.min(Y(a.price), Y(b.price)))}" width="${markEnd}" height="${f1(Math.abs(Y(a.price) - Y(b.price)))}" fill="${gold}" fill-opacity=".1"/>`)
      for (const x of lv) {
        const y = Y(x.price)
        if (y < pTop || y > pBot) continue
        const isEdge = x.r === 0 || x.r === 1
        out.push(`<line x1="0" x2="${markEnd}" y1="${f1(y)}" y2="${f1(y)}" stroke="${gold}" stroke-opacity="${isEdge ? '.7' : '.5'}"${isEdge ? '' : ' stroke-dasharray="3 3"'}/>`)
        // Above its line on the left; on the right end where the legend sits. A soft backing keeps it readable.
        const text = `${x.r} (${fmtPrice(x.price)})`
        const w = text.length * CH_S + 8
        const at = spotOf(w, 15, y - 15 < pTop ? [y + 3] : [y - 16, y + 3])
        out.push(`<rect class="k" x="${f1(at.x)}" y="${f1(at.y)}" width="${f1(w)}" height="15" rx="2"/><text class="t" x="${f1(at.x + 4)}" y="${f1(at.y + 11)}" font-size="${FS_S}">${esc(text)}</text>`)
      }
    } else if (m.kind === 'pin' && m.t !== undefined) {
      // A layer pin: an arrow under the candle pointing up, over it pointing down, or a dot at its price.
      const i = candleIndexAt(candles, m.drawT ?? m.t, stepMs)
      if (i < 0 || mergedAway.has(m)) continue
      const group = merged.get(m)
      const label = group && group.n > 1 ? (group.isLabelled ? `x${group.n}` : '') : m.label
      const c = candles[i] as Candle
      const x = X(i)
      const key = pinKey(m)
      const isPlay = m.ink === LIVE_INK
      const own = isPlay ? playAt.get(m.t) : tradesAtPin.get(key)?.[pinsAt.get(key) ?? 0]
      pinsAt.set(key, (pinsAt.get(key) ?? 0) + 1)
      // A Lab trade's pin the layer keeps without its prices (it keeps the newest 20 with them) still says its result
      // in the result's colour, as the newer ones do: read from its label ("+1.2%", "−0.3%"), the arrow in plain ink.
      const lone = !own && !(group && group.n > 1) && tradeInks.has(m.ink ?? '') ? /^([+−-])?(\d[\d.,]*)%$/.exec(m.label) : null
      const pc = (own && !isPlay) || lone ? th.text : (m.ink ?? th.bright)
      const lc = own?.info && !(group && group.n > 1) ? resultInk(own.info.ret) : lone ? (Number((lone[2] as string).replace(/,/g, '')) === 0 ? th.text : lone[1] === '+' || lone[1] === undefined ? ti.good : ti.bad) : (m.ink ?? th.bright)
      let ly: number
      let py: number
      // The member's own open position has its arrow on this candle too: the program's stands a row further out.
      const ownAt = isPlay && input.position && !input.position.owner && !input.reveal && input.position.from !== null ? candleIndexAt(candles, input.position.from, stepMs) : -1
      const step2 = ownAt === i && (input.position?.side === 'long') === (m.dir === 'up') ? 9 : 0
      if (m.dir === 'up') {
        const y = Y(c.l) + 5 + step2
        out.push(`<path d="M${f1(x)} ${f1(y)}l4 6h-8Z" fill="${pc}"/>`)
        ly = y + 16
        py = y + 3
      } else if (m.dir === 'down') {
        const y = Y(c.h) - 5 - step2
        out.push(`<path d="M${f1(x)} ${f1(y)}l4 -6h-8Z" fill="${pc}"/>`)
        ly = y - 9
        py = y - 3
      } else {
        const y = Y(isFillDot(m) ? onCandle(m.price, c) : m.price)
        out.push(`<circle cx="${f1(x)}" cy="${f1(y)}" r="3" fill="${pc}" stroke="${th.panel}" stroke-width="1"/>`)
        ly = y - 7
        py = y
      }
      if (isPlay) {
        playPins.push({ m, t: Math.max(m.t, group?.last ?? 0), ...(own ? { own } : {}), many: group?.n ?? 1, x, i, ly, py })
        continue
      }
      // A label that would run into the legend above or the volume below sits beside its pin instead, on its left
      // near the price scale; it never crosses the scale or the left edge, and a thin halo keeps it clear of wicks.
      if (label) {
        const w = label.length * CH_S
        // Where it would sit: under or over its arrow, else beside it. One that would cover a tag of the open position
        // or of a plan (the member's fill sits on the candle the position opened on) takes the first place clear of them:
        // beside its pin on the right, then on the left, then across the candle from its arrow (over the high for an
        // arrow under the low).
        const placeOf = (isBeside: boolean, left?: boolean) => {
          const isLeft = isBeside && (left ?? x + 7 + w > plotRight)
          const tx = isBeside ? (isLeft ? x - 7 : x + 7) : Math.min(plotRight - w / 2 - 2, Math.max(w / 2 + 2, x))
          const anchor = isBeside ? (isLeft ? 'end' : 'start') : 'middle'
          const ty = isBeside ? py + 3.5 : ly
          const x0 = anchor === 'middle' ? tx - w / 2 : anchor === 'end' ? tx - w : tx
          return { tx, anchor, ty, x0 }
        }
        const onTag = (p: { x0: number; ty: number }) => placed.some(b => p.x0 < b.x + b.w + 2 && p.x0 + w + 2 > b.x && p.ty - 10 < b.y + 8 && p.ty + 3 > b.y - 8)
        const first = placeOf(ly - 9 < pTop || ly > pBot)
        const across = { ...placeOf(false), ty: m.dir === 'up' ? Y(c.h) - 6 : m.dir === 'down' ? Y(c.l) + 14 : ly + 20 }
        const clear = onTag(first) ? [placeOf(true, false), placeOf(true, true), across].find(p => p.x0 >= 2 && p.x0 + w <= plotRight && p.ty - 10 >= pTop && p.ty + 3 <= pBot && !onTag(p)) : undefined
        const { tx, anchor, ty, x0 } = clear ?? first
        // A trade's result is drawn in its own colour, by its attribute alone: with the plain text class the picture's
        // style would win over the attribute wherever a style is read, and every result would read grey.
        const isResult = (!!own?.info && !(group && group.n > 1)) || !!lone
        // A trade's pin: one of its layer's trades runs over the candle it is drawn on, or it is a Lab trade's kept
        // without its prices (thinned and stepped aside for a readout as the others are).
        const isTrade = !!lone || tradeMarks.some(s => s.info && s.ink === m.ink && posOf((s.drawT ?? s.t) as number) <= i + off && i + off <= posOf((s.drawT2 ?? s.t2) as number))
        pinTexts.push({ t: m.t, x0, x1: x0 + w, y0: ty - 10, y1: ty + 3, isTrade, isPicked: !!own && own === picked, svg: `<text${isResult ? '' : ' class="t"'} x="${f1(tx)}" y="${f1(ty)}" fill="${lc}" font-size="${FS_S}" text-anchor="${anchor}" stroke="${th.panel}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(label)}</text>` })
      }
    } else if (m.kind === 'note' && m.t !== undefined) {
      // The candle that holds the note's time, so a note made on a shorter interval stays on its longer candle.
      // One put on a longer chart sits on the candle inside it that holds its price (noteAt, among all the candles).
      const i = candleIndexAt(candles, m.drawT ?? noteAt(m, input.candles, stepMs) ?? m.t, stepMs)
      if (i < 0) continue
      const c = candles[i] as Candle
      const x = X(i)
      const y = Y(c.h) - 6
      const w = m.label.length * CH + 10
      const lx = Math.max(2, Math.min(Math.min(plotW, plotRight) - w - 2, x - w / 2))
      const yb = Y(c.l) + 6
      if (y - 28 < pTop && yb + 28 <= pBot) {
        // No room over the candle (the highest on the chart): the note goes under it, pointing up at it.
        out.push(`<path d="M${f1(x - 4)} ${f1(yb + 7)}h8l-4 -6Z" fill="${th.bright}"/>`)
        out.push(`<rect x="${f1(lx)}" y="${f1(yb + 9)}" width="${f1(w)}" height="19" rx="3" fill="${th.bright}"/><text x="${f1(lx + 5)}" y="${f1(yb + 23)}" fill="${th.panel}">${esc(m.label)}</text>`)
        continue
      }
      // Over the candle; on a candle as tall as the pane, the label stays inside it.
      const top = Math.max(pTop, Math.min(pBot - 20, y - 28))
      out.push(`<path d="M${f1(x - 4)} ${f1(y - 7)}h8l-4 6Z" fill="${th.bright}"/>`)
      out.push(`<rect x="${f1(lx)}" y="${f1(top)}" width="${f1(w)}" height="19" rx="3" fill="${th.bright}"/><text x="${f1(lx + 5)}" y="${f1(top + 14)}" fill="${th.panel}">${esc(m.label)}</text>`)
    }
  }
  // A trend line's name goes where no level, zone or trade tag stands; with every place taken it keeps its first.
  for (const n of trendNames) {
    const box = (p: { x: number; y: number }) => ({ x0: p.x - 2, x1: p.x + n.w + 2, y0: p.y - 11, y1: p.y + 4 })
    const others = [...levelBoxes, ...placed.map(b => ({ x0: b.x, x1: b.x + b.w, y0: b.y - 8, y1: b.y + 8 }))]
    const isFree = (p: { x: number; y: number }) => p.y - 11 >= pTop && p.y + 4 <= pBot && !others.some(o => p.x - 2 < o.x1 && o.x0 < p.x + n.w + 2 && p.y - 11 < o.y1 && o.y0 < p.y + 4)
    const at = n.spots.find(isFree) ?? n.spots[0]
    if (!at) continue
    levelBoxes.push(box(at))
    out.push(`<text class="b" x="${f1(at.x)}" y="${f1(at.y)}" fill-opacity=".85">${esc(n.text)}</text>`)
  }
  // Lab trades' pin labels that would run into one another (close trades in a narrow chart): the picked trade's keeps
  // its label, then the newest; every pin keeps its arrow, and the hover still has each trade's result. Other pins keep
  // every label.
  const keptPins = pinTexts.filter(p => !p.isTrade)
  // The program's: the newest three closed ones in view say their fills and result, the picked one too, the open one its fill;
  // the others keep their arrow, and their hover says the rest. Each takes the first place clear of every tag and
  // label, off the candles before on them, in whole words before in few; with no place at all it keeps its arrow.
  if (playPins.length > 0) {
    const pickedPin = playPins.find(p => p.many === 1 && !!p.own && p.own === picked)
    const isStillOpen = (p: (typeof playPins)[number]) => !p.own && p.many === 1
    const newestPins = [...playPins.filter(p => isStillOpen(p) && p.m.label !== ''), ...playPins.filter(p => !isStillOpen(p)).sort((a, b) => b.t - a.t).slice(0, 3)]
    type Spot = { x0: number; x1: number; y0: number; y1: number }
    const hits = (a: Spot, b: Spot) => a.x0 < b.x1 + 2 && b.x0 < a.x1 + 2 && a.y0 < b.y1 + 1 && b.y0 < a.y1 + 1
    // The picked trade's tag is drawn over everything: the labels keep off it, its own trade's too.
    const solid: Spot[] = [...placed.map(b => ({ x0: b.x, x1: b.x + b.w, y0: b.y - 8, y1: b.y + 8 })), ...levelBoxes, ...(pickTag ? [pickTag as Spot] : [])]
    /** The candles with a trade's dot: one at the end of the wick stands out 4 px. */
    const dotted = new Set(infoTrades.flatMap(m => [(m.drawT ?? m.t) as number, (m.drawT2 ?? m.t2) as number]).map(t => posOf(t) - off))
    const isOnCandles = (s: Spot) => {
      for (let i = Math.max(0, Math.floor((s.x0 - X(0)) / PITCH)); i <= Math.min(candles.length - 1, Math.ceil((s.x1 - X(0)) / PITCH)); i++) {
        const c = candles[i] as Candle
        const more = dotted.has(i) ? 4 : 0
        if (Math.abs(X(i) - Math.max(s.x0, Math.min(s.x1, X(i)))) < 1 && Y(c.h) - more < s.y1 && Y(c.l) + more > s.y0) return true
      }
      return false
    }
    // Lines across the chart (orders, levels, an open trade's prices): a label keeps off them where it can.
    const lineYs = [...ordersIn.map(o => o.price), ...marks.filter(m => m.kind === 'level').map(m => m.price), ...(input.position && !input.reveal ? [input.position.entry, ...input.position.stops, ...input.position.takes] : [])].map(Y)
    const isClean = (s: Spot) => !isOnCandles(s) && !lineYs.some(y => y > s.y0 + 1 && y < s.y1 + 1)
    /** The open trade's entry is said by its line's own tag, so its arrow says it again only where there is clear room. */
    const isEntrySaid = !input.reveal && (!!input.position?.owner || playScale.length > 0)
    for (const p of [...(pickedPin ? [pickedPin] : []), ...newestPins.filter(q => q !== pickedPin)]) {
      const c = candles[p.i] as Candle
      const down = p.m.dir === 'down'
      const texts = p.many > 1 ? [`x${p.many}`] : p.m.short && p.m.short !== p.m.label ? [p.m.label, p.m.short] : [p.m.label]
      const out1 = down ? -14 : 14
      // Across the candle from its arrow, but for a count and for a candle with an arrow of the other kind there: it would read as that one's.
      const across = p.many > 1 || playPins.some(o => o !== p && o.i === p.i) ? null : down ? Y(c.l) + 15 : Y(c.h) - 8
      /** A label's place: under or over its arrow (or further out), or beside it, always touching the arrow's own column or next to it. */
      const spotsOf = (text: string, rows: readonly number[], isBeside: boolean) => {
        const w = textWidth(text, FS_S, false) + 2
        const mid = Math.min(plotRight - 2 - w, Math.max(2, p.x - w / 2))
        return [...(isBeside ? [{ x0: p.x + 7, ty: p.py + 3.5 }, { x0: p.x - 7 - w, ty: p.py + 3.5 }] : []), ...rows.map(ty => ({ x0: mid, ty }))].map(({ x0, ty }) => ({ text, x0, x1: x0 + w, y0: ty - 10, y1: ty + 3, ty }))
      }
      // In whole words near its arrow, then further out, then in few words. The fills' true prices are worth the room.
      const spots = texts.flatMap(text => [...spotsOf(text, [p.ly], false), ...spotsOf(text, [], true), ...spotsOf(text, [...(across === null ? [] : [across]), p.ly + out1, p.ly + 2 * out1, ...(across === null ? [] : [across - out1])], false)])
      const free = spots.filter(s => s.x0 >= 2 && s.x1 <= plotRight - 1 && s.y0 >= pTop && s.y1 <= pBot && ![...solid, ...keptPins].some(o => hits(s, o)) && !playPins.some(o => o !== p && hits(s, { x0: o.x - 4, x1: o.x + 4, y0: o.py - 3, y1: o.py + 3 })))
      // With no clean place, the few words over a candle or a line: their halo keeps them readable, and the hover has the
      // rest. An open trade without lines of its own has no other place for its fill: that is said whole wherever there is any room.
      const s = (isStillOpen(p) && !isEntrySaid ? (free.find(q => q.text === texts[0] && isClean(q)) ?? free.find(q => q.text === texts[0])) : free.find(isClean)) ?? free.find(q => q.text === texts.at(-1)) ?? free[0]
      if (!s) continue
      // The result in its own colour, the fills before it in plain ink.
      const ret = p.own?.info && p.many === 1 ? p.own.info.ret : null
      const cut = ret === null ? -1 : s.text.lastIndexOf(' · ')
      const said = ret === null ? esc(s.text) : `${esc(s.text.slice(0, cut < 0 ? 0 : cut + 3))}<tspan fill="${resultInk(ret)}">${esc(s.text.slice(cut < 0 ? 0 : cut + 3))}</tspan>`
      const pin = { t: p.t, x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1, isTrade: true, isPicked: p === pickedPin, svg: `<text x="${f1((s.x0 + s.x1) / 2)}" y="${f1(s.ty)}" fill="${th.bright}" font-size="${FS_S}" text-anchor="middle" stroke="${th.panel}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${said}</text>` }
      pinTexts.push(pin)
      keptPins.push(pin)
    }
  }
  const isPlaced = new Set(keptPins)
  for (const p of pinTexts.filter(q => q.isTrade && !isPlaced.has(q)).sort((a, b) => Number(!!b.isPicked) - Number(!!a.isPicked) || b.t - a.t)) if (p.isPicked || keptPins.every(k => p.x1 + 2 < k.x0 || p.x0 > k.x1 + 2 || p.y1 + 1 < k.y0 || p.y0 > k.y1 + 1)) keptPins.push(p)
  const isKept = new Set(keptPins)
  // Drawn once the picked trade's readout has its place (pinLabelsAt): a label under that readout is left out.
  const pinLabelsAt = out.length
  out.push('')
  out.push('</g>')
  // The picked trade's "Trade 9" tag, over everything in the plot; left out where its readout at rest would cover it.
  const pickTagAt = out.length
  out.push('')
  out.push(...tags)
  // Prices of the position and plans on the price scale, apart by 16 px and in the order of their prices (one off the
  // scale pinned at its edge with an arrow): the member's own filled in its colour, the entry in ink; a plan's (a
  // drawing only) outlined on the panel. The last price's tag (22 px tall) keeps its place and the others are spread
  // around it: those over the last price above its tag, those under it below. When they cannot all fit that way (a
  // short chart with a position and plans), the plans give way, the member's own prices stay: first the plans' stops
  // and take profits go (each plan keeps its entry), then the plans' entries; chart_read has every price.
  type OnScale = ScaleTag & { y: number; arrow: 'up' | 'down' | undefined; isPlan: boolean }
  const scaleTags: OnScale[] = [...(posLook?.scale ?? []).map(t => ({ ...t, isPlan: false })), ...playScale.map(t => ({ ...t, isPlan: false })), ...planLooks.flatMap(l => l.scale.map(t => ({ ...t, isPlan: true })))].map(t => {
    const y = Y(t.price)
    return { ...t, y, arrow: y < pTop ? ('up' as const) : y > pBot ? ('down' as const) : undefined }
  })
  const lastY = !input.past && last ? Y(last.c) : null
  const [sTop, sBot] = [pTop + 9, pBot - 9]
  /** Tags 16 px apart that fit between two heights. */
  const roomFor = (a: number, b: number) => (b < a ? 0 : Math.floor((b - a) / 16) + 1)
  const placeScale = (ts: readonly OnScale[]): OnScale[] | null => {
    if (lastY === null || lastY < pTop || lastY > pBot) return ts.length <= roomFor(sTop, sBot) ? spreadTags(ts, 16, sTop, sBot, true) : null
    // Whole pixels, half a pixel clear of the last price's tag.
    const [upTo, downFrom] = [Math.floor(lastY - 19.5), Math.ceil(lastY + 19.5)]
    const [above, below] = [ts.filter(t => t.y <= lastY), ts.filter(t => t.y > lastY)]
    if (above.length > roomFor(sTop, upTo) || below.length > roomFor(downFrom, sBot)) return null
    return [...spreadTags(above, 16, sTop, upTo, true), ...spreadTags(below, 16, downFrom, sBot, true)]
  }
  const spreadScale =
    placeScale(scaleTags) ??
    placeScale(scaleTags.filter(t => !t.isPlan || t.kind === 'entry')) ??
    placeScale(scaleTags.filter(t => !t.isPlan)) ??
    // No room even for the member's own: spread as they are (the last price's tag then covers part of one).
    spreadTags(scaleTags.filter(t => !t.isPlan), 16, sTop, sBot, true)
  // The scale's own numbers step aside for a tag (and never show through one).
  for (const l of axisLabels) if (spreadScale.every(t => Math.abs(Math.round(t.y) - l.y) >= 12)) out[l.at] = l.svg
  for (const t of spreadScale) {
    const ink = t.kind === 'order' ? TRADE_INK : t.kind === 'play' ? LIVE_INK : t.kind === 'entry' ? th.bright : t.kind === 'take' ? up : down
    const word = t.kind === 'order' ? (isLight ? ORDER_TEXT.light : ORDER_TEXT.dark) : t.kind === 'play' ? th.bright : t.isOwn ? (t.kind === 'entry' ? th.panel : hex(t.kind === 'take' ? pal.upText : pal.downText)) : t.kind === 'entry' ? th.bright : t.kind === 'take' ? ti.good : ti.bad
    const x = plotRight + 1
    // Whole pixels, so tags 16 apart never round closer.
    const ty = Math.round(t.y)
    out.push(t.isOwn ? `<rect x="${x}" y="${ty - 8}" width="${SCALE - 3}" height="16" rx="3" fill="${ink}"/>` : `<rect class="ko" x="${x}" y="${ty - 8}" width="${SCALE - 3}" height="16" rx="3" stroke="${ink}"/>`)
    if (t.arrow) out.push(t.arrow === 'up' ? `<path d="M${x + 8} ${ty - 4}l4 7h-8Z" fill="${word}"/>` : `<path d="M${x + 8} ${ty + 4}l4 -7h-8Z" fill="${word}"/>`)
    out.push(`<text x="${x + 5 + (t.arrow ? 10 : 0)}" y="${ty + 4}" font-size="${FS_S}" fill="${word}"${t.isOwn || t.kind === 'entry' ? ' font-weight="600"' : ''}>${esc(t.isPlay || t.kind === 'play' ? fillPrice(t.price) : fmtPrice(t.price))}</text>`)
  }
  for (const look of [...planLooks, ...(posLook ? [posLook] : [])]) if (look.over.length > 0) out.push('<g pointer-events="none">', ...look.over, '</g>')

  // Last price: a dotted line and its tag on the scale, the interval under it. Looking back there is none: a muted
  // PAST tag sits at the top of the scale instead.
  if (input.past) out.push(`<rect x="${plotRight + 4}" y="6" width="${SCALE - 9}" height="22" rx="4" fill="${th.grid}"/><text class="t m" x="${f1(plotRight + 4 + (SCALE - 9) / 2)}" y="21" font-size="12" font-weight="600">PAST</text>`)
  else if (last && !(input.range && (last.c < lo || last.c > hi))) {
    const y = Y(last.c)
    const col = last.c >= last.o ? up : down
    const txt = hex(last.c >= last.o ? pal.upText : pal.downText)
    out.push(`<line x1="0" x2="${plotRight}" y1="${f1(y)}" y2="${f1(y)}" stroke="${col}" stroke-opacity=".8" stroke-dasharray="1 3"/>`)
    out.push(`<rect x="${plotRight + 1}" y="${f1(y - 11)}" width="${SCALE - 3}" height="22" rx="3" fill="${col}"/><text x="${plotRight + 7}" y="${f1(y + 4.5)}" font-weight="600" fill="${txt}">${esc(fmtPrice(last.c))}</text>`)
    // Live: a still dot at the last close with a ring that swells and fades every 2.4 s. The ring is hidden unless
    // it animates, so wherever motion is off (or reduced) only the still dot shows.
    const lx = X(candles.length - 1)
    if (input.live && lx <= plotRight) {
      out.push(`<style>@keyframes lp{0%{opacity:.7;transform:scale(1)}70%,100%{opacity:0;transform:scale(3.2)}}.lp{opacity:0;transform-box:fill-box;transform-origin:center;animation:lp 2.4s ease-out infinite}@media (prefers-reduced-motion:reduce){.lp{animation:none}}</style>`)
      out.push(`<g pointer-events="none"><circle class="lp" cx="${f1(lx)}" cy="${f1(y)}" r="3" fill="none" stroke="${col}" stroke-width="1.5"/><circle cx="${f1(lx)}" cy="${f1(y)}" r="2.6" fill="${col}" stroke="${th.panel}" stroke-width="1"/></g>`)
    }
  }

  // Lower panes.
  const panes = shownLowers.map((s, k) => lowerPane(s, pBot + LH * k, LH, v0))
  for (const p of panes) {
    const s = p.study
    const col = ink(s)
    out.push(`<line class="g" x1="0" x2="${VW}" y1="${p.y0}" y2="${p.y0}"/>`)
    // A short pane keeps the outer labels and drops a middle one that would touch them.
    const order = p.labels.length > 2 ? [p.labels[0], p.labels[p.labels.length - 1], ...p.labels.slice(1, -1)] : p.labels
    const keep: { v: number; text: string }[] = []
    for (const l of order) if (l && keep.every(k => Math.abs(p.Y(k.v) - p.Y(l.v)) >= 14)) keep.push(l)
    for (const l of keep) out.push(`<text class="t" x="${plotRight + 8}" y="${f1(p.Y(l.v) + 4.5)}">${esc(l.text)}</text>`)
    const levels = s.scale && Number.isFinite(s.scale.min) ? [...s.scale.levels].sort((a, b) => a - b) : []
    if (levels.length >= 2) {
      // The band between the outer levels (RSI 30-70, Stoch 20-80), dashed edges, a dotted middle.
      const top = levels[levels.length - 1] as number
      const bot = levels[0] as number
      out.push(`<rect x="0" y="${f1(p.Y(top))}" width="${plotRight}" height="${f1(p.Y(bot) - p.Y(top))}" fill="${col}" fill-opacity=".06"/>`)
      for (const v of levels) {
        const isEdge = v === top || v === bot
        out.push(`<line x1="0" x2="${plotRight}" y1="${f1(p.Y(v))}" y2="${f1(p.Y(v))}" stroke="${th.text}" stroke-opacity="${isEdge ? '.5' : '.35'}" stroke-dasharray="${isEdge ? '4 3' : '1 3'}"/>`)
      }
    }
    if (!(s.scale && Number.isFinite(s.scale.min)) && s.kind !== 'macd')
      for (const v of s.scale?.levels ?? []) if (v > p.lo && v < p.hi) out.push(`<line x1="0" x2="${plotRight}" y1="${f1(p.Y(v))}" y2="${f1(p.Y(v))}" stroke="${th.text}" stroke-opacity=".35" stroke-dasharray="1 3"/>`)
    if (s.kind === 'macd') out.push(`<line x1="0" x2="${plotRight}" y1="${f1(p.Y(0))}" y2="${f1(p.Y(0))}" stroke="${th.text}" stroke-opacity=".4"/>`)
    if (lowIn) out.push(lowIn)
    s.series.forEach((se, si) => {
      if (se.style === 'hist') {
        const parts: Record<string, string[]> = { ua: [], ub: [], da: [], db: [] }
        se.values.forEach((v, i) => {
          if (v === null || v === undefined) return
          const prev = se.values[i - 1]
          const isGrowing = prev === null || prev === undefined ? true : v >= 0 ? v >= prev : v <= prev
          const y0 = p.Y(0)
          const y1 = p.Y(v)
          const key = (v >= 0 ? 'u' : 'd') + (isGrowing ? 'a' : 'b')
          parts[key]?.push(`M${f1(X(i) - BODY / 2)} ${f1(Math.min(y0, y1))}h${BODY}v${f1(Math.max(0.5, Math.abs(y1 - y0)))}h-${BODY}Z`)
        })
        out.push(`<path d="${parts.ua?.join('')}" fill="${up}" fill-opacity=".75"/><path d="${parts.ub?.join('')}" fill="${up}" fill-opacity=".35"/>`)
        out.push(`<path d="${parts.da?.join('')}" fill="${down}" fill-opacity=".75"/><path d="${parts.db?.join('')}" fill="${down}" fill-opacity=".35"/>`)
        return
      }
      // A second line keeps apart: +DI / -DI in the candle colors, MACD avg and %D in another ink, dashed.
      const stroke = seriesInk(s, se)
      const isDi = se.tone === 'up' || se.tone === 'down'
      const isMainOfDi = !se.tone && hasDi(s)
      const extra = se.tone === 'alt' ? ' stroke-dasharray="4 3"' : isDi ? ' stroke-width="1" stroke-opacity=".7"' : isMainOfDi ? ' stroke-width="1.5"' : ''
      out.push(`<path class="ln" d="${pathOf(se.values, X, p.Y)}" stroke="${stroke}"${extra}/>`)
    })
    if (lowOut) out.push(lowOut)
  }

  // The legend: what each entry says never moves; the values follow the hovered candle, else the cursor.
  const paneRows = panes.map(p => {
    const long = plainName(p.study)
    // A name too wide for the pane keeps its short form ("MACD 12 26 9"), so its values stay in view; under 480 px
    // every name is short, as the legend over the price.
    const name = VW < 480 || 6 + 14 + long.length * CH + 6 + valueW(p.study) > plotRight - 4 ? p.study.label : long
    return { s: p.study, name, x: 6, y: p.y0 + 16, nameW: 14 + name.length * CH + 6 }
  })
  if (numbers) {
    const line = (s: Study, name: string, pane: 0 | 1 | 2): DrawnLine => ({
      id: s.id, name, pane, inks: s.series.map(se => (pane === 0 ? ink(s) : seriesInk(s, se))), isHist: s.series.map(se => pane !== 0 && se.style === 'hist'),
      ...(s.kind === 'supertrend' ? { sides: [inks[4], inks[5]] as [string, string] } : {}), ...(s.pctOf !== undefined ? { isAlways: true as const } : {}),
    })
    Object.assign(numbers, {
      w: VW, h: H, right: plotRight, top: pTop, foot: pBot, base: bottom, lo, hi,
      lows: panes.map((p, k) => ({ top: p.y0 + 22, foot: p.y0 + LH - 8, lo: p.lo, hi: p.hi, scale: p.scale, name: paneRows[k]?.name ?? p.study.label })),
      lines: [...studyRows.map(r => line(r.s, r.name, 0)), ...paneRows.map((r, k) => line(r.s, r.name, k === 0 ? 1 : 2))],
      flat: flatPrices(input, orders, { plain: th.text, up, down, zone: inks[1], fib: inks[0] }),
      fits: [
        ...(gr && last ? [{ t: last.t, to: last.t, p: [...gr], all: true as const }] : []),
        ...(input.marks ?? []).flatMap(m => (m.kind === 'span' && m.info && m.t !== undefined && m.t2 !== undefined && tradeKeyOf(m) === input.pickedKey ? [{ t: m.drawT ?? m.t, to: m.drawT2 ?? m.t2, p: levelsOf(m.info).filter((p): p is number => p !== null) }] : [])),
      ],
    } satisfies PictureNumbers)
  }
  for (const r of [...studyRows, ...paneRows]) {
    const col = r.s.kind === 'supertrend' ? inks[4] : mainInk(r.s)
    // A pane's name sits in its title row over the pane's line: a soft backing keeps it clear.
    if (r.s.pane === 'lower') out.push(`<rect class="k" x="${r.x - 2}" y="${r.y - 13}" width="${f1(r.nameW + valueW(r.s) + 4)}" height="17" rx="3"/>`)
    // Supertrend's line takes the colour of its side: its swatch shows both, up on the left, down on the right. A line
    // has a short line for its swatch (dashed as it is drawn); a band's fill or bars a square.
    const isLine = !r.s.fill && r.s.series.every(se => se.style !== 'hist')
    const swatch =
      r.s.kind === 'supertrend'
        ? `<rect x="${r.x}" y="${r.y - 10}" width="10" height="10" rx="2" fill="${inks[5]}"/><path d="M${r.x + 2} ${r.y - 10}h3v10h-3a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" fill="${col}"/>`
        : isLine
          ? `<path d="M${r.x} ${r.y - 4.5}h11" stroke="${col}" stroke-width="2.5"${isDashed(r.s) ? ' stroke-dasharray="4 2"' : ''}/>`
          : `<rect x="${r.x}" y="${r.y - 10}" width="10" height="10" rx="2" fill="${col}"/>`
    out.push(`${swatch}<text class="t" x="${r.x + 14}" y="${r.y}">${esc(r.name)}</text>`)
  }
  for (const r of namedRows) out.push(r.isWords ? `<text class="t" x="${f1(r.x)}" y="${r.y}">${esc(r.name)}</text>` : `${r.isBare ? '' : `<rect x="${f1(r.x)}" y="${r.y - 10}" width="10" height="10" rx="2" fill="${esc(r.ink || th.bright)}"/>`}<text class="t" x="${f1(r.x + 14)}" y="${r.y}">${esc(r.name)}</text>`)
  const headX = 6
  const head = hasHeadRow ? `${nameOf(coin)} · ${interval}` : ''
  if (head) out.push(`<text class="b" x="${headX}" y="${rowsY(0)}" font-weight="600">${esc(head)}</text>`)
  const ohlcX = head ? headX + (head.length + 2) * CH : headX
  // The top row: the hovered candle's prices in words when they fit, else in letters, else its close alone.
  const room = plotRight - ohlcX - 8
  const priceLen = fmtPrice(last?.c ?? 0).length
  const form = ((priceLen + 8) * 4 + 8) * CH <= room ? 'words' : ((priceLen + 3) * 4 + 8) * CH <= room ? 'letters' : 'close'
  const legendAt = (i: number, withValues: boolean): string => {
    const c = candles[i]
    if (!c) return ''
    const ch = c.o === 0 ? null : ((c.c - c.o) / c.o) * 100
    const cls = c.c >= c.o ? 'ut' : 'dt'
    const v = (n: number) => `<tspan class="${cls}">${esc(fmtPrice(n))}</tspan>`
    const pct = `<tspan class="${cls}">${esc(fmtPct(ch))}</tspan>`
    const row =
      form === 'words'
        ? `Open ${v(c.o)}\u2002 High ${v(c.h)}\u2002 Low ${v(c.l)}\u2002 Close ${v(c.c)}\u2002 ${pct}`
        : form === 'letters'
          ? `O ${v(c.o)} H ${v(c.h)} L ${v(c.l)} C ${v(c.c)} ${pct}`
          : `Close ${v(c.c)} ${pct}`
    let g = hasHeadRow ? `<text x="${f1(ohlcX)}" y="${rowsY(0)}" class="t">${row}</text>` : ''
    if (withValues) {
      for (const r of [...studyRows, ...paneRows]) {
        g += `<text x="${f1(r.x + r.nameW)}" y="${r.y}">${legendSpans(r.s, i)}</text>`
      }
    }
    return g
  }
  // The desktop pane has no prices row: the hovered candle's prices sit beside its time, in words when they fit.
  const pillOf = (c: Candle, t: string): string => {
    if (hasHeadRow) return t
    const p = (n: number) => fmtPrice(n)
    for (const text of [`${t}   Open ${p(c.o)}  High ${p(c.h)}  Low ${p(c.l)}  Close ${p(c.c)}`, `${t}   O ${p(c.o)} H ${p(c.h)} L ${p(c.l)} C ${p(c.c)}`, `${t}   Close ${p(c.c)}`])
      if (text.length * CH + 14 <= plotRight - 4) return text
    return t
  }
  // The crosshair on a candle: down through it, across at its close, with its close on the scale and its time below.
  // In a hover group the tags' round corners come from the style (.h .xb), said once; the resting crosshair (the
  // cursor's, outside any hover group) keeps the plain attribute, for viewers that read no CSS geometry.
  const crossAt = (i: number, rx = ''): string => {
    const x = X(i)
    const c = candles[i] as Candle
    // With a price scale set by hand its close may lie off the pane: the line and the tag stay at the edge.
    const y = input.range ? Math.max(pTop, Math.min(pBot, Y(c.c))) : Y(c.c)
    const t = pillOf(c, fmtTime(c.t, interval))
    const w = t.length * CH + 14
    return (
      `<path class="x" d="M${f1(x)} ${pTop}V${bottom}M0 ${f1(y)}H${plotRight}"/>` +
      `<rect class="xb" x="${plotRight + 1}" y="${f1(y - 11)}" width="${SCALE - 3}" height="22"${rx}/><text class="xf" x="${plotRight + 7}" y="${f1(y + 4.5)}">${esc(fmtPrice(c.c))}</text>` +
      `<rect class="xb" x="${f1(Math.max(0, Math.min(plotRight - w, x - w / 2)))}" y="${bottom + 2}" width="${f1(w)}" height="21"${rx}/>` +
      `<text class="xf m" x="${f1(Math.max(w / 2, Math.min(plotRight - w / 2, x)))}" y="${bottom + 17}">${esc(t)}</text>`
    )
  }

  // Each trade's readout, drawn once at a place of its own: at the foot of the price pane, centred on the trade's
  // drawn middle (kept in the plot), on its layer's row (a test's trades on the first, the Swarm's on the next; two of
  // one layer that share a candle take rows of their own), so two readouts never cover each other. It shows while one
  // of its candles is hovered (that candle's group holds an empty mark of the trade, `q3`, and the style says once per
  // trade `svg:has(.c:hover>.q3) .r3{display:inline}`); the picked trade's shows at rest and gives way while a candle
  // outside it is hovered. A candle names at most two trades, the newest, the picked one always among them; at most 40
  // trades in view have a readout (the picked one and the newest). The result in its colour, in the small size (12;
  // the size and the result's weight come from the class q). From 560 px the whole trade: in one line where it fits,
  // else its way in and out on a second line; narrower the short form alone. A trade made on another interval than the
  // chart's says so, its times that interval's candles ("Trade 14 on 1h", "1h candle of 12 Dec 09:00").
  const CH12 = 6.9
  const isDaily = stepMs >= 86_400_000
  const madeStep = new Map<string, number>()
  for (const e of input.named ?? []) if (e.step !== undefined) for (const m of e.marks ?? []) if (m.kind === 'span') madeStep.set(`${m.t} ${m.t2} ${m.ink ?? ''}`, e.step)
  const READ_CAP = 40
  const newest = inView.slice(-READ_CAP)
  const reads = picked && inView.includes(picked) && !newest.includes(picked) ? [picked, ...inView.slice(-(READ_CAP - 1))] : newest
  const readAt = new Map(reads.map((m, k) => [m, k] as const))
  const spanOf = new Map(reads.map(m => [m, tradeSpan(m) as [number, number]] as const))
  // The trades each candle names: the newest two over it, the picked one always among them.
  const named: number[][] = candles.map(() => [])
  for (const m of reads) {
    const [a, b] = spanOf.get(m) as [number, number]
    for (let i = a; i <= b; i++) named[i]?.push(readAt.get(m) as number)
  }
  const pk = picked ? readAt.get(picked) : undefined
  for (const [i, ks] of named.entries()) if (ks.length > 2) named[i] = pk !== undefined && ks.includes(pk) && !ks.slice(-2).includes(pk) ? [ks[ks.length - 1] as number, pk] : ks.slice(-2)
  // Rows: each layer its own (the test's first), and within a layer the next free row for a trade sharing a candle
  // with one already placed.
  const layerOf = new Map<string, number>()
  for (const [k, e] of (input.named ?? []).entries()) for (const m of e.marks ?? []) if (m.kind === 'span') layerOf.set(`${m.t} ${m.t2} ${m.ink ?? ''}`, /^Past test trades/.test(e.name) ? -1 : k)
  const layerKey = (m: Mark) => layerOf.get(`${m.t} ${m.t2} ${m.ink ?? ''}`) ?? 1000 + infoTrades.findIndex(o => o.ink === m.ink)
  const layers = [...new Set(reads.map(layerKey))].sort((a, b) => a - b)
  const rank = new Map(layers.map((l, k) => [l, k] as const))
  const meets = reads.map(() => new Set<number>())
  for (const ks of named) for (const a of ks) for (const b of ks) if (a !== b) meets[a]?.add(b)
  const rowOf = new Map<number, number>()
  for (const k of reads.map((_, k) => k).sort((a, b) => (spanOf.get(reads[a] as Mark)?.[0] ?? 0) - (spanOf.get(reads[b] as Mark)?.[0] ?? 0))) {
    const m = reads[k] as Mark
    const l = layerKey(m)
    const taken = new Set([...(meets[k] ?? [])].filter(o => rowOf.has(o) && layerKey(reads[o] as Mark) === l).map(o => rowOf.get(o) as number))
    let j = 0
    while (taken.has((rank.get(l) ?? 0) + j * layers.length)) j++
    rowOf.set(k, (rank.get(l) ?? 0) + j * layers.length)
  }
  // With the test's and the Swarm's trades both in view, a readout starts with its layer's colour, as in the legend.
  const sw = layers.length > 1 ? 12 : 0
  const linesOf = (m: Mark): string[] => {
    const info = m.info as TradeInfo
    const own = madeStep.get(`${m.t} ${m.t2} ${m.ink ?? ''}`)
    const made = own !== undefined && stepMs > 0 && own !== stepMs ? intervalWord(own) : ''
    const isPlay = m.info?.play !== undefined
    // The program's times are the moments of its fills, on any timeframe.
    const isDay = isPlay ? false : made ? (own as number) >= 86_400_000 : isDaily
    const long = tradeLine(info, m.t as number, m.t2 as number, isDay, false, made)
    const short = tradeLine(info, m.t as number, m.t2 as number, isDay, true, made)
    // On two lines the first says the interval, once for both times under it. A narrow chart's one line too wide for
    // it breaks before the result: "Trade 8 · 1h candle of 15 Nov 21:00" over "Won 1.0% · closed after 6 candles".
    const fits = (text: string) => text.length * CH12 + 16 + sw <= plotRight - 8
    if (isPlay && VW < 560) {
      const fills = `${fillPrice(info.entry)} → ${fillPrice(info.exit)}`
      const on = info.play?.on ? ` on ${info.play.on}` : ''
      // The exchange stays beside the fills; where one line has no room for both, it moves to the line over them.
      if (!fits(fills + on)) return [`Play trade ${info.no}${on}`, `${fills} · ${resultWords(info.ret)}`]
      return [[`Play trade ${info.no} · ${resultWords(info.ret)} · ${info.how}`, `Play trade ${info.no} · ${resultWords(info.ret)}`].find(fits) ?? `Play trade ${info.no}`, fills + on]
    }
    const cut = short.indexOf(` · ${resultWords(info.ret)}`)
    // Before that it tries how it closed without "closed" ("after 6 candles", "at the stop").
    const brief = short.replace(` · ${info.how}`, ` · ${info.how.replace(/^closed /, '')}`)
    if (VW < 560) return fits(short) ? [short] : fits(brief) ? [brief] : cut < 0 ? [short] : [short.slice(0, cut), short.slice(cut + 3)]
    return fits(long) ? [long] : [tradeLine(info, m.t as number, m.t2 as number, isDay, 'head', made), tradePrices(info, m.t as number, m.t2 as number, isDay)]
  }
  const readLines = reads.map(linesOf)
  const rowH = 24 * Math.max(1, ...readLines.map(l => l.length))
  /** Where a trade's readout sits: along the bottom of the price pane (its row), or at the top (`isTop`). */
  const readBox = (m: Mark, k: number, isTop = false) => {
    const lines = readLines[k] ?? []
    // The lines share one left edge, under the widest, so a trade's two lines read as one block.
    const widest = Math.min(plotRight - 8, Math.max(0, ...lines.map(text => text.length * CH12 + 16 + sw)))
    const mid = (Math.max(0, xAt((m.drawT ?? m.t) as number)) + Math.min(plotRight, xAt((m.drawT2 ?? m.t2) as number))) / 2
    const left = Math.max(4, Math.min(plotRight - 4 - widest, mid - widest / 2))
    // Over the small − and + of a chart moved by hand (dragview.ts cornerOf), whose picture has no hover.
    const base = isTop ? pTop + 21 + (lines.length - 1) * 24 : pBot - (input.plain ? 34 : 8) - (rowOf.get(k) ?? 0) * rowH
    return { left, base, x0: left, x1: left + widest, y0: base - (lines.length - 1) * 24 - 15, y1: base + 6 }
  }
  type Box = { x0: number; x1: number; y0: number; y1: number }
  const meet = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
  // The picked trade's readout is on the chart at rest: where the trade's own way in and out runs along the bottom of
  // the pane (its candles under the readout), the readout sits at the top instead, when it is clear of them there.
  const pickAt = picked ? readAt.get(picked) : undefined
  const path = pickPath as Box | null
  // Its own result label counts as part of it (that label is always kept).
  const own = [...(path ? [path] : []), ...pinTexts.filter(p => p.isPicked && isKept.has(p))]
  const isPickTop = picked !== undefined && pickAt !== undefined && own.some(b => meet(readBox(picked, pickAt), b)) && !own.some(b => meet(readBox(picked, pickAt, true), b))
  const restBox: Box | null = picked !== undefined && pickAt !== undefined ? readBox(picked, pickAt, isPickTop) : null
  // Another trade's result label under the readout at rest is left out (its hover has it), and so is the picked
  // trade's tag where the readout would cover it (the readout names the trade).
  out[pinLabelsAt] = pinTexts.filter(p => isKept.has(p) && !(restBox && p.isTrade && !p.isPicked && meet(restBox, p))).map(p => p.svg).join('')
  const tag = pickTag as (Box & { svg: string }) | null
  if (tag && !(restBox && meet(restBox, tag))) out[pickTagAt] = tag.svg
  const readout = (m: Mark, k: number): string => {
    const info = m.info as TradeInfo
    const lines = readLines[k] ?? []
    const { left, base } = readBox(m, k, m === picked && isPickTop)
    const res = resultWords(info.ret)
    const cls = isFlat(info.ret) ? 't' : info.ret > 0 ? 'ut' : 'dt'
    return lines
      .map((text, q) => {
        const w = Math.min(plotRight - 8, text.length * CH12 + 16 + sw)
        const y = base - (lines.length - 1 - q) * 24
        const at = text.indexOf(res)
        const body = at < 0 ? esc(text) : `${esc(text.slice(0, at))}<tspan class="${cls}">${esc(res)}</tspan>${esc(text.slice(at + res.length))}`
        const swatch = sw > 0 && q === 0 ? `<rect x="${f1(left + 8)}" y="${f1(y - 8.5)}" width="8" height="8" rx="2" fill="${m.ink ?? th.bright}"/>` : ''
        // A solid plate: nothing under a readout shows through its words.
        return `<rect class="ko" x="${f1(left)}" y="${f1(y - 15)}" width="${f1(w)}" height="21" rx="4"/>${swatch}<text class="b q" x="${f1(left + 8 + sw)}" y="${f1(y)}">${body}</text>`
      })
      .join('')
  }

  // Hover: one group per candle, siblings, then the default legend, which a hovered group hides, then the trades'
  // readouts. What every group says again is kept short (the crosshair tags' round corners come from the style, inside
  // hover groups only), so a chart with trades in view still fits as many candles. A candle's hover group also names
  // its trades (q3) and the price labels its close's tag would sit on (z2), which the style hides while it is hovered.
  const cursorI = candles.length - 1 - Math.max(0, Math.min(input.cursor, candles.length - 1))
  const hasHover = detail !== 'no-hover'
  const rules: string[] = []
  if (hasHover) {
    candles.forEach((c, i) => {
      const y = Y(c.c)
      const flags = [...(named[i] ?? []).map(k => ` q${k}`), ...scaleTicks.flatMap((ty, j) => (Math.abs(ty - y) < 17 ? [` z${j}`] : []))]
      out.push(`<g class="c"><rect class="hit" x="${f1(X(i) - PITCH / 2)}" y="${pTop}" width="${PITCH}" height="${bottom - pTop}"/><g class="h${flags.join('')}">${crossAt(i)}${legendAt(i, detail === 'full')}</g></g>`)
    })
    for (const j of scaleTicks.keys()) rules.push(`svg:has(.c:hover>.z${j}) .s${j}{opacity:0}`)
    if (scaleTicks.length > 0) rules.push(`@media (prefers-reduced-motion:no-preference){${scaleTicks.map((_, j) => `.s${j}`).join()}{transition:opacity .12s}}`)
    for (const k of reads.keys()) rules.push(`svg:has(.c:hover>.q${k}) .r${k}{display:inline}`)
  }
  out.push(`<g class="def">${input.cursor > 0 ? crossAt(cursorI, ' rx="3"') : ''}${legendAt(cursorI, true)}</g>`)
  if (rules.length > 0) out.push(`<style>${rules.join('')}</style>`)
  // The readouts: each quiet trade's with its zones and lines, hidden until hovered (also where no style is read); the
  // picked trade's at rest, in plain attributes.
  for (const [k, m] of reads.entries()) {
    const isPick = m === picked
    if (!hasHover && !isPick) continue
    const shape = hoverShape.get(m)
    out.push(`<g class="r r${k}${isPick ? ' rp' : ''}"${isPick ? '' : ' display="none"'}>${shape ? `<g clip-path="url(#pp)">${shape}</g>` : ''}${readout(m, k)}</g>`)
  }
  out.push('</svg>')
  return out.join('')
}

/** What the chart says, for a reader that cannot see it. */
export function deskAlt(coin: string, interval: string, candles: readonly Candle[], hasFan: boolean, studies: readonly Study[], live?: number | null): string {
  const last = candles[candles.length - 1]
  const first = candles[0]
  if (!last || !first) return `${nameOf(coin)} ${interval} chart, no candles yet`
  // Over the last 24 hours, as the chart's header says it (`live`), else from the candles; left out where it cannot be told.
  const change = live ?? dayChange(candles)
  const ind = studies.length > 0 ? `, with ${studies.map(s => s.label).join(', ')}` : ''
  return `${nameOf(coin)} ${interval} candle chart, last ${fmtPrice(last.c)}${change === null ? '' : `, ${fmtPct(change)} over 24 hours`}${ind}${hasFan ? ', and the DaviddTech+ forecast range' : ''}`
}

/**
 * The move over the last 24 hours, in %: from the close of the last candle that closed 24 hours before the last
 * candle's close, to the last close. Null when the candles do not reach back that far, or one candle is longer than a
 * day (a weekly chart cannot tell a day's move).
 */
export function dayChange(candles: readonly Candle[]): number | null {
  const last = candles[candles.length - 1]
  const step = candleStep(candles)
  if (!last || step <= 0 || step > 86_400_000) return null
  for (let i = candles.length - 2; i >= 0; i--) {
    const c = candles[i] as Candle
    if (c.t <= last.t - 86_400_000) return c.c === 0 ? null : ((last.c - c.c) / c.c) * 100
  }
  return null
}

/** The share card's size: 16:9, the size Skool and X show a picture at. */
export const CARD_W = 1200
export const CARD_H = 675

/**
 * A card to post: the chart as drawn (`chart`, from deskSvg) under a header with the coin, interval, last price and
 * the change over 24 hours, and a footer with where it was made. Same theme as the chart. `asOf`: the price is a past one
 * (looking back, practice, candles not renewed), so its time is under it and the day it was saved is named as that.
 */
export function shareCard(chart: string, candles: readonly Candle[], coin: string, interval: string, at: string, theme: Theme = 'dark', palette: Palette = PALETTES.classic, live?: number | null, asOf: string | null = null): string {
  const t = THEMES[theme]
  const last = candles[candles.length - 1]
  // The change over the last 24 hours, the number the chart's header says (`live`). Without it (a chart that looks back) from the
  // candles, which can only tell it to a candle's length; none on a weekly chart.
  const change = live ?? dayChange(candles)
  const ink = change === null ? t.text : hex(change >= 0 ? palette.up : palette.down)
  const sans = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
  // The chart keeps its own drawing; only its outer tag changes, so it sits in the card's middle box at any height.
  const h = Number(/height="(\d+(?:\.\d+)?)"/.exec(chart)?.[1] ?? svgHeight(0))
  const top = 84
  const bottom = 48
  const inner = chart.replace(/^<svg [^>]*>/, m =>
    m.replace(/ width="[^"]*"/, '').replace(/ height="[^"]*"/, '').replace('<svg ', `<svg x="24" y="${top}" width="${CARD_W - 48}" height="${CARD_H - top - bottom}" preserveAspectRatio="xMidYMid meet" `),
  )
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CARD_W} ${CARD_H}" width="${CARD_W}" height="${CARD_H}" font-family="${sans}">`,
    `<rect width="${CARD_W}" height="${CARD_H}" fill="${t.panel}"/>`,
    `<rect x="0" y="0" width="${CARD_W}" height="4" fill="${hex(palette.fan)}"/>`,
    `<text x="32" y="50" font-size="30" font-weight="700" fill="${t.bright}">${esc(nameOf(coin))}<tspan font-weight="400" fill="${t.text}"> · ${esc(interval)}</tspan></text>`,
    last ? `<text x="${CARD_W - 32}" y="${asOf === null ? 50 : 42}" text-anchor="end" font-size="30" font-weight="700" fill="${t.bright}">${esc(fmtPrice(last.c))}${change === null ? '' : `<tspan font-size="20" font-weight="400" fill="${ink}"> ${esc(fmtPct(change))} 24h</tspan>`}</text>` : '',
    asOf === null ? '' : `<text x="${CARD_W - 32}" y="66" text-anchor="end" font-size="16" font-weight="700" fill="${t.text}">the price of ${esc(asOf)} UTC</text>`,
    inner,
    `<text x="32" y="${CARD_H - 18}" font-size="15" font-weight="700" fill="${t.bright}">DaviddTech Lab<tspan font-weight="400" fill="${t.text}"> · charted in Claude Code</tspan></text>`,
    `<text x="${CARD_W - 32}" y="${CARD_H - 18}" text-anchor="end" font-size="15" fill="${t.text}">${asOf === null ? '' : 'saved '}${esc(at)} UTC · davidd.link/daviddtechplus</text>`,
    '</svg>',
  ]
  return out.filter(x => x !== '').join('\n')
}
