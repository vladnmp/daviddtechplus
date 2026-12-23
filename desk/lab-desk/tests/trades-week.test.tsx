// Your week: /lab-trades week (or month, 3 days, 3d) and chart_trades with days: just the trips closed in that
// window, by close time, cut at bar replay's point like the 90-day summary.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { TRADE_LAYER } from '../hooks/fills'
import { TRADES_TOOL_NAME } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import { NOW, candlesFixture, engine, typed } from './fixtures'

const W = '0x' + 'e7'.repeat(20)
const W2 = '0x' + 'e8'.repeat(20)
const banned = /\b(buy|buying|sell|selling|signals?|targets?|edge|expected move)\b/i

function memStore(on: On): Map<string, unknown> {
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

/** November 2026, UTC; NOW is Mon 16 Nov 12:00. */
const at = (d: number, h: number) => Date.UTC(2026, 10, d, h)
let tid = 0
/** A round trip as Hyperliquid's fills, $1 fee each side: net = closed PnL - 2. */
function trip(coin: string, open: number, close: number, pnl: number, side: 'long' | 'short' = 'long'): Record<string, unknown>[] {
  const long = side === 'long'
  return [
    { coin, px: '100', sz: '1', side: long ? 'B' : 'A', time: open, startPosition: '0', dir: long ? 'Open Long' : 'Open Short', closedPnl: '0', fee: '1', oid: ++tid, tid },
    { coin, px: long ? '101' : '99', sz: '1', side: long ? 'A' : 'B', time: close, startPosition: long ? '1' : '-1', dir: long ? 'Close Long' : 'Close Short', closedPnl: String(pnl), fee: '1', oid: ++tid, tid },
  ]
}
const FILLS = [
  ...trip('BTC', at(4, 10), at(5, 10), 502),
  ...trip('HYPE', at(7, 10), at(11, 10), -28),
  ...trip('BTC', at(12, 8), at(12, 10), 9),
  ...trip('SOL', at(13, 8), at(13, 10), -18),
  ...trip('SOL', at(14, 8), at(14, 10), 97),
  ...trip('SOL', at(15, 8), at(15, 10), -12, 'short'),
  ...trip('HYPE', at(16, 1), at(16, 8), -178, 'short'),
  { coin: 'ETH', px: '3000', sz: '1', side: 'B', time: at(14, 9), startPosition: '0', dir: 'Open Long', closedPnl: '0', fee: '1', oid: 99, tid: 99 },
]
const OLD = trip('BTC', at(1, 10), at(2, 10), 12)

test('/lab-trades week, 3 days and month, and chart_trades days: the trips closed in that window', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { fills: (user, start) => (user === W ? FILLS : user === W2 ? OLD : []).filter(f => Number(f.time) >= start), candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run(typed('lab-trades', args))).text ?? ''
  const tool = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: TRADES_TOOL_NAME, ...input } as never)).result ?? '')
  await run('off')
  // No address set: the same reply as today's.
  const none = await run('')
  expect(none).toMatch(/^Your trades on the chart: \/lab-trades 0x…/)
  expect(await run('week')).toBe(none)
  expect(await run('3 days')).toBe(none)
  expect(await tool({ days: 7 })).toMatch(/^No wallet set\. /)
  // An address and a window at once: the address is kept, the reply is the window.
  const week = await run(`${W} week`)
  expect(store.get('tvWallet')).toBe(W)
  expect(week).toBe(
    [
      'Trades of 0xe7e7…e7e7 closed in the last 7 days: 6 round trips, net -$142 after fees (fees -$12); funding not counted.',
      'Best: SOL long +$95 (Sat). Worst: HYPE short -$180 (Mon).',
      'By coin: SOL 3 trips +$61 · HYPE 2 trips -$210 · BTC 1 trip +$7.',
      'Under 10 trips in this window, so no made-money share yet.',
      'Still open: long ETH since Sat 09:00 UTC.',
      'Next: /lab-trades review checks for leaks across all 90 days.',
      'Market data: Hyperliquid public API',
    ].join('\n'),
  )
  expect(nextSuggestion(week)).toBe('/lab-trades review')
  expect(await run('week')).toBe(week)
  const three = await run('3 days')
  expect(three).toMatch(/^Trades of 0xe7e7…e7e7 closed in the last 3 days: 3 round trips, net -\$99 after fees \(fees -\$6\); funding not counted\.$/m)
  expect(three).toMatch(/^By coin: SOL 2 trips \+\$81 · HYPE 1 trip -\$180\.$/m)
  expect(await run('3d')).toBe(three)
  expect(await run('month')).toMatch(/^Trades of 0xe7e7…e7e7 closed in the last 30 days: 7 round trips, net \+\$358 after fees/)
  expect(await run('1 day')).toMatch(/^Trades of 0xe7e7…e7e7 closed in the last day: 1 round trip, net -\$180 after fees \(fees -\$2\); funding not counted\.\nOnly trip: HYPE short -\$180 \(Mon\)\.$/m)
  // The tool: days kept from 1 to 90; with review, days is left out.
  expect(await tool({ days: 7 })).toBe(week)
  expect(await tool({ days: 120 })).toMatch(/^Trades of 0xe7e7…e7e7 closed in the last 90 days: 7 round trips, /)
  expect(await tool({ days: 7, review: true })).toMatch(/^Trade review of 0xe7e7…e7e7, last 90 days/)
  // The 90-day summary is as before.
  expect(await run('')).toMatch(/^Trades of 0xe7e7…e7e7 over the last 90 days: 7 finished round trips, 1 still open/)
  // Nothing closed in the window: says so, and points at all 90 days.
  const quiet = await tool({ wallet: W2, days: 7 })
  expect(quiet).toMatch(/^No trades closed in the last 7 days\.\n\(0xe8e8…e8e8 was read once and not kept; their own address stays 0xe7e7…e7e7\.\)\nNext: \/lab-trades shows all 90 days\.\nMarket data: Hyperliquid public API$/)
  expect(nextSuggestion(quiet)).toBe('/lab-trades')
  for (const t of [week, three, quiet]) expect(t).not.toMatch(banned)
  // A new address with a window: the window pins nothing, so the last address's pins come off.
  const tradePins = () => ((store.get('layers') ?? []) as { name: string }[]).some(l => l.name === TRADE_LAYER)
  expect(tradePins()).toBe(true)
  // Plain words work; words it does not know name the windows it does.
  expect(await run('last week')).toMatch(/^Trades of 0x[0-9a-f]{4}…[0-9a-f]{4} closed in the last 7 days|^No trades closed in the last 7 days\./)
  expect(await run('yesterday')).toBe('/lab-trades week, month or 3 days shows the trips closed in that time; /lab-trades alone shows all 90 days.')
  expect(await run('0x12')).toMatch(/^That is not a wallet address/)
  expect(await run(`${W2} week`)).toMatch(/^No trades closed in the last 7 days\./)
  expect(store.get('tvWallet')).toBe(W2)
  expect(tradePins()).toBe(false)
  expect(await run('off')).toMatch(/^Wallet forgotten/)
})

test('in bar replay the window ends at the replay point, like the trips', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { fills: (user, start) => (user === W ? FILLS : []).filter(f => Number(f.time) >= start), candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-trades', W))
  expect((await $.command.run(typed('lab-chart', 'replay 10'))).text).toMatch(/10 later candles hidden/)
  const text = (await $.command.run(typed('lab-trades', 'week'))).text ?? ''
  // The HYPE short closed after the replay point: still open there, and not in the sums.
  expect(text).toMatch(/^Trades of 0xe7e7…e7e7 closed in the last 7 days: 5 round trips, net \+\$38 after fees/)
  expect(text).toMatch(/^Still open: long ETH since Sat 09:00 UTC, short HYPE since Mon 01:00 UTC\.$/m)
  expect(text).not.toMatch(/-\$180/)
  await $.command.run(typed('lab-chart', 'replay off'))
  await $.command.run(typed('lab-trades', 'off'))
})
