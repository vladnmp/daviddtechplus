// The desk for the numbers: candles, funding and earlier tries one can count by hand, a store and a data folder, and a
// clock that goes on by itself while a call runs.

import { mock } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Candle } from '../types'
import { NOW, engine, typed } from './fixtures'
import type { World, WorldOptions } from './fixtures'

declare const setTimeout: (f: () => void, ms: number) => unknown

export const M15 = 900_000
export const H = 3_600_000
export const D = 24 * H
export const LONG = { timeoutMs: 60_000 }

export type Desk = { w: World; store: Map<string, unknown>; /** Keys the store cannot give just now. */ busy: Set<string>; files: Map<string, string>; toasts: string[]; cmd: (name: string, args: string) => Promise<string>; tool: (name: string, f: Record<string, unknown>) => Promise<string>; wait: (ms: number) => Promise<void> }

/** The desk with a store, a data folder and a clock that goes on by itself while a call runs. */
export async function desk($: Engine, on: On, opts: WorldOptions, kept: Record<string, string> = {}, at = { now: NOW }): Promise<Desk> {
  const w = engine(on, { mainExtra: ['AVAX', 'LINK', 'DOGE', 'XRP', 'SUI', 'ARB', 'OP', 'NEAR'].map(name => ({ name, markPx: '100', prevDayPx: '99' })), ...opts })
  const clock = mock.clock(on, { now: NOW })
  const store = new Map<string, unknown>()
  const busy = new Set<string>()
  on('store.get', (_, e) => {
    if (busy.has(e.key)) throw new Error('store busy')
    return { value: store.get(e.key) }
  })
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  const files = new Map(Object.entries(kept))
  const key = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.stat', (_, e, next) => (files.has(key(e.path)) ? { value: { kind: 'file' as const, isLink: false, size: (files.get(key(e.path)) ?? '').length, mtimeMs: NOW - 60_000 } } : next(e)))
  on('fs.write', (_, e) => (files.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => (files.has(key(e.path)) ? { value: files.get(key(e.path)) as string } : next(e)))
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const go = async <T,>(p: Promise<T>): Promise<T> => {
    let is = false
    p.then(() => { is = true }, () => { is = true })
    while (!is) {
      await new Promise<void>(r => setTimeout(() => r(), 1))
      at.now += 50
      await clock.advance(50)
    }
    return p
  }
  return {
    w, store, busy, files, toasts,
    cmd: async (name, args) => String(((await go($.command.run(typed(name, args)))) as { text?: string }).text ?? ''),
    tool: async (name, f) => String(((await go($.tool.call({ tool: `mcp__lab-desk__${name}`, ...f } as never))) as { result?: string }).result ?? ''),
    wait: ms => ((at.now += ms), clock.advance(ms)),
  }
}

/** `n` candles of `step` that end at NOW, as numbers: a slow wave with a faster one on it. */
export function wave(n: number, step: number, p0 = 100): Candle[] {
  const at = (t: number) => p0 * (1 + 0.05 * Math.sin(t / step / 40) + 0.02 * Math.sin(t / step / 5))
  return Array.from({ length: n }, (_, i) => {
    const t = NOW - (n - i) * step
    const [o, c] = [at(t), at(t + step)]
    return { t, o, h: Math.max(o, c) * 1.002, l: Math.min(o, c) * 0.998, c, v: 10 }
  })
}
/** The same as Hyperliquid sends them. */
export const rowsOf = (cs: readonly Candle[], step: number): Record<string, unknown>[] => cs.map(k => ({ t: k.t, T: k.t + step - 1, s: 'X', i: '', o: k.o.toFixed(4), h: k.h.toFixed(4), l: k.l.toFixed(4), c: k.c.toFixed(4), v: String(k.v), n: 9 }))

/** Hyperliquid's hourly funding, 500 a page; it is paid a moment after the hour, as the real rows are. */
export const LATE = 40
export const hourly = (rate: (hour: number) => number, since = 0) => (coin: string, start: number): Record<string, unknown>[] => {
  const out: Record<string, unknown>[] = []
  for (let h = Math.ceil((Math.max(start, since) - LATE) / H); h * H + LATE < NOW && out.length < 500; h++) out.push({ coin, fundingRate: String(rate(h)), premium: '0', time: h * H + LATE })
  return out
}

/** Over 20%/yr for six hours of every twelve, under it for the other six. */
export const swing = hourly(h => (h % 12 < 6 ? 5e-5 : -1e-5))

/** The fear gauge as FRED gives it: 31.5 for three days, 18.2 for three. */
export const fred = (): string => ['observation_date,VIXCLS', ...Array.from({ length: 90 }, (_, i) => `${new Date(NOW - (90 - i) * D).toISOString().slice(0, 10)},${i % 6 < 3 ? '31.5' : '18.2'}`)].join('\n')

/** Candles with a small wave under a random walk: a rule that follows the wave pays a little, and luck could too. */
export const noisy = (wavy: number, n = 2400, step = H): Candle[] => {
  let [x, seed] = [0, 7]
  const at = Array.from({ length: n + 1 }, (_, i) => {
    seed = (seed * 48271) % 2147483647
    x += (seed / 2147483647 - 0.5) * 0.012
    return 100 * Math.exp(x + wavy * Math.sin(i / 3))
  })
  return Array.from({ length: n }, (_, i) => {
    const [o, c] = [at[i] as number, at[i + 1] as number]
    return { t: NOW - (n - i) * step, o, h: Math.max(o, c) * 1.001, l: Math.min(o, c) * 0.999, c, v: 10 }
  })
}

/** The line on earlier tries that could not be run again. */
export const outSaid = (where: string, n = 1) => `${n} earlier ${n === 1 ? 'try' : 'tries'} on ${where} could not be run again, so the luck check leaves ${n === 1 ? 'it' : 'them'} out and is a little kinder than it should be.`
/** A saved row of the tries: one that saw the unseen part. */
export const tried = (w: string) => [{ w: `${w} fee 0.045`, u: 1 }]
