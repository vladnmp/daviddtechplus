// What the hooks hand the moving chart (hooks/dragview.ts, Feed), built from a small stand-in for the pane: candles, where
// the view stands, how wide it is. For tests/dragview.test.ts; the real pane's: tests/fixtures-hand.tsx.
import { barLimits, fitPrice, inView, packBars, packFeed, packLine } from '../hooks/dragview'
import type { Bar, Feed, Geo, HeldBar } from '../hooks/dragview'

export const HOUR = 3_600_000
export const T0 = Date.UTC(2026, 2, 2)

/** A steady run of numbers from 0 to 1, the same for the same seed. */
export function dice(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** `n` candles from a walk; `gap`: the index after which `gapSteps` candles are missing. `digits`: the price's decimals. */
export function walk(n: number, o: { seed?: number; price?: number; digits?: number; step?: number; gap?: number; gapSteps?: number } = {}): Bar[] {
  const rnd = dice(o.seed ?? 7)
  const step = o.step ?? HOUR
  const f = 10 ** (o.digits ?? 0)
  const r = (v: number) => Math.round(v * f) / f
  let p = o.price ?? 100_000
  let t = T0
  return Array.from({ length: n }, (_, i) => {
    const open = p
    const close = open * (1 + (rnd() - 0.5) * 0.012)
    const [h, l] = [Math.max(open, close) * (1 + rnd() * 0.004), Math.min(open, close) * (1 - rnd() * 0.004)]
    if (i > 0) t += step * (o.gap !== undefined && i === o.gap + 1 ? 1 + (o.gapSteps ?? 5) : 1)
    p = close
    return { t, o: r(open), h: r(h), l: r(l), c: r(close), v: Math.round(100 + rnd() * 900) }
  })
}

/** An average of the last `n` closes, as a line over the price. */
export const mean = (bars: readonly Bar[], n: number): (number | null)[] => bars.map((_, i) => (i < n - 1 ? null : bars.slice(i - n + 1, i + 1).reduce((s, b) => s + b.c, 0) / n))

export type Desk = {
  bars: Bar[]
  step: number
  /** As the hooks hold it: the open time of the last candle in view when looking back, else null; `gap`: candles from its right side to the price scale as set by hand, else null; the hand's own price scale. */
  past: number | null
  gap: number | null
  lo: number | null
  hi: number | null
  across: number
  /** Px: the region's width and height, the price scale's, the forecast range's. */
  w: number
  h: number
  scale: number
  now: number
  lows: ('RSI' | 'MACD')[]
  lines: number
  seq: number
  shown: number
  id: string
  /** Candles handed over left and right of the view. */
  left?: number
  right?: number
  /** Candles the hooks hold themselves, counted from the newest: older ones must be read first. */
  held?: number
  /** Only this many candles of the newest are handed over. */
  tail?: number
}

/** The usual 3,000 candles, made once (nobody changes them). */
const usual = walk(3000)
export const desk = (o: Partial<Desk> = {}): Desk => ({ bars: usual, step: HOUR, past: null, gap: null, lo: null, hi: null, across: 100, w: 800, h: 440, scale: 72, now: 0, lows: [], lines: 1, seq: 1, shown: 0, id: 'BTC|1h', ...o })

let count = 0
/** The whole feed of a redraw. */
export function feedOf(d: Desk, more: Partial<Feed> = {}): Feed {
  const right = d.w - d.scale
  const [lo, hi] = barLimits(right)
  const across = Math.min(hi, Math.max(lo, d.across))
  const held = d.bars.slice(d.held ? -d.held : 0)
  const n = held.length
  const at = d.past === null ? n - 1 : Math.max(0, held.findLastIndex(b => b.t <= (d.past as number)))
  const isNow = d.past === null && d.gap === null
  const gap = d.gap ?? 0
  const edge = isNow ? n + (d.now / right) * across : at + 1 + gap
  const lines = Array.from({ length: d.lines }, (_, k) => ({ line: { name: `SMA ${20 + 10 * k}`, ink: ['#b8860b', '#a46bf5', '#3d8fd9', '#8d8d99', '#7f9a2e', '#e0559a'][k % 6] as string, pane: 0 as const }, values: mean(held, 20 + 10 * k) }))
  const rsi = d.lows.map((name, k) => ({ line: { name, ink: '#a46bf5', pane: (k + 1) as 1 | 2, ...(name === 'MACD' ? { hist: true as const } : {}) }, values: held.map((b, i) => (name === 'RSI' ? 50 + 30 * Math.sin(i / 9) : (b.c - b.o) * 2)) }))
  const all = [...lines, ...rsi]
  // A redraw may bring the newest few candles only (the module keeps the others).
  const tail = d.tail ? { cut: packBars(held.slice(-d.tail), d.step), lines: all.map(l => packLine(l.line, l.values.slice(-(d.tail as number)))), from: 1 } : null
  const got = tail ?? packFeed({ bars: held, step: d.step, end: at, across, lines: all, ...(d.left !== undefined ? { left: d.left } : {}), ...(d.right !== undefined ? { right: d.right } : {}) })
  const [i, j] = inView(n, edge, across)
  const whole = held.map((b, k): HeldBar => ({ ...b, x: all.map(l => l.values[k] ?? null) }))
  const last = held[n - 1] as Bar
  const band: [number, number, number, number][] = Array.from({ length: 12 }, (_, k) => [last.c * (1 - 0.004 * Math.sqrt(k + 1)), last.c * (1 + 0.004 * Math.sqrt(k + 1)), last.c * (1 - 0.002 * Math.sqrt(k + 1)), last.c * (1 + 0.002 * Math.sqrt(k + 1))])
  const isRange = d.now > 0
  const fit = fitPrice(whole, i, j, { near: lines.map((_, k) => k), band: isRange && d.past === null ? { lo: (band[11] as number[])[0] as number, hi: (band[11] as number[])[1] as number } : null })
  const low = 70
  const base = d.h - 30
  const foot = base - low * d.lows.length
  const geo: Geo = {
    w: d.w, h: d.h, right, now: d.now, top: 28, foot, base, lo: d.lo ?? fit.lo, hi: d.hi ?? fit.hi,
    lows: d.lows.map((name, k) => ({ top: foot + low * k + 22, foot: foot + low * (k + 1) - 8, lo: name === 'RSI' ? 0 : -400, hi: name === 'RSI' ? 100 : 400, scale: name === 'RSI' ? ('fixed' as const) : ('even' as const), name })),
  }
  return {
    v: 1, f: ++count, id: d.id, seq: d.seq, shown: d.shown, geo, at: { end: (held[at] as Bar).t, gap, bars: across, isNow, ...(d.lo !== null ? { free: true as const } : {}) }, auto: 100, cut: got.cut, lines: got.lines, newest: last.t,
    older: got.from > 0 || held.length < d.bars.length ? 'more' : 'end', flat: [{ p: (held[at] as Bar).c * 1.002, ink: '#3d8fd9', tag: 'Alert' }],
    trades: held.flatMap((b, k) => (k % 37 === 0 ? [{ t: b.t, up: k % 2 === 0, ink: '#8bc34a', to: b.t + 5 * d.step, say: `Trade ${k / 37 + 1}: won 1.2%` }] : [])).slice(-60),
    ...(isRange ? { band } : {}), interval: '1h',
    ink: { bg: '#16181c', grid: '#23272e', text: '#9198a1', bright: '#d1d4dc', cross: '#9198a1', up: '#26a69a', down: '#ef5350', volUp: '#1a3735', volDown: '#46252a', band: '#1f2a42', bandIn: '#273a63', upText: '#ffffff', downText: '#ffffff' },
    say: { now: 'Now', auto: 'Auto', oldest: 'Oldest candle here', newest: 'Newest candle here', loading: 'Loading older candles…', drawing: 'Drawing the chart…', past: 'PAST' },
    ...more,
  }
}
