// The desk's desktop chart as one SVG, TradingView-style: a panel with a solid grid, volume, candles,
// indicators over price and in panes under it, a legend that follows the hovered candle (CSS only, the
// frame runs no script), the last price, and the DaviddTech+ range. Pure: no `$`.

import type { Candle, Fan, Mark } from '../types'
import { fmtPct, fmtPrice, fmtTime } from './data'
import { fmtMark } from './marks'
import type { Ghost, Palette } from './draw'
import { PALETTES, candleIndexAt, candleStep, fmtTick, ghostRange, niceTicks } from './draw'
export { fmtTick, niceTicks } from './draw'
import { fanAt, fanRange } from './forecast'
import type { Study } from './indicators'
import { compareStudy, fmtCompact, fmtStudy, plainName, tail } from './indicators'
import { fibPrices } from './marks'
import { nameOf } from './markets'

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
  /** Practice: the last candle is the one just guessed, marked right, wrong or flat (it closed at the same price). */
  reveal?: { mark: 'right' | 'wrong' | 'flat' }
  /**
   * Claude's pins and spans by plain name ("Past test trades"), in the colour they are drawn in: the legend names each
   * after the lines, without values, when one of its own marks (else a pin or span of that colour) is on the candles shown.
   */
  named?: readonly { name: string; ink: string; marks?: readonly Mark[] }[]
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
/** The price scale's least width; a long price widens it. */
const SCALE_MIN = 72
/** Units per candle at the default zoom; DeskInput.pitch changes it. */
export const DEFAULT_PITCH = 8
/** The chart's words and numbers: a plain sans, big enough to read without leaning in. */
const FS = 13
const CH = 7.4 // about one character at FS
/** Small labels: Fibonacci levels, pins, shaded spans, the range's name. */
const FS_S = 11.5
const CH_S = 6.6
const SANS = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
export const MAX_SVG = 131_072

export function svgHeight(lower: number, priceH = PRICE_H, lowerH = LOWER_H): number {
  return LEGEND + priceH + lowerH * lower + TIME_H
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

type Pane = { study: Study; y0: number; lo: number; hi: number; Y: (v: number) => number; labels: { v: number; text: string }[] }

function lowerPane(study: Study, y0: number, paneH = LOWER_H): Pane {
  let lo = Infinity
  let hi = -Infinity
  for (const s of study.series) for (const v of s.values) if (v !== null && Number.isFinite(v)) {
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
  return { study, y0, lo, hi, Y, labels }
}

export type SvgDetail = 'full' | 'no-hover-values' | 'no-hover'

/** Layer pins kept when a crowded chart must shrink to fit the frame: the newest. */
const MAX_PINS_SHOWN = 120

/** The chart as an SVG document; falls back to less hover detail to stay under the frame's size limit. */
export function deskSvg(input: DeskInput, interval: string, coin: string, fanLabel: string | null): string {
  // The desktop's pane-wide chart first shows fewer, wider candles, so hovering still gives every value.
  // Less detail comes only after that, on the widest candles tried, so the fewest candles carry it.
  const p0 = input.pitch ?? DEFAULT_PITCH
  let widest = input
  for (const k of input.fluid ? [1, 1.2, 1.45, 1.75, 2.1, 2.5, 3] : [1]) {
    const pitch = Math.round(p0 * k * 10) / 10
    if (k > 1 && ((input.width ?? W) / pitch < 60 || pitch > 40)) break
    widest = k === 1 ? input : { ...input, pitch }
    const svg = deskSvgAt(widest, interval, coin, fanLabel, 'full')
    if (svg.length <= 110_000) return svg
  }
  for (const detail of ['no-hover-values', 'no-hover'] as const) {
    const svg = deskSvgAt(widest, interval, coin, fanLabel, detail)
    if (svg.length <= (detail === 'no-hover' ? MAX_SVG : 110_000)) return svg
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
    const svg = deskSvgAt(step, interval, coin, fanLabel, 'no-hover')
    if (svg.length <= MAX_SVG) return svg
  }
  return deskSvgAt({ ...widest, studies: [], marks: marks.filter(m => m.kind !== 'pin' && m.kind !== 'span') }, interval, coin, fanLabel, 'no-hover')
}

export function deskSvgAt(input: DeskInput, interval: string, coin: string, fanLabel: string | null, detail: SvgDetail): string {
  const pal = input.palette ?? PALETTES.classic
  const isCb = pal === PALETTES.colorblind
  const inks = isCb ? INKS.colorblind : INKS.classic
  const th = THEMES[input.theme ?? 'dark']
  const PITCH = Math.max(2, Math.min(40, input.pitch ?? DEFAULT_PITCH))
  const BODY = Math.max(1, Math.round(PITCH * 0.7 * 10) / 10)
  const studies = input.studies ?? []
  const lowers = studies.filter(s => s.pane === 'lower').slice(0, 2)
  const prices = studies.filter(s => s.pane === 'price')
  const VW = Math.max(280, Math.round(input.width ?? W))
  const PH = Math.max(160, Math.round(input.priceH ?? PRICE_H))
  const LH = Math.max(70, Math.round(input.lowerH ?? LOWER_H))
  const H = svgHeight(lowers.length, PH, LH)
  // The scale fits the longest price it shows.
  let topPrice = 0
  for (const c of input.candles.slice(-300)) topPrice = Math.max(topPrice, c.h)
  const SCALE = Math.max(SCALE_MIN, Math.ceil(Math.max(fmtPrice(topPrice).length, fmtPrice(input.candles.at(-1)?.c ?? 0).length) * CH + 18))
  const plotRight = VW - SCALE
  const hasFan = input.fan !== null && input.candles.length > 0
  const ghost = !hasFan && input.ghost && input.candles[input.ghost.anchor] ? input.ghost : null
  // Paths ahead keep the candles' own spacing, so ten candles ahead look ten candles long.
  const ghostAhead = ghost ? ghost.median.length - (input.candles.length - 1 - ghost.anchor) : 0
  const fanW = hasFan ? Math.max(Math.round(plotRight * 0.22), Math.min(160, Math.round(plotRight * 0.3))) : ghost && ghostAhead > 0 ? Math.min(Math.round(plotRight * 0.3), Math.max(100, ghostAhead * PITCH + 14)) : 0
  const plotW = plotRight - fanW
  const n = Math.max(1, Math.floor(plotW / PITCH))
  const candles = input.candles.slice(-n)
  const cut = (s: Study) => tail(s, candles.length)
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
    for (const s of shownPrices) {
      const vw = valueW(s)
      const long = plainName(s)
      // A name too wide for the chart keeps its short form ("EMA 20").
      const name = 14 + long.length * CH + 6 + vw > plotRight - 12 ? s.label : long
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
  const namedRows: { name: string; ink: string; x: number; y: number }[] = []
  if ((input.named?.length ?? 0) > 0) {
    const first = candles[0]
    const end = candles[candles.length - 1]
    const step = Math.max(1, candleStep(input.candles))
    const isDrawn = (m: Mark) =>
      !!first && !!end && m.t !== undefined && (m.kind === 'pin' ? candleIndexAt(candles, m.t, step) >= 0 : m.kind === 'span' && m.t2 !== undefined && m.t2 >= first.t && m.t < end.t + step)
    // A layer's own marks when given (two layers may share a colour), each still among those drawn (a crowded chart
    // drops some); else any pin or span of its colour.
    const drawn = (input.marks ?? []).filter(isDrawn)
    const keyOf = (m: Mark) => `${m.kind} ${m.t} ${m.ink ?? ''}`
    const keys = new Set(drawn.map(keyOf))
    const lastRow = studyRows[studyRows.length - 1]
    const isStacked = studyRows.length > 1 && studyRows.every(r => r.x === 6)
    let row = lastRow && !isStacked ? legendRows - 1 : legendRows
    let x = lastRow && !isStacked ? lastRow.x + lastRow.nameW + valueW(lastRow.s) + 18 : 6
    let usedRow = -1
    for (const e of input.named ?? []) {
      if (!(e.marks ? e.marks.some(m => keys.has(keyOf(m))) : drawn.some(m => (m.ink ?? '') === e.ink))) continue
      // A name wider than the chart is cut to fit, so it never reaches the price scale.
      const name = e.name.slice(0, Math.max(1, Math.floor((plotRight - 28) / CH)))
      const w = 14 + name.length * CH
      if (x > 6 && x + w > plotRight - 8) {
        row++
        x = 6
      }
      // The candles keep their room under the legend (the price pane's top stops 60 px over its bottom): in a short,
      // crowded chart the names that would sit on them are left out.
      if (rowsY(row) + 9 > LEGEND + PH - 60) break
      namedRows.push({ name, ink: e.ink, x, y: rowsY(row) })
      usedRow = row
      x += w + 18
    }
    if (usedRow >= 0) legendRows = usedRow + 1
  }
  /** Where the legend band ends and the candles begin. */
  const legendBottom = legendRows > 0 ? rowsY(legendRows - 1) + 9 : 8
  const cmpShown = shownPrices.find(s => s.pctOf !== undefined)
  const shownLowers = lowers.map(cut)
  const last = candles[candles.length - 1]
  const up = hex(pal.up)
  const down = hex(pal.down)
  const fanInk = hex(pal.fan)

  // Scale on the candles and the fan first; lines and levels near them widen it below. A long average far away never squashes the candles.
  let lo = Infinity
  let hi = -Infinity
  for (const c of candles) {
    lo = Math.min(lo, c.l)
    hi = Math.max(hi, c.h)
  }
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
  for (const v of cmpShown?.series[0]?.values ?? []) {
    if (v === null || !Number.isFinite(v)) continue
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  // A level, zone or price line near the candles widens the scale to show it; one far away stays off the chart.
  if (Number.isFinite(lo)) {
    const reach = (hi - lo) * 0.3
    const [lo0, hi0] = [lo, hi]
    for (const s of shownPrices) {
      if (s.pctOf !== undefined) continue
      for (const se of s.series) for (const v of se.values) {
        if (v === null || !Number.isFinite(v) || v < lo0 - reach || v > hi0 + reach) continue
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    }
    for (const m of input.marks ?? []) {
      if (m.kind === 'note' || m.kind === 'pin' || m.kind === 'span') continue
      for (const p of [m.price, m.price2 ?? m.price]) if (p >= lo - reach && p <= hi + reach) {
        lo = Math.min(lo, p)
        hi = Math.max(hi, p)
      }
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
  /** The candles shown that a span from t to t2 covers, cut to the chart; null when it lies wholly off it. */
  const spanAt = (t: number, t2: number): [number, number] | null => {
    const first = candles[0]
    const end = candles[candles.length - 1]
    if (!first || !end || t2 < first.t || t >= end.t + Math.max(1, stepMs)) return null
    const a = t < first.t ? 0 : candleIndexAt(candles, t, stepMs)
    const b = t2 >= end.t + Math.max(1, stepMs) ? candles.length - 1 : candleIndexAt(candles, t2, stepMs)
    return a < 0 || b < a ? null : [a, b]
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
    `<style>text{font-variant-numeric:tabular-nums}.g{stroke:${th.grid};stroke-width:1}.t{fill:${th.text}}.b{fill:${th.bright}}.k{fill:${th.panel};fill-opacity:.86}` +
      `.h{display:none;pointer-events:none}.c:hover .h{display:inline}.c:hover~.def{display:none}.def{pointer-events:none}svg:has(.c:hover) .ta{opacity:.2}` +
      `.x{fill:none;stroke:${th.cross};stroke-dasharray:3 3}.hit{fill:transparent}.u{fill:${up};stroke:${up}}.d{fill:${down};stroke:${down}}` +
      `.xb{fill:${th.bright}}.xf{fill:${th.panel};font-weight:600}.m{text-anchor:middle}.ut{fill:${up}}.dt{fill:${down}}` +
      `.ln{fill:none;stroke-width:1.5;stroke-linejoin:round}</style>`,
  )
  out.push(`<clipPath id="pp"><rect x="0" y="${pTop}" width="${plotRight}" height="${pH}"/></clipPath>`)
  out.push(`<rect width="${VW}" height="${H}" rx="8" fill="${th.panel}"/>`)

  // Grid: round prices across, round times down.
  const ticks = niceTicks(lo, hi, Math.max(5, Math.min(9, Math.round(pH / 48))))
  const tickStep = ticks.length > 1 ? (ticks[1] as number) - (ticks[0] as number) : Math.abs(hi - lo) || 1
  for (const p of ticks) {
    // A price too close to the chart's top or bottom edge would be cut by the pane under it: left out.
    if (Y(p) < pTop + 8 || Y(p) > pBot - 7) continue
    // Nor where the last price's tag sits on the scale.
    if (last && Math.abs(Y(p) - Y(last.c)) < 17) {
      out.push(`<line class="g" x1="0" x2="${plotRight}" y1="${f1(Y(p))}" y2="${f1(Y(p))}"/>`)
      continue
    }
    const y = f1(Y(p))
    out.push(`<line class="g" x1="0" x2="${plotRight}" y1="${y}" y2="${y}"/><text class="t" x="${plotRight + 8}" y="${f1(Y(p) + 4.5)}">${esc(fmtTick(p, tickStep))}</text>`)
  }
  const tt = timeTicks(candles, Math.max(5, Math.min(12, Math.floor((VW - 80) / 70))))
  for (const { i, isDay, unit } of tt) {
    const x = f1(X(i))
    const c = candles[i] as Candle
    out.push(`<line class="g" x1="${x}" x2="${x}" y1="${pTop}" y2="${bottom}" stroke-opacity=".5"/>`)
    // A label that would run past the chart's left edge or into the price scale keeps its grid line only.
    const label = tickLabel(c.t, interval, isDay, unit)
    const half = (label.length * CH) / 2
    if (X(i) - half < 2 || X(i) + half > plotRight - 2) continue
    // Faded while a candle is hovered, so the hovered time's tag reads alone, as on TradingView.
    out.push(`<text class="${isDay ? 'b' : 't'} ta" x="${x}" y="${H - 9}" text-anchor="middle">${esc(label)}</text>`)
  }
  out.push(`<line class="g" x1="${plotRight}" x2="${plotRight}" y1="0" y2="${bottom}"/><line class="g" x1="0" x2="${VW}" y1="${bottom}" y2="${bottom}"/>`)

  // Volume along the bottom of the price pane.
  let vmax = 0
  for (const c of candles) vmax = Math.max(vmax, c.v)
  if (vmax > 0) {
    const vh = pH * 0.16
    const ups: string[] = []
    const downs: string[] = []
    candles.forEach((c, i) => {
      const h = (c.v / vmax) * vh
      if (h < 0.3) return
      ;(c.c >= c.o ? ups : downs).push(`M${f1(X(i) - BODY / 2)} ${f1(pBot - h)}h${BODY}v${f1(h)}h-${BODY}Z`)
    })
    out.push(`<path d="${ups.join('')}" fill="${up}" fill-opacity=".22"/><path d="${downs.join('')}" fill="${down}" fill-opacity=".22"/>`)
  }

  // Zones behind everything else in the price pane.
  const marks = input.marks ?? []
  const isLight = input.theme === 'light'
  // Marks stop where the DaviddTech+ range starts.
  const markEnd = hasFan ? plotW : plotRight
  // Price tags for levels go on the scale, outside the price pane's clip.
  const tags: string[] = []
  out.push('<g clip-path="url(#pp)">')
  // Layer spans: a soft band across the price pane from the first candle to the last, its label at the top. A span
  // that runs off the chart keeps the part on it.
  for (const m of marks) if (m.kind === 'span' && !m.trade && m.t !== undefined && m.t2 !== undefined) {
    const at = spanAt(m.t, m.t2)
    if (!at) continue
    const [i1, i2] = at
    const x1 = X(i1) - PITCH / 2
    const x2 = X(i2) + PITCH / 2
    const sc = m.ink ?? inks[2]
    out.push(`<rect x="${f1(x1)}" y="${pTop}" width="${f1(Math.max(1, x2 - x1))}" height="${f1(pBot - pTop)}" fill="${sc}" fill-opacity="${isLight ? '.07' : '.09'}"/>`)
    if (m.label) out.push(`<text class="t" x="${f1(x1 + 4)}" y="${f1(pBot - 6)}" fill="${sc}" font-size="${FS_S}">${esc(m.label)}</text>`)
  }
  for (const m of marks) if (m.kind === 'zone') {
    const y1 = Y(m.price2 ?? m.price)
    const y2 = Y(m.price)
    const zc = inks[1]
    out.push(`<rect x="0" y="${f1(y1)}" width="${markEnd}" height="${f1(Math.max(1, y2 - y1))}" fill="${zc}" fill-opacity="${isLight ? '.08' : '.1'}"/>`)
    out.push(`<path d="M0 ${f1(y1)}H${markEnd}M0 ${f1(y2)}H${markEnd}" stroke="${zc}" stroke-opacity=".35"/>`)
    out.push(`<text class="b" x="6" y="${f1(y1 + 15)}" fill-opacity=".85">${esc(`${m.label ? m.label + ' ' : ''}${fmtMark(m.price)}–${fmtMark(m.price2 ?? m.price)}`)}</text>`)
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
    const area = (a: 'p10' | 'p25', b: 'p90' | 'p75') =>
      pts.map(p => `${FX(p.x)},${f1(Y(p[b]))}`).join(' ') + ' ' + [...pts].reverse().map(p => `${FX(p.x)},${f1(Y(p[a]))}`).join(' ')
    out.push(`<line class="g" x1="${fx}" x2="${fx}" y1="${pTop}" y2="${pBot}"/>`)
    out.push(`<polygon points="${area('p10', 'p90')}" fill="${fanInk}" fill-opacity=".18"><title>80% range</title></polygon>`)
    out.push(`<polygon points="${area('p25', 'p75')}" fill="${fanInk}" fill-opacity=".34"><title>50% range</title></polygon>`)
    out.push(`<polyline points="${pts.map(p => `${FX(p.x)},${f1(Y(p.p50))}`).join(' ')}" fill="none" stroke="${fanInk}" stroke-opacity=".7"><title>middle path</title></polyline>`)
    out.push(`<circle cx="${f1(X(candles.length - 1))}" cy="${f1(Y(last.c))}" r="5" fill="${fanInk}" fill-opacity=".25"/><circle cx="${f1(X(candles.length - 1))}" cy="${f1(Y(last.c))}" r="2.5" fill="${fanInk}"/>`)
    // The whole label, smaller when the zone is narrow; just the horizon when even that does not fit.
    const fanText = fanLabel ? `DaviddTech+ · ${fanLabel}` : 'DaviddTech+ range'
    const room = fanW - 8
    // A narrow zone stacks the name over the horizon, so the range always says whose it is.
    const stacked = fanLabel !== null && fanText.length * CH_S > room && 'DaviddTech+'.length * CH_S <= room && fanLabel.length * CH_S <= room
    const [txt, size] = fanText.length * CH <= room ? [fanText, ''] : fanText.length * CH_S <= room ? [fanText, ` font-size="${FS_S}"`] : [(fanLabel ?? fanText).slice(0, Math.floor(room / CH_S)), ` font-size="${FS_S}"`]
    // The legend has its own band above, so the name sits at the zone's top.
    const fy = pTop + 15
    if (stacked) {
      out.push(`<text class="t" x="${fx + 5}" y="${fy}" font-size="${FS_S}">DaviddTech+</text><text class="t" x="${fx + 5}" y="${fy + 14}" font-size="${FS_S}">${esc(fanLabel)}</text>`)
    } else out.push(`<text class="t" x="${fx + 5}" y="${fy}"${size}>${esc(txt)}</text>`)
  }

  // Paths ahead (moments like now): what came after each look-alike, thin, and their middle in the layer's ink.
  if (ghost && fanW > 0) {
    const anchor = input.candles[ghost.anchor] as Candle
    const ai = ghost.anchor - (input.candles.length - candles.length)
    const x0 = X(ai)
    const step = Math.max(1, Math.min(PITCH, (plotW + fanW - 8 - x0) / Math.max(1, ghost.median.length)))
    const pts = (p: readonly number[]) => [`${f1(x0)},${f1(Y(anchor.c))}`, ...p.map((v, s) => `${f1(x0 + (s + 1) * step)},${f1(Y(anchor.c * (1 + v)))}`)].join(' ')
    const ink = hex(ghost.ink)
    out.push(`<line class="g" x1="${plotW}" x2="${plotW}" y1="${pTop}" y2="${pBot}"/>`)
    out.push(`<g fill="none" stroke="${ink}" stroke-opacity=".3" stroke-width="1">${ghost.paths.map(p => `<polyline points="${pts(p)}"/>`).join('')}</g>`)
    out.push(`<polyline points="${pts(ghost.median)}" fill="none" stroke="${ink}" stroke-width="2" stroke-linejoin="round"><title>${esc(`middle of ${ghost.label}`)}</title></polyline>`)
    out.push(`<circle cx="${f1(x0)}" cy="${f1(Y(anchor.c))}" r="2.5" fill="${ink}"/>`)
    const room = fanW - 8
    const txt = ghost.label.length * CH_S <= room ? ghost.label : 'look-alikes'.length * CH_S <= room ? 'look-alikes' : ''
    // Just over the highest path, so the name sits on what it names.
    // When the paths reach the top of the plot, the name goes under the lowest one instead.
    const all = [...ghost.median, ...ghost.paths.flat()]
    const above = Y(anchor.c * (1 + Math.max(...all))) - 6
    const ty = above >= pTop + 12 ? above : Math.min(pBot - 4, Y(anchor.c * (1 + Math.min(...all))) + 14)
    if (txt) out.push(`<text class="t" x="${plotW + 5}" y="${f1(ty)}" font-size="${FS_S}">${esc(txt)}</text>`)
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
  out.push(`<path d="${wicks.u.join('')}" stroke="${up}" fill="none"/><path d="${wicks.d.join('')}" stroke="${down}" fill="none"/>`)
  out.push(`<path d="${bodies.u.join('')}" fill="${up}"/><path d="${bodies.d.join('')}" fill="${down}"/>`)
  if (bodies.uh.length > 0) out.push(`<path d="${bodies.uh.join('')}" fill="${th.panel}" stroke="${up}" stroke-width="1.5"/>`)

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

  // Lab trades: a light box between the entry and exit closes, a dashed line across it, a hollow dot at the entry
  // and a filled one at the exit, in the up color when the trade made money and the down color when it lost.
  const tradeMarks = marks.filter(m => m.kind === 'span' && m.trade && m.t !== undefined && m.t2 !== undefined)
  if (tradeMarks.length > 0) {
    out.push('<g clip-path="url(#pp)" pointer-events="none">')
    for (const m of tradeMarks) {
      // Placed among all the candles: a trade that starts left of the chart still runs from its own entry close, and
      // the pane's edge cuts it. One wholly off the chart is left out.
      const j1 = candleIndexAt(input.candles, m.t as number, stepMs)
      const j2 = candleIndexAt(input.candles, m.t2 as number, stepMs)
      if (j1 < 0 || j2 < 0 || j2 - off < 0) continue
      const x1 = X(j1 - off)
      const x2 = X(j2 - off)
      const y1 = Y((input.candles[j1] as Candle).c)
      const y2 = Y((input.candles[j2] as Candle).c)
      const col = m.trade === 'won' ? up : down
      out.push(`<rect x="${f1(x1)}" y="${f1(Math.min(y1, y2))}" width="${f1(Math.max(1, x2 - x1))}" height="${f1(Math.max(1, Math.abs(y2 - y1)))}" fill="${col}" fill-opacity="${isLight ? '.12' : '.16'}"/>`)
      out.push(`<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${col}" stroke-width="1.2" stroke-dasharray="3 2"/>`)
      out.push(`<circle cx="${f1(x1)}" cy="${f1(y1)}" r="2.6" fill="${th.panel}" stroke="${col}" stroke-width="1.3"/><circle cx="${f1(x2)}" cy="${f1(y2)}" r="2.6" fill="${col}"/>`)
    }
    out.push('</g>')
  }

  // Levels across the chart with their price on the scale, and notes above their candle.
  out.push('<g clip-path="url(#pp)">')
  // Mark labels sit on the left edge; one that would cover the legend or another label moves to the right end.
  const taken: { x: number; y0: number; y1: number }[] = []
  const labelX = (top: number, h: number, w: number): number => {
    const right = Math.max(4, markEnd - w - 4)
    const free = (x: number) => !taken.some(t => Math.abs(t.x - x) < 40 && top < t.y1 + 1 && top + h > t.y0 - 1)
    const x = top >= legendBottom && free(4) ? 4 : free(right) ? right : 4
    taken.push({ x, y0: top, y1: top + h })
    return x
  }
  for (const m of marks) {
    if (m.kind === 'level') {
      const y = Y(m.price)
      out.push(`<line x1="0" x2="${markEnd}" y1="${f1(y)}" y2="${f1(y)}" stroke="${th.bright}" stroke-opacity=".45" stroke-dasharray="6 4"/>`)
      if (m.label) {
        const w = m.label.length * CH + 10
        const lx = labelX(y - 19, 17, w)
        out.push(`<rect class="k" x="${f1(lx)}" y="${f1(y - 19)}" width="${f1(w)}" height="17" rx="3"/><text class="b" x="${f1(lx + 5)}" y="${f1(y - 6)}" fill-opacity=".9">${esc(m.label)}</text>`)
      }
      if (y > pTop + 11 && y < pBot - 11)
        tags.push(`<rect x="${plotRight + 1}" y="${f1(y - 11)}" width="${SCALE - 3}" height="22" rx="3" fill="${th.bright}"/><text x="${plotRight + 7}" y="${f1(y + 4.5)}" font-weight="600" fill="${th.panel}">${esc(fmtMark(m.price))}</text>`)
    } else if (m.kind === 'trend' && m.t !== undefined && m.t2 !== undefined && m.price2 !== undefined && candles.length > 1) {
      // A ray through two candles, extended right like TradingView's trend line; points placed by time.
      const first = candles[0] as Candle
      const step = (candles[1] as Candle).t - first.t || 1
      const xt = (t: number) => X(0) + ((t - first.t) / step) * PITCH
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
        const lx = ax + 6 + w <= markEnd - 4 ? ax + 6 : Math.max(4, ax - 6 - w)
        out.push(`<text class="b" x="${f1(lx)}" y="${f1(ay + (y2 > y1 ? 14 : -6))}" fill-opacity=".85">${esc(m.label)}</text>`)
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
        const ty = y - 15 < pTop ? y + 14 : y - 5
        const w = text.length * CH_S + 8
        const lx = labelX(ty - 11, 15, w)
        out.push(`<rect class="k" x="${f1(lx)}" y="${f1(ty - 11)}" width="${f1(w)}" height="15" rx="2"/><text class="t" x="${f1(lx + 4)}" y="${f1(ty)}" font-size="${FS_S}">${esc(text)}</text>`)
      }
    } else if (m.kind === 'pin' && m.t !== undefined) {
      // A layer pin: an arrow under the candle pointing up, over it pointing down, or a dot at its price.
      const i = candleIndexAt(candles, m.t, stepMs)
      if (i < 0) continue
      const c = candles[i] as Candle
      const x = X(i)
      const pc = m.ink ?? th.bright
      let ly: number
      let py: number
      if (m.dir === 'up') {
        const y = Y(c.l) + 5
        out.push(`<path d="M${f1(x)} ${f1(y)}l4 6h-8Z" fill="${pc}"/>`)
        ly = y + 16
        py = y + 3
      } else if (m.dir === 'down') {
        const y = Y(c.h) - 5
        out.push(`<path d="M${f1(x)} ${f1(y)}l4 -6h-8Z" fill="${pc}"/>`)
        ly = y - 9
        py = y - 3
      } else {
        const y = Y(m.price)
        out.push(`<circle cx="${f1(x)}" cy="${f1(y)}" r="3" fill="${pc}" stroke="${th.panel}" stroke-width="1"/>`)
        ly = y - 7
        py = y
      }
      // A label that would run into the legend above or the volume below sits beside its pin instead, on its left
      // near the price scale; it never crosses the scale or the left edge, and a thin halo keeps it clear of wicks.
      if (m.label) {
        const isBeside = ly - 9 < pTop || ly > pBot
        const w = m.label.length * CH_S
        const isLeft = isBeside && x + 7 + w > plotRight
        const tx = isBeside ? (isLeft ? x - 7 : x + 7) : Math.min(plotRight - w / 2 - 2, Math.max(w / 2 + 2, x))
        const anchor = isBeside ? (isLeft ? 'end' : 'start') : 'middle'
        out.push(`<text class="t" x="${f1(tx)}" y="${f1(isBeside ? py + 3.5 : ly)}" fill="${pc}" font-size="${FS_S}" text-anchor="${anchor}" stroke="${th.panel}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(m.label)}</text>`)
      }
    } else if (m.kind === 'note' && m.t !== undefined) {
      // The candle that holds the note's time, so a note made on a shorter interval stays on its longer candle.
      const i = candleIndexAt(candles, m.t, stepMs)
      if (i < 0) continue
      const c = candles[i] as Candle
      const x = X(i)
      const y = Y(c.h) - 6
      const w = m.label.length * CH + 10
      const lx = Math.max(2, Math.min(plotW - w - 2, x - w / 2))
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
  out.push('</g>')
  out.push(...tags)

  // Last price: a dotted line and its tag on the scale, the interval under it.
  if (last) {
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
  const panes = shownLowers.map((s, k) => lowerPane(s, pBot + LH * k, LH))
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
  }

  // The legend: what each entry says never moves; the values follow the hovered candle, else the cursor.
  const paneRows = panes.map(p => {
    const long = plainName(p.study)
    // A name too wide for the pane keeps its short form ("MACD 12 26 9"), so its values stay in view.
    const name = 6 + 14 + long.length * CH + 6 + valueW(p.study) > plotRight - 4 ? p.study.label : long
    return { s: p.study, name, x: 6, y: p.y0 + 16, nameW: 14 + name.length * CH + 6 }
  })
  for (const r of [...studyRows, ...paneRows]) {
    const col = r.s.kind === 'supertrend' ? inks[4] : mainInk(r.s)
    // A pane's name sits in its title row over the pane's line: a soft backing keeps it clear.
    if (r.s.pane === 'lower') out.push(`<rect class="k" x="${r.x - 2}" y="${r.y - 13}" width="${f1(r.nameW + valueW(r.s) + 4)}" height="17" rx="3"/>`)
    // Supertrend's line takes the colour of its side: its swatch shows both, up on the left, down on the right.
    const swatch =
      r.s.kind === 'supertrend'
        ? `<rect x="${r.x}" y="${r.y - 10}" width="10" height="10" rx="2" fill="${inks[5]}"/><path d="M${r.x + 2} ${r.y - 10}h3v10h-3a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" fill="${col}"/>`
        : `<rect x="${r.x}" y="${r.y - 10}" width="10" height="10" rx="2" fill="${col}"/>`
    out.push(`${swatch}<text class="t" x="${r.x + 14}" y="${r.y}">${esc(r.name)}</text>`)
  }
  for (const r of namedRows) out.push(`<rect x="${f1(r.x)}" y="${r.y - 10}" width="10" height="10" rx="2" fill="${esc(r.ink || th.bright)}"/><text class="t" x="${f1(r.x + 14)}" y="${r.y}">${esc(r.name)}</text>`)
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
  const crossAt = (i: number): string => {
    const x = X(i)
    const c = candles[i] as Candle
    const y = Y(c.c)
    const t = pillOf(c, fmtTime(c.t, interval))
    const w = t.length * CH + 14
    return (
      `<path class="x" d="M${f1(x)} ${pTop}V${bottom}M0 ${f1(y)}H${plotRight}"/>` +
      `<rect class="xb" x="${plotRight + 1}" y="${f1(y - 11)}" width="${SCALE - 3}" height="22" rx="3"/><text class="xf" x="${plotRight + 7}" y="${f1(y + 4.5)}">${esc(fmtPrice(c.c))}</text>` +
      `<rect class="xb" x="${f1(Math.max(0, Math.min(plotRight - w, x - w / 2)))}" y="${bottom + 2}" width="${f1(w)}" height="21" rx="3"/>` +
      `<text class="xf m" x="${f1(Math.max(w / 2, Math.min(plotRight - w / 2, x)))}" y="${bottom + 17}">${esc(t)}</text>`
    )
  }

  // Hover: one group per candle, siblings, then the default legend, which a hovered group hides.
  const cursorI = candles.length - 1 - Math.max(0, Math.min(input.cursor, candles.length - 1))
  if (detail !== 'no-hover') {
    candles.forEach((_, i) => {
      out.push(`<g class="c"><rect class="hit" x="${f1(X(i) - PITCH / 2)}" y="${pTop}" width="${PITCH}" height="${bottom - pTop}"/><g class="h">${crossAt(i)}${legendAt(i, detail === 'full')}</g></g>`)
    })
  }
  out.push(`<g class="def">${input.cursor > 0 ? crossAt(cursorI) : ''}${legendAt(cursorI, true)}</g>`)
  out.push('</svg>')
  return out.join('')
}

/** What the chart says, for a reader that cannot see it. */
export function deskAlt(coin: string, interval: string, candles: readonly Candle[], hasFan: boolean, studies: readonly Study[]): string {
  const last = candles[candles.length - 1]
  const first = candles[0]
  if (!last || !first) return `${nameOf(coin)} ${interval} chart, no candles yet`
  // Over the last 24 hours (the chart holds more candles than it shows); left out where it cannot be told.
  const change = dayChange(candles)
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
 * the change over 24 hours, and a footer with where it was made. Same theme as the chart.
 */
export function shareCard(chart: string, candles: readonly Candle[], coin: string, interval: string, at: string, theme: Theme = 'dark', palette: Palette = PALETTES.classic): string {
  const t = THEMES[theme]
  const last = candles[candles.length - 1]
  // The change over the last 24 hours (the chart holds more candles than it shows); none on a weekly chart.
  const change = dayChange(candles)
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
    last ? `<text x="${CARD_W - 32}" y="50" text-anchor="end" font-size="30" font-weight="700" fill="${t.bright}">${esc(fmtPrice(last.c))}${change === null ? '' : `<tspan font-size="20" font-weight="400" fill="${ink}"> ${esc(fmtPct(change))} 24h</tspan>`}</text>` : '',
    inner,
    `<text x="32" y="${CARD_H - 18}" font-size="15" font-weight="700" fill="${t.bright}">DaviddTech Lab<tspan font-weight="400" fill="${t.text}"> · charted in Claude Code</tspan></text>`,
    `<text x="${CARD_W - 32}" y="${CARD_H - 18}" text-anchor="end" font-size="15" fill="${t.text}">${esc(at)} UTC · davidd.link/daviddtechplus</text>`,
    '</svg>',
  ]
  return out.filter(x => x !== '').join('\n')
}
