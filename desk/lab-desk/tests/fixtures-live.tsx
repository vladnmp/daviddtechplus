// A made-up program for the live trades' tests: its state file in memory and a 1m ETH market that follows the test's
// clock. No real file is read, no program runs.
import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'

import { engine, everyFake } from './fixtures'
import type { WorldOptions } from './fixtures'

export const MIN = 60_000
/** 22 Dec 2026 14:06:20 UTC. */
export const T0 = Date.UTC(2026, 11, 22, 14, 6, 20)
export const FILE = 'lab-charts/live/state.json'

/** The close of the 1m candle that opens at `t`: a slow wave near 1,480. */
export const closeOf = (t: number): number => Math.round((1480 + 4 * Math.sin(t / MIN / 9) + 1.2 * Math.sin((t / MIN) * 1.9)) * 100) / 100

/** candleSnapshot rows of `count` 1m candles, the last one the minute `now` is in. */
export function minutes(now: number, count = 240): Record<string, unknown>[] {
  const last = Math.floor(now / MIN) * MIN
  return Array.from({ length: count }, (_, i) => {
    const t = last - (count - 1 - i) * MIN
    const o = closeOf(t - MIN)
    const c = closeOf(t)
    return { t, T: t + MIN - 1, s: 'ETH', i: '1m', o: String(o), c: String(c), h: String(Math.max(o, c) + 0.6), l: String(Math.min(o, c) - 0.6), v: '55.0', n: 40 }
  })
}

export type RawState = Record<string, unknown> & { beat: number; trades: Record<string, unknown>[]; position: Record<string, unknown> | null }

/** A state file as the program writes it (its real field names), running at `now` with nothing open. */
export function rawState(now: number, over: Record<string, unknown> = {}): RawState {
  const closed = Math.floor(now / MIN) * MIN - MIN
  return {
    v: 1, program: 'lab-live', venue: 'practice', exchange: null, on_chart: true, started: now - 600_000, beat: now, status: 'watching',
    note: 'Practice account: real prices, play money. No order leaves this PC.',
    rule: { words: 'rsi < 35 exit rsi > 55 stop 0.5% take 1% hold 30 long', coin: 'ETH', interval: '1m', side: 'long', stop_pct: 0.5, take_pct: 1, hold: 30 },
    size_usd: 50, last_close: { t: closed, judged_at: closed + MIN + 260, hit: false, numbers: '44.10 vs 35' }, position: null, trades: [], events: [],
    ...over,
  } as RawState
}

/** The open trade as the program writes it, entered on the candle that opened at `t`: its position and its row. */
export function opened(n: number, t: number, side: 'long' | 'short' = 'long', resting = true): { position: Record<string, unknown>; row: Record<string, unknown> } {
  const px = closeOf(t)
  const s = side === 'long' ? 1 : -1
  const at = t + MIN + 640
  const sz = 0.0337
  return {
    position: { side, sz, entry: px, t, at, stop: Math.round(px * (1 - s * 0.005) * 10) / 10, take: Math.round(px * (1 + s * 0.01) * 10) / 10, stop_resting: resting, take_resting: resting },
    row: { n, side, sz, t, at, px, fee: 0.0225, by: 'rule', oid: `practice ${n}`, close_to_sent_ms: 412, sent_to_answer_ms: 95 },
  }
}

/** The same row once closed at the close of the candle that opened at `t2`. */
export function closedRow(row: Record<string, unknown>, t2: number, why2 = 'stop'): Record<string, unknown> {
  const px = row.px as number
  const px2 = closeOf(t2)
  const sz = row.sz as number
  const net = (row.side === 'long' ? 1 : -1) * (px2 - px) * sz - 0.045
  return { ...row, t2, at2: t2 + MIN + 300, px2, fee2: 0.0225, why2, net_usd: Math.round(net * 10_000) / 10_000, net_pct: Math.round((net / (px * sz)) * 1_000_000) / 10_000, oid2: `${String(row.oid)} out` }
}

/** The desk's world with the program's file beside it. `beats` lets the 2 s check run that many times, then the engine ends it. */
export function liveWorld(on: On, opts: { at?: number; beats?: number; world?: WorldOptions } = {}) {
  const start = opts.at ?? T0
  const time = { now: () => start }
  const w = engine(on, { candles: () => minutes(time.now()), ...opts.world })
  const beat = everyFake(on, 2_000, opts.beats ?? 1_000_000)
  const clock = mock.clock(on, { now: start })
  time.now = () => clock.now()
  mock.store(on)
  const file = { text: null as string | null, mtimeMs: 0, stats: 0, reads: 0, writes: [] as string[], texts: new Map<string, string>(), paths: new Set<string>(), isReadDown: false, refused: 0 }
  const isOurs = (path: string) => path.replaceAll('\\', '/').endsWith(FILE)
  on('fs.stat', (_, e, next) => {
    if (!isOurs(e.path)) return next(e)
    file.paths.add(e.path)
    file.stats++
    // A look that is turned down (another program holds the file): the engine's words, without its " failed: ENOENT".
    if (file.refused > 0) {
      file.refused--
      return { deny: `stat ${e.path} failed: EPERM` } as never
    }
    if (file.text === null) return { deny: `stat ${e.path} failed: ENOENT` } as never
    return { value: { kind: 'file' as const, isLink: false, size: file.text.length, mtimeMs: file.mtimeMs } }
  })
  on('fs.read', (_, e, next) => {
    if (!isOurs(e.path) || file.text === null) return next(e)
    file.paths.add(e.path)
    file.reads++
    return file.isReadDown ? next(e) : { value: file.text }
  })
  on('fs.write', (_, e) => {
    file.writes.push(e.path)
    file.texts.set(e.path, String(e.text))
    return { value: undefined }
  })
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  /** The program writes its file: a state, or any text. */
  const put = (state: RawState | string | null) => {
    file.text = state === null ? null : typeof state === 'string' ? state : JSON.stringify(state)
    file.mtimeMs++
  }
  /** Moves the clock in the program's own 2 s steps, its beat written before each. */
  const run = async (ms: number, state: RawState) => {
    for (let left = ms; left > 0; left -= 2_000) {
      put({ ...state, beat: clock.now() + Math.min(2_000, left) - 100 })
      await clock.advance(Math.min(2_000, left))
    }
  }
  return { w, clock, file, toasts, put, run, beat, candleReads: () => w.requests.filter(r => r.includes('candleSnapshot')).length }
}

/** The one address the chart asks, as the engine's fakes note it. */
export const ALLOWED_HOSTS = ['POST https://api.hyperliquid.xyz/info']
