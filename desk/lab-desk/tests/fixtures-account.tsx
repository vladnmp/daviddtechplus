// A member's account at Hyperliquid and the desk reading it (1.5.7, stream R2): the answers change as the test goes, a
// PC can sleep, and every request is kept with its time, so its weight a minute can be measured. Nothing asks the net.
import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { weightOf } from '../hooks/budget'
import { READ_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import { NOW, engine } from './fixtures'
import { START, WALLET, memStore, posRow, said, stateOf, stopRow } from './fixtures-r2'
import type { OpenList } from '../types'

export const LONG = { timeoutMs: 120_000 }
export const S10 = 10_000
export const MIN = 60_000
export const H = 3_600_000

export type Raw = Record<string, unknown>
/** A fill as Hyperliquid gives it; a BTC short of 0.02 from 97,480 closed at 99,000 unless told otherwise. */
export const fill = (more: Raw = {}): Raw => ({ coin: 'BTC', px: '99000', sz: '0.02', side: 'B', time: NOW + 70_000, startPosition: '-0.02', dir: 'Close Short', closedPnl: '-30.4', fee: '0.1', oid: 8, tid: 8, crossed: true, hash: '0x', feeToken: 'USDC', ...more })
export const opened = fill({ px: '97480', side: 'A', time: NOW - 2 * H, startPosition: '0', dir: 'Open Short', closedPnl: '0', oid: 5, tid: 5 })
export const short = () => posRow('BTC', '-0.02', '97480')
export const itsStop = (more: Raw = {}): Raw => ({ ...stopRow('BTC', 'B', '99000'), oid: 8, ...more })

/** What Hyperliquid holds for the address; null answers 503. */
export type Account = { pos: Raw[] | null; orders: unknown[] | null; fills: Raw[] | null; xyzPos: Raw[] | null; xyzOrders: unknown[] | null }

/** The desk with an address kept: one BTC short with its stop (order 8), unless told otherwise. */
export async function desk($: Engine, on: On, over: Partial<Account> & { store?: Raw; status?: (oid: number | string) => unknown; delay?: (body: string) => Promise<void> | undefined } = {}) {
  const b: Account = { pos: [short()], orders: [itsStop()], fills: [opened], xyzPos: [], xyzOrders: [], ...over }
  const time = { clock: null as ReturnType<typeof mock.clock> | null, slept: 0 }
  const now = () => (time.clock?.now() ?? NaN) + time.slept
  // Each request to Hyperliquid's info address with its time and what it weighed.
  const asked: { type: string; at: number; dex: string; body: string }[] = []
  const w = engine(on, {
    delay: async body => {
      await over.delay?.(body)
      if (b.fills === null && body.includes('userFillsByTime')) throw new Error('Hyperliquid answered 503')
    },
    markets: true,
    position: (_, dex) => (dex ? b.xyzPos && stateOf(b.xyzPos) : b.pos && stateOf(b.pos)),
    orders: (_, dex) => (dex ? b.xyzOrders : b.orders),
    fills: (_, from, to) => (b.fills ?? []).filter(f => Number(f.time) >= from && Number(f.time) <= to),
    ...(over.status ? { orderStatus: (_: string, oid: number | string) => over.status?.(oid) } : {}),
    now: () => {
      const body = w.requests.at(-1) ?? ''
      const o = JSON.parse(body.startsWith('{') ? body : '{}') as { type?: string; dex?: string }
      if (o.type) asked.push({ type: o.type, at: now(), dex: o.dex ?? '', body })
      return now()
    },
  })
  // A PC that slept: its clock stands further on, and nothing ran meanwhile.
  const onAwake = ((name: string, ...rest: unknown[]) => (on as unknown as (...a: unknown[]) => void)(name, ...(name === 'clock.now' ? [() => ({ value: now() })] : rest))) as unknown as On
  const clock = (time.clock = mock.clock(onAwake, { now: NOW }))
  // The names of the notes written, in their order.
  const writes: string[] = []
  const onNotes = ((name: string, hook: (n: unknown, e: { key: string }) => unknown) => (on as unknown as (...a: unknown[]) => void)(name, (n: unknown, e: { key: string }) => (name === 'store.set' && writes.push(e.key), hook(n, e)))) as unknown as On
  const store = memStore(onNotes, { tvWallet: WALLET, tourStep: 0, ...over.store })
  const s = said(on)
  // Every write of the list's structure: each one draws the pane anew.
  const lists: (OpenList | null)[] = []
  on('state.set', { plugin: 'lab-desk', key: 'openList' }, (_, e, next) => {
    lists.push((e as unknown as { value: { value: OpenList | null } }).value.value)
    return next(e)
  })
  await $.session.start(START)
  /** So many looks, 10 s apart. */
  const beats = async (n: number) => {
    for (let i = 0; i < n; i++) await clock.advance(S10)
  }
  const sleep = (ms: number) => (time.slept += ms)
  const list = () => lists.at(-1) ?? null
  const row = (coin: string) => list()?.trades.find(t => t.coin === coin) ?? null
  const readTool = async () => String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)
  const position = async () => String((await $.tool.call({ tool: TRADES_TOOL_NAME, position: true } as never)).result)
  /** What the requests of these types weighed a minute, after `from` (all of them when none are named). */
  const weighed = (from: number, types: readonly string[] = []) => {
    const mine = asked.filter(a => a.at > from && (types.length === 0 || types.includes(a.type)))
    return Math.round((mine.reduce((sum, a) => sum + weightOf(a.type), 0) / ((now() - from) / MIN)) * 10) / 10
  }
  return { b, w, clock, now, sleep, store, writes, s, asked, weighed, lists, beats, list, row, readTool, position }
}
/** The reads this stream asks: the positions, the resting orders, the fills, an order's own state. */
export const MINE = ['clearinghouseState', 'frontendOpenOrders', 'userFillsByTime', 'orderStatus'] as const
