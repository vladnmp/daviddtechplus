// The desk for this review: the four brokers with their real weeks (Binance, Bybit: Monday; Kraken: Thursday, read live
// 26 Dec 2026), Hyperliquid's own on Thursday, and a gate that holds any answer.
import { mock } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Candle } from '../types'
import { NOW, engine, typed } from './fixtures'
import type { WorldOptions } from './fixtures'
import { brokers, priceAt } from './fixtures-brokers'
import type { BrokerWorld } from './fixtures-brokers'
import { memStore } from './fixtures-t'

declare const setTimeout: (f: () => void, ms: number) => unknown
export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const WEEK = 7 * DAY
export const LONG = { timeoutMs: 90_000 }
export const STEPS: Record<string, number> = { '1m': 60_000, '5m': 300_000, '15m': 900_000, '1h': HOUR, '4h': 4 * HOUR, '1d': DAY, '1w': WEEK }

type Ans = { status: number; text: string } | undefined
export type Wrap = (url: string, real: (url: string) => Ans, now: () => number) => Ans

export const row = (base: string, quote: string, t: number, step: number) => {
  const o = priceAt(base, quote, t)
  const c = priceAt(base, quote, t + step)
  return { t, o, c, h: Math.max(o, c) * 1.001, l: Math.min(o, c) * 0.999, v: 10 }
}
/** Hyperliquid's own candles on the brokers' price path, opens on the epoch (weeks: Thursday), the forming one last. */
export function home(coin: string, step: number, count: number, now: number): Record<string, unknown>[] {
  const last = Math.floor(now / step) * step
  return Array.from({ length: count }, (_, i) => last - (count - 1 - i) * step).map(t => {
    const c = row(coin, 'USD', t, step)
    return { t, T: t + step - 1, s: coin, i: '', o: String(c.o), c: String(c.c), h: String(c.h), l: String(c.l), v: String(c.v), n: 1 }
  })
}
/** Binance's and Bybit's weeks as they are: from Monday 00:00 UTC. */
export const realWeeks: Wrap = (url, real, now) => {
  const u = new URL(url)
  const q = u.searchParams
  const isBin = u.host.includes('binance') && u.pathname.endsWith('/klines') && q.get('interval') === '1w'
  const isBy = u.host.includes('bybit') && u.pathname.endsWith('/kline') && q.get('interval') === 'W'
  if (!isBin && !isBy) return real(url)
  const base = (q.get('symbol') ?? '').replace(/USDT$/, '')
  const from = Number(q.get(isBin ? 'startTime' : 'start') ?? 0)
  const to = Math.min(now(), Number(q.get(isBin ? 'endTime' : 'end') ?? now()))
  const out: ReturnType<typeof row>[] = []
  for (let t = Math.ceil((from - 4 * DAY) / WEEK) * WEEK + 4 * DAY; t <= to; t += WEEK) out.push(row(base, 'USDT', t, WEEK))
  const s = (c: ReturnType<typeof row>) => [String(c.o), String(c.h), String(c.l), String(c.c), String(c.v)]
  return { status: 200, text: JSON.stringify(isBin ? out.slice(0, 1500).map(c => [c.t, ...s(c), c.t + WEEK - 1, '1', 1, '1', '1', '0']) : { retCode: 0, result: { list: out.slice(-1000).map(c => [String(c.t), ...s(c), '1']).reverse() } }) }
}

export type Desk = { b: BrokerWorld; w: ReturnType<typeof engine>; wrap: { f: Wrap | null }; hold: { get: boolean; post: ((body: string) => boolean) | null }; now: () => number; files: Map<string, string>; store: Map<string, unknown>; cmd: (name: string, args: string) => Promise<string>; tool: (name: string, f: Record<string, unknown>) => Promise<string>; wait: (ms: number) => Promise<void>; within: (p: Promise<string>, ms: number) => Promise<string | null> }

export async function desk($: Engine, on: On, o: { step?: number; count?: number; start?: number; more?: Partial<WorldOptions> } = {}): Promise<Desk> {
  let now = o.start ?? NOW
  const b = brokers(() => now)
  const wrap: { f: Wrap | null } = { f: realWeeks }
  const hold: Desk['hold'] = { get: false, post: null }
  const real = (url: string): Ans => b.get(url)
  const w = engine(on, {
    now: () => now,
    get: (url: string) => (wrap.f ? wrap.f(url, real, () => now) : real(url)),
    candles: ((coin: string) => home(coin, o.step ?? HOUR, o.count ?? 400, now)) as never,
    markets: true,
    delay: body => ((body === '' ? hold.get : hold.post?.(body)) ? new Promise<void>(() => undefined) : undefined),
    ...o.more,
  })
  const clock = mock.clock(on, { now })
  const m = memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const step = async (ms: number) => {
    await new Promise<void>(r => setTimeout(() => r(), 1))
    now += ms
    await clock.advance(ms)
  }
  const within = async <T,>(p: Promise<T>, most: number): Promise<T | null> => {
    let is = false
    p.then(() => { is = true }, () => { is = true })
    for (let k = 0; k * 50 < most && !is; k++) await step(50)
    return is ? p : null
  }
  const go = async <T,>(p: Promise<T>): Promise<T> => {
    let is = false
    p.then(() => { is = true }, () => { is = true })
    while (!is) await step(50)
    return p
  }
  return {
    b, w, wrap, hold, now: () => now, files: m.files, store: m.store,
    cmd: async (name, args) => String(((await go($.command.run(typed(name, args)))) as { text?: string }).text ?? ''),
    tool: async (name, f) => String(((await go($.tool.call({ tool: `mcp__lab-desk__${name}`, ...f } as never))) as { result?: string }).result ?? ''),
    wait: async ms => { for (let k = 0; k < Math.ceil(ms / 1000); k++) await step(1000) },
    within,
  }
}
export type { Candle }
