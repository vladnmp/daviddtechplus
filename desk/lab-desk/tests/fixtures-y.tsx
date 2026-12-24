// What the plan check's desk tests share (1.5.6, stream Y): a wallet's position and resting orders in Hyperliquid's
// shape, its 1:1 fills, and a desk with that address kept and a plan drawn, whose answers the test changes as it goes.

import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { CHART_TOOL_NAME, READ_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import { engine, typed } from './fixtures'
import type { World, WorldOptions } from './fixtures'
import { START, WALLET, memStore, said } from './fixtures-r2'

/** 16 Nov 2026, 14:02:10 UTC: the time every desk of these tests starts at. */
export const T0 = Date.UTC(2026, 10, 16, 14, 2, 10)
export const OTHER = `0x${'cd'.repeat(20)}`
/** The study's plan: a BTC long from 47,120, stop 45,235, take profit 49,005. */
export const PLAN = { kind: 'plan', price: 47120, stop: 45235, take: 49005 }

/** clearinghouseState with one open position per row; `liquidationPx` null when Hyperliquid gives none. */
export const stateOf = (rows: Record<string, unknown>[]) => ({ marginSummary: {}, crossMarginSummary: {}, withdrawable: '0', time: T0, assetPositions: rows.map(position => ({ type: 'oneWay', position })) })
export const posRow = (coin: string, szi: string, entryPx: string, liquidationPx: string | null) => ({ coin, szi, entryPx, liquidationPx, unrealizedPnl: '0', positionValue: '0', returnOnEquity: '0', leverage: { type: 'cross', value: 10 }, marginUsed: '0' })
export const LONG = stateOf([posRow('BTC', '0.25', '47120.0', '41200.0')])

type OrderType = 'Stop Market' | 'Stop Limit' | 'Take Profit Market' | 'Take Profit Limit'
/** A position's own trigger (tied, size 0: the whole position), as tests/position.test.tsx builds it. */
export const trigger = (coin: string, side: 'A' | 'B', triggerPx: string, orderType: OrderType, more: Record<string, unknown> = {}) => {
  const isBelow = (side === 'A') === orderType.startsWith('Stop')
  return { coin, side, limitPx: triggerPx, sz: '0.0', oid: 1, timestamp: T0, triggerCondition: `Price ${isBelow ? 'below' : 'above'} ${triggerPx}`, isTrigger: true, triggerPx, children: [], isPositionTpsl: true, reduceOnly: true, orderType, origSz: '0.0', tif: null, cloid: null, ...more }
}
/** A reduce-only trigger with its own size, not tied to the position. */
export const sized = (coin: string, side: 'A' | 'B', triggerPx: string, orderType: OrderType, sz: string, more: Record<string, unknown> = {}) => trigger(coin, side, triggerPx, orderType, { sz, origSz: sz, isPositionTpsl: false, ...more })
/** A plain resting limit order, as the recorded vault's rows. */
export const limit = (coin: string, side: 'A' | 'B', px: string, sz: string, more: Record<string, unknown> = {}) => ({ coin, side, limitPx: px, sz, oid: 2, timestamp: T0, triggerCondition: 'N/A', isTrigger: false, triggerPx: '0.0', children: [], isPositionTpsl: false, reduceOnly: false, orderType: 'Limit', origSz: sz, tif: 'Gtc', cloid: null, ...more })
export const STOP = trigger('BTC', 'A', '45235', 'Stop Market')
export const TAKE = trigger('BTC', 'A', '49005', 'Take Profit Market')

/** One fill as userFillsByTime gives it; each with a trade id of its own. */
export const fill = (tid: number, time: number, sz: string, start: string, more: Record<string, unknown> = {}) => ({ coin: 'BTC', px: '47120.0', sz, side: 'B', time, startPosition: start, dir: 'Open Long', closedPnl: '0', hash: `0x${tid}`, oid: 9, crossed: true, fee: '1', tid, feeToken: 'USDC', ...more })

/** What the wallet's reads answer now: the test changes it between two steps. `orders` null: Hyperliquid answers 503. */
export type Book = { main: unknown; xyz: unknown; orders: unknown[] | null; fills: Record<string, unknown>[]; joined: Record<string, unknown>[]; hold: ((body: string) => Promise<void> | undefined) | null }

export type Desk = {
  w: World
  book: Book
  clock: ReturnType<typeof mock.clock>
  store: Map<string, unknown>
  toasts: string[]
  /** chart_trades, chart and chart_read, their reply as text. */
  trades: (input: Record<string, unknown>) => Promise<string>
  chart: (input: Record<string, unknown>) => Promise<string>
  read: (input?: Record<string, unknown>) => Promise<string>
  /** /lab-trades typed. */
  type: (args: string) => Promise<string>
  /** The request bodies since the last call, and the same of one info type. */
  asked: (type?: string) => Record<string, unknown>[]
}

/**
 * A desk at T0 with the BTC 1h chart open and the BTC price at 47,690. `wallet` keeps WALLET (its 90 days of fills are
 * read for that); `plan` draws PLAN.
 */
export async function desk($: Engine, on: On, opts: { wallet?: boolean; plan?: boolean; chart?: boolean; store?: Record<string, unknown>; world?: WorldOptions } = {}): Promise<Desk> {
  const book: Book = { main: LONG, xyz: stateOf([]), orders: [STOP, TAKE], fills: [], joined: [], hold: null }
  const w = engine(on, {
    markets: true,
    position: (user, dex) => (user === WALLET || user === OTHER ? (dex === 'xyz' ? book.xyz : book.main) : stateOf([])),
    // Each dex answers with its own orders only, as Hyperliquid does (1.5.7: a row there says the markets are in use).
    orders: (_, dex) => (Array.isArray(book.orders) ? book.orders.filter(o => /^(xyz:|GOLD$)/.test(String((o as { coin?: unknown }).coin)) === (dex === 'xyz')) : book.orders),
    fills: (_user, from, to, aggregate) => (aggregate ? book.joined : book.fills).filter(f => Number(f.time) >= from && Number(f.time) <= to),
    delay: body => book.hold?.(body),
    now: () => clock.now(),
    ...opts.world,
  })
  const clock = mock.clock(on, { now: T0 })
  const store = memStore(on, opts.store)
  const { toasts } = said(on)
  await $.session.start(START)
  w.setPrice('BTC', 47690)
  let from = 0
  const call = async (tool: string, input: Record<string, unknown>) => String((await $.tool.call({ tool, ...input } as never)).result ?? '')
  const d: Desk = {
    w,
    book,
    clock,
    store,
    toasts,
    trades: input => call(TRADES_TOOL_NAME, input),
    chart: input => call(CHART_TOOL_NAME, input),
    read: (input = {}) => call(READ_TOOL_NAME, input),
    type: async args => (await $.command.run(typed('lab-trades', args))).text ?? '',
    asked: type => {
      const all = w.requests.slice(from).map(b => JSON.parse(b) as Record<string, unknown>)
      from = w.requests.length
      return type === undefined ? all : all.filter(b => b.type === type)
    },
  }
  if (opts.chart !== false) await d.chart({ coin: 'BTC', interval: '1h' })
  if (opts.wallet !== false) await d.type(WALLET)
  if (opts.plan !== false) await d.chart({ marks: [PLAN] })
  d.asked()
  return d
}
