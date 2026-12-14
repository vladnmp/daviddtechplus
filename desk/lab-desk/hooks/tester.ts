// The test picture: one test at a glance, for anyone. The answer first (a word in a chip and one plain sentence), the
// rule's result on the part it never saw next to just holding, its running total there, its last trades on the price
// chart, three facts and two grey lines. Pure: no `$`.

import type { Candle } from '../types'
import type { Palette } from './draw'
import { PALETTES } from './draw'
import { fmtPrice } from './data'
import type { TestResult, Trade } from './honest'
import { MIN_UNSEEN, chanceText, stopSaid } from './honest'
import type { Theme } from './svg'

export const TESTER_W = 720
export const TESTER_H = 740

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
const L = 24
const R = W - 24
/** Where the plots end: the end labels and prices sit right of it. */
const PR = R - 92
/** Where the running total starts: its % labels sit left of it. */
const PL = L + 44

const THEMES = {
  dark: { bg: '#16181c', tile: '#1b1e23', grid: '#23272e', zero: '#3a3f47', text: '#9198a1', bright: '#d1d4dc', grey: '#9198a1' },
  light: { bg: '#fafafa', tile: '#f0f1f3', grid: '#e6e8eb', zero: '#c4c9cf', text: '#5f6670', bright: '#1c1f24', grey: '#5f6670' },
} as const

/** Good and bad: fills in the palette's own colours, lines and words a shade that reads on the panel. */
function inks(theme: Theme, palette: Palette): { good: string; bad: string; goodFill: string; badFill: string } {
  const blind = palette.up === PALETTES.colorblind.up
  const goodFill = hex(palette.up)
  const badFill = hex(palette.down)
  if (blind) return theme === 'dark' ? { good: '#4aa3df', bad: '#d68000', goodFill, badFill } : { good: '#0072b2', bad: '#a35f00', goodFill, badFill }
  return theme === 'dark' ? { good: '#26a69a', bad: '#ef5350', goodFill, badFill } : { good: '#00796b', bad: '#c62828', goodFill, badFill }
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const r1 = (v: number) => Math.round(v * 10) / 10
/** Estimated text width: no measuring in an SVG string, so 0.58 of the size a character (0.62 bold). */
const width = (s: string, size: number, bold = false) => s.length * size * (bold ? 0.62 : 0.58)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthYear = (t: number) => `${MONTHS[new Date(t).getUTCMonth()]} ${new Date(t).getUTCFullYear()}`
const dayMonth = (t: number) => `${new Date(t).getUTCDate()} ${MONTHS[new Date(t).getUTCMonth()]}`
const dayMonthYear = (t: number) => `${dayMonth(t)} ${new Date(t).getUTCFullYear()}`

/** Thousands with commas: 1240.5 → "1,240.5". */
function commas(v: number, d: number): string {
  const [a = '0', b] = Math.abs(v).toFixed(d).split('.')
  return `${a.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${b !== undefined ? `.${b}` : ''}`
}

/** A share as a % with a real minus sign: +32.4%, −24.6%, 0.0%. */
export function pctText(v: number, d = 1): string {
  const s = commas(v * 100, d)
  const zero = s === commas(0, d)
  return `${v > 0 && !zero ? '+' : v < 0 && !zero ? '−' : ''}${s}%`
}

/** Text cut at `max` characters with an ellipsis. */
const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`)

const text = (x: number, y: number, s: string, size: number, fill: string, more = '') => `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" fill="${fill}"${more}>${esc(s)}</text>`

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

/** The chip's icon, drawn (never a font glyph) in a 14 px box at (x, y). */
function icon(kind: Outcome, x: number, y: number, ink: string): string {
  const g = (d: string) => `<g transform="translate(${r1(x)} ${r1(y)})" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</g>`
  if (kind === 'beat') return g('<path d="M2 7.5 L5.5 11 L12 3.5"/>')
  if (kind === 'lost') return g('<path d="M3 3 L11 11 M11 3 L3 11"/>')
  if (kind === 'luck') return g('<circle cx="7" cy="7" r="5"/>')
  return g(`<path d="M4.6 4.8 A2.5 2.5 0 1 1 8.2 7.1 C7.3 7.6 7 8.1 7 9"/><circle cx="7" cy="12" r="0.6" fill="${ink}"/>`)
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

/** The pill on a trade: "Won 6.4%", "Lost 4.1% at the stop", "Won 9.9% at the take profit", "Still open +2.1%". */
export function tradeWords(t: Trade): string {
  if (t.open) return `Still open ${pctText(t.ret)}`
  const at = t.why === 'stop' ? ' at the stop' : t.why === 'take' ? ' at the take profit' : ''
  return `${t.ret > 0 ? 'Won' : 'Lost'} ${commas(t.ret * 100, 1)}%${at}`
}

/** The last trades shown on the price chart (3 at most, fewer when they span too many candles) and the candles around them. */
export function lastTrades(trades: readonly Trade[], length: number, max = 3, most = 320): { shown: Trade[]; from: number; to: number } {
  for (let k = Math.min(max, trades.length); k >= 1; k--) {
    const shown = trades.slice(-k)
    const from = Math.max(0, (shown[0] as Trade).i - 10)
    const to = Math.min(length - 1, (shown[shown.length - 1] as Trade).j + 10)
    if (to - from + 1 <= most || k === 1) return { shown, from, to }
  }
  return { shown: [], from: Math.max(0, length - 120), to: length - 1 }
}

/** The test picture: the answer, two big numbers, the running total, the last trades, three facts, two grey lines. */
export function testerSvg(o: TesterInput): string {
  const r = o.result
  const u = r.unseen
  const C = THEMES[o.theme ?? 'dark']
  const K = inks(o.theme ?? 'dark', o.palette ?? PALETTES.classic)
  const kind = outcomeOf(r)
  const side = r.spec.side
  const out: string[] = []
  const add = (s: string) => out.push(s)
  const hasFunding = r.fundingFrom !== null
  const costs = hasFunding ? 'after fees and funding' : 'after fees'
  const where = `${o.name} ${o.interval}`
  add(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${TESTER_H}" width="${W}" height="${TESTER_H}" font-family="${SANS}">`)
  add(`<rect width="${W}" height="${TESTER_H}" fill="${C.bg}"/>`)

  // Header: what was tested, where and when.
  add(text(L, 30, `${o.name} · ${o.interval} · ${side}`, 16, C.bright, ' font-weight="600"'))
  const venue = r.venue.startsWith('your file') ? 'Your file' : r.venue
  add(text(R, 30, `${venue} · ${monthYear(r.from)} to ${monthYear(r.to)}`, 12, C.text, ' text-anchor="end"'))
  const rule = ruleWords(r)
  add(rule.length <= 104 ? text(L, 50, rule, 13, C.text) : text(L, 50, cut(rule, 112), 12, C.text))

  // The answer: a chip, one big sentence, one plain line.
  const chip = {
    beat: { word: 'Beats luck', ink: K.good },
    luck: { word: 'No better than luck', ink: C.grey },
    lost: { word: 'Lost', ink: K.bad },
    few: { word: 'Too few trades', ink: C.grey },
  }[kind]
  const chipW = Math.round(12 + 14 + 8 + chip.word.length * 13 * 0.56 + 12)
  add(`<rect x="${L}" y="72" width="${chipW}" height="28" rx="14" fill="${chip.ink}" fill-opacity="0.18"${kind === 'few' ? ` stroke="${chip.ink}" stroke-dasharray="3 3"` : ''}/>`)
  add(icon(kind, L + 12, 79, chip.ink))
  add(text(L + 34, 91, chip.word, 13, chip.ink, ' font-weight="600"'))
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
    lost: u.total <= 0 ? `It ended at ${pctText(u.total)} ${costs}.` : `Its average trade lost money ${costs}.`,
    few: `${u.n} trade${u.n === 1 ? '' : 's'} on the part it never saw; ${MIN_UNSEEN} are needed.`,
  }[kind]
  add(text(L, 134, head, 24, C.bright, ' font-weight="700"'))
  add(text(L, 160, why, 14, C.text))

  // Two big numbers: the rule on the part it never saw, and just holding over the same stretch.
  const ruleInk = kind === 'beat' ? K.good : kind === 'lost' ? K.bad : C.bright
  const tile = (x: number, label: string, value: string, ink: string) => {
    add(`<rect x="${x}" y="176" width="328" height="76" rx="8" fill="${C.tile}"/>`)
    add(text(x + 16, 198, label, 13, C.text))
    add(text(x + 16, 238, value, value.length > 7 ? 28 : 34, ink, ' font-weight="700"'))
  }
  const holdWord = side === 'long' ? `Just holding ${o.name}, same stretch` : `Just staying short ${o.name}, same stretch`
  tile(L, 'This rule, on the part it never saw', u.n > 0 ? pctText(u.total) : 'No trades', ruleInk)
  tile(L + 344, holdWord, pctText(u.hold), C.text)

  // The running total on the part it never saw, next to just holding.
  const cs = o.candles
  const c0 = cs[r.cut] as Candle | undefined
  const cN = cs[cs.length - 1] as Candle | undefined
  add(text(L, 282, 'Running total on the part it never saw', 13, C.bright, ' font-weight="600"'))
  if (c0 && cN && cN.t > c0.t) {
    const top = 296
    const bottom = 404
    const sgn = side === 'long' ? 1 : -1
    const pts = steps(u.trades, c0.t)
    const ruleLo = Math.min(0, ...pts.map(p => p[1]))
    const ruleHi = Math.max(0, ...pts.map(p => p[1]))
    const span = Math.max(0.02, ruleHi - ruleLo)
    let lo = ruleLo - span * 0.25
    let hi = ruleHi + span * 0.25
    const holdAt = (c: Candle) => sgn * (c.c / c0.c - 1)
    const held = cs.slice(r.cut).map(c => [c.t, holdAt(c)] as [number, number])
    const hLo = Math.min(...held.map(p => p[1]))
    const hHi = Math.max(...held.map(p => p[1]))
    // Holding is drawn when that keeps the rule's line readable (6 times its own range at most); else only its number
    // shows, at the edge (its tile above says it too).
    const isHoldDrawn = Math.max(hi, hHi) - Math.min(lo, hLo) <= span * 6
    if (isHoldDrawn) {
      lo = Math.min(lo, hLo - span * 0.1)
      hi = Math.max(hi, hHi + span * 0.1)
    }
    const x = (t: number) => PL + ((t - c0.t) / (cN.t - c0.t)) * (PR - PL)
    const y = (v: number) => bottom - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (bottom - top)
    for (const v of [lo, 0, hi]) {
      add(`<line x1="${PL}" x2="${PR}" y1="${r1(y(v))}" y2="${r1(y(v))}" stroke="${v === 0 ? C.zero : C.grid}" stroke-width="1"/>`)
      if (v === 0 || (Math.abs(y(v) - y(0)) > 14)) add(text(PL - 6, y(v) + 4, pctText(v, Math.abs(hi - lo) < 0.1 ? 1 : 0), 12, C.text, ' text-anchor="end"'))
    }
    if (isHoldDrawn) add(`<path d="${held.map((p, k) => `${k === 0 ? 'M' : 'L'}${r1(x(p[0]))} ${r1(y(p[1]))}`).join(' ')}" fill="none" stroke="${C.text}" stroke-width="1.5" stroke-dasharray="2 3"/>`)
    let line = `M${r1(x(c0.t))} ${r1(y(0))}`
    for (let k = 1; k < pts.length; k++) line += ` H${r1(x((pts[k] as [number, number])[0]))} V${r1(y((pts[k] as [number, number])[1]))}`
    line += ` H${r1(x(cN.t))}`
    if (kind === 'beat') add(`<path d="${line} V${r1(y(0))} Z" fill="${K.good}" fill-opacity="0.08"/>`)
    add(`<path d="${line}" fill="none" stroke="${ruleInk}" stroke-width="2.5" stroke-linejoin="round"/>`)
    // End labels in the gutter, at least 16 px apart.
    const ruleEnd = (pts[pts.length - 1] as [number, number])[1]
    const holdEnd = holdAt(cN)
    let yr = y(ruleEnd) + 4
    let yh = y(holdEnd) + 4
    if (Math.abs(yr - yh) < 16) {
      const mid = (yr + yh) / 2
      const ruleAbove = ruleEnd >= holdEnd
      yr = mid + (ruleAbove ? -8 : 8)
      yh = mid + (ruleAbove ? 8 : -8)
    }
    const d = (v: number) => (Math.abs(v) >= 0.1 ? 0 : 1)
    add(text(PR + 8, yr, `Rule ${pctText(u.total, d(u.total))}`, 13, ruleInk, ' font-weight="600"'))
    add(text(PR + 8, yh, `${side === 'long' ? 'Holding' : 'Short'} ${pctText(holdEnd, d(holdEnd))}`, 12, C.text))
    const long = cN.t - c0.t > 120 * 86_400_000
    const date = (t: number) => (long ? monthYear(t) : dayMonth(t))
    add(text(PL, 422, date(c0.t), 12, C.text))
    add(text((PL + PR) / 2, 422, date((c0.t + cN.t) / 2), 12, C.text, ' text-anchor="middle"'))
    add(text(PR, 422, date(cN.t), 12, C.text, ' text-anchor="end"'))
  }

  // The last trades on the price chart.
  const unseen = u.trades
  const view = unseen.length > 0 ? lastTrades(unseen, cs.length) : { shown: [] as Trade[], from: Math.max(0, cs.length - 120), to: cs.length - 1 }
  const shown = view.shown
  add(text(L, 458, shown.length === 0 ? 'The latest candles' : shown.length === 1 ? 'The last trade' : `The last ${shown.length} trades`, 13, C.bright, ' font-weight="600"'))
  const vis = cs.slice(view.from, view.to + 1)
  if (vis.length > 0) {
    const top = 472
    const bottom = 616
    const sgn = side === 'long' ? 1 : -1
    const entry = (t: Trade) => (cs[t.i] as Candle).c
    const exitPx = (t: Trade) => t.px ?? (cs[t.j] as Candle).c
    let lo = Math.min(...vis.map(c => c.l))
    let hi = Math.max(...vis.map(c => c.h))
    for (const t of shown) {
      for (const f of [r.spec.stop !== undefined ? -sgn * r.spec.stop : null, r.spec.take !== undefined ? sgn * r.spec.take : null]) {
        if (f === null) continue
        lo = Math.min(lo, entry(t) * (1 + f))
        hi = Math.max(hi, entry(t) * (1 + f))
      }
    }
    const pad = (hi - lo) * 0.22 || hi * 0.01
    lo -= pad
    hi += pad
    const slot = (PR - L) / vis.length
    const x = (i: number) => L + (i - view.from + 0.5) * slot
    const y = (p: number) => bottom - ((p - lo) / (hi - lo)) * (bottom - top)
    for (const p of [lo + pad * 0.5, (lo + hi) / 2, hi - pad * 0.5]) {
      add(`<line x1="${L}" x2="${PR}" y1="${r1(y(p))}" y2="${r1(y(p))}" stroke="${C.grid}" stroke-width="1"/>`)
      add(text(PR + 8, y(p) + 4, fmtPrice(p), 12, C.text))
    }
    // Candles, quiet, so the trades stand out.
    const body = Math.max(1, Math.min(9, slot * 0.6))
    add(`<g opacity="0.6">`)
    vis.forEach((c, k) => {
      const ink = c.c >= c.o ? K.goodFill : K.badFill
      const cx = r1(x(view.from + k))
      add(`<line x1="${cx}" x2="${cx}" y1="${r1(y(c.h))}" y2="${r1(y(c.l))}" stroke="${ink}" stroke-width="1"/>`)
      if (slot >= 2.5) add(`<rect x="${r1(cx - body / 2)}" y="${r1(y(Math.max(c.o, c.c)))}" width="${r1(body)}" height="${r1(Math.max(1, Math.abs(y(c.o) - y(c.c))))}" fill="${ink}"/>`)
    })
    add('</g>')
    // Each trade: a box from entry to exit, its stop and take profit as dashed lines, a mark at the entry candle.
    const pills: { x: number; y: number; w: number; s: string; ink: string; up: boolean }[] = []
    for (const t of shown) {
      const won = t.ret > 0
      const fill = won ? K.goodFill : K.badFill
      const ink = won ? K.good : K.bad
      const x1 = x(t.i)
      const x2 = Math.max(x1 + 2, x(t.j))
      const yA = y(entry(t))
      const yB = y(exitPx(t))
      add(`<rect x="${r1(x1)}" y="${r1(Math.min(yA, yB))}" width="${r1(x2 - x1)}" height="${r1(Math.max(1, Math.abs(yA - yB)))}" fill="${fill}" fill-opacity="0.14" stroke="${fill}" stroke-width="1"/>`)
      if (r.spec.stop !== undefined) {
        const ys = r1(y(entry(t) * (1 - sgn * r.spec.stop)))
        add(`<line x1="${r1(x1)}" x2="${r1(x2)}" y1="${ys}" y2="${ys}" stroke="${K.bad}" stroke-width="1" stroke-dasharray="4 3"/>`)
      }
      if (r.spec.take !== undefined) {
        const yt = r1(y(entry(t) * (1 + sgn * r.spec.take)))
        add(`<line x1="${r1(x1)}" x2="${r1(x2)}" y1="${yt}" y2="${yt}" stroke="${K.good}" stroke-width="1" stroke-dasharray="4 3"/>`)
      }
      const k = cs[t.i] as Candle
      const tx = r1(x1)
      add(
        side === 'long'
          ? `<path d="M${tx} ${r1(y(k.l) + 4)} l4 7 h-8 Z" fill="${C.bright}"/>`
          : `<path d="M${tx} ${r1(y(k.h) - 4)} l4 -7 h-8 Z" fill="${C.bright}"/>`,
      )
      const s = tradeWords(t)
      const w = width(s, 13, true) + 16
      const cx = Math.min(PR - w / 2, Math.max(L + w / 2, (x1 + x2) / 2))
      const py = won ? Math.min(yA, yB) - 26 : Math.max(yA, yB) + 6
      pills.push({ x: cx - w / 2, y: py, w, s, ink, up: won })
    }
    // Labels, newest first: one that would sit on another moves 18 px away, else the older one's is left off.
    const placed: typeof pills = []
    const hits = (a: (typeof pills)[number]) => placed.some(b => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + 20 && b.y < a.y + 20)
    for (const p of [...pills].reverse()) {
      let q = { ...p, y: Math.max(top - 8, Math.min(bottom - 16, p.y)) }
      if (hits(q)) q = { ...q, y: Math.max(top - 8, Math.min(bottom - 16, q.y + (q.up ? -18 : 18))) }
      if (hits(q)) continue
      placed.push(q)
    }
    for (const p of placed) {
      add(`<rect x="${r1(p.x)}" y="${r1(p.y)}" width="${r1(p.w)}" height="20" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${p.ink}" stroke-width="1"/>`)
      add(text(p.x + p.w / 2, p.y + 14.5, p.s, 13, p.ink, ' font-weight="600" text-anchor="middle"'))
    }
    if (shown.length === 0) add(text((L + PR) / 2, (top + bottom) / 2, 'No trades on the part it never saw', 14, C.text, ' text-anchor="middle"'))
  }

  // Three facts.
  const fw = (R - L - 32) / 3
  const fact = (k: number, label: string, value: string, sub: string) => {
    const fx = L + k * (fw + 16)
    add(`<rect x="${r1(fx)}" y="636" width="${r1(fw)}" height="56" rx="8" fill="${C.tile}"/>`)
    add(text(fx + 14, 656, label, 13, C.text))
    add(text(fx + 14, 682, value, 22, C.bright, ' font-weight="700"'))
    if (sub) add(text(fx + 14 + value.length * 22 * 0.56 + 8, 682, sub, 12, C.text))
  }
  const won = Math.round(u.winShare * u.n)
  fact(0, 'Trades', commas(u.n, 0), u.trades.some(t => t.open) ? 'the last still open' : '')
  fact(1, 'Trades won', u.n > 0 ? `${won} of ${u.n}` : '0', u.n > 0 ? `${Math.round(u.winShare * 100)}%` : '')
  fact(2, 'Deepest drop along the way', u.n > 0 ? pctText(u.maxDrawdown) : '0.0%', '')

  // Two grey lines: the earlier part, and what the check counted.
  const s = r.seen
  add(text(L, 714, s.n > 0 ? `The earlier 70%, seen while making the rule: ${pctText(s.total)}, ${s.n} trade${s.n === 1 ? '' : 's'}, ${Math.round(s.winShare * 100)}% won.` : 'The earlier 70%, seen while making the rule: no trades.', 12, C.text))
  const counted = l ? (l.family > 1 ? `Counted with all ${l.family} rules tried on ${where}.` : `The first rule tried on ${where}.`) : `${r.tries} ${r.tries === 1 ? 'try' : 'tries'} on ${where} so far.`
  const fee = `${Number((r.spec.fee * 100).toFixed(4))}% a side`
  add(text(L, 732, `${counted} ${hasFunding ? `Fees (${fee}) and funding counted.` : `Fees (${fee}) counted.`}`, 12, C.text))
  add(text(R, 732, `DaviddTech Lab · ${dayMonthYear(o.at)}`, 12, C.text, ' text-anchor="end"'))
  add('</svg>')
  return out.join('\n')
}
