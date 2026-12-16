// Fixtures for the review 1 fixes of 1.5.4 (tests/fix1_*.test.tsx): the market the picture review was run on, one 15m
// series split into 5m and rolled up to 1h, 4h and 1d, answered by the interval asked, so a 1h test's trades, a note
// and a plan can be judged on every timeframe through the pane itself.
import { mock } from 'claude-code/testing'
import type { On } from 'claude-code'
import { NOW, PANE, engine, typed } from './fixtures'

const M = 60_000
const H = 3_600_000
/** Pane columns of a width in px. */
export const cols = (px: number) => Math.round(px / 7.7)

export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number }
/** One 15m series (50 days to NOW), always the same. */
const BASE = (() => {
  let seed = 11
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const n = 4800
  const out: Bar[] = []
  let p = 95_000
  for (let i = n; i >= 1; i--) {
    const t = NOW - i * 15 * M
    const o = p
    const drift = Math.sin((i + 140) / 70) * 0.0004 + Math.sin(i / 23) * 0.00025 + 0.00002
    const c = o * (1 + drift + (rnd() - 0.5) * 0.0036)
    const h = Math.max(o, c) * (1 + rnd() * 0.0016)
    const l = Math.min(o, c) * (1 - rnd() * 0.0016)
    out.push({ t, o, h, l, c, v: 20 + rnd() * 80 })
    p = c
  }
  return out
})()

/** Each 15m bar as three 5m bars that roll back up to it: a rising bar goes open, low, high, close; a falling one open, high, low, close. */
const FIVE = (() => {
  const out: Bar[] = []
  for (const b of BASE) {
    const r = b.h - b.l
    const isUp = b.c >= b.o
    const m1 = isUp ? b.l + 0.35 * r : b.h - 0.35 * r
    const m2 = isUp ? b.l + 0.7 * r : b.h - 0.7 * r
    const v = b.v / 3
    if (isUp) {
      out.push({ t: b.t, o: b.o, h: Math.max(b.o, m1), l: b.l, c: m1, v })
      out.push({ t: b.t + 5 * M, o: m1, h: Math.max(m1, m2), l: Math.min(m1, m2), c: m2, v })
      out.push({ t: b.t + 10 * M, o: m2, h: b.h, l: Math.min(m2, b.c), c: b.c, v })
    } else {
      out.push({ t: b.t, o: b.o, h: b.h, l: Math.min(b.o, m1), c: m1, v })
      out.push({ t: b.t + 5 * M, o: m1, h: Math.max(m1, m2), l: Math.min(m1, m2), c: m2, v })
      out.push({ t: b.t + 10 * M, o: m2, h: Math.max(m2, b.c), l: b.l, c: b.c, v })
    }
  }
  return out.slice(-3000)
})()

const STEP: Record<string, number> = { '5m': 5 * M, '15m': 15 * M, '1h': H, '4h': 4 * H, '1d': 24 * H }
/** The market's candles on an interval, as Hyperliquid's rows (prices to one decimal). */
export function candlesOf(interval: string): Record<string, unknown>[] {
  const step = STEP[interval] ?? H
  const src = interval === '5m' ? FIVE : BASE
  const groups = new Map<number, Bar[]>()
  for (const b of src) {
    const k = Math.floor(b.t / step) * step
    const g = groups.get(k) ?? []
    g.push(b)
    groups.set(k, g)
  }
  const per = interval === '5m' ? 1 : step / (15 * M)
  const rows: Record<string, unknown>[] = []
  for (const [t, g] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    if (g.length < per) continue
    const o = (g[0] as Bar).o
    const c = (g[g.length - 1] as Bar).c
    const h = Math.max(...g.map(x => x.h))
    const l = Math.min(...g.map(x => x.l))
    const v = g.reduce((s, x) => s + x.v, 0)
    rows.push({ t, T: t + step - 1, s: 'BTC', i: interval, o: o.toFixed(1), c: c.toFixed(1), h: h.toFixed(1), l: l.toFixed(1), v: v.toFixed(5), n: 900 })
  }
  return rows
}
/** The same candles as numbers. */
export const barsOf = (interval: string): Bar[] => candlesOf(interval).map(r => ({ t: r.t as number, o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: Number(r.v) }))

export function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

// biome-ignore lint/suspicious/noExplicitAny: the test engine's own handle
type Engine = any
export type Mounted = { find: (q: Record<string, unknown>) => Promise<{ props?: Record<string, unknown> } | undefined>; findAll: (q: Record<string, unknown>) => Promise<unknown[]>; press: (q: Record<string, unknown>) => Promise<void>; select: (q: Record<string, unknown>) => Promise<void>; drawn: () => Promise<unknown>; unmount: () => Promise<void> }
export const mountOf = async ($: Engine, surface: 'desktop' | 'terminal', columns: number, rows: number): Promise<Mounted> =>
  $.ui.mount({ ...PANE, surface, props: { ...PANE.props, bodyColumns: columns, scroll: { offset: 0, bodyRows: rows } } })

/** The desk on this market: BTC 1h open with EMA 20, EMA 50 and RSI 14, the first-run guide skipped; the clock and the store. */
export async function deskOn($: Engine, on: On, extra: Record<string, unknown> = {}) {
  on('ui.toast', () => ({ value: undefined }))
  // The fixture calls candleStatus with the interval just before it reads the candles: the answer is that interval's.
  let asked = '1h'
  engine(on, { candleStatus: (_coin, iv) => void (asked = iv), candles: () => candlesOf(asked), ...extra })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('fs.write', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-ind', 'ema 20, ema 50, rsi 14'))
  const m = await mountOf($, 'desktop', 94, 34)
  if (await m.find({ key: 'guide-skip' })) await m.press({ key: 'guide-skip' })
  await m.unmount()
  return { clock, store }
}

/** The desktop chart's picture. */
export const svgOf = async (m: Mounted): Promise<string> => String((await m.find({ type: 'Svg' }))?.props?.source ?? '')

/** The terminal chart's rows as text. */
export async function rasterOf(m: Mounted): Promise<string[]> {
  const p = ((await m.find({ type: 'Raster' }))?.props ?? {}) as { cells?: string; columns?: number; rows?: number }
  const bin = atob(p.cells ?? '')
  const u32 = (i: number) => (bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8) | (bin.charCodeAt(i + 2) << 16) | (bin.charCodeAt(i + 3) << 24)) >>> 0
  const out: string[] = []
  for (let y = 0; y < (p.rows ?? 0); y++) {
    let line = ''
    for (let x = 0; x < (p.columns ?? 0); x++) line += String.fromCodePoint(u32((y * (p.columns ?? 0) + x) * 12) || 32)
    out.push(line)
  }
  return out
}

/** The pane's plain words (every Text). */
export const textsOf = async (m: Mounted): Promise<string[]> => (await m.findAll({ type: 'Text' })).map(x => String((x as { text?: unknown }).text ?? ''))

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** The open times of the candles a picture shows, from each candle's hover readout, with the left edge of each one's column. */
export function shownOf(svg: string): { t: number; x: number }[] {
  const ts = [...svg.matchAll(/class="xf m"[^>]*>[A-Za-z]{3} (\d{1,2}) ([A-Z][a-z]{2}) (\d\d):(\d\d)/g)].map(x => Date.UTC(2026, MON.indexOf(x[2] as string), Number(x[1]), Number(x[3]), Number(x[4])))
  const xs = [...svg.matchAll(/<rect class="hit" x="([\d.-]+)"/g)].map(x => Number(x[1]))
  return xs.map((x, i) => ({ t: ts[i] ?? NaN, x }))
}

export type StoredTrade = { t: number; t2: number; info: { no: number; of: number; how: string; entry: number; exit: number } }
/** The test layer's stored trades. */
export function storedTrades(store: Map<string, unknown>): StoredTrade[] {
  for (const v of store.values()) {
    if (!Array.isArray(v)) continue
    for (const l of v as { name?: string; spans?: StoredTrade[] }[]) if (l && l.name === 'test') return (l.spans ?? []).filter(s => s.info)
  }
  return []
}
