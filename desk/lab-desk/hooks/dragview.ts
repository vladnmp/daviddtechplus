// Moving the chart by hand, the pure part: where the view stands, what a drag, the dates row, the prices and a press do to
// it, how the price scale fits, how much of the chart fits one drawing, and what the drawing side and the hooks tell each
// other. No `$`, no import and no variable that is kept: the drawing module (hooks/dragclient.tsx) and the hooks both use
// it, and all it remembers lies in the one object it is given (Hand), so nothing outlives the drawing it belongs to.
//
// Counting: candle i covers i to i + 1. The view's right side is one number on that line, `edge`: with n candles held,
// edge n shows the newest one whole at the right side, n + 5 leaves room for five more, n - 5.5 cuts a candle in half.
// Across the chart lie `bars` candles. Both are worked out anew from a TIME (Place) whenever candles come or go.

// ---- Candles and the place ------------------------------------------------------------------------------------------

export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number }
/** A candle as the drawing side holds it: `x`, each line's value on it, in the order of the lines sent. */
export type HeldBar = Bar & { x: (number | null)[] }

/** Where the right side of the view is: the open time of the last candle it reaches, and the part of that candle in view, over 0 to 1. */
export type Place = { end: number; part: number }

const at = <T>(a: readonly T[], i: number): T => a[i] as T
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** The candle open at time t, by search: a hole in the candles shifts nothing. Past either end it is counted on by the step. */
export function indexOf(bars: readonly Bar[], step: number, t: number): number {
  const n = bars.length
  if (n === 0) return -1
  const first = at(bars, 0).t
  const last = at(bars, n - 1).t
  if (t < first) return Math.floor((t - first) / step)
  if (t >= last + step) return n - 1 + Math.floor((t - last) / step)
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (at(bars, mid).t <= t) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The open time of candle i, also for the ones still to come and the ones older than those held. */
export function timeOf(bars: readonly Bar[], step: number, i: number): number {
  const n = bars.length
  if (n === 0) return 0
  if (i < 0) return at(bars, 0).t + i * step
  if (i >= n) return at(bars, n - 1).t + (i - n + 1) * step
  return at(bars, i).t
}

export function edgeOf(bars: readonly Bar[], step: number, p: Place): number {
  return indexOf(bars, step, p.end) + p.part
}

export function placeOf(bars: readonly Bar[], step: number, edge: number): Place {
  // A hair under a whole candle is that whole candle (float noise), never a sliver of the next one.
  const k = Math.ceil(edge - 1e-7) - 1
  return { end: timeOf(bars, step, k), part: clamp(edge - k, 1e-7, 1) }
}

// ---- The limits -----------------------------------------------------------------------------------------------------

/** The most room right of the newest candle, as a share of the chart (the forecast range's own width when that is more). */
export const ROOM_SHARE = 0.25
/** The most candles across, and the narrowest and widest candle (px): the picture's own limits (svg.ts, plotOf). */
export const MOST_BARS = 400
export const NARROWEST = 2
export const WIDEST = 40

/** How far the right side may go: the oldest candle at the left side, the room right of the newest one (none while newer candles are not at hand). */
export function edgeLimits(n: number, bars: number, nowShare: number, hasNewest = true): [number, number] {
  return [Math.min(n, bars), hasNewest ? n + bars * Math.max(ROOM_SHARE, nowShare) : n]
}

/** The fewest and the most candles across on a chart `right` px wide. */
export function barLimits(right: number): [number, number] {
  return [Math.max(2, right / WIDEST), Math.max(2, Math.min(MOST_BARS, right / NARROWEST))]
}

/**
 * For the hooks, at every redraw: px a candle as this pane may show it. A width set by hand on another size of the pane may
 * be out of the limits here (a pane made wide again: over a thousand candles across). 0: automatic, stays 0.
 */
export function pitchFor(right: number, pitch: number): number {
  if (!(pitch > 0)) return 0
  const [lo, hi] = barLimits(right)
  return right / clamp(right / pitch, lo, hi)
}

/** Whether a chart let go here means Now: within half a candle of it (or 1.2% of the chart, about 8 px). Anywhere else it stays exactly where it is, at a part of a candle too. */
export function isNearNow(edge: number, n: number, bars: number, nowShare: number, hasNewest = true): boolean {
  return hasNewest && Math.abs(edge - n - nowShare * bars) < Math.max(0.5, bars * 0.012)
}

// ---- The moves ------------------------------------------------------------------------------------------------------

/** Px the hand moves sideways before a press is a drag. */
export const DRAG_PX = 5

/** The right side of the view for a hand that took hold at `from` (column and right side then) and is at column x now: the candle under it stays under it. */
export function dragEdge(from: { x: number; edge: number }, x: number, colsPerBar: number): number {
  return from.edge - (x - from.x) / colsPerBar
}

/**
 * The dates row: the candles across for a hand that took hold at column x0 and is at x now, the chart fixed at column
 * `anchor` (its right side; at Now the newest candle). The date under the hand stays under it, so a pull to the left
 * shows fewer, wider candles. A hand that takes hold closer to the anchor than `least` columns (or right of it) zooms as
 * one that took hold `least` columns away, so the last columns do not explode. Infinity: pulled past the anchor.
 */
export function axisBars(bars: number, x0: number, x: number, anchor: number, least: number): number {
  const from = Math.max(least, anchor - x0)
  const to = from + x0 - x
  return to > 0 ? (bars * from) / to : Infinity
}

/** The short slide after a pull that is let go in motion: needs `min` px a ms and a last move under `fresh` ms old; the speed halves every `half` ms and ends after `ms`. The numbers of the test pane the owner tried. */
export const SLIDE = { min: 0.08, max: 7, fresh: 60, half: 180, ms: 1100 } as const

/** Px a ms at letting go, to the right over 0; 0 when the hand stood still or was slow. `trail`: the last moves, oldest first. */
export function slideSpeed(trail: readonly { x: number; t: number }[], now: number, pxPerCol: number): number {
  const last = trail[trail.length - 1]
  if (!last || now - last.t > SLIDE.fresh) return 0
  const first = trail.find(p => last.t - p.t <= 100) as { x: number; t: number }
  if (last.t - first.t < 15) return 0
  const v = ((last.x - first.x) * pxPerCol) / (last.t - first.t)
  return Math.abs(v) < SLIDE.min ? 0 : clamp(v, -SLIDE.max, SLIDE.max)
}

/** Px slid `ms` after letting go at speed v: worked out from the start, so a slow frame changes nothing. */
export function slideWay(v: number, ms: number): number {
  return ((v * SLIDE.half) / Math.LN2) * (1 - 2 ** (-clamp(ms, 0, SLIDE.ms) / SLIDE.half))
}

/** A move that starts fast and ends soft: 0 to 1. */
export const ease = (k: number): number => 1 - (1 - clamp(k, 0, 1)) ** 3

// ---- The price scale ------------------------------------------------------------------------------------------------

export type Span = { lo: number; hi: number }

/** The candles at least partly in view: first and last index (last under first: none). */
export function inView(n: number, edge: number, bars: number): [number, number] {
  return [Math.max(0, Math.floor(edge - bars + 1e-6)), Math.min(n - 1, Math.ceil(edge - 1e-6) - 1)]
}

/** Lowest and highest price of the candles from i to j, with nothing added; null when there are none. */
export function candleSpan(bars: readonly Bar[], i: number, j: number): Span | null {
  let lo = Infinity
  let hi = -Infinity
  for (let k = i; k <= j; k++) {
    const b = at(bars, k)
    if (b.l < lo) lo = b.l
    if (b.h > hi) hi = b.h
  }
  return lo <= hi ? { lo, hi } : null
}

/**
 * The price range of a view by the picture's own rule (svg.ts, deskSvgAt): the candles, the forecast range while the
 * newest candle is in view, a compared coin's line; then each line value and each level within 30% of that; 6% air.
 * `always`: the lines (by place in `x`) that count however far they are; `near`: those that count when they are near;
 * `close`: prices that count when they are near the candles themselves (the picked trade's).
 */
export function fitPrice(bars: readonly HeldBar[], i: number, j: number, o: { always?: readonly number[]; near?: readonly number[]; levels?: readonly number[]; close?: readonly number[]; band?: Span | null }): Span {
  const got = candleSpan(bars, i, j)
  if (!got) return { lo: 0, hi: 1 }
  let { lo, hi } = got
  if (o.band) {
    lo = Math.min(lo, o.band.lo)
    hi = Math.max(hi, o.band.hi)
  }
  for (const s of o.always ?? []) for (let k = i; k <= j; k++) {
    const v = at(bars, k).x[s]
    if (v === null || v === undefined) continue
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  const reach = (hi - lo) * 0.3
  const [lo0, hi0] = [lo - reach, hi + reach]
  for (const s of o.near ?? []) for (let k = i; k <= j; k++) {
    const v = at(bars, k).x[s]
    if (v === null || v === undefined || v < lo0 || v > hi0) continue
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  for (const p of o.close ?? []) if (p >= lo0 && p <= hi0) {
    lo = Math.min(lo, p)
    hi = Math.max(hi, p)
  }
  for (const p of o.levels ?? []) if (p >= lo - reach && p <= hi + reach) {
    lo = Math.min(lo, p)
    hi = Math.max(hi, p)
  }
  if (hi === lo || hi - lo <= Math.abs(hi) * 1e-9) {
    lo -= Math.abs(lo) * 0.001 || 1
    hi += Math.abs(hi) * 0.001 || 1
  }
  const pad = (hi - lo) * 0.06
  return { lo: lo - pad, hi: hi + pad }
}

/** How far off the range may be while moving, and how long a smaller one waits (ms). */
export const FIT_OFF = 0.02
export const FIT_WAIT = 120

/**
 * Whether the scale is fitted anew now: at once when a candle in view would be cut off at the top or bottom, else only
 * when it is more than 2% off and the last fit is 120 ms old. 'later': it is due, but must wait.
 */
export function fitDue(has: Span & { at: number }, want: Span, seen: Span | null, now: number): 'now' | 'later' | 'no' {
  if (seen && (seen.lo < has.lo || seen.hi > has.hi)) return 'now'
  if (Math.abs(want.lo - has.lo) + Math.abs(want.hi - has.hi) <= FIT_OFF * (has.hi - has.lo)) return 'no'
  return now - has.at >= FIT_WAIT ? 'now' : 'later'
}

// ---- How much fits one drawing --------------------------------------------------------------------------------------

/** The engine takes a drawing of over 100,000 characters off the screen; ours never go over this. */
export const MAX_CHARS = 96_000
/** What a drawing fills up to: the speed goes with the characters (in the app 84,000 gave 22 drawings a second, 59,000 gave 30, 28,000 gave 41). */
export const MOST_CHARS = 75_000
/** The same while a zoom makes every drawing anew (the test pane's number: 60 ms a drawing with it). */
export const ZOOM_CHARS = 50_000
/** Under this 400 candles do not fit. */
export const LEAST_CHARS = 60_000
/** The most characters one box can cost: its fixed words, and four numbers with two decimals at their longest (measured in tests/dragclient.test.tsx). */
export const BOX_CHARS = 132
/** Spare candles on each side of the moving block, as a share of those in view: at best, and the least before something is left out. */
export const SPARE_BEST = 0.5
export const SPARE_LEAST = 0.1
const SPARE_MIN = 8

/** A line is drawn in steps: one ends when the line has moved this many px up or down. The finest worth drawing, good, and the coarsest before a line goes. */
export const STEP_LEAST = 0.8
export const STEP_GOOD = 1.6
export const STEP_MOST = 5

export type BlockPlan = {
  /** Candles drawn beyond each side of the view. */
  spare: number
  /** Whether each candle has its body (else one box from its high to its low). */
  bodies: boolean
  volume: boolean
  /** Lines drawn, counted in the order they were added, and their step in px. */
  lines: number
  step: number
  /** Cells the block takes, about. */
  cells: number
}

/**
 * What the moving block holds for `bars` candles in view, with room for `most` cells. `ways`: how many px each line goes
 * up and down a candle, null for one drawn as a box a candle. Given up in this order: the spare (from half a view to a
 * tenth), the volume, the lines' fineness, the lines (the last one first), the bodies. `isNarrow` (under NARROW px a
 * candle, where a body is hardly wider than its wick): the bodies go before a line does. `lean`: no spare at all (a zoom
 * makes the block anew at every step). `ends`: how many lines may stay, where some belong together (a band's three);
 * without it any number.
 */
export const NARROW = 5
/** Under this many px a candle the bodies go too, but only when else a line would, however many characters are taken. */
export const NARROWISH = 8
export function blockPlan(bars: number, ways: readonly (number | null)[], hasVolume: boolean, most: number, isNarrow = false, lean = false, ends?: readonly number[]): BlockPlan {
  const seen = Math.ceil(bars) + 1
  const best = lean ? 1 : Math.max(SPARE_MIN, Math.floor(bars * SPARE_BEST))
  const least = lean ? 1 : Math.max(SPARE_MIN, Math.floor(bars * SPARE_LEAST))
  const tries: { bodies: boolean; volume: boolean; lines: number; upTo: number }[] = []
  if (hasVolume) tries.push({ bodies: true, volume: true, lines: ways.length, upTo: STEP_GOOD })
  for (const bodies of [true, false]) for (let k = ways.length; k >= (bodies && isNarrow ? ways.length : 0); k--) if (!ends || k === 0 || ends.includes(k)) tries.push({ bodies, volume: false, lines: k, upTo: STEP_MOST })
  for (const { upTo, ...t } of tries) {
    const mine = ways.slice(0, t.lines)
    const each = (t.bodies ? 2 : 1) + (t.volume ? 1 : 0) + mine.filter(w => w === null).length
    // A fifth on top: steps end at candles too.
    const way = mine.reduce<number>((sum, w) => sum + (w ?? 0), 0) * 1.2
    const room = most - 4 * t.lines
    const finest = (spare: number): number => {
      const left = room - (seen + 2 * spare) * each
      return left < 0 ? Infinity : way === 0 ? STEP_LEAST : (way * (seen + 2 * spare)) / Math.max(1, left)
    }
    const need = finest(least)
    if (need > upTo) continue
    const step = Math.max(need, STEP_GOOD)
    const spare = clamp(Math.floor((room / (each + way / step) - seen) / 2), least, best)
    const fine = clamp(finest(spare), STEP_LEAST, step)
    return { ...t, spare, step: fine, cells: Math.ceil((seen + 2 * spare) * (each + way / fine) - 1e-6) + 4 * t.lines }
  }
  const spare = Math.max(0, Math.floor(Math.min(best, (most - seen) / 2)))
  return { bodies: false, volume: false, lines: 0, step: STEP_MOST, spare, cells: Math.min(most, seen + 2 * spare) }
}

// ---- What the hooks hand over ---------------------------------------------------------------------------------------

/**
 * Candles in few characters: whole numbers of `10 ** -dec`, each candle counted from the one before (open from the last
 * close, close from the open, high and low from the body), volume in 9,999ths of the largest (`vm`). Times are a start
 * and a step; `gaps` lists the holes as pairs (index, steps to it). About 40% of the plain numbers.
 */
export type Packed = { dec: number; t: number; step: number; vm: number; gaps: number[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[] }

/** Decimals that keep seven figures of the largest number: every price Hyperliquid quotes stays as it is. */
export function decimalsFor(values: Iterable<number | null>): number {
  let most = 0
  for (const v of values) if (v !== null && Number.isFinite(v)) most = Math.max(most, Math.abs(v))
  return most === 0 ? 2 : clamp(6 - Math.floor(Math.log10(most)), -9, 12)
}
const whole = (v: number, dec: number): number => Math.round(v * 10 ** dec)
const back = (k: number, dec: number): number => (dec >= 0 ? k / 10 ** dec : k * 10 ** -dec)

export function packBars(bars: readonly Bar[], step: number): Packed {
  const dec = decimalsFor(bars.map(b => b.h))
  const vmax = bars.reduce((m, b) => Math.max(m, b.v), 0)
  const out: Packed = { dec, t: bars[0]?.t ?? 0, step, vm: Number(vmax.toPrecision(6)), gaps: [], o: [], h: [], l: [], c: [], v: [] }
  let was = 0
  bars.forEach((b, i) => {
    const steps = i === 0 ? 1 : Math.round((b.t - at(bars, i - 1).t) / step)
    if (steps !== 1) out.gaps.push(i, steps)
    const [o, h, l, c] = [whole(b.o, dec), whole(b.h, dec), whole(b.l, dec), whole(b.c, dec)]
    out.o.push(o - was)
    out.c.push(c - o)
    out.h.push(h - Math.max(o, c))
    out.l.push(Math.min(o, c) - l)
    out.v.push(vmax > 0 ? Math.round((b.v / vmax) * 9999) : 0)
    was = c
  })
  return out
}

export function unpackBars(p: Packed): HeldBar[] {
  const out: HeldBar[] = []
  let t = p.t
  let was = 0
  let g = 0
  for (let i = 0; i < p.o.length; i++) {
    const steps = p.gaps[g] === i ? at(p.gaps, (g += 2) - 1) : 1
    if (i > 0) t += steps * p.step
    const o = was + at(p.o, i)
    const c = o + at(p.c, i)
    out.push({ t, o: back(o, p.dec), h: back(Math.max(o, c) + at(p.h, i), p.dec), l: back(Math.min(o, c) - at(p.l, i), p.dec), c: back(c, p.dec), v: (at(p.v, i) / 9999) * p.vm, x: [] })
    was = c
  }
  return out
}

/** A line's values from candle `from` of the cut on, each counted from the last one there was; null where it has none. */
export type PackedLine = {
  name: string
  ink: string
  /** 0: over the price; 1 and 2: the panes under it. */
  pane: 0 | 1 | 2
  /** Bars from zero (MACD's), not a line. */
  hist?: true
  /** Counts in the price range however far it is (a compared coin). */
  always?: true
  /** Only for the values under the mouse: there was no room for all of it, so it is not drawn while moving. */
  still?: true
  dec: number
  from: number
  v: (number | null)[]
}

export function packLine(line: Pick<PackedLine, 'name' | 'ink' | 'pane' | 'hist' | 'always' | 'still'>, values: readonly (number | null | undefined)[], from = 0, step = 0): PackedLine {
  const clean = values.map(v => (v === null || v === undefined || !Number.isFinite(v) ? null : v))
  // A line's own shape needs no more figures than a twentieth of a pixel (`step`, when given).
  const dec = step > 0 ? Math.min(decimalsFor(clean), Math.ceil(-Math.log10(step))) : decimalsFor(clean)
  let was = 0
  return { ...line, dec, from, v: clean.map(v => { if (v === null) return null; const k = whole(v, dec); const d = k - was; was = k; return d }) }
}

export function unpackLine(p: PackedLine, n: number): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: n }, () => null)
  let was = 0
  p.v.forEach((d, i) => {
    if (d === null) return
    was += d
    if (p.from + i < n) out[p.from + i] = back(was, p.dec)
  })
  return out
}

/** The picture's own numbers, px, as svg.ts drew it: the whole of what both sides must agree on. */
export type Geo = {
  w: number
  h: number
  /** Where the price scale starts. */
  right: number
  /** Room right of the newest candle at Now: the forecast range's width, 0 without one. */
  now: number
  /** Top and foot of the price area, the dates row's top. */
  top: number
  foot: number
  base: number
  /** Price range as drawn. */
  lo: number
  hi: number
  /** The panes under the price: where their lines run, their scale as drawn, how it is made (RSI's never changes, MACD's is even around zero, others follow their values), their name. */
  lows: LowPane[]
}
export type LowPane = { top: number; foot: number; lo: number; hi: number; scale: 'fixed' | 'even' | 'own'; name: string }

/**
 * The place the picture shows: open time of the last candle in view, candles from its right side to the price scale (over
 * 0: room right of the newest one; under 0: that part of it is cut off), candles across. `free`: its price scale is the hand's own.
 */
export type PictureAt = { end: number; gap: number; bars: number; isNow: boolean; free?: true }

export type Inks = { bg: string; grid: string; text: string; bright: string; cross: string; up: string; down: string; volUp: string; volDown: string; band: string; bandIn: string; upText: string; downText: string }
export type Says = { now: string; auto: string; oldest: string; newest: string; loading: string; drawing: string; past: string }

/**
 * What the hooks hand the drawing side at every redraw of the pane, and (`part`) in answer to a post. Plain data. The module
 * keeps its candles, so a redraw may bring only the newest few (needsAll): `cut` and `lines` then hold no more than those.
 */
export type Feed = {
  v: 1
  /** This feed's own number: another one is news, the same one is the drawing being drawn again. */
  f: number
  /** The chart: "BTC|1h". Another one: everything held is let go. */
  id: string
  /** Counts the moves made in the hooks (the member's AI, a picked trade, a timeframe). */
  seq: number
  /** The last settle the hooks have seen, by its number. */
  shown: number
  /** An answer to a post: only what it names is new, and nothing of the picture. */
  part?: true
  /** The question it answers. */
  q?: number
  /** Not proven on this PC yet: draw nothing, say what the first mouse move brings. */
  probe?: true
  geo?: Geo
  at?: PictureAt
  /** Candles across with the automatic width. */
  auto?: number
  cut?: Packed
  /** Open time of the newest candle there is. */
  newest?: number
  /** Older than the cut: there is more to ask for, it is being read, or the cut starts with the oldest one. */
  older?: 'more' | 'loading' | 'end'
  lines?: PackedLine[]
  flat?: { p: number; ink: string; tag: string }[]
  fits?: FitWith[]
  /** Trades and pins: an arrow under (`up`) or over their candle; `to` and `say`: until when, and the words while the mouse is on one of its candles. */
  trades?: { t: number; up: boolean; ink: string; to?: number; say?: string }[]
  /** The forecast range in even steps over `geo.now`: low, high, and the inner half's low and high. */
  band?: [number, number, number, number][]
  ink?: Inks
  say?: Says
  interval?: string
  /** Characters a drawing fills up to (MOST_CHARS when left out): fewer are faster, more keep more on the chart. Over it only so that no line goes. */
  most?: number
  /** The slide after letting go is on. */
  slide?: true
}

/**
 * Prices the picture's scale makes room for though the module draws nothing at them, while a candle from `t` to `to` is in
 * view: the picked trade's take profit and stop when they are near, the paths ahead however far (`all`).
 */
export type FitWith = { t: number; to: number; p: number[]; all?: true }

/** All props of one drawing may hold 100,000 characters; ours keep to this. */
export const FEED_MAX = 80_000

/**
 * Cuts the candles around a view and packs them under FEED_MAX: `left` and `right` candles beyond it as asked, less when
 * they do not fit, down to one view each side; then lines are sent for their values in view only (`still`), the last
 * added first; then the cut shrinks to what fits. `rest`: characters the other fields take.
 */
export function packFeed(o: {
  bars: readonly Bar[]
  step: number
  /** Index of the last candle in view, and the candles across. */
  end: number
  across: number
  lines: readonly { line: Pick<PackedLine, 'name' | 'ink' | 'pane' | 'hist' | 'always'>; values: readonly (number | null | undefined)[] }[]
  left?: number
  right?: number
  rest?: number
  most?: number
}): { cut: Packed; lines: PackedLine[]; from: number; to: number } {
  const n = o.bars.length
  const across = Math.max(1, Math.ceil(o.across))
  const end = clamp(o.end, 0, Math.max(0, n - 1))
  const most = (o.most ?? FEED_MAX) - (o.rest ?? 6000)
  const start = clamp(end + 1 - across, 0, n)
  const make = (l: number, r: number, whole: number) => {
    const from = Math.max(0, start - Math.round(l))
    const to = Math.min(n, end + 1 + Math.round(r))
    const bars = o.bars.slice(from, to)
    const seen = candleSpan(o.bars, start, end)
    const px = seen ? Math.max((seen.hi - seen.lo) / 6000, Math.abs(seen.hi) * 1e-7) : 0
    const lines = o.lines.map((e, k) => (k < whole ? packLine(e.line, e.values.slice(from, to), 0, e.line.pane === 0 ? px : 0) : packLine({ ...e.line, still: true }, e.values.slice(start, end + 1), start - from)))
    const out = { cut: packBars(bars, o.step), lines, from, to }
    return { out, size: JSON.stringify(out.cut).length + JSON.stringify(out.lines).length }
  }
  const [l, r] = [o.left ?? 900, o.right ?? 300]
  let whole = o.lines.length
  let share = 1
  for (;;) {
    const got = make(Math.max(across, l * share), Math.max(Math.min(r, across), r * share), whole)
    if (got.size <= most) return got.out
    if (l * share > across || r * share > across) share *= clamp((most / got.size) * 0.97, 0.3, 0.9)
    else if (whole > 0) whole--
    else break
  }
  for (let k = 0.7; k > 0.01; k *= 0.7) {
    const got = make(across * k, across * k, 0)
    if (got.size <= most) return got.out
  }
  return make(0, 0, 0).out
}

/** The most candles the drawing side keeps. */
export const HELD_MAX = 3000

/**
 * A new cut joined to the candles held, by time: the later read wins a shared candle. Two runs with a hole between them
 * are never joined: the one that holds the view (`end`) stays. Over HELD_MAX the side farther from the view goes.
 */
export function joinBars(held: readonly HeldBar[], cut: readonly HeldBar[], step: number, end: number): HeldBar[] {
  if (held.length === 0 || cut.length === 0) return [...(cut.length > 0 ? cut : held)]
  const [a0, a1, b0, b1] = [at(held, 0).t, at(held, held.length - 1).t, at(cut, 0).t, at(cut, cut.length - 1).t]
  if (b0 > a1 + step || b1 + step < a0) {
    const far = (from: number, to: number) => (end < from ? from - end : end > to ? end - to : 0)
    return [...(far(b0, b1) <= far(a0, a1) ? cut : held)]
  }
  const out = [...held.filter(b => b.t < b0), ...cut, ...held.filter(b => b.t > b1)]
  if (out.length <= HELD_MAX) return out
  const from = clamp(indexOf(out, step, end) - Math.round(HELD_MAX * 0.6), 0, out.length - HELD_MAX)
  return out.slice(from, from + HELD_MAX)
}

// ---- Settling: who wins ---------------------------------------------------------------------------------------------

/** What the drawing side says to the hooks, one a frame at most. */
export type Msg =
  /** The first mouse move came with parts of a cell (fine) or without (coarse). */
  | { k: 'fine' | 'coarse' }
  /** The hand has begun to move the chart: the hooks hold their own refresh back, 5 s at most. */
  | { k: 'down'; id: string }
  /** The candles around `end` are running out, for `bars` across: `q` numbers the question. */
  | { k: 'more'; id: string; q: number; end: number; bars: number }
  | Settle
  /** The picture for settle `n` has not come for a long time. */
  | { k: 'late'; n: number }

export type Settle = {
  k: 'settle'
  id: string
  /** The clock at letting go: a number that never starts again. */
  n: number
  /** The hooks' last move the hand knew of. */
  seq: number
  /** Open time of the last candle in view. */
  end: number
  /** Candles from its right side to the price scale (PictureAt); null at Now, where the picture's own room counts. */
  gap: number | null
  isNow: boolean
  bars: number
  /** Candle width, px, three decimals. */
  pitch: number
  /** The hand's own price scale; null: it fits the candles in view. */
  lo: number | null
  hi: number | null
  by: 'drag' | 'zoom' | 'auto' | 'now' | 'price' | 'fit'
  /** Candles moved. */
  moved: number
  frames: number
  p50: number
  p95: number
}

/** For the hooks: whether a settle counts. One older than a move made since, or seen before, does not; its number is said as `shown` all the same. */
export function takesSettle(m: Pick<Settle, 'n' | 'seq'>, now: { seq: number; shown: number }): boolean {
  return m.seq >= now.seq && m.n > now.shown
}

/**
 * For the hooks: a place asked for by the time at its right side (the member's AI), or a settle's. The newest candle in
 * view: live (`past` null) with that much room; else the open time of the last candle in view.
 */
export function placeFor(bars: readonly Bar[], step: number, end: number, gap: number | null = 0): { past: number | null; gap: number | null } {
  const n = bars.length
  if (n === 0 || gap === null) return { past: null, gap: null }
  const i = indexOf(bars, step, end)
  if (i >= n - 1) return { past: null, gap: gap + (i - (n - 1)) }
  return { past: at(bars, Math.max(0, i)).t, gap }
}

/**
 * For the hooks: what to note after every redraw. `cut`: the first and last candle it carried (`isAll`: all around the
 * view, not only the newest ones). A redraw far back does not reach the candle that was the newest before: `to` stays,
 * so the next short one brings that candle's real close.
 */
export function sentAfter(was: Sent | null, key: string, cut: { from: number; to: number }, newest: number, isAll: boolean): Sent {
  if (!was || was.key !== key) return { key, from: cut.from, to: newest }
  return { key, from: isAll ? cut.from : was.from, to: cut.to < newest ? was.to : newest }
}

/** For the hooks: how many of the newest candles a short redraw brings: from the one that was the newest when this module was sent something last (it went on changing until it closed), two at least. */
export function tailOf(sent: Sent, bars: readonly Bar[]): number {
  let k = 2
  while (k < bars.length && at(bars, bars.length - k).t > sent.to) k++
  return Math.min(k, bars.length)
}

/**
 * For the hooks: the room a chart `bars` candles across keeps right of its last candle, by the hand's own limit. Asked at
 * every zoom that the hand did not make: room for 12 candles on a chart of 9 would leave it empty.
 */
export const roomFor = (gap: number | null, bars: number, nowShare: number): number | null => (gap === null ? null : Math.min(gap, bars * Math.max(ROOM_SHARE, nowShare)))

/** For the hooks: what the module with this key was sent last, by the times of its first candle and of the newest there was (`to`, noted at every redraw, the short ones too). */
export type Sent = { key: string; from: number; to: number }
/**
 * For the hooks: whether a redraw must bring all candles around the view, or only those from the last one sent on (`key`:
 * the module's own key, the chart and its lines). A module that lost its candles asks for them itself (`more`).
 */
export function needsAll(sent: Sent | null, key: string, view: { from: number; to: number }): boolean {
  return !sent || sent.key !== key || view.from < sent.from || view.to > sent.to
}

// ---- The hand -------------------------------------------------------------------------------------------------------

export type Size = { cols: number; rows: number }
/** `fit`: the corner under the prices, where Auto stands while the scale is the hand's own. */
export type Zone = 'chart' | 'dates' | 'scale' | 'fit' | 'out' | 'in' | 'now'
/**
 * What moves the chart: nothing (the picture shows), the button held on the chart, the dates or the prices (or on a chart
 * that was still moving: held), a zoom by − and +, a slide, a glide, the wait for the new picture, the change to it.
 */
export type Mode = 'rest' | 'move' | 'axis' | 'price' | 'held' | 'zoom' | 'slide' | 'glide' | 'wait' | 'land'

export const GLIDE_MS = 80
export const NOW_MS = 400
export const LAND_MS = 120
/** The old drawing stays this long over the new picture, so that is on the glass before it goes. */
export const HOLD_MS = 180
/** A hand that holds the chart this long without a move gets the sharp picture; the next move takes over again. */
export const STILL_MS = 140
/** A settle is said again this often until the hooks have seen it (posts get lost or wait on a busy PC). */
export const AGAIN_MS = 450
export const SAY_AFTER = 1500
export const LATE_MS = 15_000
/** One post a frame: a later one in the same frame would take the earlier one's place. */
export const POST_GAP = 18
/** A question for candles without an answer is asked again after this. */
export const MORE_LOST = 3000
/** And after this when the answer brought nothing new. */
export const MORE_NONE = 5000
export const DOUBLE_MS = 500
/** For the hooks: how long the module stays off the pane after its `k`th fault in a row (from 1). No end: a busy PC failed eleven times in two minutes, then it ran. */
export const faultWait = (k: number): number => at([2000, 10_000, 30_000, 60_000, 300_000], clamp(Math.floor(k), 1, 5) - 1)

/** − and +: a press is one step; held longer than `hold` ms it goes on, twice as many candles (or half) every `twice` ms; the chart follows softly (`soft` ms). */
export const ZOOM = { step: 1.25, hold: 280, twice: 650, soft: 55 } as const
/** A pull frees the price scale once it goes this many px up or down within `within` px sideways, so a long pull sideways that drifts a little keeps fitting. */
export const FREE = { px: 30, within: 60 } as const
/** The prices under the hand: px up or down before it counts, and the share of the price area for a factor of e. */
export const STRETCH = { px: 3, share: 0.45, most: 20 } as const

export type Hand = {
  f: number | null
  feed: Feed
  bars: HeldBar[]
  /** Time from one candle to the next, as the last cut said it. */
  step: number
  /** Counts the changes of the candles and lines held: a block built for another count is old. */
  rev: number
  mode: Mode
  /** Whether this module's candles are on the screen (else the picture's). */
  isShown: boolean
  place: Place
  across: number
  /** The frame in use: the picture's at rest, held still while the hand works. */
  geo: Geo
  fit: Span & { at: number }
  /** The hand's own price scale; null: it fits the candles in view. */
  free: Span | null
  /** The next drawing fits the price exactly (letting go). */
  isExact: boolean
  /** A smaller fit is due and waits for its time. */
  isFitLate: boolean
  seq: number
  /** The button is down: where and when it went down, on what; `isStop`: it stopped a chart in motion; `hasButton`: its moves say the button. */
  press: { x: number; y: number; t: number; zone: Zone; isStop: boolean; hasButton: boolean } | null
  /** `ax`, `ay`: from where a pull up or down is counted; `y`, `lo`, `hi`: where the hand took hold of the prices. */
  grab: { x: number; y: number; place: Place; lastX: number; cols: number; ax: number; ay: number; lo: number; hi: number; hasPrice: boolean; rows: number; isTall?: boolean } | null
  /** When the hand last moved, and what it was told since it rests: the sharp picture was asked for (`n`), `shown`: has come. */
  movedAt: number
  still: { again: number; msg: Settle; shown: number | null } | null
  axis: { x: number; place: Place; across: number; anchor: number; least: number; cols: number; lastX: number } | null
  price: { y: number; lo: number; hi: number; rows: number } | null
  /** On its way to `want` candles across; `hold`: the button is down on − or + since then. */
  zoom: { t: number; want: number; place: Place; hold: { by: number; t: number } | null } | null
  /** On its way: the right side to `to`, still `gap` candles off at the start. */
  glide: { t: number; ms: number; to: Place; gap: number } | null
  slide: { t: number; v: number; place: Place } | null
  land: { t: number; ms: number; gap: number; bars: number; fit: Span } | null
  wait: { n: number; t: number; again: number; msg: Settle; isLate: boolean } | null
  /** The view stands at Now, or a zoom keeps it there. */
  isAtNow: boolean
  began: Place
  trail: { x: number; t: number }[]
  hover: { x: number; y: number } | null
  click: { x: number; t: number; zone: Zone } | null
  lastN: number
  by: Settle['by']
  /** The question for candles: the last one's number, the one still open, what was held when it was asked, and when the next may go. */
  q: number
  open: { q: number; t: number } | null
  asked: string
  retryAt: number
  /** Open time of a candle held here whose close was never seen: a redraw in between was not drawn. Asked for once. */
  doubt: number | null
  /** Candles left of the view when they last came. */
  leftAt: number
  out: Msg[]
  postAt: number
  said: 'fine' | 'coarse' | null
  saidAt: number
  frames: number[]
}

const GEO0: Geo = { w: 1, h: 1, right: 1, now: 0, top: 0, foot: 1, base: 1, lo: 0, hi: 1, lows: [] }

export function newHand(): Hand {
  return {
    f: null, feed: { v: 1, f: 0, id: '', seq: 0, shown: 0 }, bars: [], step: 3_600_000, rev: 0, mode: 'rest', isShown: false, place: { end: 0, part: 1 }, across: 100, geo: GEO0,
    fit: { lo: 0, hi: 1, at: 0 }, free: null, isExact: false, isFitLate: false, seq: 0, press: null, grab: null, movedAt: 0, still: null, axis: null, price: null, zoom: null, glide: null, slide: null, land: null, wait: null,
    isAtNow: true, began: { end: 0, part: 1 }, trail: [], hover: null, click: null, lastN: 0, by: 'drag',
    q: 0, open: null, asked: '', retryAt: 0, doubt: null, leftAt: 0, out: [], postAt: 0, said: null, saidAt: 0, frames: [],
  }
}

export const stepOf = (h: Hand): number => h.step
const nowShare = (g: Geo): number => (g.right > 0 ? g.now / g.right : 0)
/** The candles held reach the newest there is. */
export const hasNewest = (h: Hand): boolean => (h.bars[h.bars.length - 1]?.t ?? 0) >= (h.feed.newest ?? 0)
export const edgeNow = (h: Hand): number => edgeOf(h.bars, h.step, h.place)
/** The candles of the picture's own view are held: a redraw brings only the newest ones, so a module that is new here must ask for the rest first. */
function covers(h: Hand): boolean {
  const { at: a, geo, older } = h.feed
  if (!a || !geo || h.bars.length < 2) return false
  // Its right side: at Now the newest candle itself. The end of a run held from elsewhere is not Now.
  if (!hasNewest(h) && a.end > at(h.bars, h.bars.length - 1).t) return false
  // Its left side. While older ones are still being read, what is held is all there is, if the picture ends in it.
  return pictureEdge(h, a, geo) - a.bars > -1 || ((older === 'end' || older === 'loading') && a.end >= at(h.bars, 0).t)
}
/** The picture's numbers and candles are there: without them nothing is drawn and no hand is followed. */
export const isReady = (h: Hand): boolean => !h.feed.probe && !!h.feed.geo && !!h.feed.at && (h.isShown || h.mode !== 'rest' || covers(h))
export const isButtonDown = (h: Hand): boolean => h.mode === 'move' || h.mode === 'axis' || h.mode === 'price' || h.mode === 'held'
/** Whether the newest candle is in view, if only in part. */
export const isNewestSeen = (h: Hand): boolean => hasNewest(h) && edgeNow(h) > h.bars.length - 1 + 1e-6
/** Columns of the candle area, and of one candle. */
export const areaCols = (h: Hand, s: Size): number => (h.geo.right / h.geo.w) * s.cols
export const barCols = (h: Hand, s: Size): number => areaCols(h, s) / h.across

/** `ms` have gone by since `t`; also when the PC's clock was set back, so nothing ever waits for it to catch up. */
const isOver = (t: number, ms: number, now: number): boolean => now - t >= ms || now < t

const say = (h: Hand, m: Msg): void => {
  // One of a kind waits at a time: the later one counts.
  h.out = [...h.out.filter(o => o.k !== m.k), m]
}
const setEdge = (h: Hand, edge: number): void => {
  const [lo, hi] = edgeLimits(h.bars.length, h.across, nowShare(h.geo), hasNewest(h))
  h.place = placeOf(h.bars, h.step, clamp(edge, lo, hi))
}
const nowEdge = (h: Hand): number => h.bars.length + nowShare(h.geo) * h.across
/** The right side the picture has. */
const pictureEdge = (h: Hand, a: PictureAt, g: Geo): number =>
  a.isNow ? h.bars.length + nowShare(g) * a.bars : indexOf(h.bars, h.step, a.end) + 1 + a.gap

const halt = (h: Hand): void => {
  h.grab = h.axis = h.price = h.zoom = h.glide = h.slide = h.land = h.wait = h.still = null
}

/** The picture stands where the hand has the chart: same candles, same width, same scale. The hooks keep the width as px a candle with three decimals, so far out it comes back a little off. */
function isPictureHere(h: Hand): boolean {
  const { at: a, geo } = h.feed
  if (!a || !geo || Math.abs(pictureEdge(h, a, geo) - edgeNow(h)) > Math.max(0.01, h.across * 2e-4) || Math.abs(a.bars - h.across) > Math.max(0.01, h.across * 5e-4)) return false
  return a.free === true ? h.free !== null && Math.abs(geo.lo - h.free.lo) + Math.abs(geo.hi - h.free.hi) < (geo.hi - geo.lo) * 1e-4 : h.free === null
}

/** A place was told that the hooks have not said to have seen: the picture here is not the last one to come. */
const isOwed = (h: Hand): boolean => h.lastN > h.feed.shown

/** Back to the picture: its place, its width, its frame. At rest the hooks' place is the only one. */
function rest(h: Hand): void {
  const { at: a, geo } = h.feed
  h.mode = 'rest'
  h.isShown = false
  halt(h)
  if (!a || !geo) return
  h.geo = geo
  h.across = a.bars
  h.fit = { lo: geo.lo, hi: geo.hi, at: 0 }
  h.free = a.free ? { lo: geo.lo, hi: geo.hi } : null
  h.isAtNow = a.isNow
  h.place = placeOf(h.bars, h.step, pictureEdge(h, a, geo))
}

/** The change to a new picture: from where the hand left the candles onto the picture's own numbers, then gone. */
function land(h: Hand, now: number, still: boolean): void {
  const { at: a, geo } = h.feed
  if (!h.isShown || !a || !geo || !covers(h)) return rest(h)
  const gap = edgeNow(h) - pictureEdge(h, a, geo)
  // Another place than the hand's (the member's AI moved the chart): no long way across it, straight there.
  const isFar = Math.abs(gap) > h.across / 2
  halt(h)
  h.land = { t: now, ms: still || isFar ? 0 : LAND_MS, gap, bars: h.across, fit: { lo: h.fit.lo, hi: h.fit.hi } }
  h.mode = 'land'
  h.geo = geo
  h.isAtNow = a.isNow
  h.free = a.free ? { lo: geo.lo, hi: geo.hi } : null
  tick(h, now, still)
}

const lineKey = (ls: readonly PackedLine[] | undefined): string => (ls ?? []).map(l => `${l.pane}${l.name}`).join('|')
const heldKey = (h: Hand): string => `${h.bars[0]?.t}|${h.bars[h.bars.length - 1]?.t}`

/** Takes in what the hooks handed over; the same feed drawn again changes nothing. `still`: less motion is wished for. */
export function takeFeed(h: Hand, feed: Feed, now: number, still = false): void {
  if (h.f === feed.f && h.feed.id === feed.id) return
  // An answer to a question about another chart (it was changed meanwhile): the new chart keeps all it has.
  if (feed.part && feed.id !== h.feed.id) return
  const isFirst = h.f === null || h.feed.id !== feed.id
  // Every candle of another chart goes; the mouse stays where it is, and what this PC said of it stays said.
  if (isFirst) Object.assign(h, newHand(), { hover: h.hover, said: h.said, saidAt: h.saidAt, lastN: h.lastN, q: h.q, postAt: h.postAt, seq: feed.seq })
  h.f = feed.f
  const was = h.feed
  // An answer to an older question than the last one brings no candles.
  const isOld = feed.part === true && feed.q !== undefined && feed.q !== h.q
  if (feed.part) {
    // An answer names only what is new, and nothing of the picture: the place, the moves and the settles stay as the last redraw said them.
    const { part: _p, q: _q, at: _a, geo: _g, ...news } = feed
    h.feed = isOld ? { ...was, f: feed.f } : { ...was, ...news, seq: was.seq, shown: was.shown, ...((was.newest ?? 0) > (feed.newest ?? 0) ? { newest: was.newest } : {}) }
  } else {
    h.feed = feed
    // A module that is new here, on a clock set back meanwhile: its first word must still count as a later one.
    h.lastN = Math.max(h.lastN, feed.shown)
  }
  if (feed.cut && !isOld) {
    const lines = h.feed.lines ?? []
    const cut = unpackBars(feed.cut)
    const cols = lines.map(l => unpackLine(l, cut.length))
    cut.forEach((b, i) => {
      b.x = cols.map(c => c[i] ?? null)
    })
    // Other lines than before: the candles held keep their prices, their old lines go.
    const held = lineKey(lines) === lineKey(was.lines) ? h.bars : h.bars.map(b => ({ ...b, x: [] }))
    const first = held[0]?.t
    const last = held[held.length - 1]?.t ?? Infinity
    // An answer may have been made before the last redraw and come after it: the candle that was still forming then keeps the close held here.
    const tail = cut[cut.length - 1]
    const mine = feed.part && tail && tail.t === feed.newest ? held[indexOf(held, feed.cut.step, tail.t)] : undefined
    if (tail && mine?.t === tail.t) cut[cut.length - 1] = mine.x.length > 0 ? mine : { ...mine, x: tail.x }
    // A line that was sent for its view only has holes on the left: it stays undrawn until candles come that reach over all of them.
    if (first !== undefined && (cut[0]?.t ?? first) > first) h.feed = { ...h.feed, lines: lines.map((l, k) => (was.lines?.[k]?.still && was.lines[k]?.name === l.name ? { ...l, still: true } : l)) }
    h.step = feed.cut.step
    // A short redraw begins with the candle that was the newest at the last one (tailOf). When it begins later, one in
    // between was never drawn here (a page that stood still shows only the last), and ours still has the close it had then.
    if (!feed.part && cut[0] && cut[0].t > last && last >= (was.newest ?? 0)) h.doubt ??= last
    if (h.doubt !== null && cut[0] && tail && cut[0].t <= h.doubt && (tail.t > h.doubt || !feed.part)) h.doubt = null
    // Of two runs with a hole between them the hand's own stays; at rest, or after a move of the hooks, the picture's.
    const isTheirs = !isButtonDown(h) && (h.mode === 'rest' || (!feed.part && feed.seq !== h.seq))
    h.bars = joinBars(held, cut, h.step, isTheirs ? (h.feed.at?.end ?? h.place.end) : h.place.end)
    h.rev++
    if (h.doubt !== null && h.bars[indexOf(h.bars, h.step, h.doubt)]?.t !== h.doubt) h.doubt = null
    // A place past the last candle held is counted on in time, and a hole counts no candles. So when the next candle comes
    // after a hole, or the newest ones are let go in a very long pull, such a place keeps its count from the last candle
    // held before and now: else every candle would jump by the hole under the hand.
    const end = h.bars[h.bars.length - 1]?.t ?? last
    const both = Math.min(last, end)
    const [k0, k1] = [indexOf(held, h.step, both), indexOf(h.bars, h.step, both)]
    const isBoth = held[k0]?.t === both && h.bars[k1]?.t === both
    const over = (p: Place): Place => {
      if (!isBoth || p.end <= both) return p
      const edge = edgeOf(held, h.step, p) - k0 + k1
      return Math.abs(edgeOf(h.bars, h.step, p) - edge) > 1e-6 ? placeOf(h.bars, h.step, edge) : p
    }
    h.place = over(h.place)
    for (const g of [h.grab, h.axis, h.slide, h.zoom]) if (g) g.place = over(g.place)
    if (h.glide) h.glide.to = over(h.glide.to)
    // What the hooks say of older candles is about their cut. Where ours reach further back it stays as last said; where the oldest were dropped there are more.
    const oldest = h.bars[0]?.t
    if (oldest !== cut[0]?.t) h.feed = { ...h.feed, older: oldest === first ? (was.older ?? 'more') : 'more' }
    // Counted anew only when candles came (or went) on the left: a redraw that brings the newest ones changes nothing there.
    if (h.bars[0]?.t !== first) h.leftAt = -1
  }
  if (feed.part && feed.q !== undefined && !isOld) {
    h.open = null
    // Nothing new came: asked again soon while it is being read, else rarely (a read that failed, an answer that was lost).
    h.retryAt = heldKey(h) !== h.asked ? 0 : now + (h.feed.older === 'loading' ? 1000 : MORE_NONE)
  }
  if (heldKey(h) !== h.asked) h.retryAt = 0
  if (h.mode === 'rest') rest(h)
  if (!feed.part) {
    const isNews = feed.seq !== h.seq
    const isResized = !!feed.geo && (feed.geo.w !== h.geo.w || feed.geo.h !== h.geo.h || feed.geo.right !== h.geo.right)
    // The hooks' move is noted in every case: while the button is down the hand wins, and its own settle is then the newer one.
    h.seq = feed.seq
    if (isButtonDown(h)) {
      if (isResized && feed.geo) {
        // Taken hold of anew at the next move, where the chart stands now. Another height only: the candle under the hand stays, the price is taken anew.
        if (h.grab && feed.geo.w !== h.geo.w) h.grab = { ...h.grab, cols: 0 }
        else if (h.grab && feed.geo.h !== h.geo.h) h.grab = { ...h.grab, isTall: true }
        reframe(h, feed.geo)
      }
      // The sharp picture for a hand that rests: ours goes when it stands at this very place; another one goes under ours.
      if (h.mode === 'move' && h.still) {
        if (!isPictureHere(h)) {
          if (!h.isShown) show(h)
          if (h.still.shown !== null) h.still = null
        } else if (feed.shown >= h.still.msg.n) h.still.shown ??= now
      }
    } else if (h.mode !== 'rest') {
      if (h.mode === 'land') {
        // The picture under the change is drawn again (a new last price, or another place).
        if (isNews) land(h, now, still)
        else h.geo = feed.geo ?? h.geo
      } else if (isNews || (h.wait && feed.shown >= h.wait.n)) land(h, now, still)
      else if (isResized && feed.geo) reframe(h, feed.geo)
    }
  }
  if (h.grab && h.grab.cols > 0) follow(h, h.grab.lastX, h.grab.cols)
  // The dates under the hand go where they belong now that more candles are here, not only at its next move. At Now a new candle moves the chart on.
  if (h.mode === 'axis' && h.axis) pull(h, h.axis.lastX)
  else if (h.mode === 'price' && h.isAtNow) setEdge(h, nowEdge(h))
  if (h.leftAt < 0) h.leftAt = Math.max(0, edgeNow(h) - h.across)
  askMore(h, now)
}

/**
 * The picture's new frame while our own candles are up. When only the price scale got wider (older prices with a digit
 * more), every candle keeps its width, and under the hand its place: the hooks keep the width in px a candle too.
 */
function reframe(h: Hand, g: Geo): void {
  const was = h.geo
  const edge = edgeNow(h)
  h.geo = g
  if (g.w !== was.w || g.right === was.right || h.mode === 'zoom' || h.mode === 'axis') return
  const px = was.right / h.across
  h.across = g.right / px
  if (!isButtonDown(h)) return
  setEdge(h, edge - (was.right - g.right) / px)
  if (h.grab && h.grab.cols > 0) h.grab = { ...h.grab, x: h.grab.lastX, place: h.place, cols: (h.grab.cols * g.right) / was.right }
}

/** Our own candles go up over the picture: the hand starts from what the member sees. */
function show(h: Hand): void {
  if (!h.isShown) {
    h.frames = []
    if (h.mode !== 'move') h.began = h.place
  }
  h.isShown = true
}

/** To `bars` candles across, softly, the right side standing still (at Now: the newest candle's place). */
function zoomTo(h: Hand, bars: number, by: Settle['by'], hold: number, now: number, still: boolean): void {
  const [lo, hi] = barLimits(h.geo.right)
  show(h)
  const place = h.zoom?.place ?? h.place
  halt(h)
  h.by = by
  h.mode = 'zoom'
  h.zoom = { t: now, want: clamp(bars, lo, hi), place, hold: hold === 0 ? null : { by: hold, t: now } }
  tick(h, now, still)
}

/** Glides to a right side: Now after a press of it, or when a pull ends close to it. */
function glideTo(h: Hand, edge: number, ms: number, now: number, still: boolean): void {
  const from = edgeNow(h)
  halt(h)
  h.isAtNow = true
  h.mode = 'glide'
  h.glide = { t: now, ms: still || Math.abs(from - edge) < 0.01 ? 0 : ms, to: placeOf(h.bars, h.step, edge), gap: from - edge }
  tick(h, now, still)
}

/** The hand at column x, the candle area `cols` wide: the candle it took hold of stays under it. */
function follow(h: Hand, x: number, cols: number): void {
  const g = h.grab
  if (!g || cols <= 0) return
  g.lastX = x
  g.cols = cols
  setEdge(h, dragEdge({ x: g.x, edge: edgeOf(h.bars, h.step, g.place) }, x, cols / h.across))
  h.isAtNow = false
}

/** Up and down: sideways the scale keeps fitting; a clear pull up or down lets go of that, and from then on the price under the hand stays under it. */
function lift(h: Hand, p: { x: number; y: number }, s: Size): void {
  const g = h.grab
  if (!g || !g.hasPrice) return
  const [cx, ry] = [h.geo.w / s.cols, h.geo.h / s.rows]
  if (!h.free) {
    if (Math.abs(p.x - g.ax) * cx > FREE.within) [g.ax, g.ay] = [p.x, p.y]
    if (Math.abs(p.y - g.ay) * ry < FREE.px) return
    h.free = { lo: h.fit.lo, hi: h.fit.hi }
    Object.assign(g, { y: p.y, ...h.free })
    return
  }
  const by = (((p.y - g.y) * ry) / (h.geo.foot - h.geo.top)) * (g.hi - g.lo)
  h.free = { lo: g.lo + by, hi: g.hi + by }
}

/** The prices under the hand: down squeezes the candles, up stretches them, the middle stays. */
function stretch(h: Hand, y: number, s: Size): void {
  const a = h.price
  if (!a) return
  const by = ((y - a.y) * (h.geo.h / s.rows)) / ((h.geo.foot - h.geo.top) * STRETCH.share)
  const [mid, half] = [(a.lo + a.hi) / 2, ((a.hi - a.lo) / 2) * clamp(Math.exp(by), 1 / STRETCH.most, STRETCH.most)]
  // Never so near or far that the numbers on the scale run out.
  const wide = clamp(half, Math.abs(mid) * 1e-6 || 1e-9, Math.abs(mid) * 10 || 1)
  h.free = { lo: mid - wide, hi: mid + wide }
}

/** Auto: the scale fits the candles in view again. */
function fitAgain(h: Hand, now: number, still: boolean): void {
  if (!h.free) return
  show(h)
  halt(h)
  h.free = null
  h.by = 'fit'
  settle(h, now, still)
}

function letGo(h: Hand, now: number, still: boolean): void {
  if (h.isAtNow) return settle(h, now, still)
  if (!isNearNow(edgeNow(h), h.bars.length, h.across, nowShare(h.geo), hasNewest(h))) return settle(h, now, still)
  glideTo(h, nowEdge(h), GLIDE_MS, now, still)
}

/** The place in the words of the hooks. */
function tell(h: Hand, now: number, isNow: boolean): Settle {
  const n = h.bars.length
  const edge = edgeNow(h)
  const gaps = h.frames.slice(1).map((t, i) => t - at(h.frames, i)).filter(g => g < 1000).sort((x, y) => x - y)
  const part = (q: number) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))] ?? 0
  const k = hasNewest(h) && edge > n - 1 + 1e-6 ? n - 1 : Math.max(0, Math.ceil(edge - 1e-7) - 1)
  const cut = (v: number, d: number): number => Math.round(v * 10 ** d) / 10 ** d
  h.lastN = Math.max(h.lastN + 1, now)
  return {
    k: 'settle', id: h.feed.id, n: h.lastN, seq: h.seq, end: timeOf(h.bars, h.step, k), gap: isNow ? null : cut(edge - k - 1, 4), isNow,
    bars: cut(h.across, 3), pitch: cut(h.geo.right / h.across, 3), lo: h.free ? Number(h.free.lo.toPrecision(10)) : null, hi: h.free ? Number(h.free.hi.toPrecision(10)) : null, by: h.by,
    moved: h.by === 'drag' || h.by === 'now' ? cut(edge - edgeOf(h.bars, h.step, h.began), 1) : 0, frames: h.frames.length, p50: Math.round(part(0.5)), p95: Math.round(part(0.95)),
  }
}

/** The hand is done: the hooks are told the place, and our drawing stays until their picture of it has come. */
function settle(h: Hand, now: number, still: boolean): void {
  if (h.isAtNow) h.place = placeOf(h.bars, h.step, nowEdge(h))
  h.isExact = true
  h.glide = h.slide = h.grab = h.axis = h.price = h.zoom = h.still = null
  // Nothing moved in the end: the picture is right as it is. Not while the hooks owe the picture of a place told before:
  // that one would come over this one, and Auto, Now or the way back would be undone.
  if (!isOwed(h) && isPictureHere(h) && h.feed.at?.isNow === h.isAtNow) return land(h, now, still)
  const msg = tell(h, now, h.isAtNow)
  h.mode = 'wait'
  h.wait = { n: msg.n, t: now, again: now, msg, isLate: false }
  // Only the settle: a question for candles would hold it up.
  h.out = []
  say(h, msg)
}

/** Where a point lies. The corner's words count before the chart under them. */
export function zoneAt(h: Hand, x: number, y: number, s: Size): Zone {
  const isLow = y >= (h.geo.base / h.geo.h) * s.rows
  if (x >= areaCols(h, s)) return isLow ? 'fit' : 'scale'
  if (isLow) return 'dates'
  return cornerOf(h, s).find(c => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + 1)?.key ?? 'chart'
}

/** The small − and + at the chart's lower edge, in the middle (and Now beside them, away from it or with a scale of the hand's own: the two never move). Under 30 columns there is no room. */
export function cornerOf(h: Hand, s: Size): { key: 'out' | 'in' | 'now'; x: number; y: number; w: number; word: string }[] {
  const cols = areaCols(h, s)
  if (cols < 30 || !h.feed.say) return []
  const words: { key: 'out' | 'in' | 'now'; w: number; word: string }[] = [{ key: 'out', w: 3, word: '−' }, { key: 'in', w: 3, word: '+' }]
  if (!h.isAtNow || h.free) words.push({ key: 'now', w: h.feed.say.now.length + 2, word: h.feed.say.now })
  const y = (h.geo.foot / h.geo.h) * s.rows - 1.3
  let x = cols / 2 - 3.5
  return words.map(w => {
    x += w.w + 0.5
    return { ...w, x: x - w.w - 0.5, y }
  })
}

export type Poke = { type: 'down' | 'move' | 'up' | 'enter' | 'leave'; x: number; y: number; fine?: { x: number; y: number }; button?: 'left' | 'middle' | 'right' }

/** One event of the mouse, in the region's cells. */
export function poke(h: Hand, e: Poke, s: Size, now: number, still = false): void {
  if (s.cols <= 0 || s.rows <= 0) return
  if (h.feed.probe || (e.type === 'move' && !e.fine && h.feed.geo)) {
    // Whole cells only: a drag would jump 8 px at a time. Told again after 3 s, in case it was lost.
    const what = e.fine ? 'fine' : 'coarse'
    if (e.type === 'move' && (h.said !== what || now - h.saidAt > 3000)) {
      h.said = what
      h.saidAt = now
      say(h, { k: what })
    }
    return
  }
  if (!isReady(h)) return
  const p = e.fine ?? { x: e.x + 0.5, y: e.y + 0.5 }
  const was = h.hover
  if (e.type === 'leave') {
    h.hover = null
    return
  }
  if (e.type === 'enter') return
  h.hover = p
  const isOther = e.button !== undefined && e.button !== 'left'
  if (e.type === 'down') {
    if (isOther) return
    if (h.press) release(h, null, s, now, still)
    const zone = zoneAt(h, p.x, p.y, s)
    const isZoom = zone === 'in' || zone === 'out'
    h.press = { ...p, t: now, zone, isStop: !isZoom && (h.mode === 'slide' || h.mode === 'glide' || h.mode === 'zoom'), hasButton: false }
    if (isZoom) return zoomTo(h, (h.zoom?.want ?? h.across) * ZOOM.step ** (zone === 'in' ? -1 : 1), 'zoom', zone === 'in' ? -1 : 1, now, still)
    // A chart in motion stands still under the hand; a new picture on its way is left to come.
    if (h.press.isStop) {
      halt(h)
      h.mode = 'held'
    }
    return
  }
  if (e.type === 'up') {
    if (isOther) return
    // Where the button comes up counts too, but a picture that is right already is not covered again for it.
    if (isButtonDown(h) && (!was || was.x !== p.x || was.y !== p.y)) carry(h, p, s, now)
    return release(h, p, s, now, still)
  }
  const pr = h.press
  if (!pr) return
  if (e.button === 'left') pr.hasButton = true
  // The button came up where nobody told us: this PC says the button with every held move, and this one has none.
  else if (pr.hasButton && !isOther) return release(h, null, s, now, still)
  if (pr.zone === 'in' || pr.zone === 'out' || pr.zone === 'fit') return
  const [dx, dy] = [(p.x - pr.x) * (h.geo.w / s.cols), (p.y - pr.y) * (h.geo.h / s.rows)]
  if (isButtonDown(h)) carry(h, p, s, now)
  else if (pr.zone === 'scale' ? Math.abs(dy) >= STRETCH.px : (pr.zone === 'dates' ? Math.abs(dx) : Math.hypot(dx, dy)) >= DRAG_PX) {
    show(h)
    halt(h)
    h.click = null
    const cols = areaCols(h, s)
    if (pr.zone === 'scale') {
      h.mode = 'price'
      h.by = 'price'
      h.price = { y: pr.y + (Math.sign(dy) * STRETCH.px * s.rows) / h.geo.h, lo: h.fit.lo, hi: h.fit.hi, rows: s.rows }
      stretch(h, p.y, s)
    } else if (pr.zone === 'dates') {
      h.mode = 'axis'
      h.by = 'zoom'
      h.axis = axisFrom(h, pr.x + (Math.sign(dx) * DRAG_PX * s.cols) / h.geo.w, cols)
      pull(h, p.x)
    } else {
      // From where it left the 5 px, so nothing jumps by them, and a quick first move is not lost.
      const k = DRAG_PX / Math.hypot(dx, dy)
      const from = { x: pr.x + (p.x - pr.x) * k, y: pr.y + (p.y - pr.y) * k }
      h.mode = 'move'
      h.by = 'drag'
      h.movedAt = now
      h.trail = [{ x: pr.x, t: pr.t }, { x: p.x, t: now }]
      h.grab = { ...from, place: h.place, lastX: p.x, cols, ax: pr.x, ay: pr.y, lo: h.fit.lo, hi: h.fit.hi, hasPrice: (pr.y / s.rows) * h.geo.h < h.geo.foot, rows: s.rows }
      follow(h, p.x, cols)
      lift(h, p, s)
    }
    say(h, { k: 'down', id: h.feed.id })
  }
  askMore(h, now)
}

/** The hand is at `p` with the button down: whatever it holds goes there. */
function carry(h: Hand, p: { x: number; y: number }, s: Size, now: number): void {
  if (h.mode === 'move' && h.grab) {
    h.movedAt = now
    h.still = null
    show(h)
    // The chart got another size in the drag: from here on, nothing jumps.
    if (Math.abs(h.grab.cols - areaCols(h, s)) > 0.01) h.grab = { ...h.grab, x: p.x, y: p.y, ax: p.x, ay: p.y, place: h.place, cols: areaCols(h, s), rows: s.rows, isTall: false, ...(h.free ?? {}) }
    else if (h.grab.isTall || h.grab.rows !== s.rows) h.grab = { ...h.grab, rows: s.rows, isTall: false, y: p.y, ax: p.x, ay: p.y, ...(h.free ?? {}) }
    h.trail = [...h.trail.filter(q => now - q.t <= 150), { x: p.x, t: now }]
    follow(h, p.x, areaCols(h, s))
    lift(h, p, s)
  } else if (h.mode === 'axis' && h.axis) {
    if (Math.abs(h.axis.cols - areaCols(h, s)) > 0.01) h.axis = axisFrom(h, p.x, areaCols(h, s))
    pull(h, p.x)
  } else if (h.mode === 'price' && h.price) {
    if (h.price.rows !== s.rows && h.free) h.price = { y: p.y, ...h.free, rows: s.rows }
    stretch(h, p.y, s)
  }
}

/** Takes hold of the dates row at column x, on a candle area `cols` wide. */
const axisFrom = (h: Hand, x: number, cols: number): Hand['axis'] => ({ x, place: h.place, across: h.across, anchor: h.isAtNow ? cols * (1 - nowShare(h.geo)) : cols, least: cols * 0.15, cols, lastX: x })

/** The dates row under the hand at column x, always worked out from where it took hold. */
function pull(h: Hand, x: number): void {
  const a = h.axis
  if (!a) return
  a.lastX = x
  const [lo, hi] = barLimits(h.geo.right)
  h.across = clamp(axisBars(a.across, a.x, x, a.anchor, a.least), lo, hi)
  setEdge(h, h.isAtNow ? nowEdge(h) : edgeOf(h.bars, h.step, a.place))
}

/** The button is up at `p` (null: lost, or the window went away: no slide, no click). */
function release(h: Hand, p: { x: number; y: number } | null, s: Size, now: number, still: boolean): void {
  const pr = h.press
  h.press = null
  if (!pr) return
  if (h.zoom) h.zoom.hold = null
  if (h.mode === 'move') {
    const v = p && h.feed.slide && !still ? slideSpeed(h.trail, now, h.geo.w / s.cols) : 0
    if (v === 0) return letGo(h, now, still)
    h.grab = h.still = null
    h.mode = 'slide'
    h.slide = { t: now, v, place: h.place }
    return
  }
  if (isButtonDown(h)) return letGo(h, now, still)
  if (!p || pr.isStop || zoneAt(h, p.x, p.y, s) !== pr.zone) return
  if (pr.zone === 'dates' || pr.zone === 'scale') {
    const isDouble = h.click !== null && h.click.zone === pr.zone && now - h.click.t < DOUBLE_MS && Math.abs(h.click.x - p.x) <= 1
    h.click = isDouble ? null : { x: p.x, t: now, zone: pr.zone }
    if (isDouble && pr.zone === 'scale') fitAgain(h, now, still)
    else if (isDouble && h.feed.auto) zoomTo(h, h.feed.auto, 'auto', 0, now, still)
  } else if (pr.zone === 'fit') fitAgain(h, now, still)
  else if (pr.zone === 'now') toNow(h, now, still)
}

/** To Now and to the fitted scale: over the chart when the way is short and the newest candles are held, else at once. */
function toNow(h: Hand, now: number, still: boolean): void {
  show(h)
  h.by = 'now'
  if (hasNewest(h)) {
    if (h.free) h.isExact = true
    h.free = null
    return glideTo(h, nowEdge(h), Math.abs(edgeNow(h) - nowEdge(h)) > h.across * 3 ? 0 : NOW_MS, now, still)
  }
  // The newest candles are not here: the drawing stays as it is until the picture at Now has come.
  halt(h)
  const msg: Settle = { ...tell(h, now, true), end: h.feed.newest ?? h.place.end, lo: null, hi: null, moved: 0 }
  h.mode = 'wait'
  h.wait = { n: msg.n, t: now, again: now, msg, isLate: false }
  say(h, msg)
}

/** The window lost the focus: the button's way up is not told. */
export function blur(h: Hand, s: Size, now: number, still = false): void {
  if (h.press) release(h, null, s, now, still)
  h.hover = null
}

/** Asks for candles once half of those left of the view are used up, the newest ones come near and are not here, those of the picture itself are missing, or one is in doubt: one question at a time, and after an answer that brought nothing only every 5 s. */
function askMore(h: Hand, now: number): void {
  const a = h.feed.at
  if (h.feed.probe || !a || !h.feed.geo || h.mode === 'wait' || h.mode === 'land' || (h.open && !isOver(h.open.t, MORE_LOST, now)) || now < h.retryAt) return
  let ask: { end: number; bars: number } | null = null
  if (!h.isShown) ask = covers(h) ? null : a
  else {
    const edge = edgeNow(h)
    const isLeft = h.feed.older !== 'end' && edge - h.across < Math.max(h.leftAt / 2, h.across / 2)
    const isRight = !hasNewest(h) && h.bars.length - edge < h.across
    if (isLeft || isRight) ask = { end: h.place.end, bars: h.across }
  }
  if (!ask && h.doubt !== null) ask = { end: h.doubt, bars: a.bars }
  if (!ask) return
  h.q++
  h.open = { q: h.q, t: now }
  h.asked = heldKey(h)
  say(h, { k: 'more', id: h.feed.id, q: h.q, end: ask.end, bars: Math.round(ask.bars) })
}

/** The clock: whatever moves by itself, moved on to `now`. */
export function tick(h: Hand, now: number, still = false): void {
  if (h.mode === 'slide' && h.slide) {
    const { t, v, place } = h.slide
    const from = edgeOf(h.bars, h.step, place)
    const want = from - (slideWay(v, now - t) * h.across) / h.geo.right
    setEdge(h, want)
    h.isAtNow = false
    if (isOver(t, SLIDE.ms, now) || Math.abs(edgeNow(h) - want) > 0.01) letGo(h, now, still)
  } else if (h.mode === 'zoom' && h.zoom) {
    const z = h.zoom
    const dt = clamp(now - z.t, 0, 200)
    const [lo, hi] = barLimits(h.geo.right)
    z.t = now
    if (z.hold && now - z.hold.t > ZOOM.hold) z.want = clamp(z.want * 2 ** ((z.hold.by * dt) / ZOOM.twice), lo, hi)
    h.across = still ? z.want : h.across + (z.want - h.across) * (1 - Math.exp(-dt / ZOOM.soft))
    if (Math.abs(h.across / z.want - 1) < 0.004) h.across = z.want
    setEdge(h, h.isAtNow ? nowEdge(h) : edgeOf(h.bars, h.step, z.place))
    if (!z.hold && h.across === z.want) settle(h, now, still)
  } else if (h.glide) {
    const g = h.glide
    const isThere = isOver(g.t, g.ms, now)
    const k = isThere ? 1 : ease((now - g.t) / g.ms)
    setEdge(h, edgeOf(h.bars, h.step, g.to) + g.gap * (1 - k))
    if (isThere) settle(h, now, still)
  } else if (h.mode === 'land' && h.land) {
    const { at: a, geo } = h.feed
    const l = h.land
    if (!a || !geo || isOver(l.t, Math.max(l.ms, HOLD_MS), now)) return rest(h)
    const k = l.ms <= 0 ? 1 : ease((now - l.t) / l.ms)
    h.across = l.bars + (a.bars - l.bars) * k
    h.place = placeOf(h.bars, h.step, pictureEdge(h, a, geo) + l.gap * (1 - k))
    h.fit = { lo: l.fit.lo + (geo.lo - l.fit.lo) * k, hi: l.fit.hi + (geo.hi - l.fit.hi) * k, at: now }
  } else if (h.mode === 'move') rests(h, now)
  if (h.wait) {
    if (!h.wait.isLate && isOver(h.wait.again, AGAIN_MS, now)) {
      h.wait.again = now
      say(h, h.wait.msg)
    }
    if (!h.wait.isLate && now - h.wait.t >= LATE_MS) {
      h.wait.isLate = true
      say(h, { k: 'late', n: h.wait.n })
    }
  }
  askMore(h, now)
}

/** The hand holds the chart and does not move: the hooks are told the place, and once their picture of it lies under ours, ours goes. */
function rests(h: Hand, now: number): void {
  if (!h.isShown || !isOver(h.movedAt, STILL_MS, now)) return
  if (!h.still) {
    // Candles first; once the place is told, a question for more of them holds nothing up.
    if (h.open) return
    h.isExact = true
    // The picture is of this very place already (the hand is back where it began).
    if (!isOwed(h) && isPictureHere(h)) h.isShown = false
    else {
      h.still = { again: now, msg: tell(h, now, false), shown: null }
      say(h, h.still.msg)
    }
  } else if (h.still.shown === null) {
    if (!isOver(h.still.again, AGAIN_MS, now)) return
    h.still.again = now
    say(h, h.still.msg)
  } else if (isOver(h.still.shown, HOLD_MS, now)) {
    h.isShown = false
    if (h.feed.geo) h.fit = { lo: h.feed.geo.lo, hi: h.feed.geo.hi, at: now }
  }
}

const URGENT: Msg['k'][] = ['settle', 'late', 'fine', 'coarse', 'down', 'more']

/** The next post, when its frame has come; the most urgent first. */
export function takePost(h: Hand, now: number): Msg | null {
  if (h.out.length === 0 || !isOver(h.postAt, POST_GAP, now)) return null
  const k = URGENT.find(u => h.out.some(o => o.k === u))
  const m = h.out.find(o => o.k === k) ?? null
  h.out = h.out.filter(o => o !== m)
  h.postAt = now
  return m
}

/** How often the clock must run now, in ms: 16 while something moves or waits to be said, 500 for the slow questions, 0 at rest. */
export function clockFor(h: Hand): 0 | 16 | 500 {
  if (h.zoom || h.glide || h.slide || h.land || h.isFitLate || h.out.length > 0 || (h.mode === 'move' && h.isShown)) return 16
  if (h.wait || h.open || h.retryAt > 0) return 500
  return 0
}

/** What the drawing says in words over the chart, or null. */
export function noteOf(h: Hand, now: number): { side: 'left' | 'right'; text: string } | null {
  const w = h.feed.say
  if (!w || !h.isShown || h.mode === 'land') return null
  if (h.wait) return now - h.wait.t > SAY_AFTER ? { side: 'right', text: w.drawing } : null
  const edge = edgeNow(h)
  const [lo, hi] = edgeLimits(h.bars.length, h.across, nowShare(h.geo), hasNewest(h))
  if (edge <= lo + 1e-6) return { side: 'left', text: h.feed.older === 'end' || h.feed.older === undefined ? w.oldest : w.loading }
  return h.mode === 'move' && edge >= hi - 1e-6 ? { side: 'right', text: hasNewest(h) ? w.newest : w.loading } : null
}

// ---- Words: the picture's own forms (kept equal to draw.ts, data.ts and svg.ts by tests/dragview.test.ts) -------------

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY = 86_400_000
const two = (v: number): string => String(v).padStart(2, '0')

export function priceWords(p: number): string {
  if (!Number.isFinite(p)) return '-'
  const a = Math.abs(p)
  const decimals = a === 0 ? 2 : a >= 1 ? Math.max(0, 5 - (Math.floor(Math.log10(a)) + 1)) : Math.min(10, 4 - Math.floor(Math.log10(a)))
  const [i, f] = a.toFixed(decimals).split('.')
  return (p < 0 ? '-' : '') + (i ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? '.' + f : '')
}

export function timeWords(t: number, isLong: boolean, isShort = false): string {
  const d = new Date(t)
  const date = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
  if (isLong) return `${date} ${d.getUTCFullYear()}`
  return `${isShort ? '' : `${DAYS[d.getUTCDay()]} `}${date} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`
}

/** The time under the cross, with its year: `Mon 21 Dec '26  07:00`. */
export function crossWords(t: number, isLong: boolean): string {
  const d = new Date(t)
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} '${two(d.getUTCFullYear() % 100)}${isLong ? '' : `  ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`}`
}

export function priceTicks(lo: number, hi: number, count: number): number[] {
  const span = hi - lo
  if (!(span > 0)) return [lo]
  const raw = span / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5, 10].find(m => m * pow >= raw) ?? 10) * pow
  const out: number[] = []
  const first = Math.ceil(lo / step)
  for (let k = 0; k <= Math.ceil(count) + 1; k++) {
    const v = (first + k) * step
    if (!(v <= hi + step * 1e-9)) break
    const r = Number(v.toPrecision(12))
    if (out.length === 0 || r !== out[out.length - 1]) out.push(r)
  }
  return out
}

export function tickWords(v: number, step: number): string {
  const s = Math.abs(step)
  let d = 0
  if (s > 0 && Number.isFinite(s)) while (d < 12 && Math.abs(Math.round(s * 10 ** d) - s * 10 ** d) > s * 10 ** d * 1e-6) d++
  const [int, frac] = Math.abs(v).toFixed(d).split('.')
  const isNeg = v < 0 && /[1-9]/.test(`${int ?? ''}${frac ?? ''}`)
  return (isNeg ? '-' : '') + (int ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? '.' + frac : '')
}

const MIN = 60_000
const STEPS = [5, 15, 30, 60, 120, 180, 240, 360, 720, 1440, 2880, 4320, 5760, 10080, 20160, 43200].map(m => m * MIN)
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120]

/** Round times on the candles from `i` to `j`, spaced for `max` over the candles from `a` to `b` (those in view), so the ones off the sides are the same as when they come in. */
export function dateTicks(bars: readonly Bar[], i: number, j: number, a: number, b: number, max: number, isLong: boolean): { i: number; text: string; isDay: boolean }[] {
  const out: { i: number; text: string; isDay: boolean }[] = []
  if (b < a) return out
  const [first, last] = [at(bars, a).t, at(bars, b).t]
  const step = STEPS.find(s => Math.max(1, last - first) / s <= max)
  const monthOf = (t: number) => new Date(t).getUTCFullYear() * 12 + new Date(t).getUTCMonth()
  const months = monthOf(last) - monthOf(first)
  const every = MONTH_STEPS.find(m => months / m <= Math.max(3, Math.floor(max * 0.75))) ?? 120
  for (let k = Math.max(1, i); k <= j; k++) {
    const [p, t] = [at(bars, k - 1).t, at(bars, k).t]
    const d = new Date(t)
    if (step === undefined) {
      if (Math.floor(monthOf(p) / every) === Math.floor(monthOf(t) / every)) continue
      out.push({ i: k, isDay: true, text: every >= 12 ? String(d.getUTCFullYear()) : `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` })
      continue
    }
    if (Math.floor(p / step) === Math.floor(t / step)) continue
    const isDay = t % DAY === 0 || step >= DAY
    out.push({ i: k, isDay, text: isDay || isLong ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` })
  }
  return out
}

/** How many round times a chart `w` px wide aims for: as many as fit the px its candles take, however few they are. */
export const dateRoom = (w: number, candlesPx: number): number => Math.max(2, Math.min(Math.max(5, Math.min(12, Math.floor((w - 80) / 70))), Math.floor(candlesPx / 48)))

/** Of the round times (`x` in px) those whose words stand clear of one another, a day before an hour; the others keep their line alone. */
export function clearDates<T extends { x: number; text: string; isDay: boolean }>(all: readonly T[]): Set<T> {
  const kept: T[] = []
  for (const d of [...all.filter(e => e.isDay), ...all.filter(e => !e.isDay)]) if (kept.every(k => Math.abs(k.x - d.x) >= (k.text.length + d.text.length) * 3.7 + 6)) kept.push(d)
  return new Set(kept)
}

// ---- The drawing, in cells ------------------------------------------------------------------------------------------

/** A filled rectangle, in columns and rows. */
export type Rect = { x: number; y: number; w: number; h: number; ink: string }
/** Words at a place; `w`: centred in that many columns. */
export type Word = { x: number; y: number; w?: number; text: string; ink: string; bg?: string; isBold?: true }

/** Two decimals: a tenth of a pixel across, a fifth down. */
const cut2 = (v: number): number => Math.round(v * 100) / 100
const rect = (x: number, y: number, w: number, h: number, ink: string): Rect => ({ x: cut2(x), y: cut2(y), w: Math.max(0.01, cut2(w)), h: Math.max(0.01, cut2(h)), ink })

/** Three decimals: widths that are added up. */
const cut3 = (v: number): number => Math.round(v * 1000) / 1000
/** One box of a strip; `h` 0: nothing there. */
export type Cell = { w: number; y: number; h: number; ink: string }
/** Boxes side by side, `gap` between them: each begins where the one before ends, so none says its own place (a fifth fewer characters). */
export type Strip = { x: number; w: number; gap: number; cells: Cell[] }

/** Makes a strip from column `x` on; `w` of a cell counts the gap behind it. The rounding never adds up: the last box stands as true as the first. */
export function stripOf(x: number, gap: number, cells: readonly Cell[]): Strip {
  const [x0, g] = [cut3(x), cut3(gap)]
  let [is, want] = [x0, x]
  const out = cells.map(c => {
    want += c.w
    const w = Math.max(0.001, cut3(want - is - g))
    is += w + g
    return c.h > 0 ? { w, y: cut2(c.y), h: Math.max(0.01, cut2(c.h)), ink: c.ink } : { w, y: 0, h: 0, ink: '' }
  })
  return { x: x0, w: cut3(is - x0 + 2), gap: g, cells: out }
}

/** Where the boxes of a strip stand. */
export function rectsOf(s: Strip): Rect[] {
  let x = s.x
  return s.cells.flatMap(c => {
    const r = { x, y: c.y, w: c.w, h: c.h, ink: c.ink }
    x += c.w + s.gap
    return c.h > 0 ? [r] : []
  })
}

/**
 * A line through `ys` (rows, one a candle, null for a hole), `bc` columns a candle, as cells: one ends when the line has
 * moved `q` rows, none is narrower than a px (`most` in a candle). Kept between `top` and `foot`. `tilt`: a column's px
 * against a row's (a row is higher than a column is wide).
 */
export function lineCells(ys: readonly (number | null)[], bc: number, most: number, q: number, thick: number, top: number, foot: number, ink: string, tilt = 1): Cell[] {
  const cells: Cell[] = []
  let [w, lo, hi] = [0, 0, 0]
  const end = (): void => {
    if (w <= 0) return
    // As thick across a steep piece as along a flat one: a stroke's height grows with its slope.
    const tall = thick * Math.min(2.5, Math.hypot(1, ((hi - lo) / w) * tilt)) + Math.max(0, hi - lo - Math.min(q, thick * 0.75))
    const [a, b] = [Math.max(top, (lo + hi - tall) / 2), Math.min(foot, (lo + hi + tall) / 2)]
    cells.push({ w, y: a, h: b - a > 0.01 ? b - a : 0, ink })
    w = 0
  }
  for (let i = 1; i < ys.length; i++) {
    const [a, b] = [ys[i - 1] ?? null, ys[i] ?? null]
    if (a === null || b === null) {
      end()
      const last = cells[cells.length - 1]
      if (last && last.h === 0) last.w += bc
      else cells.push({ w: bc, y: 0, h: 0, ink })
      continue
    }
    const k = clamp(Math.ceil(Math.abs(b - a) / q), 1, Math.max(1, most))
    for (let j = 0; j < k; j++) {
      const [u, v] = [a + ((b - a) * j) / k, a + ((b - a) * (j + 1)) / k]
      if (w > 0 && Math.max(hi, u, v) - Math.min(lo, u, v) > q) end()
      if (w === 0) [lo, hi] = [Math.min(u, v), Math.max(u, v)]
      else [lo, hi] = [Math.min(lo, u, v), Math.max(hi, u, v)]
      w += bc / k
    }
  }
  end()
  return cells
}

/** One px in columns and in rows. */
const px = (h: Hand, s: Size): [number, number] => [s.cols / h.geo.w, s.rows / h.geo.h]
/** The row a price stands at. */
export const rowOf = (h: Hand, s: Size, p: number): number => ((h.geo.top + ((h.fit.hi - p) / (h.fit.hi - h.fit.lo)) * (h.geo.foot - h.geo.top)) / h.geo.h) * s.rows
const drawnLines = (h: Hand) => (h.feed.lines ?? []).map((line, at) => ({ line, at })).filter(e => !e.line.still)

/**
 * The lines in the order they are kept when not all fit, as groups: an indicator (one name in one pane) stays or goes as
 * a whole, never two of a band's three lines. The first over the price, the first pane under it, two more over the price,
 * the second pane, then the rest: no pane stands empty while a fourth indicator is drawn over the price.
 */
export function lineGroups(lines: readonly Pick<PackedLine, 'name' | 'pane' | 'still'>[]): number[][] {
  const groups: { name: string; pane: number; at: number[]; still: boolean }[] = []
  lines.forEach((l, k) => {
    const g = groups.find(e => e.name === l.name && e.pane === l.pane)
    if (g) { g.at.push(k); g.still ||= l.still === true }
    else groups.push({ name: l.name, pane: l.pane, at: [k], still: l.still === true })
  })
  const over = groups.filter(g => g.pane === 0)
  const under = groups.filter(g => g.pane !== 0)
  return [over[0], under[0], over[1], over[2], under[1], ...over.slice(3)].flatMap(g => (g && !g.still ? [g.at] : []))
}

/** Fits the price scale to the view as it is now (hooks/svg.ts has the same rule), as rarely as fitDue allows; the hand's own scale stays as it is. */
export function fitView(h: Hand, now: number): void {
  h.isFitLate = false
  if (!h.isShown || h.mode === 'land') return
  if (h.free) {
    h.fit = { ...h.free, at: now }
    h.isExact = false
    return
  }
  const [i, j] = inView(h.bars.length, edgeNow(h), h.across)
  const seen = candleSpan(h.bars, i, j)
  if (!seen) return
  const lines = drawnLines(h).filter(e => e.line.pane === 0)
  const more = (h.feed.fits ?? []).filter(e => e.to >= at(h.bars, i).t && e.t < at(h.bars, j).t + h.step)
  const wide = [...(isNewestSeen(h) ? (h.feed.band ?? []).flatMap(b => [b[0], b[1]]) : []), ...more.filter(e => e.all).flatMap(e => e.p)]
  const band = wide.length > 0 ? { lo: Math.min(...wide), hi: Math.max(...wide) } : null
  const want = fitPrice(h.bars, i, j, { always: lines.filter(e => e.line.always).map(e => e.at), near: lines.filter(e => !e.line.always).map(e => e.at), levels: (h.feed.flat ?? []).map(f => f.p), close: more.filter(e => !e.all).flatMap(e => e.p), band })
  const due = h.isExact ? 'now' : fitDue(h.fit, want, seen, now)
  h.isExact = false
  if (due === 'now') h.fit = { ...want, at: now }
  h.isFitLate = due === 'later'
}

/** What moves as one: filled boxes, boxes side by side, words; `lines` lie under the strips, all of them in one box with soft edges. */
export type Layer = { rects: Rect[]; strips: Strip[]; lines: Strip[]; words: Word[] }
/**
 * The candles and all that moves with them, in two layers: `price` stands on the price scale and is cut to the price area,
 * `flat` moves sideways only (dates, volume, the panes under the price). `over`: rows drawn above and under the price area,
 * for a scale of the hand's own, so that a pull up or down only moves the box as well. `blur`, in columns: the engine takes
 * four boxes with soft edges a drawing and no more, ours has two.
 */
export type Block = { key: string; edge: number; hi: number; over: number; from: number; to: number; flat: Layer; price: Layer; blur: number; plan: BlockPlan }

/** What a drawn word costs in characters at most, its own letters apart, and one on a plate of its own (measured in tests/dragclient.test.tsx). */
export const WORD_CHARS = 215
export const TAG_CHARS = 275
/** Kept free for what comes and goes over the candles: the cross, the prices of its candle, the corner's words, a note. */
export const OVER_CHARS = 5000

/** A box of a strip, and what the strip around them costs (measured in tests/dragclient.test.tsx). */
export const CELL_CHARS = 106
export const STRIP_CHARS = 170

/** The characters a drawing of these takes at most. */
export const costOf = (rects: readonly Rect[], words: readonly Word[], strips: readonly Strip[] = []): number =>
  rects.length * BOX_CHARS + strips.reduce((sum, t) => sum + STRIP_CHARS + t.cells.length * CELL_CHARS, 0) + words.reduce((sum, w) => sum + (w.bg ? TAG_CHARS : WORD_CHARS) + w.text.length, 0)
export const blockCost = (b: Block): number => [b.flat, b.price].reduce((sum, l) => sum + costOf(l.rects, l.words, [...l.lines, ...l.strips]), 0)
/** The arrows and dates of one block, at most. */
const MOST_ARROWS = 40
const MOST_DATES = 30

/** Whatever a block depends on but the place: another key is another block. A scale of the hand's own counts by its height, not by where it stands. */
const blockKey = (h: Hand, s: Size): string => [h.feed.id, h.rev, h.across, s.cols, s.rows, h.free ? (h.fit.hi - h.fit.lo).toPrecision(9) : `${h.fit.lo}|${h.fit.hi}`, h.geo.w, h.geo.h, h.geo.top, h.geo.foot, h.geo.base, h.geo.right, h.geo.lows.length, h.feed.ink?.up].join()

/** Rows of the price area. */
const priceRows = (h: Hand, s: Size): number => ((h.geo.foot - h.geo.top) / h.geo.h) * s.rows
/** How far (columns, rows) a block made for one place is moved at the place and scale the view has now. */
export const blockShift = (b: Block, h: Hand, s: Size): [number, number] => [cut2((b.edge - edgeNow(h)) * barCols(h, s)), h.free ? cut2(((h.fit.hi - b.hi) / (h.fit.hi - h.fit.lo)) * priceRows(h, s)) : 0]

/** A new block is needed: another chart, width or scale, or the view runs over the end of what the block holds. */
export function isBlockOld(b: Block | null, h: Hand, s: Size): boolean {
  if (!b || b.key !== blockKey(h, s) || Math.abs(blockShift(b, h, s)[1]) > b.over) return true
  const [i, j] = inView(h.bars.length, edgeNow(h), h.across)
  return (i < b.from && b.from > 0) || (j > b.to && b.to < h.bars.length - 1)
}

/** The moving part: candles, volume, lines, dates, arrows and the range, placed for the view as it is, with candles to spare on both sides. `taken`: characters the rest of the drawing uses. */
export function buildBlock(h: Hand, s: Size, taken: number): Block {
  const { geo, feed, bars, across } = h
  const ink = feed.ink as Inks
  const n = bars.length
  const edge = edgeNow(h)
  const bc = barCols(h, s)
  const [pw, ph] = px(h, s)
  const [i0, j0] = inView(n, edge, across)
  const X = (i: number): number => (i - (edge - across)) * bc
  const foot = geo.foot * ph
  const top = geo.top * ph
  // One more price area above and one under, where the hand may pull the candles up and down.
  const over = h.free ? foot - top : 0
  const [up, down] = [top - over, foot + over]
  // A zoom makes a new block at every step: only what is in view then.
  const isLean = h.mode === 'axis' || h.mode === 'price' || h.mode === 'zoom'
  const flat: Layer = { rects: [], strips: [], lines: [], words: [] }
  const price: Layer = { rects: [], strips: [], lines: [], words: [] }

  // The range, its own width in px whatever the zoom, from the newest candle on, cut off at the price scale.
  if (hasNewest(h) && feed.band && geo.now > 0) {
    const w = (geo.now * pw) / feed.band.length
    feed.band.forEach(([lo, hi, lo2, hi2], k) => {
      const x = X(n) + k * w
      const [a, b] = [rowOf(h, s, hi), rowOf(h, s, lo)]
      const [c, d] = [rowOf(h, s, hi2), rowOf(h, s, lo2)]
      price.rects.push(rect(x, a, w, b - a, ink.band), rect(x, c, w, d - c, ink.bandIn))
    })
  }
  // Dates and arrows cost characters too, more of them the more candles there are to spare: a first plan with the least
  // of both, then the real one with those that the first one reaches. It never reaches further than the first.
  const barPx = geo.right / across
  const dates = dateRoom(geo.w, (j0 - i0 + 1) * barPx)
  type Few = { grid: Rect[]; dates: Word[]; arrows: Word[] }
  const few = (spare: number): Few => {
    const [a, b] = [Math.max(0, i0 - spare), Math.min(n - 1, j0 + spare)]
    const out: Few = { grid: [], dates: [], arrows: [] }
    const all = dateTicks(bars, a, b, i0, j0, dates, stepOf(h) >= DAY).slice(-MOST_DATES).map(d => ({ ...d, x: d.i * barPx }))
    const clear = clearDates(all)
    for (const d of all) {
      out.grid.push(rect(X(d.i) + bc / 2, top, pw, geo.base * ph - top, ink.grid))
      if (!clear.has(d)) continue
      out.dates.push({ x: cut2(X(d.i) + bc / 2 - 6), w: 12, y: cut2(geo.base * ph + 0.15), text: d.text, ink: d.isDay ? ink.bright : ink.text })
    }
    for (const { t, i } of (feed.trades ?? []).map(t => ({ t, i: indexOf(bars, stepOf(h), t.t) })).filter(e => e.i >= a && e.i <= b).slice(-MOST_ARROWS)) {
      const c = at(bars, i)
      const y = t.up ? rowOf(h, s, c.l) + 0.1 : rowOf(h, s, c.h) - 1.1
      out.arrows.push({ x: cut2(X(i) + bc / 2 - 1), w: 2, y: cut2(h.free ? y : clamp(y, top, foot - 1)), text: t.up ? '▲' : '▼', ink: t.ink })
    }
    return out
  }
  // Each line's rows, and how far it goes up and down a candle in the view.
  const value = (i: number, k: number): number | null => (i < 0 || i >= n ? null : (at(bars, i).x[k] ?? null))
  const ends: number[] = []
  const keep = lineGroups(feed.lines ?? []).filter(g => { const pane = feed.lines?.[g[0] as number]?.pane ?? 0; return pane === 0 || geo.lows[pane - 1] !== undefined })
  keep.reduce((sum, g) => { ends.push(sum + g.length); return sum + g.length }, 0)
  const drawn = keep.flat().map(k => {
    const line = at(feed.lines ?? [], k)
    const low = line.pane === 0 ? null : (geo.lows[line.pane - 1] ?? null)
    const [t0, t1] = low ? [low.top * ph, low.foot * ph] : [top, foot]
    const [lo, hi] = low ? lowSpan(h, line.pane as 1 | 2, i0, j0) : [h.fit.lo, h.fit.hi]
    const Y = (v: number): number => t0 + ((hi - v) / (hi - lo)) * (t1 - t0)
    const [c0, c1] = low ? [t0, t1] : [up, down]
    let way = 0
    for (let i = i0 + 1; i <= j0; i++) {
      const [a, b] = [value(i - 1, k), value(i, k)]
      // Out of the pane it costs nothing.
      if (a !== null && b !== null) way += Math.abs(clamp(Y(a), c0, c1) - clamp(Y(b), c0, c1)) / ph
    }
    return { line, k, c0, c1, Y, way: line.hist ? null : way / Math.max(1, j0 - i0) }
  })
  const hasVolume = bars.some(b => b.v > 0)
  const fixed = OVER_CHARS + taken + costOf(price.rects, []) + STRIP_CHARS * (6 + drawn.length)
  const most = clamp(feed.most ?? MOST_CHARS, LEAST_CHARS, MAX_CHARS)
  let total = isLean ? Math.min(most, ZOOM_CHARS) : most
  const cellsFor = (e: Few): number => Math.max(0, Math.floor((total - fixed - costOf(e.grid, [...e.dates, ...e.arrows])) / CELL_CHARS))
  let isNarrow = bc / pw < NARROW
  const planFor = (e: Few): BlockPlan => blockPlan(across, drawn.map(d => d.way), hasVolume, cellsFor(e), isNarrow, isLean, ends)
  const sight = few(isLean ? 1 : Math.max(SPARE_MIN, Math.ceil(across * SPARE_LEAST)))
  // Speed is not worth a line: before one goes, the drawing takes all the characters the engine allows (a zoom only as many as it needs).
  for (const more of isLean ? [56_000, 62_000, 68_000, most, MAX_CHARS] : [MAX_CHARS]) if (planFor(sight).lines < drawn.length || cellsFor(sight) < j0 - i0 + 3) total = Math.max(total, more)
  if (!isNarrow && bc / pw < NARROWISH && planFor(sight).lines < drawn.length) isNarrow = true
  const first = planFor(sight)
  const plan = planFor(few(first.spare))
  const spare = Math.min(first.spare, plan.spare)
  const to = Math.min(n - 1, j0 + spare)
  const those = few(spare)
  // Whatever width the hooks may ask for: never more candles than the engine takes in one drawing, the newest in view first.
  const from = Math.max(0, i0 - spare, plan.bodies || plan.volume || plan.lines > 0 ? 0 : to + 1 - Math.max(1, cellsFor(those)))
  flat.rects = those.grid
  flat.words = those.dates
  price.words = those.arrows
  const range = Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => from + k)
  if (plan.volume) {
    let most = 0
    for (let i = i0; i <= j0; i++) most = Math.max(most, at(bars, i).v)
    const all = (foot - top) * 0.16
    if (most > 0) flat.strips.push(stripOf(X(from) + bc * 0.15, bc * 0.3, range.map(i => {
      const b = at(bars, i)
      const v = Math.min(1, b.v / most) * all
      return { w: bc, y: foot - v, h: v >= 0.3 * ph ? v : 0, ink: b.c >= b.o ? ink.volUp : ink.volDown }
    })))
  }
  // The candles: a strip of wicks and one of bodies, or one from high to low. Of a candle outside the area there is nothing.
  const body = (hi: (b: Bar) => number, lo: (b: Bar) => number, w: number): Strip => stripOf(X(from) + (bc - w) / 2, bc - w, range.map(i => {
    const b = at(bars, i)
    const [r0, r1] = [rowOf(h, s, hi(b)), rowOf(h, s, lo(b))]
    const [y0, y1] = [clamp(r0, up, down), clamp(r1, up, down)]
    return { w: bc, y: y0, h: r1 < up || r0 > down ? 0 : Math.max(ph, y1 - y0), ink: b.c >= b.o ? ink.up : ink.down }
  }))
  // Under a pixel a candle (a pane just made narrow) a wick is as wide as its candle: boxes a pixel wide would push each other along.
  if (plan.bodies) price.strips.push(body(b => b.h, b => b.l, Math.min(pw, bc)), body(b => Math.max(b.o, b.c), b => Math.min(b.o, b.c), bc * 0.7))
  else price.strips.push(body(b => b.h, b => b.l, bc * 0.7))
  // Lines go under the candles, as in the picture. The plan's step is a good guess: it grows until they really fit, and
  // should even the coarsest not do, the last indicator goes.
  const count = (ts: readonly Strip[]): number => ts.reduce((sum, t) => sum + t.cells.length, 0)
  const histOf = (d: (typeof drawn)[number]): Strip => stripOf(X(from) + bc * 0.15, bc * 0.3, range.map(i => {
    const v = value(i, d.k)
    if (v === null) return { w: bc, y: 0, h: 0, ink: '' }
    const [y0, y1] = [clamp(d.Y(Math.max(0, v)), d.c0, d.c1), clamp(d.Y(Math.min(0, v)), d.c0, d.c1)]
    return { w: bc, y: y0, h: Math.max(ph / 2, y1 - y0), ink: v >= 0 ? ink.up : ink.down }
  }))
  let kept = plan.lines
  const hists = () => drawn.slice(0, kept).filter(d => d.line.hist)
  const soft = () => drawn.slice(0, kept).filter(d => !d.line.hist)
  const room = (): number => cellsFor(those) - count([...flat.strips, ...price.strips]) - hists().length * range.length
  const [sub, thick] = [Math.max(1, Math.floor(bc / pw)), 1.7 * ph]
  const make = (q: number): Strip[] => soft().map(d => stripOf(X(from) + bc / 2, 0, lineCells(range.map(i => { const v = value(i, d.k); return v === null ? null : d.Y(v) }), bc, sub, q * ph, thick, d.c0, d.c1, d.line.ink, pw / ph)))
  let q = plan.step
  let paths = make(q)
  while (kept > 0 && count(paths) > room()) {
    if (q < STEP_MOST * 1.6 && paths.length > 0) q *= 1.15
    else {
      kept = ends.findLast(e => e < kept) ?? 0
      q = STEP_MOST
    }
    paths = make(q)
  }
  // One over the other as in the picture: in the order they were added.
  const stay = soft()
  paths.map((p, k) => ({ p, d: at(stay, k) })).sort((a, b) => a.d.k - b.d.k).forEach(({ p, d }) => (d.line.pane === 0 ? price : flat).lines.push(p))
  flat.strips.push(...hists().map(histOf))
  plan.step = q
  plan.lines = kept
  return { key: blockKey(h, s), edge, hi: h.fit.hi, over, from, to, flat, price, blur: cut3((0.35 + 0.35 * q) * pw), plan }
}

/** The scale of a pane under the price for the candles in view, by the picture's own rule (svg.ts, lowerPane). */
export function lowSpan(h: Hand, pane: 1 | 2, i: number, j: number): [number, number] {
  const low = h.geo.lows[pane - 1]
  if (!low) return [0, 1]
  if (low.scale === 'fixed') return [low.lo, low.hi]
  let lo = Infinity
  let hi = -Infinity
  for (const { line, at: k } of drawnLines(h)) if (line.pane === pane) for (let m = i; m <= j; m++) {
    const v = at(h.bars, m).x[k]
    if (v === null || v === undefined) continue
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  if (lo > hi) return [low.lo, low.hi]
  if (low.scale === 'even') {
    const m = Math.max(Math.abs(lo), Math.abs(hi)) * 1.08 || 1
    return [-m, m]
  }
  const pad = (hi - lo <= Math.abs(hi) * 1e-9 ? 0 : (hi - lo) * 0.08) || Math.abs(hi) * 0.01 || 1
  return [lo - pad, hi + pad]
}

/** What lies still while the candles move: price lines and their labels, the levels, the last price or the PAST tag. */
export function frameOf(h: Hand, s: Size): { rects: Rect[]; words: Word[] } {
  const { geo, feed } = h
  const ink = feed.ink as Inks
  const [pw, ph] = px(h, s)
  const w = geo.right * pw
  const [top, foot] = [geo.top * ph, geo.foot * ph]
  const isPast = !isNewestSeen(h)
  const last = h.bars[h.bars.length - 1] as HeldBar
  const rects: Rect[] = []
  const words: Word[] = []
  const tags: number[] = []
  const x = cut2((geo.right + 8) * pw)
  const tag = (p: number, text: string, col: string, bg?: string): void => {
    const y = rowOf(h, s, p)
    if (y < top || y > foot || tags.some(o => Math.abs(o - y) < 1)) return
    tags.push(y)
    words.push({ x: bg ? cut2((geo.right + 1) * pw) : x, y: cut2(y - 0.5), text: bg ? ` ${text} ` : text, ink: col, ...(bg ? { bg, isBold: true } : {}) })
  }
  const across = (p: number, col: string): void => {
    const y = rowOf(h, s, p)
    if (y >= top && y <= foot) rects.push(rect(0, y, w, ph, col))
  }
  if (isPast) words.push({ x: cut2((geo.right + 4) * pw), y: 0.3, text: ` ${feed.say?.past ?? 'PAST'} `, ink: ink.text, bg: ink.grid, isBold: true })
  else {
    const col = last.c >= last.o ? ink.up : ink.down
    across(last.c, last.c >= last.o ? ink.volUp : ink.volDown)
    tag(last.c, priceWords(last.c), last.c >= last.o ? ink.upText : ink.downText, col)
  }
  for (const f of (feed.flat ?? []).slice(0, 14)) {
    across(f.p, f.ink)
    tag(f.p, f.tag, f.ink)
  }
  const ticks = priceTicks(h.fit.lo, h.fit.hi, Math.max(5, Math.min(9, Math.round((geo.foot - geo.top) / 48))))
  const step = ticks.length > 1 ? at(ticks, 1) - at(ticks, 0) : Math.abs(h.fit.hi - h.fit.lo) || 1
  for (const p of ticks) {
    const y = rowOf(h, s, p)
    if (y < top + 8 * ph || y > foot - 7 * ph) continue
    rects.unshift(rect(0, y, w, ph, ink.grid))
    if (!(isPast && y < 36 * ph)) tag(p, tickWords(p, step), ink.text)
  }
  rects.push(rect(w, 0, pw, geo.base * ph, ink.grid), rect(0, geo.base * ph, s.cols, ph, ink.grid))
  for (const l of geo.lows) {
    rects.push(rect(0, (l.top - 22) * ph, s.cols, ph, ink.grid))
    words.push({ x: 0.8, y: cut2((l.top - 20) * ph), text: l.name, ink: ink.text })
  }
  return { rects, words }
}

/** The word Auto under the prices, for as long as the scale is the hand's own; over the picture too. */
export function autoOf(h: Hand, s: Size): Word | null {
  const { free, geo, feed, hover } = h
  if (!free || !feed.ink) return null
  const [pw, ph] = px(h, s)
  const isOn = hover !== null && h.press === null && zoneAt(h, hover.x, hover.y, s) === 'fit'
  return { x: cut2((geo.right + 4) * pw), y: cut2(geo.base * ph + 0.1), text: ` ${feed.say?.auto ?? 'Auto'} `, ink: isOn ? feed.ink.bg : feed.ink.bright, bg: isOn ? feed.ink.text : feed.ink.grid }
}

/** The candle under the mouse, and the price at its height; null when the mouse is not on the chart. */
export function crossAt(h: Hand, s: Size): { i: number; x: number; y: number; t: number; price: number | null } | null {
  const p = h.hover
  if (!p || !isReady(h) || h.mode === 'axis' || h.mode === 'price') return null
  const [, ph] = px(h, s)
  if (p.x < 0 || p.y < 0 || p.x >= areaCols(h, s) || p.y >= h.geo.base * ph) return null
  const edge = edgeNow(h)
  const i = Math.max(0, Math.floor(edge - h.across + p.x / barCols(h, s)))
  const isPrice = p.y >= h.geo.top * ph && p.y <= h.geo.foot * ph
  const share = (p.y / ph - h.geo.top) / (h.geo.foot - h.geo.top)
  return { i, x: cut2((i + 0.5 - (edge - h.across)) * barCols(h, s)), y: cut2(p.y), t: timeOf(h.bars, stepOf(h), i), price: isPrice ? h.fit.hi - share * (h.fit.hi - h.fit.lo) : null }
}

/** The cross itself: down through the candle's middle, across at the hand, the price on the scale, the time under it. */
export function crossMarks(h: Hand, s: Size): { rects: Rect[]; words: Word[] } {
  const c = crossAt(h, s)
  const ink = h.feed.ink
  if (!c || !ink) return { rects: [], words: [] }
  const [pw, ph] = px(h, s)
  const text = crossWords(c.t, stepOf(h) >= DAY)
  const w = areaCols(h, s)
  const wide = text.length + 2
  const words: Word[] = [{ x: cut2(clamp(c.x - wide / 2, 0, Math.max(0, w - wide))), w: wide, y: cut2(h.geo.base * ph + 0.1), text, ink: ink.bg, bg: ink.bright, isBold: true }]
  if (c.price !== null) words.push({ x: cut2((h.geo.right + 1) * pw), y: cut2(c.y - 0.5), text: ` ${priceWords(c.price)} `, ink: ink.bg, bg: ink.bright, isBold: true })
  return { rects: [rect(c.x - pw / 2, h.geo.top * ph, pw, (h.geo.base - h.geo.top) * ph, ink.cross), rect(0, c.y, w, ph, ink.cross)], words }
}

/** As many of a line's parts as fit ("Trade 109 · Lost 1.1%"), never half a word of the next. */
function wholeParts(text: string, width: number): string {
  const parts = text.split(' · ')
  while (parts.length > 1 && parts.join(' · ').length > width) parts.pop()
  return parts.join(' · ').slice(0, width)
}

/**
 * The line over the candles: the prices of the candle under the mouse in the longest form that fits, then every line's
 * name and value in its colour, then the trades that ran over that candle. Rows of words, cut to the chart.
 */
export function headOf(h: Hand, s: Size): { text: string; ink: string }[][] {
  const ink = h.feed.ink
  const c = crossAt(h, s)
  const n = h.bars.length
  if (!ink || n === 0) return []
  const width = Math.floor(areaCols(h, s)) - 1
  const rows: { text: string; ink: string }[][] = []
  const b = c ? h.bars[c.i] : undefined
  if (c && b) {
    const p = priceWords
    const isLong = stepOf(h) >= DAY
    const [long, brief] = [timeWords(b.t, isLong), timeWords(b.t, isLong, true)]
    const forms = [
      `${long}   Open ${p(b.o)}  High ${p(b.h)}  Low ${p(b.l)}  Close ${p(b.c)}`,
      `${long}   O ${p(b.o)} H ${p(b.h)} L ${p(b.l)} C ${p(b.c)}`,
      `${brief} O${p(b.o)} H${p(b.h)} L${p(b.l)} C${p(b.c)}`,
      `${brief} C${p(b.c)}`,
    ]
    const text = forms.find(f => f.length <= width)
    if (text) rows.push([{ text, ink: ink.bright }])
  }
  // At rest the picture has the lines' names and their newest values itself.
  if (b || h.isShown) {
    const [, j] = inView(n, edgeNow(h), h.across)
    const of = b ?? h.bars[Math.max(0, j)]
    let row: { text: string; ink: string }[] = []
    let used = 0
    // One name for all lines of an indicator; of a Supertrend's two only the side it is on has a value.
    const byName = new Map<string, { text: string; ink: string; has: boolean }>()
    ;(h.feed.lines ?? []).forEach((l, k) => {
      if (l.pane !== 0) return
      const v = of?.x[k]
      const had = byName.get(l.name)
      const has = v !== null && v !== undefined
      if (had?.has) had.text += has ? ` · ${priceWords(v)}` : ''
      else if (!had || has) byName.set(l.name, { text: `${l.name} ${has ? priceWords(v) : '…'}`, ink: l.ink, has })
    })
    // On from the prices when all of them fit into that row.
    const taken = rows[0]?.reduce((sum, e) => sum + e.text.length + 2, 0) ?? 0
    if (taken > 0 && taken + [...byName.values()].reduce((sum, e) => sum + e.text.length + 2, 0) <= width) {
      row = rows.pop() ?? []
      used = taken
    }
    for (const e of byName.values()) {
      const text = e.text.slice(0, width)
      if (row.length > 0 && used + text.length + 2 > width) {
        rows.push(row)
        row = []
        used = 0
      }
      row.push({ text, ink: e.ink })
      used += text.length + 2
    }
    if (row.length > 0) rows.push(row)
  }
  if (b) for (const t of (h.feed.trades ?? []).filter(t => t.say && t.t <= b.t && b.t <= (t.to ?? t.t)).slice(-2)) rows.push([{ text: wholeParts(t.say as string, width), ink: ink.bright }])
  return rows.slice(0, 6)
}
