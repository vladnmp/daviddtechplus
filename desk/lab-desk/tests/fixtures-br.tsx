// The desk with the four brokers behind it, for the broker review (br_*.test.tsx): brokers.test.tsx's desk, with `wrap` to answer an address in its own way.
import { mock } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Candle } from '../types'
import { NOW, candlesFixture, engine, typed } from './fixtures'
import { brokers } from './fixtures-brokers'
import type { BrokerWorld } from './fixtures-brokers'
import { memStore } from './fixtures-t'

declare const setTimeout: (f: () => void, ms: number) => unknown
export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const LONG = { timeoutMs: 60_000 }

type Ans = { status: number; text: string } | undefined
export type Wrap = (url: string, real: (url: string) => Ans, now: () => number) => Ans
export type Desk = { b: BrokerWorld; w: ReturnType<typeof engine>; wrap: { f: Wrap | null }; now: () => number; files: Map<string, string>; store: Map<string, unknown>; cmd: (name: string, args: string) => Promise<string>; tool: (name: string, f: Record<string, unknown>) => Promise<string>; wait: (ms: number) => Promise<void> }

export async function desk($: Engine, on: On, o: { candles?: () => readonly unknown[]; start?: number; mainExtra?: { name: string; markPx: string; prevDayPx: string }[]; saved?: Record<string, unknown>; /** How far the clock goes at each turn while a command runs, in ms (50); more where a test waits for time to pass. */ step?: number; feed?: (url: string) => { status: number; body: unknown } | undefined } = {}): Promise<Desk> {
  let now = o.start ?? NOW
  const b = brokers(() => now)
  const wrap: { f: Wrap | null } = { f: null }
  const real = (url: string): Ans => b.get(url)
  const w = engine(on, { now: () => now, get: (url: string) => (wrap.f ? wrap.f(url, real, () => now) : real(url)), candles: (o.candles ?? (() => candlesFixture(400))) as never, markets: true, ...(o.mainExtra ? { mainExtra: o.mainExtra } : {}), ...(o.feed ? { feed: o.feed } : {}), delay: body => (b.isHomeDown && body.includes('"type"') ? Promise.reject(new Error('down')) : undefined) })
  const clock = mock.clock(on, { now })
  const m = memStore(on)
  for (const [k, v] of Object.entries(o.saved ?? {})) m.store.set(k, v)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const go = async <T,>(p: Promise<T>): Promise<T> => {
    let is = false
    p.then(() => { is = true }, () => { is = true })
    while (!is) {
      await new Promise<void>(r => setTimeout(() => r(), 1))
      now += o.step ?? 50
      await clock.advance(o.step ?? 50)
    }
    return p
  }
  return {
    b, w, wrap, now: () => now, files: m.files, store: m.store,
    cmd: async (name, args) => String(((await go($.command.run(typed(name, args)))) as { text?: string }).text ?? ''),
    tool: async (name, f) => String(((await go($.tool.call({ tool: `mcp__lab-desk__${name}`, ...f } as never))) as { result?: string }).result ?? ''),
    wait: async ms => { now += ms; await clock.advance(ms) },
  }
}

/** PEPE on Kraken and Coinbase (both list it, PEPE/USD read 26 Dec 2026): DOGE's answers under its name. */
export const withPepe: Wrap = (url, real) => real(/kraken|coinbase/.test(url) ? url.replace(/PEPE(%2F|\/|-)(USD|EUR)/, 'DOGE$1$2') : url)
export const lines = (s: string, re: RegExp): string[] => s.split('\n').filter(l => re.test(l)).map(l => l.slice(0, 260))
export type { Candle }
