// Fixtures for looking back and the test list (1.5.5, stream C): one market on every timeframe whose candle reads
// answer the time range asked, as Hyperliquid does (the shared engine answers every read with the same candles), a
// store and a folder kept in memory, and plain candle and trade makers for the factories called on their own.

import { mock } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'

import type { Candle } from '../types'
import { INTERVALS } from '../hooks/data'
import type { TestList, TestRow } from '../hooks/testlist'
import { NOW, PANE, engine, path5m, rollUp, typed } from './fixtures'
import type { World, WorldOptions } from './fixtures'

export const M = 60_000
export const H = 3_600_000
export { NOW, PANE, typed }

/** `count` plain candles of `step` ms ending (closed) at `end`: a slow wave, every candle its own price. */
export function plain(count: number, step = H, end = NOW): Candle[] {
  return Array.from({ length: count }, (_, k) => {
    const i = count - k
    const c = 50_000 + Math.sin(i / 9) * 900 + (i % 7) * 11
    return { t: end - i * step, o: c - 20, h: c + 60, l: c - 70, c, v: 10 + (i % 5) }
  })
}

/** 2,400 hours of one market as 5m candles, rolled up by the interval asked: the same prices on every timeframe. */
const FIVE = path5m(2400)
const made = new Map<string, Candle[]>()
/** The market's closed candles on an interval, oldest first, ending at NOW. */
export function seriesOf(interval: string): Candle[] {
  const step = INTERVALS[interval] ?? H
  if (!made.has(interval)) made.set(interval, step <= 300_000 ? FIVE : rollUp(FIVE, step).filter(c => c.t + step <= NOW))
  return made.get(interval) as Candle[]
}

/** The same market with its newest candles all falling (the last 900 on 15m, about 9 days; the last 450 on any other interval): a rule that waits for a rising candle finds none there. */
const quiet = new Map<string, Candle[]>()
export function quietEnd(interval: string): Candle[] {
  if (!quiet.has(interval)) {
    const cs = seriesOf(interval)
    quiet.set(interval, cs.map((k, i) => (i < cs.length - (interval === '15m' ? 900 : 450) ? k : { ...k, o: Math.max(k.o, k.c), c: Math.min(k.o, k.c) * 0.9999 })))
  }
  return quiet.get(interval) as Candle[]
}

const asRows = (cs: readonly Candle[], interval: string) => cs.map(k => ({ t: k.t, T: k.t + (INTERVALS[interval] ?? H) - 1, s: 'BTC', i: interval, o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: String(k.v), n: 100 }))

export type RangeWorld = World & {
  /** Every candle read: the interval and how many candles back it asked for. */
  reads: { coin: string; interval: string; asked: number; from: number; to: number }[]
  store: Map<string, unknown>
  files: Map<string, string>
  toasts: string[]
  clock: MockClock
}

/**
 * The shared engine with candle reads that answer the range asked (at most 5,000 candles, the newest), a store and a
 * working folder ("/work") in memory, toasts kept, the tools registered and the session started on `surface`.
 */
export async function rangeDesk($: Engine, on: On, surface: 'desktop' | 'terminal' = 'desktop', opts: WorldOptions & { series?: (interval: string) => Candle[]; fail?: (interval: string, asked: number) => boolean } = {}): Promise<RangeWorld> {
  // The shared engine shows each request's body to `delay` first, then asks `candleStatus` and `candles`: the body's
  // range is kept there, so the candles answered are the ones asked for.
  let req = { coin: 'BTC', interval: '1h', startTime: 0, endTime: NOW }
  const reads: RangeWorld['reads'] = []
  const base = engine(on, {
    ...opts,
    delay: body => {
      if (!body.includes('"candleSnapshot"')) return undefined
      req = (JSON.parse(body) as { req: typeof req }).req
      reads.push({ coin: req.coin, interval: req.interval, asked: Math.round((req.endTime - req.startTime) / (INTERVALS[req.interval] ?? H)), from: req.startTime, to: req.endTime })
      return undefined
    },
    candleStatus: (_coin, interval) => (opts.fail?.(interval, reads.at(-1)?.asked ?? 0) ? 429 : undefined),
    candles: () => asRows((opts.series ?? seriesOf)(req.interval).filter(k => k.t >= req.startTime && k.t <= req.endTime).slice(-5000), req.interval),
  })
  const w = base as RangeWorld
  w.reads = reads
  w.store = new Map()
  w.files = new Map()
  w.toasts = []
  w.clock = mock.clock(on, { now: NOW })
  on('store.get', (_, e) => ({ value: w.store.get(e.key) }))
  on('store.set', (_, e) => (w.store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (w.store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...w.store.keys()] }))
  const key = (p: string) => p.replaceAll('\\', '/')
  on('fs.write', (_, e) => (w.files.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => (w.files.has(key(e.path)) ? { value: w.files.get(key(e.path)) as string } : next(e)))
  on('session.cwd', () => ({ value: '/work' }))
  on('ui.toast', (_, e) => (w.toasts.push(String((e as { text?: unknown }).text ?? (e as { message?: unknown }).message ?? '')), { value: undefined }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('session.surfaces', () => ({ value: [surface] }))
  await $.session.start({ cwd: '/work', surface, isInteractive: true })
  return w
}

/** A list of `n` trades on `candles` (the test's own interval), oldest first: each `hold` candles long, `gap` candles apart, ending near the newest candle; every third one lost. */
export function listOn(candles: readonly Candle[], interval: string, n: number, o: { hold?: number; gap?: number; layer?: string; coin?: string; endBack?: number } = {}): TestList {
  const hold = o.hold ?? 2
  const gap = o.gap ?? 5
  const rows: TestRow[] = []
  for (let k = 0; k < n; k++) {
    const j = candles.length - 1 - (o.endBack ?? 1) - (n - 1 - k) * gap
    const i = j - hold
    const [a, b] = [candles[i], candles[j]]
    if (!a || !b) throw new Error(`listOn: trade ${k + 1} is off the candles`)
    const ret = k % 3 === 2 ? -0.004 - k * 1e-5 : 0.002 + k * 1e-5
    rows.push({ no: k + 1, t: a.t, t2: b.t, side: 'long', entry: a.c, exit: b.c, ret, how: k % 3 === 2 ? 'closed at the stop' : k % 3 === 1 ? 'closed by the rule' : `closed after ${hold} candles`, ...(k % 3 === 2 ? { why: 'stop' as const } : {}), stop: 0.04 })
  }
  return { coin: o.coin ?? 'BTC', layer: o.layer ?? 'test', interval, rows, at: NOW, ink: '#8bc34a' }
}

/** A recorder for a factory's deps: every call by name with its argument, and what the atoms would hold now. */
export function recorder() {
  const calls: [string, unknown][] = []
  const state: { past: unknown; picked: unknown; page: number; framePitch: number; toasts: string[]; cursor: number | null; opened: [string, string][]; live: number } = { past: undefined, picked: undefined, page: 0, framePitch: 0, toasts: [], cursor: null, opened: [], live: 0 }
  return {
    calls,
    state,
    setPast: async (p: unknown) => void ((state.past = p), calls.push(['setPast', p])),
    setPicked: async (p: unknown) => void ((state.picked = p), calls.push(['setPicked', p])),
    setPage: async (p: number) => void ((state.page = p), calls.push(['setPage', p])),
    setFramePitch: async (p: number) => void ((state.framePitch = p), calls.push(['setFramePitch', p])),
    setCursor: async (t: number) => void ((state.cursor = t), calls.push(['setCursor', t])),
    showChart: async (coin: string, interval: string) => void (state.opened.push([coin, interval]), calls.push(['showChart', [coin, interval]])),
    toLive: async () => void ((state.past = null), (state.picked = null), state.live++, calls.push(['toLive', null])),
    toast: (text: string) => void (state.toasts.push(text), calls.push(['toast', text])),
  }
}

/** A candle read for a factory: answers the range asked from `all`, counts its calls, and can be made to fail. */
export function reader(all: (interval: string) => readonly Candle[], now = NOW) {
  const reads: { interval: string; from: number; to: number }[] = []
  const state = { isDown: false, statuses: [] as (unknown)[] }
  return {
    reads,
    state,
    now: async () => now,
    read: async (_coin: string, interval: string, from: number, to: number) => {
      reads.push({ interval, from, to })
      if (state.isDown) return null
      return all(interval).filter(k => k.t >= from && k.t <= to).slice(-5000)
    },
    onStatus: (s: unknown) => void state.statuses.push(s),
  }
}

/** Binance's hourly klines and funding, 1500 a page from startTime: a steady made-up walk up to NOW (a deep test's read). */
export function binance(url: string): { status: number; text: string } | undefined {
  const q = new URL(url)
  const start = Number(q.searchParams.get('startTime') ?? 0)
  if (q.pathname.endsWith('/klines')) {
    const rows: unknown[] = []
    for (let t = Math.ceil(start / H) * H; t < NOW && rows.length < 1500; t += H) {
      const k = t / H
      const o = 30_000 + 2_000 * Math.sin(k / 50) + 300 * Math.sin(k / 3)
      const c = o + 120 * Math.sin(k * 1.7)
      rows.push([t, String(o), String(Math.max(o, c) + 50), String(Math.min(o, c) - 50), String(c), '10', t + H - 1])
    }
    return { status: 200, text: JSON.stringify(rows) }
  }
  if (q.pathname.endsWith('/fundingRate')) {
    const rows: unknown[] = []
    for (let t = Math.ceil(start / (8 * H)) * 8 * H; t < NOW && rows.length < 1000; t += 8 * H) rows.push({ symbol: 'BTCUSDT', fundingTime: t, fundingRate: '0.0001' })
    return { status: 200, text: JSON.stringify(rows) }
  }
  return undefined
}

/** The words every member-facing line must stay clear of. */
export const BANNED = /\b(buy|buying|sell|selling|signals?|targets?|edge|expected move)\b/i

/** Waits (real time, a few ms at a go) until `done` holds, for work a command left running behind its answer. */
export async function settled(done: () => boolean, tries = 200): Promise<void> {
  // The runtime's own timer (the module's types name no DOM or Node).
  const later = (globalThis as unknown as { setTimeout: (f: () => void, ms: number) => unknown }).setTimeout
  for (let k = 0; k < tries && !done(); k++) await new Promise<void>(r => void later(r, 5))
}

/** 5,000 closed candles of a wandering price on any interval, up to NOW and past it. */
const walks = new Map<string, Candle[]>()
export function walk(interval: string): Candle[] {
  const step = { '1m': M, '5m': 5 * M, '15m': 15 * M, '1h': H, '4h': 4 * H, '1d': 24 * H }[interval] ?? H
  if (!walks.has(interval)) {
    let seed = 7
    let p = 60_000
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    walks.set(
      interval,
      Array.from({ length: 6000 }, (_, i) => {
        const o = p
        // A long climb that ends 2,000 candles ago, then a fall: a long average needs its old candles.
        p *= 1 + (rnd() - 0.5) * 0.004 + (i < 4000 ? 0.0003 : -0.0004)
        return { t: NOW - (6000 - i) * step, o, h: Math.max(o, p) * 1.001, l: Math.min(o, p) * 0.999, c: p, v: 5 + (i % 9) }
      }),
    )
  }
  return walks.get(interval) as Candle[]
}
