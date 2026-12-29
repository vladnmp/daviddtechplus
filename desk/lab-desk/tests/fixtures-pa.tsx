// The desk for the typed-words tests (pa_*.test.tsx): fixtures-br's desk with more coins on Hyperliquid and candles that end on each coin's own price.
import { mock } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { CTX_FIXTURE, NOW, XYZ_FIXTURE, candlesFixture, engine, typed } from './fixtures'
import { brokers } from './fixtures-brokers'
import type { BrokerWorld } from './fixtures-brokers'
import { memStore } from './fixtures-t'

declare const setTimeout: (f: () => void, ms: number) => unknown
export const LONG = { timeoutMs: 60_000 }
const MORE = [['DOGE', '0.1500', '0.1470'], ['XRP', '2.10', '2.08'], ['LINK', '14.2', '14.0'], ['AVAX', '22.5', '22.9'], ['BCH', '512', '509'], ['kSHIB', '0.0135', '0.0131'], ['kBONK', '0.0215', '0.0220'], ['SPX', '0.52', '0.50'], ['NEAR', '2.5', '2.4']] as const

export type Pa = { b: BrokerWorld; w: ReturnType<typeof engine>; now: () => number; store: Map<string, unknown>; files: Map<string, string>; price: (coin: string) => number; cmd: (name: string, args?: string) => Promise<string>; type: (line: string) => Promise<string>; tool: (name: string, f: Record<string, unknown>) => Promise<string>; wait: (ms: number) => Promise<void> }

export async function desk($: Engine, on: On, o: { isDown?: () => boolean; surface?: 'desktop' | 'terminal'; /** More markets, each with its price ({ COIN: 210 }). */ xyz?: Record<string, number>; /** Coins no longer traded. */ gone?: string[]; /** More coins on Hyperliquid, each with its price ({ SEI: 0.3 }). */ coins?: Record<string, number> } = {}): Promise<Pa> {
  let now = NOW
  const b = brokers(() => now)
  const rows: [string, number][] = [
    ...CTX_FIXTURE[0].universe.map((u, i): [string, number] => [u.name, Number(CTX_FIXTURE[1][i]?.markPx)]),
    ...MORE.map(([n, p]): [string, number] => [n, Number(p)]),
    ...Object.entries(o.coins ?? {}),
    ...XYZ_FIXTURE[0].universe.map((u, i): [string, number] => [u.name, Number((XYZ_FIXTURE[1][i] as { markPx?: string } | undefined)?.markPx ?? 100)]),
    ...Object.entries(o.xyz ?? {}).map(([n, p]): [string, number] => [`xyz:${n}`, p]),
  ]
  const xyzBody = () => JSON.stringify([{ universe: [...XYZ_FIXTURE[0].universe, ...Object.keys(o.xyz ?? {}).map(n => ({ ...XYZ_FIXTURE[0].universe[2], name: `xyz:${n}` }))] }, [...XYZ_FIXTURE[1], ...Object.values(o.xyz ?? {}).map(p => ({ ...XYZ_FIXTURE[1][2], markPx: String(p), midPx: String(p), prevDayPx: String(p), oraclePx: String(p) }))]])
  const price = (coin: string) => rows.find(([n]) => n === coin)?.[1] ?? Number.NaN
  const candles = (coin: string) => {
    const all = candlesFixture(400) as Record<string, unknown>[]
    const k = price(coin) / Number(all.at(-1)?.c)
    return Number.isFinite(k) ? all.map(c => ({ ...c, ...Object.fromEntries(['o', 'h', 'l', 'c'].map(f => [f, String(Number(c[f]) * k)])) })) : []
  }
  const w = engine(on, { now: () => now, get: (url: string) => b.get(url), candles: candles as never, markets: true, ...(o.xyz ? { xyzBody } : {}), mainExtra: [...MORE.map(([name, markPx, prevDayPx]) => ({ name, markPx, prevDayPx })), ...Object.entries(o.coins ?? {}).map(([name, p]) => ({ name, markPx: String(p), prevDayPx: String(p) })), ...(o.gone ?? []).map(name => ({ name, markPx: '0.4', prevDayPx: '0.4', isDelisted: true }))], delay: body => (o.isDown?.() && body.includes('"type"') ? Promise.reject(new Error('down')) : undefined) })
  const clock = mock.clock(on, { now })
  const m = memStore(on)
  await $.session.start({ cwd: '/', surface: o.surface ?? 'desktop', isInteractive: true })
  const go = async <T,>(p: Promise<T>): Promise<T> => {
    let is = false
    p.then(() => { is = true }, () => { is = true })
    while (!is) {
      await new Promise<void>(r => setTimeout(() => r(), 1))
      now += 50
      await clock.advance(50)
    }
    return p
  }
  const cmd = async (name: string, args = '') => String(((await go($.command.run(typed(name, args)))) as { text?: string }).text ?? '')
  return {
    b, w, now: () => now, store: m.store, files: m.files, price, cmd,
    /** One line as a member types it: "/lab-chart btc 1h". */
    type: line => {
      const [, name = '', args = ''] = /^\/(\S+)\s*([^]*)$/.exec(line.trim()) ?? []
      return cmd(name, args)
    },
    tool: async (name, f) => String(((await go($.tool.call({ tool: `mcp__lab-desk__${name}`, ...f } as never))) as { result?: string }).result ?? ''),
    wait: async ms => { now += ms; await clock.advance(ms) },
  }
}
