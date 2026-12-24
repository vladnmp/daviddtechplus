// Made-up open trades, resting orders and program states (1.5.7): what a member may really hold, for every test that
// draws or says the Open trades list. No address, no trade and no number here is anyone's.
import type { LiveHealth, LiveOpen, LiveState, LiveView, OpenList, OpenOrder, OpenRead, OpenTrade, StopState } from '../types'

export const MIN = 60_000
export const HOUR = 60 * MIN
export const DAY = 24 * HOUR
/** 23 Dec 2026, 14:05:20 UTC. */
export const AT = Date.UTC(2026, 11, 23, 14, 5, 20)
/** 14:02 UTC the same day: a last good read. */
export const READ_AT = Date.UTC(2026, 11, 23, 14, 2, 10)
export const OF = '0x12ab…9f3c'

let oid = 100
const base = (coin: string, side: 'A' | 'B' | null, size: number | null): OpenOrder => ({ oid: oid++, coin, side, kind: 'other', trigger: null, limit: null, size, isWhole: false, isReduceOnly: false, isStopLimit: false, isTrigger: false })
const closing = (of: 'long' | 'short') => (of === 'long' ? 'A' : 'B')
/** A stop order that closes a trade; size null: tied to the position, the whole of it. */
export const stopOrder = (coin: string, of: 'long' | 'short', px: number, size: number | null = null, isReduceOnly = true): OpenOrder => ({ ...base(coin, closing(of), size), kind: 'stop', trigger: px, isWhole: size === null, isReduceOnly, isTrigger: true })
export const takeOrder = (coin: string, of: 'long' | 'short', px: number, size: number | null = null): OpenOrder => ({ ...base(coin, closing(of), size), kind: 'take', trigger: px, isWhole: size === null, isReduceOnly: true, isTrigger: true })
/** A plain limit order that can only close: the reader calls it 'other'. */
export const closeLimit = (coin: string, of: 'long' | 'short', px: number, size: number): OpenOrder => ({ ...base(coin, closing(of), size), limit: px, isReduceOnly: true })
/** A plain limit order as it comes on a coin with an open trade ('entry' on its opening side)... */
export const entryOrder = (coin: string, way: 'long' | 'short', px: number, size: number): OpenOrder => ({ ...base(coin, way === 'long' ? 'B' : 'A', size), kind: 'entry', limit: px })
/** ... and on a coin with none, where the reader knows no side and calls every one 'other'. */
export const loneOrder = (coin: string, way: 'long' | 'short' | null, px: number | null, size: number | null): OpenOrder => ({ ...base(coin, way === 'long' ? 'B' : way === 'short' ? 'A' : null, size), limit: px })

export const stopAt = (px: number, count = 1): StopState => ({ is: 'stop', px, count })
export const trade = (coin: string, side: 'long' | 'short', size: number, entry: number, stop: StopState, more: Partial<OpenTrade> = {}): OpenTrade => ({ coin, side, size, entry, liquidation: null, stop, since: AT - 36 * MIN, state: 'open', ...more })

export const READ_OK: OpenRead = { state: 'ok', okAt: 0, kind: null }
export const openList = (trades: OpenTrade[], resting: OpenOrder[] = [], more: Partial<OpenList> = {}): OpenList => ({ of: OF, positions: READ_OK, orders: READ_OK, trades, resting, others: 0, ...more })

// ---- the program ----
const minute = Math.floor(AT / MIN) * MIN
/** Its open trade, judged at the 14:03 candle and filled a second after that one closed; the hold of 3 ends it at 14:07. */
export const playOpen = (more: Partial<LiveOpen> = {}): LiveOpen => ({ side: 'long', size: 0.0329, entry: 1519.31, t: minute - 2 * MIN, at: minute - MIN + 1_400, stop: 1516.27, take: 1525.39, isStopResting: true, isTakeResting: true, ...more })
export const program = (more: Partial<LiveState> = {}, isRunning = true, health?: Partial<LiveHealth>): LiveView => ({
  isRunning,
  state: {
    venue: 'testnet', isFake: false, isOnChart: true, started: AT - 2 * HOUR, beat: isRunning ? AT - 1_000 : READ_AT, status: more.open ? 'in_trade' : 'watching', note: 'Binance test exchange: play money.',
    rule: { words: 'close > open stop 0.2% take 0.4% hold 3 long', coin: 'ETH', interval: '1m', side: 'long', stopPct: 0.2, takePct: 0.4, hold: 3 },
    usd: 50, last: { t: minute - MIN, isHit: false, isJustClosed: false, numbers: '1,521.40 vs 1,521.90' }, open: null, trades: [], events: [],
    ...(health ? { health: { version: '1.1.0', stop: null, dayLimit: null, dayUsed: null, troubles: [], ...health } } : {}),
    ...more,
  },
})

// ---- the plan's own example: 3 trades, 6 orders, +$62.80, one without a stop, a coin with an order alone, the program ----
export const PRICES: Readonly<Record<string, number>> = {
  BTC: 97_120, ETH: 1521.4, SOL: 185.6, HYPE: 31.42, XRP: 2.2134, DOGE: 0.1912, AVAX: 21.55, LINK: 14.204, kPEPE: 0.012345, kSHIB: 0.00001179,
  'xyz:GOLD': 4512.3, 'xyz:SP500': 6912.5, 'xyz:NVDA': 188.2, 'xyz:XYZ100': 25_480, 'xyz:NATGAS': 3.412,
}
export const planTrades = (): OpenTrade[] => [
  trade('SOL', 'long', 12, 182.4, stopAt(178), { since: AT - 5 * HOUR }),
  trade('ETH', 'long', 2, 1518.2, stopAt(1513.8), { liquidation: 1204.5 }),
  trade('BTC', 'short', 0.05, 97_480, { is: 'none' }, { liquidation: 104_200, since: AT - 28 * HOUR }),
]
export const planOrders = (): OpenOrder[] => [
  stopOrder('SOL', 'long', 178), takeOrder('SOL', 'long', 192),
  stopOrder('ETH', 'long', 1513.8), takeOrder('ETH', 'long', 1527), entryOrder('ETH', 'long', 1515.2, 1),
  loneOrder('HYPE', 'long', 30.5, 40),
]
export const planProgram = (): LiveView => program({ open: playOpen() })

/** One made-up desk: a name, what is held, the program, and the prices known. */
export type Desk = { name: string; list: OpenList | null; program: LiveView | null; prices: Readonly<Record<string, number>>; isPractice?: true }
const desk = (name: string, list: OpenList | null, prog: LiveView | null = null, more: Partial<Desk> = {}): Desk => ({ name, list, program: prog, prices: PRICES, ...more })

// The one without a stop is among the smallest, so it stands at number 18 of 20.
const twenty = (): OpenTrade[] => Array.from({ length: 20 }, (_, i) => trade(`C${String(i + 1).padStart(2, '0')}`, i % 3 === 0 ? 'short' : 'long', 10 + i, 100 - i, i === 2 ? { is: 'none' } : i === 17 ? { is: 'check', px: 90, count: 1, why: 'opens' } : stopAt(95 - i), { since: AT - (i + 1) * HOUR }))

/** What a member may really hold, one after the other. */
export const DESKS: Desk[] = [
  desk('The plan\'s example', openList(planTrades(), planOrders()), planProgram()),
  desk('One trade with its stop', openList([trade('ETH', 'long', 2, 1518.2, stopAt(1513.8))], [stopOrder('ETH', 'long', 1513.8)])),
  desk('One trade, a take profit and no stop', openList([trade('ETH', 'long', 2, 1518.2, { is: 'none' }, { liquidation: 1204.5 })], [takeOrder('ETH', 'long', 1527)])),
  desk(
    'Every state a stop can have',
    openList(
      [
        trade('BTC', 'long', 0.5, 95_000, { is: 'part', px: 93_000, count: 1, size: 0.2 }),
        trade('ETH', 'long', 6, 1500, stopAt(1470, 2)),
        trade('SOL', 'long', 40, 180, { is: 'check', px: 170, count: 1, why: 'opens' }),
        trade('HYPE', 'long', 200, 30, { is: 'check', px: 22, count: 1, why: 'late' }, { liquidation: 24.5 }),
        trade('AVAX', 'short', 200, 22, { is: 'none' }, { liquidation: 29.8 }),
        trade('LINK', 'long', 200, 14, { is: 'new' }, { since: AT - 20_000 }),
        trade('XRP', 'long', 800, 2.2, { is: 'unread', px: 2.1 }),
        trade('DOGE', 'short', 5000, 0.2, { is: 'part', px: 0.21, count: 2, size: 3000 }),
      ],
      [
        stopOrder('BTC', 'long', 93_000, 0.2), closeLimit('BTC', 'long', 99_000, 0.25), closeLimit('BTC', 'long', 101_000, 0.25),
        stopOrder('ETH', 'long', 1470, 3), stopOrder('ETH', 'long', 1460, 3), takeOrder('ETH', 'long', 1600, 3), takeOrder('ETH', 'long', 1700, 3),
        stopOrder('SOL', 'long', 170, 40, false), stopOrder('HYPE', 'long', 22), takeOrder('XRP', 'long', 2.6),
        stopOrder('DOGE', 'short', 0.21, 1500), stopOrder('DOGE', 'short', 0.22, 1500), closeLimit('DOGE', 'short', 0.205, 1000), entryOrder('DOGE', 'short', 0.23, 1000),
      ],
    ),
  ),
  desk(
    'Markets, tiny prices, big money',
    openList(
      [
        trade('xyz:GOLD', 'long', 2.5, 4480.25, stopAt(4390), { since: AT - 12 * DAY }),
        trade('xyz:XYZ100', 'short', 12, 25_100, { is: 'none' }, { liquidation: 31_250 }),
        trade('xyz:NATGAS', 'long', 10_000, 3.2005, { is: 'check', px: 3.05, count: 1, why: 'opens' }),
        trade('kPEPE', 'long', 1_250_000, 0.0112233, stopAt(0.0105)),
        trade('kSHIB', 'short', 250_000_000, 0.00001234, { is: 'none' }, { liquidation: 0.000019 }),
        trade('BTC', 'long', 31.5, 60_120.4, stopAt(58_000), { since: AT - 95 * DAY }),
      ],
      [stopOrder('xyz:GOLD', 'long', 4390), stopOrder('xyz:NATGAS', 'long', 3.05, 10_000, false), stopOrder('kPEPE', 'long', 0.0105), takeOrder('kSHIB', 'short', 0.0000101), stopOrder('BTC', 'long', 58_000)],
    ),
  ),
  desk('Twenty trades', openList(twenty(), twenty().flatMap(t => (t.stop.is === 'stop' || t.stop.is === 'check' ? [stopOrder(t.coin, t.side, t.stop.px, null, t.stop.is === 'stop')] : []))), planProgram(), { prices: Object.fromEntries(twenty().map((t, i) => [t.coin, t.entry * (1 + (i % 5) / 100 - 0.015)]).concat([['ETH', 1521.4]])) }),
  desk(
    'Orders and no trade',
    openList(
      [],
      [
        loneOrder('HYPE', 'long', 30.5, 40), loneOrder('HYPE', 'long', 29, 40), loneOrder('HYPE', 'long', 28, 40),
        loneOrder('SOL', 'long', 170, 5), loneOrder('SOL', 'short', 210, 5), { ...loneOrder('ETH', 'short', null, 2), kind: 'stop', trigger: 1468, isTrigger: true },
        loneOrder('kSHIB', 'short', 0.0000145, 90_000_000), loneOrder('XRP', null, null, null),
      ],
      { others: 2 },
    ),
  ),
  desk('A trade closed, one liquidated, one not in the last read', openList(
    [
      trade('ETH', 'long', 2, 1518.2, { is: 'none' }, { state: 'closed', end: { at: AT - 2 * MIN, px: 1523.6, money: 10.7, pct: 0.35, cause: 'stop' } }),
      trade('SOL', 'long', 12, 182.4, { is: 'none' }, { state: 'closed', end: { at: AT - 4 * MIN, px: 170, money: null, pct: null, cause: 'unknown' } }),
      trade('BTC', 'short', 0.05, 97_480, { is: 'unread' }, { state: 'checking' }),
      trade('XRP', 'long', 800, 2.2, { is: 'none' }, { state: 'closed', end: { at: AT - 6 * MIN, px: 1.9, money: -240.2, pct: -13.6, cause: 'liquidated' } }),
      trade('HYPE', 'long', 40, 30, { is: 'none' }, { state: 'closed' }),
    ],
    [loneOrder('ETH', 'long', 1490, 1)],
  )),
  desk('A coin that could not be read, one without a price, an entry of zero', openList(
    [
      trade('BTC', 'short', 0.05, 97_480, { is: 'unread', px: 99_000 }),
      trade('NEWCOIN', 'long', 100, 4.2, stopAt(3.9)),
      trade('SOL', 'long', 12, 0, stopAt(178)),
      trade('ETH', 'long', 2, 1518.2, stopAt(1513.8), { since: null }),
    ],
    [stopOrder('ETH', 'long', 1513.8), stopOrder('SOL', 'long', 178), stopOrder('NEWCOIN', 'long', 3.9)],
  )),
  desk('The market read failed, crypto is fresh', openList([trade('ETH', 'long', 2, 1518.2, stopAt(1513.8)), trade('xyz:GOLD', 'long', 1, 4480, { is: 'unread' }, { isOld: true })], [stopOrder('ETH', 'long', 1513.8)], { positions: { state: 'held', okAt: AT - 130_000, kind: 'busy' } })),
  desk('Positions not read, rows of the read before', openList(planTrades().map(t => ({ ...t, stop: { is: 'unread' as const }, isOld: true as const })), planOrders(), { positions: { state: 'failed', okAt: READ_AT, kind: 'down' }, orders: { state: 'failed', okAt: READ_AT, kind: 'down' } }), planProgram()),
  desk('Orders not read', openList(planTrades().map(t => ({ ...t, stop: { is: 'unread' as const } })), [], { orders: { state: 'failed', okAt: READ_AT, kind: 'changed' } })),
  desk('Nothing open, orders not read', openList([], [], { orders: { state: 'failed', okAt: 0, kind: 'down' } })),
  desk('The very first read failed', openList([], [], { positions: { state: 'failed', okAt: 0, kind: 'internet' }, orders: { state: 'failed', okAt: 0, kind: 'internet' } })),
  desk('The desk held its own reads back', openList(planTrades(), planOrders(), { positions: { state: 'held', okAt: AT - 130_000, kind: 'busy' } })),
  desk('Nothing open', openList([])),
  desk('Nothing was open, held back for a while', openList([], [], { positions: { state: 'held', okAt: AT - 130_000, kind: 'busy' }, orders: { state: 'held', okAt: AT - 130_000, kind: 'busy' } })),
  desk('Held back for long', openList(planTrades(), planOrders(), { positions: { state: 'held', okAt: AT - 9 * MIN, kind: 'busy' } })),
  desk('Nothing open, the program waits', openList([]), program()),
  desk('No address, no program', openList([], [], { of: null, positions: { state: 'off', okAt: 0, kind: null }, orders: { state: 'off', okAt: 0, kind: null } })),
  desk('No address, the program in a trade', openList([], [], { of: null, positions: { state: 'off', okAt: 0, kind: null }, orders: { state: 'off', okAt: 0, kind: null } }), planProgram()),
  desk('Before the first read', null),
  desk('Practice', openList(planTrades(), planOrders()), planProgram(), { isPractice: true }),
]

/** The program's row in every state it can be in. */
export const PROGRAMS: [string, LiveView][] = [
  ['waiting, not met', program()],
  ['waiting, met', program({ last: { t: minute - MIN, isHit: true, isJustClosed: false, numbers: '' } })],
  ['waiting, met right after a trade', program({ last: { t: minute - MIN, isHit: true, isJustClosed: true, numbers: '' } })],
  ['before its first close', program({ last: null })],
  ['in a trade on the test exchange', planProgram()],
  ['in a trade on the practice account', program({ venue: 'practice', open: playOpen({ isStopResting: false, isTakeResting: false }) })],
  ['its stop does not rest yet', program({ open: playOpen({ isStopResting: false, isTakeResting: false }) })],
  ['a rule without a stop', program({ open: playOpen({ stop: null }) })],
  ['a trade by hand', program({ open: playOpen(), trades: [{ n: 1, side: 'long', size: 0.0329, t: playOpen().t, at: playOpen().at, px: 1519.31, fee: 0, isByHand: true }] })],
  ['past its end', program({ open: playOpen({ t: minute - 9 * MIN, at: minute - 8 * MIN }) })],
  ['an order without an answer', program({}, true, { stop: 'asked' })],
  ['in a trade, an order without an answer', program({ open: playOpen() }, true, { stop: 'asked' })],
  ['it does not know its stop', program({ open: playOpen() }, true, { stop: 'not known' })],
  ['trouble, nothing open', program({ status: 'error', note: 'Binance test exchange: play money. Trouble: order not answered.' })],
  ['trouble in a trade', program({ status: 'error', note: 'Binance test exchange: play money. Trouble: the 14:04:00 UTC close could not be read.', open: playOpen() })],
  ['trouble from its health part', program({ open: playOpen() }, true, { stop: 'resting', troubles: [{ kind: 'key', source: 'exchange', t: AT }] })],
  ['not running, its stop at the exchange', program({ open: playOpen() }, false)],
  ['not running, nobody watches the stop', program({ venue: 'practice', open: playOpen() }, false)],
  ['not running, its stop never rested', program({ open: playOpen({ isStopResting: false }) }, false)],
  ['not running since another day', program({ open: playOpen(), beat: AT - 2 * DAY }, false)],
  ['not running, nothing open', program({}, false)],
  ['stopped, nothing open', program({ status: 'stopped' }, false)],
]
