// The test picture: one test at a glance, for anyone, read top to bottom. The answer first (a word, one plain sentence
// and the luck line), the rule's result on the part it never saw next to just holding, the running total (the seen part
// squeezed on the left, the part it never saw as the hero), the last trades up close (each on its own candles, with its
// entry, stop and take profit zones, exit and how it closed), four facts and two grey lines. Pure: no `$`.

import type { Candle } from '../types'
import type { Palette } from './draw'
import { PALETTES, fmtTick, niceTicks } from './draw'
import { fmtPrice } from './data'
import type { TestResult, TestSpec, Trade } from './honest'
import { MIN_UNSEEN, chanceText, holdMade, stopSaid, triesSaid } from './honest'
import { MIN_CASES, conditionSeries } from './history'
import { dropShort, tradesDrop } from './drawdown_mc'
import { BEST_LEFT_OUT, withoutBest } from './livefill'
import type { Theme } from './svg'

export const TESTER_W = 720
/** Opened by itself in a wider window, the picture grows to this width (its words about 18 px), no wider. */
export const TESTER_GROW_W = 1100

export type TesterInput = {
  result: TestResult
  /** The candles the test ran on (its trades' indexes point into them). */
  candles: readonly Candle[]
  /** The coin or market by its plain name, e.g. "BTC", "Gold". */
  name: string
  interval: string
  theme?: Theme
  palette?: Palette
  /** When the picture was made (ms). */
  at: number
}

/** The four answers: beats luck, does not stand out, lost, too few trades to judge. */
export type Outcome = 'beat' | 'luck' | 'lost' | 'few'

export function outcomeOf(r: TestResult): Outcome {
  const u = r.unseen
  if (u.n < MIN_UNSEEN) return 'few'
  if (u.total <= 0 || u.avg <= 0) return 'lost'
  return r.luck?.survives ? 'beat' : 'luck'
}

const SANS = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
const W = TESTER_W
/** The canvas margin. */
const L = 24
const R = W - 24
/** Where the running total's plot ends: its end tags and % ticks sit in the 100 px right of it. */
const PR = R - 100
/** The share of the running total's width the seen part is squeezed into. */
const SEEN_W = 0.3
/** The last trades' panels: their height, the gap between them, and the left column with the words. */
const PANEL_H = 148
/** More height for every panel when one says its price move and costs apart (two 12 px lines for the candle count's one). */
const COST_H = 16
const PANEL_GAP = 12
const PANEL_LEFT = 216
/** Candles shown before a trade's entry and after its exit. */
const BEFORE = 8
const AFTER = 4

/**
 * The picture's colours by role: background, surface (bands, panels), ink (main words, the entry line), muted (labels,
 * the holding line), line (grid, zero line); up and down come from the palette (inks). Zone fills are this opaque.
 */
const THEMES = {
  dark: { bg: '#16181c', tile: '#1c1f24', grid: '#262a31', zero: '#3a3f47', text: '#9198a1', bright: '#d1d4dc', zone: 0.16 },
  light: { bg: '#fafafa', tile: '#f0f1f3', grid: '#e2e5e9', zero: '#c4c9cf', text: '#5f6670', bright: '#1c1f24', zone: 0.12 },
} as const

type Colors = { bg: string; tile: string; grid: string; zero: string; text: string; bright: string; zone: number }

/** Up and down: fills in the palette's own colours, lines and words a shade that reads on the surface (4.5:1 or more). */
/** Text-safe up and down inks on either panel (4.5:1), and the candle colours for fills; the desk chart's position tags use them too. */
export function inks(theme: Theme, palette: Palette): { good: string; bad: string; goodFill: string; badFill: string } {
  const blind = palette.up === PALETTES.colorblind.up
  const goodFill = hex(palette.up)
  const badFill = hex(palette.down)
  if (blind) return theme === 'dark' ? { good: '#4aa3df', bad: '#d68000', goodFill, badFill } : { good: '#00679f', bad: '#945600', goodFill, badFill }
  return theme === 'dark' ? { good: '#26a69a', bad: '#ef5350', goodFill, badFill } : { good: '#00695c', bad: '#c62828', goodFill, badFill }
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const r1 = (v: number) => Math.round(v * 10) / 10
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** The middle of the pixel a 1 px line falls on, so it draws sharp instead of smeared over two. */
const crisp = (v: number) => Math.round(v - 0.5) + 0.5

/**
 * Estimated text width in the system sans: no measuring in an SVG string, so by kind of character (digits are
 * tabular). Bold runs about 5% wider.
 */
export function textWidth(s: string, size: number, bold = false): number {
  let em = 0
  for (const ch of s) {
    if (/[0-9]/.test(ch)) em += 0.56
    else if (ch === ' ') em += 0.27
    else if (/[.,:;'|!il·]/.test(ch)) em += 0.26
    else if (/[fjrt()]/.test(ch)) em += 0.36
    else if (/[mw]/.test(ch)) em += 0.8
    else if (/[MW%]/.test(ch)) em += 0.86
    else if (/[A-Z]/.test(ch)) em += 0.62
    else if (/[−+→]/.test(ch)) em += 0.66
    else em += 0.52
  }
  return em * size * (bold ? 1.05 : 1)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthYear = (t: number) => `${MONTHS[new Date(t).getUTCMonth()]} ${new Date(t).getUTCFullYear()}`
const dayMonth = (t: number) => `${new Date(t).getUTCDate()} ${MONTHS[new Date(t).getUTCMonth()]}`
const dayMonthYear = (t: number) => `${dayMonth(t)} ${new Date(t).getUTCFullYear()}`
const hhmm = (t: number) => new Date(t).toISOString().slice(11, 16)

/** Thousands with commas: 1240.5 → "1,240.5". */
function commas(v: number, d: number): string {
  const [a = '0', b] = Math.abs(v).toFixed(d).split('.')
  return `${a.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${b !== undefined ? `.${b}` : ''}`
}

/** A level on the running total, as a signed %: +5%, −2.5%, and the zero line always "0%" (never "0.00000%" when the step is not round). */
export function levelLabel(v: number, tickStep: number): string {
  const pct = Number((v * 100).toPrecision(8))
  if (Math.abs(pct) <= Math.abs(tickStep * 100) * 1e-6) return '0%'
  return `${pct > 0 ? '+' : '−'}${fmtTick(Math.abs(pct), Number((tickStep * 100).toPrecision(8)))}%`
}

/** A share as a % with a real minus sign: +32.4%, −24.6%, 0.0%. */
export function pctText(v: number, d = 1): string {
  const s = commas(v * 100, d)
  const zero = s === commas(0, d)
  return `${v > 0 && !zero ? '+' : v < 0 && !zero ? '−' : ''}${s}%`
}

/** Decimals a result needs: one, two under 0.1% (so a small loss never reads as 0.0%), none from 10% on when `round`. */
const resultDecimals = (v: number, round = false) => (Math.abs(v) < 0.001 ? 2 : round && Math.abs(v) >= 0.1 ? 0 : 1)

/** A result as a signed %: +1.2%, −0.04%, 0.00%. */
export function resultPct(v: number, round = false): string {
  return pctText(v, resultDecimals(v, round))
}

/** A trade's result in words: "Won 1.2%", "Lost 0.04%", "Flat 0.00%" when it rounds to nothing. */
export function resultWords(ret: number): string {
  const s = commas(ret * 100, resultDecimals(ret))
  if (/^0\.0+$/.test(s)) return `Flat ${s}%`
  return `${ret > 0 ? 'Won' : 'Lost'} ${s}%`
}

/** Text cut at `max` characters with an ellipsis. */
const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`)

/** Text cut to fit `room` px at this size. */
function fit(s: string, size: number, room: number, bold = false): string {
  let k = s.length
  while (k > 8 && textWidth(cut(s, k), size, bold) > room) k--
  return cut(s, k)
}

/** A halo in the colour behind, so words on a plot stay readable over its lines. */
const halo = (behind: string) => ` stroke="${behind}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"`
const text = (x: number, y: number, s: string, size: number, fill: string, more = '') => `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" fill="${fill}"${more}>${esc(s)}</text>`
const BOLD = ' font-weight="600"'
const HEAVY = ' font-weight="700"'
const END = ' text-anchor="end"'
const MID = ' text-anchor="middle"'

/** The rule in plain words, for the header: "Enter when rsi < 30, exit when rsi > 50, stop 4%". */
export function ruleWords(r: TestResult): string {
  const s = r.spec
  return [
    `Enter when ${s.enter.said}`,
    s.exit ? `exit when ${s.exit.said}` : '',
    s.hold !== null ? `${s.exit ? 'or ' : 'exit '}after ${s.hold} candle${s.hold === 1 ? '' : 's'}` : '',
    s.stop !== undefined ? `stop ${stopSaid(s.stop)}%` : '',
    s.take !== undefined ? `take profit ${stopSaid(s.take)}%` : '',
  ]
    .filter(x => x !== '')
    .join(', ')
}

/** The answer's icon, drawn (never a font glyph) in a `size` px box at (x, y). */
function icon(kind: Outcome, x: number, y: number, ink: string, size: number): string {
  const g = (d: string) => `<g transform="translate(${r1(x)} ${r1(y)}) scale(${r1((size / 14) * 100) / 100})" fill="none" stroke="${ink}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</g>`
  if (kind === 'beat') return g('<circle cx="7" cy="7" r="6.2"/><path d="M4.2 7.3 L6.2 9.3 L9.9 5"/>')
  if (kind === 'lost') return g('<circle cx="7" cy="7" r="6.2"/><path d="M4.8 4.8 L9.2 9.2 M9.2 4.8 L4.8 9.2"/>')
  if (kind === 'luck') return g('<circle cx="7" cy="7" r="6.2"/><path d="M4.4 7 H9.6"/>')
  return g(`<circle cx="7" cy="7" r="6.2"/><path d="M5.3 5.4 A1.8 1.8 0 1 1 7.9 7 C7.2 7.4 7 7.8 7 8.4"/><circle cx="7" cy="10.4" r="0.5" fill="${ink}"/>`)
}

/** The running total after each trade, compounded as the test counts it: [time, total], starting at 0%. */
function steps(trades: readonly Trade[], t0: number): [number, number][] {
  const pts: [number, number][] = [[t0, 0]]
  let eq = 1
  for (const t of trades) {
    eq = Math.max(0, eq * (1 + t.ret))
    pts.push([t.t2, eq - 1])
  }
  return pts
}

/** A step line through running-total points: flat until each trade closes, then straight to its new total. */
function stepPath(pts: readonly [number, number][], x: (t: number) => number, y: (v: number) => number, endX: number): string {
  const first = pts[0] as [number, number]
  let d = `M${r1(x(first[0]))} ${r1(y(first[1]))}`
  for (let k = 1; k < pts.length; k++) {
    const p = pts[k] as [number, number]
    d += ` H${r1(x(p[0]))} V${r1(y(p[1]))}`
  }
  return `${d} H${r1(endX)}`
}

/** How a trade closed, in words: "closed at the stop", "closed by the rule", "closed after 12 candles", "still open". */
export function closedWords(t: Trade, spec: TestSpec, ruleSaid: (t: Trade) => boolean = () => true): string {
  if (t.open) return 'still open'
  if (t.why === 'stop') return 'closed at the stop'
  if (t.why === 'take') return 'closed at the take profit'
  if (spec.exit && (spec.hold === null || ruleSaid(t))) return 'closed by the rule'
  if (spec.hold !== null) return `closed after ${spec.hold} candle${spec.hold === 1 ? '' : 's'}`
  return 'closed by the rule'
}

/**
 * Whether the rule closed a trade (not its hold running out): before the hold's last candle, or on it when the exit
 * held there too. The candles are the ones the test ran on, which the trades' indexes point into.
 */
function ruleSaidFor(spec: TestSpec, cs: readonly Candle[]): (t: Trade) => boolean {
  const exitSeries = spec.exit && spec.hold !== null ? conditionSeries(spec.exit, cs) : null
  return t => (spec.hold !== null && t.j - t.i < spec.hold) || exitSeries?.[t.j] === true
}

/** How each trade of this rule closed, in words (closedWords), for trades run on these candles. */
export function closedBy(spec: TestSpec, cs: readonly Candle[]): (t: Trade) => string {
  const ruleSaid = ruleSaidFor(spec, cs)
  return t => closedWords(t, spec, ruleSaid)
}

/** The last trades shown up close, newest first: 3 at most. */
export function lastTrades(trades: readonly Trade[], max = 3): Trade[] {
  return trades.slice(-max).reverse()
}

/** A trade's stretch in words: "12 Dec 09:00 → 13 Dec 21:00", "12 Dec 09:00 → 21:00", "12 Dec → 24 Dec" on daily candles. */
function stretchWords(a: number, b: number, hours: boolean): string {
  const year = (t: number) => new Date(t).getUTCFullYear()
  const day = (t: number) => (year(a) !== year(b) ? dayMonthYear(t) : dayMonth(t))
  if (!hours) return `${day(a)} → ${day(b)}`
  return dayMonth(a) === dayMonth(b) && year(a) === year(b) ? `${day(a)} ${hhmm(a)} → ${hhmm(b)}` : `${day(a)} ${hhmm(a)} → ${day(b)} ${hhmm(b)}`
}

/** A price tag at the right of a chart: filled (the one level that closed the trade, or the rule's end) or plain words. */
type Tag = { y: number; s: string; ink: string; filled: boolean; arrow?: 'up' | 'down'; isAnchor?: boolean }

/**
 * Tags at least `gap` px apart inside [top, bottom], in the order of their own heights (two past the same edge keep
 * the order of their prices, never the order they were given in): the anchor (the entry) stays where it is, the others
 * move away from it in their order; then the whole set moves back inside the bounds when one ran past them. `onlyNeeded`: only
 * the tags in the way move back, so one far from the crowded edge stays on its line (the position on the chart).
 */
export function spreadTags<T extends { y: number; isAnchor?: boolean }>(tags: readonly T[], gap: number, top: number, bottom: number, onlyNeeded = false): T[] {
  const out = [...tags].sort((p, q) => p.y - q.y).map(t => ({ ...t, y: clamp(t.y, top, bottom) }))
  if (out.length === 0) return out
  const a = Math.max(0, out.findIndex(t => t.isAnchor))
  for (let k = a + 1; k < out.length; k++) (out[k] as T).y = Math.max((out[k] as T).y, (out[k - 1] as T).y + gap)
  for (let k = a - 1; k >= 0; k--) (out[k] as T).y = Math.min((out[k] as T).y, (out[k + 1] as T).y - gap)
  if (onlyNeeded) {
    const n = out.length - 1
    ;(out[n] as T).y = Math.min((out[n] as T).y, bottom)
    for (let k = n - 1; k >= 0; k--) (out[k] as T).y = Math.min((out[k] as T).y, (out[k + 1] as T).y - gap)
    ;(out[0] as T).y = Math.max((out[0] as T).y, top)
    for (let k = 1; k <= n; k++) (out[k] as T).y = Math.max((out[k] as T).y, (out[k - 1] as T).y + gap)
    return out
  }
  const over = (out[out.length - 1] as T).y - bottom
  if (over > 0) for (const t of out) t.y -= over
  const under = top - (out[0] as T).y
  if (under > 0) for (const t of out) t.y += under
  return out
}

/** The test picture, top to bottom: the answer, two big numbers, the running total, the last trades up close, four facts, two grey lines. */
export function testerSvg(o: TesterInput): string {
  const r = o.result
  const u = r.unseen
  const theme = o.theme ?? 'dark'
  const C: Colors = THEMES[theme]
  const K = inks(theme, o.palette ?? PALETTES.classic)
  const kind = outcomeOf(r)
  const side = r.spec.side
  // Under MIN_CASES trades a part has no numbers here, as in the reply (partLine): only how many there were.
  const [hasRule, hasSeen] = [u.n >= MIN_CASES, r.seen.n >= MIN_CASES]
  const tradesSaid = (n: number) => (n === 0 ? 'No trades' : `${n} trade${n === 1 ? '' : 's'}`)
  const cs = o.candles
  const out: string[] = []
  const add = (s: string) => out.push(s)
  const hasFunding = r.fundingFrom !== null
  const costs = hasFunding ? 'after fees and funding' : 'after fees'
  const where = `${o.name} ${o.interval}`
  const candleMs = cs.length > 1 ? (cs[1] as Candle).t - (cs[0] as Candle).t : 3_600_000
  const hours = candleMs < 86_400_000
  /** The answer's colour: up when it beats luck, down when it lost, else muted. The rule's line and number: ink when muted. */
  const verdictInk = kind === 'beat' ? K.good : kind === 'lost' ? K.bad : C.text
  const ruleInk = kind === 'beat' ? K.good : kind === 'lost' ? K.bad : C.bright
  const fillOf = (v: number) => (v > 0 ? K.goodFill : K.badFill)
  const inkOf = (ret: number) => (/^Flat/.test(resultWords(ret)) ? C.text : ret > 0 ? K.good : K.bad)

  // ---- Header: what was tested, where and when.
  add(text(L, 30, `${o.name} · ${o.interval} · ${side}`, 16, C.bright, BOLD))
  const venue = r.venue.startsWith('your file') ? 'Your file' : r.venue
  add(text(R, 30, `${venue} · ${monthYear(r.from)} to ${monthYear(r.to)}`, 12, C.text, END))
  add(text(L, 50, fit(ruleWords(r), 13, R - L), 13, C.text))

  // ---- The answer: a band in its colour with a drawn icon, its word, one big sentence and the luck line.
  const chip = { beat: 'Beats luck', luck: 'No better than luck', lost: 'Lost', few: 'Too few trades' }[kind]
  const l = r.luck
  const chance = l ? `Luck alone gives a result this good ${chanceText(l.p)} of the time${kind === 'beat' && l.isLowPower ? ', on under 50 trades' : ''}.` : 'The luck check did not run.'
  const head = {
    beat: 'On history, this rule beat luck.',
    luck: l ? 'This rule does not stand out from luck.' : 'This rule made money on the part it never saw.',
    lost: u.total <= 0 ? 'This rule lost on the part it never saw.' : 'This rule did not carry over to the part it never saw.',
    few: 'Too few trades to judge this rule.',
  }[kind]
  const why = {
    beat: chance,
    luck: chance,
    lost: u.total <= 0 ? `It ended at ${resultPct(u.total)} ${costs}.` : `Its average trade lost money ${costs}.`,
    few: `${u.n} trade${u.n === 1 ? '' : 's'} on the part it never saw; ${MIN_UNSEEN} are needed.`,
  }[kind]
  let y = 74
  const bandH = 104
  add(`<rect x="${L}" y="${y}" width="${R - L}" height="${bandH}" rx="8" fill="${verdictInk}" fill-opacity="0.1"/>`)
  add(icon(kind, L + 16, y + 16, verdictInk, 24))
  add(text(L + 16 + 24 + 8, y + 33, chip, 13, verdictInk, BOLD))
  add(text(L + 16, y + 68, fit(head, 22, R - L - 32, true), 22, C.bright, HEAVY))
  add(text(L + 16, y + 90, fit(why, 13, R - L - 32), 13, C.text))
  y += bandH + 24

  // ---- Two big numbers: the rule on the part it never saw, and just holding over the same stretch.
  const c0 = cs[r.cut] as Candle | undefined
  const cN = cs[cs.length - 1] as Candle | undefined
  const tileW = (R - L - 16) / 2
  const tileH = 96
  const tile = (x: number, label: string, value: string, ink: string, sub: string) => {
    add(`<rect x="${r1(x)}" y="${y}" width="${r1(tileW)}" height="${tileH}" rx="8" fill="${C.tile}"/>`)
    add(text(x + 16, y + 26, fit(label, 13, tileW - 32), 13, C.text))
    add(text(x + 16, y + 64, value, 36, ink, HEAVY))
    add(text(x + 16, y + 82, fit(sub, 12, tileW - 32), 12, C.text))
  }
  // Over a new year each end says its year, as a trade's own dates do.
  const dateOf = c0 && cN && new Date(c0.t).getUTCFullYear() !== new Date(cN.t).getUTCFullYear() ? dayMonthYear : dayMonth
  const stretch = c0 && cN ? `${dateOf(c0.t)} to ${dateOf(cN.t)}` : ''
  const holdWord = side === 'long' ? `Just holding ${o.name}, same stretch` : `Just staying short ${o.name}, same stretch`
  const total = hasRule ? resultPct(u.total) : tradesSaid(u.n)
  tile(L, 'This rule, on the part it never saw', total, hasRule ? ruleInk : C.text, `${hasRule ? `${commas(u.n, 0)} trades` : u.n > 0 ? `under ${MIN_CASES}, so no numbers` : 'so no numbers'}${stretch ? ` · ${stretch}` : ''}`)
  // Small, beside that total (from 30 trades on): the same total without its 3 best trades.
  const best = withoutBest(u.trades)
  if (best) {
    const bx = L + 16 + textWidth(total, 36, true) + 10
    const small = [false, true].map(round => `${resultPct(best.without, round)} without best ${BEST_LEFT_OUT}`).find(x => bx + textWidth(x, 12) <= L + tileW - 8)
    if (small) add(text(bx, y + 64, small, 12, C.text))
  }
  tile(L + tileW + 16, holdWord, resultPct(u.hold), C.text, side === 'long' ? 'what the price did by itself' : 'what a short did by itself')
  y += tileH

  // ---- The running total: the seen part squeezed on the left, then the part it never saw, the rule next to holding.
  y += 32 + 10
  const holdName = side === 'long' ? `Just holding ${o.name}` : `Just staying short ${o.name}`
  add(text(L, y, 'Running total', 13, C.bright, BOLD))
  {
    // The legend right of the title: a swatch of each line and its name.
    const items = [
      ...(hasRule || hasSeen ? [{ s: 'This rule', ink: hasRule ? ruleInk : C.text, w: 2.5 }] : []),
      { s: holdName, ink: C.text, w: 1.5 },
    ]
    let x = R
    for (const it of [...items].reverse()) {
      x -= textWidth(it.s, 12)
      add(text(x, y, it.s, 12, C.text))
      x -= 6 + 12
      add(`<line x1="${r1(x)}" x2="${r1(x + 12)}" y1="${y - 4}" y2="${y - 4}" stroke="${it.ink}" stroke-width="${it.w}" stroke-linecap="round"/>`)
      x -= 16
    }
  }
  // The plot: a 24 px strip on top for its two captions (no line runs there), then the lines.
  const top = y + 16
  const dataTop = top + 24
  const plotH = 160
  const bottom = dataTop + plotH
  const split = L + Math.round((PR - L) * SEEN_W)
  if (c0 && cN && cN.t > c0.t) {
    const pts = steps(hasRule ? u.trades : [], c0.t)
    const held = cs.slice(r.cut).map(c => [c.t, holdMade(c.c / c0.c - 1, side)] as [number, number])
    const ruleLo = Math.min(0, ...pts.map(p => p[1]))
    const ruleHi = Math.max(0, ...pts.map(p => p[1]))
    let hLo = Infinity
    let hHi = -Infinity
    for (const p of held) {
      hLo = Math.min(hLo, p[1])
      hHi = Math.max(hHi, p[1])
    }
    // One scale for both lines; when holding would leave the rule's line under a quarter of the height, the scale fits
    // the rule 4 times over (the room going the way holding went) and holding is cut at the edge.
    const rSpan = Math.max(0.01, ruleHi - ruleLo)
    let lo = Math.min(ruleLo, hLo)
    let hi = Math.max(ruleHi, hHi)
    if (hasRule && rSpan < (hi - lo) / 4) {
      const room = rSpan * 3
      const below = Math.max(0, ruleLo - hLo)
      const above = Math.max(0, hHi - ruleHi)
      const share = below + above > 0 ? below / (below + above) : 0.5
      lo = Math.min(ruleLo, ruleHi - rSpan) - room * share
      hi = Math.max(ruleHi, ruleLo + rSpan) + room * (1 - share)
    }
    const pad = (hi - lo) * 0.08 || 0.01
    lo -= pad
    hi += pad
    const yv = (v: number) => bottom - ((v - lo) / (hi - lo)) * plotH
    const xu = (t: number) => split + ((t - c0.t) / (cN.t - c0.t)) * (PR - split)
    const y0 = yv(0)
    const id = `t${theme[0]}${kind[0]}`
    add(
      `<defs><clipPath id="${id}p"><rect x="${L}" y="${dataTop}" width="${PR - L}" height="${plotH}"/></clipPath>` +
        `<clipPath id="${id}a"><rect x="${split}" y="${dataTop}" width="${PR - split}" height="${r1(Math.max(0, y0 - dataTop))}"/></clipPath>` +
        `<clipPath id="${id}b"><rect x="${split}" y="${r1(y0)}" width="${PR - split}" height="${r1(Math.max(0, bottom - y0))}"/></clipPath></defs>`,
    )
    // The seen part, squeezed into the left 30% on a surface: the rule's line on the shared scale when it fits, else
    // squeezed to fit (never stretched past it), its zero on the shared zero line when that leaves it room.
    add(`<rect x="${L}" y="${top}" width="${split - L}" height="${bottom - top}" fill="${C.tile}"/>`)
    const sp = steps(hasSeen ? r.seen.trades : [], r.from)
    const sLo = Math.min(0, ...sp.map(p => p[1]))
    const sHi = Math.max(0, ...sp.map(p => p[1]))
    const kShared = plotH / (hi - lo)
    const kFit = Math.min(sHi > 0 ? (y0 - dataTop) / sHi : Infinity, sLo < 0 ? (bottom - 8 - y0) / -sLo : Infinity)
    const kAnchored = Math.min(kShared, kFit)
    const anchored = kAnchored > 0 && (kAnchored === kShared || kAnchored * (sHi - sLo) >= plotH * 0.3)
    const kSeen = anchored ? kAnchored : Math.min(kShared, (bottom - 8 - dataTop) / Math.max(1e-9, sHi - sLo))
    const zeroSeen = anchored ? y0 : dataTop + (bottom - 8 - dataTop - kSeen * (sHi - sLo)) / 2 + kSeen * sHi
    const ys = (v: number) => zeroSeen - v * kSeen
    const xs = (t: number) => L + ((t - r.from) / Math.max(1, r.cutT - r.from)) * (split - L)
    if (!anchored) add(`<line x1="${L}" x2="${split}" y1="${crisp(zeroSeen)}" y2="${crisp(zeroSeen)}" stroke="${C.zero}" stroke-width="1"/>`)
    if (hasSeen) add(`<path d="${stepPath(sp, xs, ys, split)}" fill="none" stroke="${C.text}" stroke-width="1.5" stroke-linejoin="round"/>`)
    add(text(L + 8, top + 17, 'Seen part (shrunk)', 12, C.text))
    if (!hasSeen) add(text((L + split) / 2, (dataTop + bottom) / 2 + 24, r.seen.n > 0 ? `${tradesSaid(r.seen.n)}, no numbers` : 'No trades', 12, C.text, MID))
    if (hasSeen) {
      // Its end value at the band's edge, above the line (6 px clear of it) or under it, wherever the line leaves room.
      const seenEnd = (sp[sp.length - 1] as [number, number])[1]
      const said = resultPct(seenEnd, true)
      // A step goes up or down as well as along, so each place is held against the whole way of the line there.
      const from = split - 8 - textWidth(said, 12) - 4
      const near = sp.map((p, q) => ({ y: ys(p[1]), y2: ys((sp[Math.min(q + 1, sp.length - 1)] as [number, number])[1]), x2: q + 1 < sp.length ? xs((sp[q + 1] as [number, number])[0]) : split })).filter(p => p.x2 >= from)
      const free = (base: number) => base - 10 >= dataTop && base + 3 <= bottom && near.every(v => Math.max(v.y, v.y2) < base - 12 || Math.min(v.y, v.y2) > base + 5)
      const yEnd = ys(seenEnd)
      const base = [yEnd - 14, yEnd + 18, yEnd - 28, yEnd + 32, dataTop + 11, bottom - 4, yEnd - 46, yEnd + 50, yEnd - 70, yEnd + 74].find(free) ?? (yEnd - 14 < dataTop + 10 ? yEnd + 18 : yEnd - 14)
      add(text(split - 8, base, said, 12, C.text, `${END}${halo(C.tile)}`))
    }
    add(text(split + 8, top + 17, 'Never seen from here', 12, C.bright))
    // Round % levels for the part it never saw, the zero line across the whole plot (across the unseen part only when
    // the seen part has its own).
    const levels = niceTicks(lo, hi, 3)
    const tickStep = levels.length > 1 ? Number(((levels[1] as number) - (levels[0] as number)).toPrecision(8)) : hi - lo
    const ticks = levels.filter(v => Math.abs(v) > tickStep * 1e-6)
    for (const v of ticks) add(`<line x1="${split}" x2="${PR}" y1="${crisp(yv(v))}" y2="${crisp(yv(v))}" stroke="${C.grid}" stroke-width="1"/>`)
    add(`<line x1="${anchored ? L : split}" x2="${PR}" y1="${crisp(y0)}" y2="${crisp(y0)}" stroke="${C.zero}" stroke-width="1"/>`)
    // The rule: its area to the zero line (up above it, down below), then its step line.
    const line = stepPath(pts, xu, yv, PR)
    if (hasRule) add(`<path d="${line} V${r1(y0)} Z" fill="${K.goodFill}" fill-opacity="${C.zone}" clip-path="url(#${id}a)"/>`)
    if (hasRule) add(`<path d="${line} V${r1(y0)} Z" fill="${K.badFill}" fill-opacity="${C.zone}" clip-path="url(#${id}b)"/>`)
    // Holding: when it ends off the scale, its line stops where it first leaves the plot that way, with a small arrow
    // there; a short trip past the other edge runs along that edge.
    const ruleEnd = (pts[pts.length - 1] as [number, number])[1]
    const holdEnd = (held[held.length - 1] as [number, number])[1]
    const holdOut = holdEnd > hi ? 'up' : holdEnd < lo ? 'down' : undefined
    let heldShown = held
    let leaves: { x: number; dir: 'up' | 'down' } | null = null
    if (holdOut) {
      const q = Math.max(1, held.findIndex(p => (holdOut === 'up' ? p[1] > hi : p[1] < lo)))
      const p0 = held[q - 1] as [number, number]
      const p1 = held[q] as [number, number]
      const edge = holdOut === 'up' ? hi : lo
      const f = clamp((edge - p0[1]) / (p1[1] - p0[1] || 1), 0, 1)
      const t = p0[0] + f * (p1[0] - p0[0])
      heldShown = [...held.slice(0, q), [t, edge]]
      leaves = { x: xu(t), dir: holdOut }
    }
    heldShown = heldShown.map(p => [p[0], clamp(p[1], lo, hi)] as [number, number])
    const heldPath = heldShown.map((p, q) => `${q === 0 ? 'M' : 'L'}${r1(xu(p[0]))} ${r1(yv(p[1]))}`).join(' ')
    add(`<path d="${heldPath}" fill="none" stroke="${C.text}" stroke-width="1.5" stroke-linejoin="round" clip-path="url(#${id}p)"/>`)
    if (leaves) {
      const ax = clamp(leaves.x, split + 6, PR - 6)
      add(leaves.dir === 'down' ? `<path d="M${r1(ax)} ${bottom} l-4 -7 h8 Z" fill="${C.text}"/>` : `<path d="M${r1(ax)} ${dataTop} l-4 7 h8 Z" fill="${C.text}"/>`)
    }
    if (hasRule) add(`<path d="${line}" fill="none" stroke="${ruleInk}" stroke-width="2.5" stroke-linejoin="round" clip-path="url(#${id}p)"/>`)
    // End dots and the tags in the gutter: the rule's filled, holding's in plain words (at the edge, with an arrow,
    // when its line was cut there).
    if (hasRule) add(`<circle cx="${PR}" cy="${r1(yv(ruleEnd))}" r="4" fill="${ruleInk}"/>`)
    if (!holdOut) add(`<circle cx="${PR}" cy="${r1(yv(holdEnd))}" r="4" fill="${C.text}"/>`)
    const ruleTag = `Rule ${resultPct(u.total, true)}`
    const holdTag = `${side === 'long' ? 'Holding' : 'Short'} ${resultPct(holdEnd, true)}`
    const tags = spreadTags(
      [
        ...(hasRule ? [{ y: yv(ruleEnd), s: ruleTag, ink: ruleInk, filled: true, isAnchor: true }] : []),
        { y: holdOut === 'up' ? dataTop : holdOut === 'down' ? bottom : yv(holdEnd), s: holdTag, ink: C.text, filled: false, ...(holdOut ? { arrow: holdOut } : {}) },
      ] as Tag[],
      22,
      dataTop + 4,
      bottom - 4,
    )
    for (const v of [0, ...ticks]) {
      if (tags.some(t => Math.abs(t.y - yv(v)) < 16)) continue
      add(text(PR + 8, yv(v) + 4, levelLabel(v, tickStep), 12, C.text))
    }
    for (const t of tags) add(tagSvg(t, PR + 8, C))
    const long = r.to - r.from > 120 * 86_400_000
    const date = (t: number) => (long ? monthYear(t) : dayMonth(t))
    add(text(L, bottom + 20, date(r.from), 12, C.text))
    add(text(split, bottom + 20, date(c0.t), 12, C.text, MID))
    add(text(PR, bottom + 20, date(cN.t), 12, C.text, END))
  }
  y = bottom + 20

  // ---- The last trades up close, newest first: each on its own candles, as TradingView's position tool draws one.
  const shown = lastTrades(u.trades).filter(t => cs[t.i] && cs[t.j])
  y += 32 + 10
  const title = shown.length === 0 ? 'The last trades, up close' : shown.length === 1 ? 'The last trade, up close' : `The last ${shown.length} trades, up close`
  add(text(L, y, `${title}${hours && shown.length > 0 ? ' · times in UTC' : ''}`, 13, C.bright, BOLD))
  y += 16
  if (shown.length === 0) {
    add(`<rect x="${L}" y="${y}" width="${R - L}" height="64" rx="8" fill="${C.tile}"/>`)
    add(text((L + R) / 2, y + 36, 'No trades on the part it never saw', 13, C.text, MID))
    y += 64
  } else {
    // Closed before the hold ran out: the rule closed it; on the hold's last candle, the rule if it held there too.
    const ruleSaid = ruleSaidFor(r.spec, cs)
    const panels = shown.map(t => tradePanel(t, cs, r.spec, C, K, ruleSaid))
    const tagW = Math.max(...panels.map(p => p.tagW))
    // A trade whose price moved one way while its result went the other (or a result under 0.1%) says both, so an
    // exit over the entry next to "Lost" reads plainly: the price move, then what fees (and funding) took.
    const isCosted = (t: Trade) => Math.sign(t.gross) !== Math.sign(t.ret) || Math.abs(t.ret) < 0.001
    const panelH = shown.some(isCosted) ? PANEL_H + COST_H : PANEL_H
    shown.forEach((t, k) => {
      const p = panels[k] as ReturnType<typeof tradePanel>
      const ty = y + k * (panelH + PANEL_GAP)
      add(`<rect x="${L}" y="${ty}" width="${R - L}" height="${panelH}" rx="8" fill="${C.tile}"/>`)
      const tx = L + 16
      const costed = isCosted(t)
      // A panel without the cost lines, in a picture with them, keeps its words in the middle of the taller panel.
      const dy = costed ? 0 : (panelH - PANEL_H) / 2
      add(text(tx, ty + dy + 28, `Trade ${u.trades.length - k}`, 13, C.bright, BOLD))
      add(text(tx, ty + dy + 46, stretchWords(t.t, t.t2, hours), 12, C.text))
      add(text(tx, ty + dy + 84, resultWords(t.ret), 22, inkOf(t.ret), HEAVY))
      add(text(tx, ty + dy + 106, p.closed, 13, C.text))
      if (costed) {
        add(text(tx, ty + 126, `price ${resultPct(t.gross)}`, 12, C.text))
        add(text(tx, ty + 142, `${hasFunding ? 'fees and funding' : 'fees'} ${resultPct(t.ret - t.gross)}`, 12, C.text))
      } else if (!/after \d+ candle/.test(p.closed)) {
        // How long it ran, unless the words above already say it.
        add(text(tx, ty + dy + 126, `${t.j - t.i} candle${t.j - t.i === 1 ? '' : 's'}${t.open ? ' so far' : ''}`, 12, C.text))
      }
      add(p.draw(L + PANEL_LEFT, R - 16 - tagW - 8, ty + 16, ty + panelH - 16))
    })
    y += shown.length * panelH + (shown.length - 1) * PANEL_GAP
  }

  // ---- Four facts, no boxes.
  y += 24
  const won = Math.round(u.winShare * u.n)
  const facts: [string, string][] = [
    ['Trades', commas(u.n, 0)],
    ...(hasRule ? ([['Trades won', `${won} of ${u.n}`], ['Average trade', resultPct(u.avg)], ['Deepest drop', resultPct(u.maxDrawdown)]] as [string, string][]) : []),
  ]
  facts.forEach(([label, value], k) => {
    const fx = L + k * ((R - L) / 4)
    add(text(fx, y + 12, label, 12, C.text))
    add(text(fx, y + 42, value, 22, C.bright, HEAVY))
  })
  if (u.trades.some(t => t.open)) add(text(L + textWidth(facts[0]?.[1] ?? '', 22, true) + 8, y + 42, 'the last still open', 12, C.text))
  if (!hasRule) add(text(R, y + 12, `Under ${MIN_CASES} trades: no share won, average or drop.`, 12, C.text, END))
  // Beside the fourth fact's name: a drop inside a trade that came back is not in it.
  if (hasRule) add(text(L + 3 * ((R - L) / 4) + textWidth(facts[3]?.[0] ?? '', 12) + 8, y + 12, 'at trade closes', 12, C.text))
  // Small, under the deepest drop (the fourth fact, from 30 trades on): its middle 90% with the same trades reshuffled.
  const drop = tradesDrop(u.trades)
  if (drop) {
    const fx = L + 3 * ((R - L) / 4)
    add(text(fx, y + 60, fit(dropShort(drop), 12, R - fx), 12, C.text))
  }
  y += drop ? 58 : 42

  // ---- Two grey lines: the earlier part, and what the check counted; the source and date at the right.
  const s = r.seen
  const first = s.n > 0 && !hasSeen ? `The earlier 70%, seen while making the rule: ${tradesSaid(s.n)}, under ${MIN_CASES}, so no numbers.` : s.n > 0 ? `The earlier 70%, seen while making the rule: ${resultPct(s.total)}, ${s.n} trade${s.n === 1 ? '' : 's'}, ${Math.round(s.winShare * 100)}% won.` : 'The earlier 70%, seen while making the rule: no trades.'
  // The luck check's own count (luckLine): the tries that saw the unseen part, next to every try there. With tries on
  // the coin's other timeframes the sum over all of them, as the luck line ends with it.
  const all = triesSaid(r, where)
  const counted = all !== '' ? all : !l
    ? `${r.tries} ${r.tries === 1 ? 'try' : 'tries'} on ${where} so far.`
    : l.family > 1
      ? r.tries > l.family
        ? `Judged with the ${l.family} tries on ${where} that saw this part, ${r.tries} in all.`
        : `Judged with all ${l.family} tries on ${where}.`
      : r.older
        ? `Judged on its own: earlier tries on ${where} could not be run again.`
        : r.tries > 1
          ? `Judged on its own, ${r.tries} tries on ${where} so far.`
          : `One rule tried so far on ${where}.`
  const fee = `${Number((r.spec.fee * 100).toFixed(4))}% a side`
  const second = `${counted} ${hasFunding ? `Fees (${fee}) and funding counted.` : `Fees (${fee}) counted.`}`
  const brand = `DaviddTech Lab · ${dayMonthYear(o.at)}`
  const room = (s2: string) => textWidth(s2, 12) + 24 + textWidth(brand, 12) <= R - L
  y += 32
  add(text(L, y, first, 12, C.text))
  add(text(L, y + 18, second, 12, C.text))
  const brandY = room(first) ? y : room(second) ? y + 18 : y + 36
  add(text(R, brandY, brand, 12, C.text, END))
  const H = Math.ceil(Math.max(y + 18, brandY) + 24)

  // Fixed size for viewers that need one, shrinking to fit a narrower window (the viewBox keeps its shape).
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="max-width:100%;height:auto" font-family="${SANS}">`,
    `<style>text{font-variant-numeric:tabular-nums}@media (min-width:${W + 1}px){:root{width:min(100%,${TESTER_GROW_W}px)}}</style>`,
    `<rect width="${W}" height="${H}" fill="${C.bg}"/>`,
    ...out,
    '</svg>',
  ].join('\n')
}

/** One price tag at x: a filled box (text in the background colour) or the words alone, an arrow first when cut at the edge. */
function tagSvg(t: Tag, x: number, C: Colors): string {
  const arrowW = t.arrow ? 10 : 0
  const w = textWidth(t.s, 12, t.filled) + 12 + arrowW
  const ink = t.filled ? C.bg : t.ink
  const parts: string[] = []
  if (t.filled) parts.push(`<rect x="${r1(x)}" y="${r1(t.y - 10)}" width="${r1(w)}" height="20" rx="4" fill="${t.ink}"/>`)
  if (t.arrow) {
    const ax = x + 6 + 4
    parts.push(t.arrow === 'up' ? `<path d="M${r1(ax)} ${r1(t.y - 4)} l4 7 h-8 Z" fill="${ink}"/>` : `<path d="M${r1(ax)} ${r1(t.y + 4)} l4 -7 h-8 Z" fill="${ink}"/>`)
  }
  parts.push(text(x + 6 + arrowW, t.y + 4, t.s, 12, ink, t.filled ? BOLD : ''))
  return parts.join('\n')
}

/**
 * One trade up close: its own candles (8 before the entry to 4 after the exit) on its own price scale, the take profit
 * and stop zones from the entry (or, with neither, the box from the entry to the exit), the entry and exit marked, and
 * the levels' prices as tags at the right. Levels far off the candles are cut at the edge so the candles stay readable.
 */
function tradePanel(t: Trade, cs: readonly Candle[], spec: TestSpec, C: Colors, K: ReturnType<typeof inks>, ruleSaid: (t: Trade) => boolean) {
  const sgn = spec.side === 'long' ? 1 : -1
  const entry = (cs[t.i] as Candle).c
  const exit = t.px ?? (cs[t.j] as Candle).c
  const stopPx = spec.stop !== undefined ? entry * (1 - sgn * spec.stop) : null
  const takePx = spec.take !== undefined ? entry * (1 + sgn * spec.take) : null
  const a = Math.max(0, t.i - BEFORE)
  const b = Math.min(cs.length - 1, t.j + AFTER)
  const vis = cs.slice(a, b + 1)
  let lo = Math.min(entry, exit, ...vis.map(c => c.l))
  let hi = Math.max(entry, exit, ...vis.map(c => c.h))
  // Levels far off the candles stretch the scale by 3/4 of the candles' range at most; past that they are cut at the edge.
  const span = hi - lo || hi * 0.01 || 1
  const [bLo, bHi] = [lo, hi]
  for (const p of [stopPx, takePx]) {
    if (p === null) continue
    lo = Math.min(lo, Math.max(p, bLo - span * 0.75))
    hi = Math.max(hi, Math.min(p, bHi + span * 0.75))
  }
  // Flat candles with no stop or take profit: a plain range around the price.
  const pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.01 || 1
  lo -= pad
  hi += pad
  const flat = /^Flat/.test(resultWords(t.ret))
  const resInk = flat ? C.text : t.ret > 0 ? K.good : K.bad
  const resFill = flat ? C.text : t.ret > 0 ? K.goodFill : K.badFill
  const same = (p: number | null) => p !== null && Math.abs(exit - p) <= Math.abs(p) * 1e-9
  const tagsAt: (Omit<Tag, 'y'> & { price: number })[] = []
  if (takePx !== null) tagsAt.push({ price: takePx, s: `Take profit ${fmtPrice(takePx)}`, ink: K.good, filled: t.why === 'take' })
  tagsAt.push({ price: entry, s: `Entry ${fmtPrice(entry)}`, ink: C.bright, filled: false, isAnchor: true })
  if (stopPx !== null) tagsAt.push({ price: stopPx, s: `Stop ${fmtPrice(stopPx)}`, ink: K.bad, filled: t.why === 'stop' })
  if (t.open) tagsAt.push({ price: exit, s: `Now ${fmtPrice(exit)}`, ink: C.text, filled: false })
  else if (!(t.why === 'stop' && same(stopPx)) && !(t.why === 'take' && same(takePx))) tagsAt.push({ price: exit, s: `Exit ${fmtPrice(exit)}`, ink: C.text, filled: !t.why })
  const tagW = Math.max(...tagsAt.map(g => textWidth(g.s, 12, g.filled) + 12 + (g.price > hi || g.price < lo ? 10 : 0)))
  const draw = (x0: number, x1: number, top: number, bottom: number): string => {
    const out: string[] = []
    const add = (s: string) => out.push(s)
    const n = vis.length
    const slot = (x1 - x0) / n
    const x = (i: number) => x0 + (i - a + 0.5) * slot
    const y = (p: number) => bottom - ((p - lo) / (hi - lo)) * (bottom - top)
    const yc = (p: number) => clamp(y(p), top, bottom)
    const xA = x(t.i)
    const xB = Math.max(xA + 2, x(t.j))
    const yE = y(entry)
    const zone = (p: number, fill: string) => add(`<rect x="${r1(xA)}" y="${r1(Math.min(yE, yc(p)))}" width="${r1(xB - xA)}" height="${r1(Math.max(1, Math.abs(yE - yc(p))))}" fill="${fill}" fill-opacity="${C.zone}"/>`)
    // Zones first, under the candles.
    if (takePx !== null) zone(takePx, K.goodFill)
    if (stopPx !== null) zone(stopPx, K.badFill)
    if (takePx === null && stopPx === null) zone(exit, resFill)
    // The candles at full strength: bodies, then only wicks over 60 candles, a close line over 120.
    if (n > 120) {
      add(`<path d="${vis.map((c, k) => `${k === 0 ? 'M' : 'L'}${r1(x(a + k))} ${r1(y(c.c))}`).join(' ')}" fill="none" stroke="${C.text}" stroke-width="1.25" stroke-linejoin="round"/>`)
    } else {
      // Bodies an odd number of pixels wide round a sharp 1 px wick.
      const body = Math.max(1, 2 * Math.floor(Math.min(10, slot * 0.62) / 2) + 1)
      vis.forEach((c, k) => {
        const ink = c.c >= c.o ? K.goodFill : K.badFill
        const cx = n > 60 ? r1(x(a + k)) : crisp(x(a + k))
        add(`<line x1="${cx}" x2="${cx}" y1="${r1(y(c.h))}" y2="${r1(y(c.l))}" stroke="${ink}" stroke-width="${n > 60 ? r1(Math.max(1, slot * 0.6)) : 1}"/>`)
        if (n <= 60) add(`<rect x="${cx - body / 2}" y="${r1(y(Math.max(c.o, c.c)))}" width="${body}" height="${r1(Math.max(1, Math.abs(y(c.o) - y(c.c))))}" fill="${ink}"/>`)
      })
    }
    // The levels across the trade: take profit and stop 1.5 px in their colours, the entry 1 px in ink.
    const level = (p: number, ink: string, w: number) => {
      if (p > hi || p < lo) return
      const ly = w === 1 ? crisp(y(p)) : r1(y(p))
      add(`<line x1="${r1(xA)}" x2="${r1(xB)}" y1="${ly}" y2="${ly}" stroke="${ink}" stroke-width="${w}"/>`)
    }
    if (takePx !== null) level(takePx, K.good, 1.5)
    if (stopPx !== null) level(stopPx, K.bad, 1.5)
    level(entry, C.bright, 1)
    // Entry to exit: a dashed line in the result's colour, a hollow dot at the entry, a filled one at the exit.
    const yX = y(exit)
    add(`<line x1="${r1(xA)}" x2="${r1(xB)}" y1="${r1(yE)}" y2="${r1(yX)}" stroke="${resInk}" stroke-width="1.5" stroke-dasharray="4 3"/>`)
    const k0 = cs[t.i] as Candle
    add(
      sgn === 1
        ? `<path d="M${r1(xA)} ${r1(y(k0.l) + 4)} l4 7 h-8 Z" fill="${C.bright}"/>`
        : `<path d="M${r1(xA)} ${r1(y(k0.h) - 4)} l4 -7 h-8 Z" fill="${C.bright}"/>`,
    )
    add(`<circle cx="${r1(xA)}" cy="${r1(yE)}" r="4" fill="${C.tile}" stroke="${C.bright}" stroke-width="1.5"/>`)
    add(`<circle cx="${r1(xB)}" cy="${r1(yX)}" r="4" fill="${resInk}"/>`)
    // The prices at the right, apart; the level that closed the trade filled.
    const placed = spreadTags(
      tagsAt.map(g => ({ ...g, y: g.price > hi ? top : g.price < lo ? bottom : y(g.price), ...(g.price > hi ? { arrow: 'up' as const } : g.price < lo ? { arrow: 'down' as const } : {}) })),
      20,
      top + 2,
      bottom - 2,
    )
    for (const g of placed) add(tagSvg(g, x1 + 8, C))
    return out.join('\n')
  }
  return { draw, tagW, closed: closedWords(t, spec, ruleSaid) }
}
