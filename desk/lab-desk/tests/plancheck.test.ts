// The plan check (1.5.6, B1, the pure part): a plan mark against the wallet's real position and resting orders, in plain
// words, with the read's time and one bare Next. "matches" only when every compare passes on a fresh enough read and no
// entry order still waits. Also the "Resting orders" line (every trigger on the closing side, with its size) and the
// entry filled in parts. Rows A1-A20 and A18b are scout_exec.md section 2, with the plan's changes (plan156_final.md B1).

import { expect, test } from 'claude-code/testing'

import type { Market } from '../types'
import { parseAlert } from '../hooks/alerts'
import type { Fill } from '../hooks/fills'
import { parseFills } from '../hooks/fills'
import { planSide } from '../hooks/marks'
import type { CheckIn, CheckOut, PlanIn } from '../hooks/plancheck'
import { CHECK_FRESH_MS, ENTRY_NEAR, MAX_RESTING, PRACTICE_LINE, PRICE_SAME, SIZE_SAME, entryParts, hasStop, looseRows, planCheck, restingLine, rowsOf, wouldOpen } from '../hooks/plancheck'
import type { Position } from '../hooks/position'
import { ordersWords, parsePosition } from '../hooks/position'
import { nextSuggestion } from '../hooks/tour'
import { VAULT_BTC_ORDERS, VAULT_STATE } from './fixtures-rec/vault_p'

/** The read: 21 Dec 2026, 14:02:10 UTC. */
const READ = Date.UTC(2026, 11, 21, 14, 2, 10)
const PLAN: PlanIn = { price: 47120, stop: 45235, take: 49005 }
const SCREEN = "Your exchange's own screen shows the resting orders too."
const READ_LINE = 'Read 14:02:10 UTC.'
const B2 = 'Only orders resting on your exchange close a trade. The desk can tell you when price gets to 45,235, while Claude Code is open.'
const banned = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i

/** Hyperliquid's documented shape: the position inside `position`, numbers as strings (as tests/position.test.tsx). */
const stateOf = (rows: Record<string, unknown>[]) => ({ marginSummary: {}, crossMarginSummary: {}, withdrawable: '0', time: READ, assetPositions: rows.map(position => ({ type: 'oneWay', position })) })
const posRow = (coin: string, szi: string, entryPx: string, liquidationPx: string | null, unrealizedPnl = '0') => ({ coin, szi, entryPx, liquidationPx, unrealizedPnl, positionValue: '0', returnOnEquity: '0', leverage: { type: 'cross', value: 10 }, marginUsed: '0' })
type OrderType = 'Stop Market' | 'Stop Limit' | 'Take Profit Market' | 'Take Profit Limit'
/** A position's own trigger (tied, size 0: the whole position), as tests/position.test.tsx builds it. */
const trigger = (coin: string, side: 'A' | 'B', triggerPx: string, orderType: OrderType, more: Record<string, unknown> = {}) => {
  const isBelow = (side === 'A') === orderType.startsWith('Stop')
  return { coin, side, limitPx: triggerPx, sz: '0.0', oid: 1, timestamp: READ, triggerCondition: `Price ${isBelow ? 'below' : 'above'} ${triggerPx}`, isTrigger: true, triggerPx, children: [], isPositionTpsl: true, reduceOnly: true, orderType, origSz: '0.0', tif: null, cloid: null, ...more }
}
/** A reduce-only trigger with its own size (not tied to the position). */
const sized = (coin: string, side: 'A' | 'B', triggerPx: string, orderType: OrderType, sz: string, more: Record<string, unknown> = {}) => trigger(coin, side, triggerPx, orderType, { sz, origSz: sz, isPositionTpsl: false, ...more })
/** A plain resting limit order, as the recorded vault's rows. */
const limit = (coin: string, side: 'A' | 'B', px: string, sz: string, more: Record<string, unknown> = {}) => ({ coin, side, limitPx: px, sz, oid: 2, timestamp: READ, triggerCondition: 'N/A', isTrigger: false, triggerPx: '0.0', children: [], isPositionTpsl: false, reduceOnly: false, orderType: 'Limit', origSz: sz, tif: 'Gtc', cloid: null, ...more })
const STOP = trigger('BTC', 'A', '45235', 'Stop Market')
const TAKE = trigger('BTC', 'A', '49005', 'Take Profit Market')
const LONG = stateOf([posRow('BTC', '0.25', '47120.0', '41200.0')])
const FLAT = stateOf([])

type Over = Partial<CheckIn> & { state?: unknown }
/** The check as chart_trades makes it: a fresh read of both answers at READ, the rows read against the position's side (else the plan's). */
function check(orders: unknown[], over: Over = {}): CheckOut & { text: string } {
  const { state = LONG, ...rest } = over
  const coin = rest.coin ?? 'BTC'
  const plan = rest.plan ?? PLAN
  const position = parsePosition(state, orders, coin)
  const rows = rowsOf(orders, coin, position?.side ?? planSide(plan), null, position?.entry ?? plan.price)
  const out = planCheck({ coin, plan, others: 0, position, rows, read: { status: 'ok', at: READ }, now: READ + 400, isPractice: false, hasWallet: true, isFreshRead: true, ...rest })
  for (const l of out.lines) {
    expect(l).not.toMatch(/Next:/)
    expect(l).not.toMatch(banned)
    expect(l.trim()).toBe(l)
    expect(l.length).toBeGreaterThan(0)
  }
  // The Next is bare: the command alone, never "Next:" and nothing after it.
  expect(out.next).toMatch(/^(\/lab-[a-z]+ \S.*|ask Claude ".+")$/)
  expect(out.next).not.toMatch(/Next|\.$/)
  // In the reply, the prompt box's dim suggestion (Tab) is that command whole, or the question asked; none in practice ("off" is an undo word).
  expect(nextSuggestion([...out.lines, `Next: ${out.next}`].join('\n'))).toBe(out.verdict === 'hidden' ? null : (/^ask Claude "(.+)"$/.exec(out.next)?.[1] ?? out.next))
  return { ...out, text: out.lines.join('\n') }
}

/** The tail every fresh reply ends with: the screen line where there is something to look at, then the read's time. */
const endsFresh = (o: { lines: string[] }, screen = true) => {
  const n = o.lines.length
  expect(o.lines[n - 1]).toBe(READ_LINE)
  if (screen) expect(o.lines[n - 2]).toBe(SCREEN)
  else expect(o.lines).not.toContain(SCREEN)
}
/** The tail of a reply about an open position with no stop: the read's time, then B2's fact right before the Next. */
const endsNoStop = (o: CheckOut, next = '/lab-alert BTC 45235') => {
  const n = o.lines.length
  expect(o.lines[n - 1]).toBe(B2)
  expect(o.lines[n - 2]).toBe(READ_LINE)
  expect(o.next).toBe(next)
}

test('A1: stop and take profit resting as planned: "matches", the screen line, the read time, Next a fresh check', () => {
  const o = check([STOP, TAKE])
  expect(o.verdict).toBe('matches')
  expect(o.lines).toEqual(['Your BTC long matches your plan: entry 47,120, stop 45,235 for the whole position, take profit 49,005.', SCREEN, READ_LINE])
  expect(o.next).toBe('/lab-trades check')
})

test('A2: no resting stop: says so with the plan stop; B2 fact right before the Next; the Next is an alert at the stop', () => {
  const o = check([TAKE])
  expect(o.verdict).toBe('differs')
  expect(o.lines[0]).toBe("No resting stop on your BTC long. Your plan's stop is 45,235.")
  expect(o.text).not.toMatch(/matches/)
  expect(o.lines).toContain(SCREEN)
  endsNoStop(o)
  // Nothing at all resting: both said, still one Next.
  const none = check([])
  expect(none.lines.slice(0, 2)).toEqual(["No resting stop on your BTC long. Your plan's stop is 45,235.", "No resting take profit; your plan's is 49,005."])
  endsNoStop(none)
})

test('A3: the stop rests at another price: both prices; more than one stop: the nearest three', () => {
  const o = check([trigger('BTC', 'A', '45000', 'Stop Market'), TAKE])
  expect(o.verdict).toBe('differs')
  expect(o.lines[0]).toBe('Your stop rests at 45,000; your plan says 45,235.')
  expect(o.next).toBe('/lab-trades check')
  endsFresh(o)
  const many = check([trigger('BTC', 'A', '45000', 'Stop Market'), trigger('BTC', 'A', '44000', 'Stop Market'), trigger('BTC', 'A', '45300', 'Stop Market'), trigger('BTC', 'A', '43000', 'Stop Market'), TAKE])
  expect(many.lines[0]).toBe('Your stops rest at 45,300, 45,000 and 44,000; your plan says 45,235.')
  // A price within Hyperliquid's rounding of the plan's is the plan's.
  expect(check([trigger('BTC', 'A', '45236', 'Stop Market'), TAKE]).verdict).toBe('matches')
})

test('A4: the take profit rests at another price, or none rests', () => {
  const off = check([STOP, trigger('BTC', 'A', '49500', 'Take Profit Market')])
  expect(off.verdict).toBe('differs')
  expect(off.lines[0]).toBe('Your take profit rests at 49,500; your plan says 49,005.')
  const none = check([STOP])
  expect(none.verdict).toBe('differs')
  expect(none.lines[0]).toBe("No resting take profit; your plan's is 49,005.")
  expect(none.next).toBe('/lab-trades check')
  // A reduce-only limit resting at the plan's take profit closes the position there: it counts.
  expect(check([STOP, limit('BTC', 'A', '49005', '0.25', { reduceOnly: true })]).verdict).toBe('matches')
  // A plain limit there (not reduce-only) does not.
  expect(check([STOP, limit('BTC', 'A', '49005', '0.25')]).lines[0]).toBe("No resting take profit; your plan's is 49,005.")
})

test('A5: a stop for part of the position: what it covers, in coins', () => {
  const o = check([sized('BTC', 'A', '45235', 'Stop Market', '0.1'), TAKE])
  expect(o.verdict).toBe('differs')
  expect(o.lines[0]).toBe('Your stop at 45,235 covers 0.1 of your 0.25 BTC.')
  // Two stops at the price that add up to the position cover it.
  const both = check([sized('BTC', 'A', '45235', 'Stop Market', '0.1'), sized('BTC', 'A', '45235', 'Stop Market', '0.15'), TAKE])
  expect(both.verdict).toBe('matches')
  expect(both.lines[0]).toBe('Your BTC long matches your plan: entry 47,120, stop 45,235 for 0.25 BTC, take profit 49,005.')
  // A take profit for part: the same words.
  expect(check([STOP, sized('BTC', 'A', '49005', 'Take Profit Market', '0.05')]).lines[0]).toBe('Your take profit at 49,005 covers 0.05 of your 0.25 BTC.')
})

test('A6: a tied stop with size 0 is the whole position, never "covers 0"', () => {
  const o = check([STOP, TAKE])
  expect(o.verdict).toBe('matches')
  expect(o.text).toMatch(/stop 45,235 for the whole position/)
  expect(o.text).not.toMatch(/covers 0/)
  const own = check([sized('BTC', 'A', '45235', 'Stop Market', '0.25'), TAKE])
  expect(own.verdict).toBe('matches')
  expect(own.lines[0]).toMatch(/stop 45,235 for 0\.25 BTC,/)
})

test('A7: liquidation before the stop: said, never "matches"; with no stop, against the plan stop', () => {
  const near = stateOf([posRow('BTC', '0.25', '47120.0', '45800.0')])
  const o = check([STOP, TAKE], { state: near })
  expect(o.verdict).toBe('differs')
  expect(o.lines[0]).toBe('Liquidation 45,800 comes before your stop 45,235.')
  const bare = check([TAKE], { state: near })
  expect(bare.lines.slice(0, 2)).toEqual(["No resting stop on your BTC long. Your plan's stop is 45,235.", "Liquidation 45,800 comes before your plan's stop 45,235."])
  endsNoStop(bare)
  // A short: liquidation under its stop.
  const short = check([trigger('BTC', 'B', '49005', 'Stop Market'), trigger('BTC', 'B', '45235', 'Take Profit Market')], { state: stateOf([posRow('BTC', '-0.25', '47120.0', '48500.0')]), plan: { price: 47120, stop: 49005, take: 45235 } })
  expect(short.lines[0]).toBe('Liquidation 48,500 comes before your stop 49,005.')
  // No liquidation price in the answer (Hyperliquid sends null): no line.
  expect(check([STOP, TAKE], { state: stateOf([posRow('BTC', '0.25', '47120.0', null)]) }).verdict).toBe('matches')
})

test('A8: a stop-limit at the plan stop matches, and says its limit', () => {
  const o = check([trigger('BTC', 'A', '45235', 'Stop Limit', { limitPx: '45100' }), TAKE])
  expect(o.verdict).toBe('matches')
  expect(o.lines).toEqual(['Your BTC long matches your plan: entry 47,120, stop 45,235 for the whole position, take profit 49,005.', 'Your stop is a stop-limit: 45,235, limit 45,100.', SCREEN, READ_LINE])
})

test('A9: a stop that is not reduce-only: what it would do, never "matches"', () => {
  const loose = sized('BTC', 'A', '45235', 'Stop Market', '0.25', { reduceOnly: false })
  const o = check([loose, TAKE])
  expect(o.verdict).toBe('differs')
  expect(o.lines[0]).toBe('Stop 45,235 is not reduce-only: once the position closes it would open a short.')
  expect(o.text).not.toMatch(/matches/)
  // It is a stop all the same: no "No resting stop", no alert Next.
  expect(o.text).not.toMatch(/No resting stop/)
  expect(o.next).toBe('/lab-trades check')
  // A take profit that is not reduce-only, the same.
  expect(check([STOP, sized('BTC', 'A', '49005', 'Take Profit Market', '0.25', { reduceOnly: false })]).lines[0]).toBe('Take profit 49,005 is not reduce-only: once the position closes it would open a short.')
})

test('A10: the entry is off the plan: both prices; within 0.1% it matches and shows both', () => {
  const o = check([STOP, TAKE], { state: stateOf([posRow('BTC', '0.25', '47400.0', '41200.0')]) })
  expect(o.verdict).toBe('differs')
  expect(o.lines[0]).toBe('Your entry is 47,400; your plan says 47,120.')
  const close = check([STOP, TAKE], { state: stateOf([posRow('BTC', '0.25', '47150.0', '41200.0')]) })
  expect(close.verdict).toBe('matches')
  expect(close.lines[0]).toBe('Your BTC long matches your plan: entry 47,150 (your plan 47,120), stop 45,235 for the whole position, take profit 49,005.')
})

test('A11: a short that matches its plan', () => {
  const plan = { price: 3100, stop: 3300, take: 2800 }
  const o = check([trigger('ETH', 'B', '3300', 'Stop Market'), trigger('ETH', 'B', '2800', 'Take Profit Market')], { coin: 'ETH', plan, state: stateOf([posRow('ETH', '-2.0', '3100.0', '3500.0')]) })
  expect(o.verdict).toBe('matches')
  expect(o.lines[0]).toBe('Your ETH short matches your plan: entry 3,100.0, stop 3,300.0 for the whole position, take profit 2,800.0.')
  // Its stop missing: the alert Next at its own stop.
  const bare = check([trigger('ETH', 'B', '2800', 'Take Profit Market')], { coin: 'ETH', plan, state: stateOf([posRow('ETH', '-2.0', '3100.0', '3500.0')]) })
  expect(bare.lines[0]).toBe("No resting stop on your ETH short. Your plan's stop is 3,300.0.")
  expect(bare.next).toBe('/lab-alert ETH 3300')
})

test('A12: a market on the xyz dex (Gold): named as the desk names it; rows may come without the dex prefix', () => {
  const plan = { price: 2650, stop: 2600, take: 2750 }
  const state = stateOf([posRow('xyz:GOLD', '1.5', '2650.0', '2400.0')])
  const o = check([trigger('xyz:GOLD', 'A', '2600', 'Stop Market'), trigger('GOLD', 'A', '2750', 'Take Profit Market'), trigger('abc:GOLD', 'A', '2610', 'Stop Market')], { coin: 'xyz:GOLD', plan, state })
  expect(o.verdict).toBe('matches')
  expect(o.lines[0]).toBe('Your Gold long matches your plan: entry 2,650.0, stop 2,600.0 for the whole position, take profit 2,750.0.')
  const bare = check([trigger('GOLD', 'A', '2750', 'Take Profit Market')], { coin: 'xyz:GOLD', plan, state })
  expect(bare.next).toBe('/lab-alert gold 2600')
  expect(bare.lines[bare.lines.length - 1]).toBe('Only orders resting on your exchange close a trade. The desk can tell you when price gets to 2,600.0, while Claude Code is open.')
})

test('the no-stop Next runs as typed: /lab-alert reads it as an alert at the plan stop on the plan coin, whatever coin the chart shows', () => {
  const ctx = (coin: string, price: number) => ({ coin, price, prevDay: price, funding: null, openInterest: null, dayVolume: null })
  const market: Market = { at: READ, xyzAt: READ, coins: { BTC: ctx('BTC', 47000), ETH: ctx('ETH', 3150), SOL: ctx('SOL', 180), 'xyz:GOLD': ctx('xyz:GOLD', 2640) } }
  const args = (next: string) => next.replace(/^\/lab-alert /, '')
  const btc = check([TAKE])
  expect(parseAlert(args(btc.next), market, 'SOL', READ)).toMatchObject({ coin: 'BTC', dir: 'below', price: 45235 })
  const eth = check([trigger('ETH', 'B', '2800', 'Take Profit Market')], { coin: 'ETH', plan: { price: 3100, stop: 3300, take: 2800 }, state: stateOf([posRow('ETH', '-2.0', '3100.0', '3500.0')]) })
  expect(parseAlert(args(eth.next), market, 'BTC', READ)).toMatchObject({ coin: 'ETH', dir: 'above', price: 3300 })
  const gold = check([trigger('GOLD', 'A', '2750', 'Take Profit Market')], { coin: 'xyz:GOLD', plan: { price: 2650, stop: 2600, take: 2750 }, state: stateOf([posRow('xyz:GOLD', '1.5', '2650.0', '2400.0')]) })
  expect(parseAlert(args(gold.next), market, 'BTC', READ)).toMatchObject({ coin: 'xyz:GOLD', dir: 'below', price: 2600 })
  // Why the coin is named: the price alone sets the alert on the chart's coin (here SOL, not BTC).
  expect(parseAlert('45235', market, 'SOL', READ)).toMatchObject({ coin: 'SOL', dir: 'above', price: 45235 })
})

test('each Next as the prompt box suggests it (nextSuggestion): the check and the alert whole, the ask as its question, nothing in practice', () => {
  const tip = (o: CheckOut) => nextSuggestion(`${o.lines.join('\n')}\nNext: ${o.next}`)
  expect(tip(check([STOP, TAKE]))).toBe('/lab-trades check')
  expect(tip(check([TAKE]))).toBe('/lab-alert BTC 45235')
  expect(tip(check([STOP, TAKE], { hasWallet: false }))).toBe('set my Hyperliquid address for the Lab')
  // "off" takes something away: it runs as typed and is never suggested (tour.ts), as the older practice replies.
  expect(tip(check([STOP, TAKE], { isPractice: true }))).toBeNull()
})

test('another stop or take profit off the plan is a difference: never "matches", though one rests at the plan price', () => {
  // The plan's stop rests for the whole position; the second one, nearer the price, goes first.
  const stop = check([STOP, trigger('BTC', 'A', '46900', 'Stop Market'), TAKE])
  expect(stop.verdict).toBe('differs')
  expect(stop.lines).toEqual(['Another stop rests at 46,900; your plan says 45,235.', SCREEN, READ_LINE])
  expect(stop.next).toBe('/lab-trades check')
  const take = check([STOP, TAKE, trigger('BTC', 'A', '47500', 'Take Profit Market')])
  expect(take.verdict).toBe('differs')
  expect(take.lines).toEqual(['Another take profit rests at 47,500; your plan says 49,005.', SCREEN, READ_LINE])
  // A reduce-only limit closes it there too: it counts as a take profit.
  expect(check([STOP, TAKE, limit('BTC', 'A', '47500', '0.25', { reduceOnly: true })]).lines[0]).toBe('Another take profit rests at 47,500; your plan says 49,005.')
  // Further off than the plan is a difference as well; more than one: nearest the plan first, up to three, then the count.
  expect(check([STOP, trigger('BTC', 'A', '44000', 'Stop Market'), TAKE]).lines[0]).toBe('Another stop rests at 44,000; your plan says 45,235.')
  expect(check([STOP, trigger('BTC', 'A', '46900', 'Stop Market'), trigger('BTC', 'A', '44900', 'Stop Market'), TAKE]).lines[0]).toBe('Other stops rest at 44,900 and 46,900; your plan says 45,235.')
  const five = ['46000', '46200', '46400', '46600', '46800'].map(px => trigger('BTC', 'A', px, 'Stop Market'))
  expect(check([STOP, ...five, TAKE]).lines[0]).toBe('Other stops rest at 46,000, 46,200, 46,400 and 2 more; your plan says 45,235.')
  expect(check([STOP, TAKE, trigger('BTC', 'A', '48000', 'Take Profit Market'), trigger('BTC', 'A', '50000', 'Take Profit Market')]).lines[0]).toBe('Other take profits rest at 50,000 and 48,000; your plan says 49,005.')
  // In parts at two prices: what the plan's covers, then the other.
  const parts = check([sized('BTC', 'A', '45235', 'Stop Market', '0.1'), sized('BTC', 'A', '46000', 'Stop Market', '0.15'), TAKE])
  expect(parts.lines.slice(0, 2)).toEqual(['Your stop at 45,235 covers 0.1 of your 0.25 BTC.', 'Another stop rests at 46,000; your plan says 45,235.'])
  // A short, and one of two plans.
  const short = check([trigger('BTC', 'B', '49005', 'Stop Market'), trigger('BTC', 'B', '47900', 'Stop Market'), trigger('BTC', 'B', '45235', 'Take Profit Market')], { state: stateOf([posRow('BTC', '-0.25', '47120.0', '52000.0')]), plan: { price: 47120, stop: 49005, take: 45235 } })
  expect(short.lines[0]).toBe('Another stop rests at 47,900; your plan says 49,005.')
  expect(check([STOP, trigger('BTC', 'A', '46900', 'Stop Market'), TAKE], { second: { price: 46000, stop: 45000, take: 50000 }, others: 1 }).lines[0]).toBe('Plan from 47,120: Another stop rests at 46,900; this plan says 45,235.')
})

test('a plain limit on the closing side is no take profit, but it closes the position there: said, never "matches"', () => {
  const o = check([STOP, TAKE, limit('BTC', 'A', '47500', '0.25')])
  expect(o.verdict).toBe('differs')
  expect(o.lines).toEqual(['A limit order for 0.25 BTC rests at 47,500, not reduce-only: once the position closes it would open a short.', SCREEN, READ_LINE])
  // At the plan's take profit: none rests that can only close, and why.
  expect(check([STOP, limit('BTC', 'A', '49005', '0.25')]).lines.slice(0, 2)).toEqual(["No resting take profit; your plan's is 49,005.", 'A limit order for 0.25 BTC rests at 49,005, not reduce-only: once the position closes it would open a short.'])
  // A reduce-only order on the opening side can do nothing to a long: no line.
  expect(check([STOP, TAKE, limit('BTC', 'B', '46000', '0.25', { reduceOnly: true })]).verdict).toBe('matches')
})

test('liquidation before a stop that rests away from the plan: said, for the stop it comes before; else the plan stop', () => {
  const at = (liquidation: string) => ({ state: stateOf([posRow('BTC', '0.25', '47120.0', liquidation)]) })
  const far = check([trigger('BTC', 'A', '43000', 'Stop Market'), TAKE], at('44000.0'))
  expect(far.lines.slice(0, 2)).toEqual(['Your stop rests at 43,000; your plan says 45,235.', 'Liquidation 44,000 comes before your stop 43,000.'])
  // Two stops for a part each, the nearer one in front of the liquidation: the one behind it is named.
  const parts = check([sized('BTC', 'A', '46000', 'Stop Market', '0.1'), sized('BTC', 'A', '43000', 'Stop Market', '0.15'), TAKE], at('44000.0'))
  expect(parts.lines.slice(0, 2)).toEqual(['Your stops rest at 46,000 and 43,000; your plan says 45,235.', 'Liquidation 44,000 comes before your stop 43,000.'])
  // The stop that rests is in front of it, the plan's price is behind it: the plan's stop is named as the plan's.
  const plan = check([trigger('BTC', 'A', '46000', 'Stop Market'), TAKE], at('45500.0'))
  expect(plan.lines.slice(0, 2)).toEqual(['Your stop rests at 46,000; your plan says 45,235.', "Liquidation 45,500 comes before your plan's stop 45,235."])
  // Both in front of it: no liquidation line.
  expect(check([trigger('BTC', 'A', '46000', 'Stop Market'), TAKE], at('44000.0')).text).not.toMatch(/Liquidation/)
})

test('A13: two plans on the coin, one line each; more are counted, not checked', () => {
  const second = { price: 46000, stop: 45000, take: 50000 }
  const o = check([STOP, TAKE], { second, others: 1 })
  expect(o.verdict).toBe('differs')
  expect(o.lines[0]).toBe('Plan from 47,120: Your BTC long matches this plan: entry 47,120, stop 45,235 for the whole position, take profit 49,005.')
  expect(o.lines[1]).toBe('Plan from 46,000: Your entry is 47,120; this plan says 46,000. Your stop rests at 45,235; this plan says 45,000. Your take profit rests at 49,005; this plan says 50,000.')
  expect(o.lines.slice(2)).toEqual([SCREEN, READ_LINE])
  const more = check([STOP, TAKE], { second, others: 3 })
  expect(more.lines[2]).toBe('2 more plans on BTC are not checked.')
  // One plan with others besides it and no second given: the count alone.
  expect(check([STOP, TAKE], { others: 1 }).lines[1]).toBe('1 more plan on BTC is not checked.')
  // Both match: "matches".
  expect(check([STOP, TAKE], { second: { ...PLAN }, others: 1 }).verdict).toBe('matches')
})

test('A13: two plans, one of them the other way, and no stop: the fact and the alert are the plan that fits the position, first or second', () => {
  const other = { price: 47120, stop: 49005, take: 45235 }
  const o = check([TAKE], { plan: other, second: PLAN, others: 1 })
  expect(o.lines.slice(0, 2)).toEqual(['Plan from 47,120: Your BTC position is a long; this plan is a short.', "Plan from 47,120: No resting stop on your BTC long. This plan's stop is 45,235."])
  endsNoStop(o)
  endsNoStop(check([TAKE], { second: other, others: 1 }))
  // Both fit: the newest plan's stop.
  endsNoStop(check([TAKE], { second: { price: 47120, stop: 45000, take: 50000 }, others: 1 }))
})

test('A14: two entry orders near the plan entry: one may be a repeat; never "matches"', () => {
  const o = check([limit('BTC', 'B', '47120', '0.25'), limit('BTC', 'B', '47120', '0.25')], { state: FLAT })
  expect(o.verdict).toBe('waiting')
  expect(o.lines[0]).toBe('Two entry orders rest near 47,120 (0.25 and 0.25 BTC): one may be a repeat.')
  expect(o.text).not.toMatch(/matches/)
  endsFresh(o)
  expect(o.next).toBe('/lab-trades check')
  // With another one further off.
  const three = check([limit('BTC', 'B', '47120', '0.25'), limit('BTC', 'B', '47125', '0.25'), limit('BTC', 'B', '46000', '0.1')], { state: FLAT })
  expect(three.lines.slice(0, 2)).toEqual(['Two entry orders rest near 47,120 (0.25 and 0.25 BTC): one may be a repeat.', 'Another entry order rests at 46,000 (0.1 BTC).'])
})

test('A15: the plan size against the position, in coins with the unit named; a size that agrees is in the "matches" line', () => {
  const o = check([STOP, TAKE], { plan: { ...PLAN, size: 1000 } })
  expect(o.verdict).toBe('differs')
  expect(o.lines[0]).toBe('Your position is 0.25 BTC; your plan says 1,000 BTC.')
  const same = check([STOP, TAKE], { plan: { ...PLAN, size: 0.25 } })
  expect(same.verdict).toBe('matches')
  expect(same.lines[0]).toBe('Your BTC long matches your plan: entry 47,120, 0.25 BTC, stop 45,235 for the whole position, take profit 49,005.')
})

test('A16: no address set: says so, Next asks Claude to set it (no placeholder)', () => {
  const o = check([STOP, TAKE], { hasWallet: false })
  expect(o).toMatchObject({ verdict: 'nowallet', lines: ['No address set yet.'], next: 'ask Claude "set my Hyperliquid address for the Lab"' })
})

test('A17: in practice nothing live is said: the practice words, Next back to live', () => {
  const o = check([STOP, TAKE], { isPractice: true })
  expect(o.verdict).toBe('hidden')
  expect(o.lines).toEqual(['Your open position waits while you practise: Practice (Replay) hides what is live. Press Back to live, then ask again.'])
  expect(o.lines).toEqual([PRACTICE_LINE])
  expect(o.next).toBe('/lab-chart practice off')
  expect(o.text).not.toMatch(/47,120|45,235|BTC/)
  // Practice wins over a missing address and a failed read.
  expect(check([], { isPractice: true, hasWallet: false, read: { status: 'failed', at: READ } }).verdict).toBe('hidden')
})

test('A18 and A18b: a read that failed or hung: said, never a held read in its place, never "matches"', () => {
  const failed = check([STOP, TAKE], { read: { status: 'failed', at: READ } })
  expect(failed).toMatchObject({ verdict: 'unread', lines: ['Could not read your position from Hyperliquid just now.'], next: '/lab-trades check' })
  const hung = check([STOP, TAKE], { read: { status: 'hung', at: READ } })
  expect(hung).toMatchObject({ verdict: 'unread', lines: ['Could not read your position from Hyperliquid in time.'], next: '/lab-trades check' })
  expect(hung.text).not.toMatch(/45,235|matches/)
})

test('A19: a held read over 30 s old (chart_read, the position reply): its age and what it held; a check reads it fresh', () => {
  const at = READ - 45_000
  const o = check([STOP, TAKE], { isFreshRead: false, read: { status: 'ok', at }, now: READ })
  expect(o).toMatchObject({ verdict: 'stale', lines: ['Read 45 s ago: stop 45,235, take profit 49,005. A check reads it fresh.'], next: '/lab-trades check' })
  expect(check([TAKE], { isFreshRead: false, read: { status: 'ok', at: READ - 180_000 }, now: READ }).lines).toEqual(['Read 3 min ago: no resting stop, take profit 49,005. A check reads it fresh.'])
  expect(check([], { state: FLAT, isFreshRead: false, read: { status: 'ok', at }, now: READ }).lines).toEqual(['Read 45 s ago: no open BTC position. A check reads it fresh.'])
  // Under 30 s, a held read is checked: "matches" allowed.
  expect(check([STOP, TAKE], { isFreshRead: false, read: { status: 'ok', at: READ - CHECK_FRESH_MS + 1_000 }, now: READ }).verdict).toBe('matches')
  // A fresh read (chart_trades check) is checked whatever the clock says.
  expect(check([STOP, TAKE], { isFreshRead: true, read: { status: 'ok', at }, now: READ }).verdict).toBe('matches')
})

test('A20: part of the entry still waits: what is open and what waits; never "matches"; "No live stop" only with no stop', () => {
  const state = stateOf([posRow('BTC', '0.1', '47120.0', '41200.0')])
  const o = check([limit('BTC', 'B', '47120', '0.15'), STOP, TAKE], { state })
  expect(o.verdict).toBe('waiting')
  expect(o.lines[0]).toBe('Entry still waiting: 0.15 of 0.25 BTC. 0.1 BTC is open.')
  expect(o.text).not.toMatch(/No live stop|matches/)
  expect(o.next).toBe('/lab-trades check')
  endsFresh(o)
  const bare = check([limit('BTC', 'B', '47120', '0.15')], { state })
  expect(bare.verdict).toBe('waiting')
  expect(bare.lines.slice(0, 2)).toEqual(['Entry still waiting: 0.15 of 0.25 BTC. 0.1 BTC is open.', 'No live stop on it.'])
  endsNoStop(bare)
  // A same-side trigger (a stop-entry that adds) waits as an entry too, never as a stop.
  const stopEntry = check([sized('BTC', 'B', '47500', 'Stop Market', '0.15', { reduceOnly: false }), STOP, TAKE], { state })
  expect(stopEntry.verdict).toBe('waiting')
  expect(stopEntry.lines.slice(0, 2)).toEqual(['Entry still waiting: 0.15 of 0.25 BTC. 0.1 BTC is open.', "It waits at 47,500; your plan's entry is 47,120."])
})

test('A20: while an entry waits, what is wrong with the stop of the open part is said too; the verdict stays "waiting"', () => {
  const far = limit('BTC', 'B', '40000', '0.1')
  const head = ['Entry still waiting: 0.1 of 0.35 BTC. 0.25 BTC is open.', "It waits at 40,000; your plan's entry is 47,120."]
  const at = (liquidation: string) => ({ state: stateOf([posRow('BTC', '0.25', '47120.0', liquidation)]) })
  const o = check([far, sized('BTC', 'A', '45235', 'Stop Market', '0.1', { reduceOnly: false }), TAKE], at('45800.0'))
  expect(o.verdict).toBe('waiting')
  expect(o.lines).toEqual([...head, 'Your stop at 45,235 covers 0.1 of your 0.25 BTC.', 'Stop 45,235 is not reduce-only: once the position closes it would open a short.', 'Liquidation 45,800 comes before your stop 45,235.', SCREEN, READ_LINE])
  expect(o.next).toBe('/lab-trades check')
  // Off the plan, a second one, a stop-limit: the same words as with nothing waiting.
  expect(check([far, trigger('BTC', 'A', '45000', 'Stop Market'), TAKE]).lines[2]).toBe('Your stop rests at 45,000; your plan says 45,235.')
  expect(check([far, STOP, trigger('BTC', 'A', '46900', 'Stop Market'), TAKE]).lines[2]).toBe('Another stop rests at 46,900; your plan says 45,235.')
  expect(check([far, trigger('BTC', 'A', '45235', 'Stop Limit', { limitPx: '45100' }), TAKE]).lines[2]).toBe('Your stop is a stop-limit: 45,235, limit 45,100.')
  // Nothing wrong with it: nothing more is said.
  expect(check([far, STOP, TAKE]).lines).toEqual([...head, SCREEN, READ_LINE])
  // No stop at all: "No live stop on it.", and the liquidation when it comes before the plan's stop.
  const bare = check([far, TAKE], at('45800.0'))
  expect(bare.lines.slice(0, 4)).toEqual([...head, 'No live stop on it.', "Liquidation 45,800 comes before your plan's stop 45,235."])
  endsNoStop(bare)
})

test('no position and no entry order: the plan has not started; an entry order alone: still waiting, with its size', () => {
  const o = check([], { state: FLAT })
  expect(o).toMatchObject({ verdict: 'none', next: '/lab-trades check' })
  expect(o.lines).toEqual(['No open BTC position now, and no entry order waiting for your plan from 47,120.', READ_LINE])
  const one = check([limit('BTC', 'B', '47120', '0.25')], { state: FLAT })
  expect(one.verdict).toBe('waiting')
  expect(one.lines[0]).toBe('Entry still waiting at 47,120 (0.25 BTC).')
  expect(check([limit('BTC', 'B', '46800', '0.25')], { state: FLAT }).lines[0]).toBe('Entry still waiting at 46,800 (0.25 BTC); your plan says 47,120.')
  expect(check([limit('BTC', 'B', '46800', '0.25'), limit('BTC', 'B', '46500', '0.25')], { state: FLAT }).lines[0]).toBe('Entry orders still waiting at 46,800 and 46,500 (0.25 and 0.25 BTC); your plan says 47,120.')
  // Orders of another coin are not this plan's.
  expect(check([limit('ETH', 'B', '3100', '1')], { state: FLAT }).verdict).toBe('none')
})

test('a position the other way than the plan: said first, nothing else compared', () => {
  const o = check([trigger('BTC', 'B', '49005', 'Stop Market')], { state: stateOf([posRow('BTC', '-0.25', '47120.0', '52000.0')]) })
  expect(o.verdict).toBe('differs')
  expect(o.lines).toEqual(['Your BTC position is a short; your plan is a long.', SCREEN, READ_LINE])
  expect(o.next).toBe('/lab-trades check')
  // With no stop: the missing stop is said (once, also for two plans) and what closes a trade. No alert at the plan's stop: it was drawn for a long.
  const state = stateOf([posRow('BTC', '-0.25', '47120.0', '52000.0')])
  const bare = check([], { state })
  expect(bare.verdict).toBe('differs')
  expect(bare.lines).toEqual(['Your BTC position is a short; your plan is a long.', 'No resting stop on your BTC short.', SCREEN, READ_LINE, 'Only orders resting on your exchange close a trade.'])
  expect(bare.next).toBe('/lab-trades check')
  const two = check([], { state, second: { price: 46000, stop: 45000, take: 50000 }, others: 1 })
  expect(two.lines.slice(0, 3)).toEqual(['Plan from 47,120: Your BTC position is a short; this plan is a long.', 'Plan from 46,000: Your BTC position is a short; this plan is a long.', 'No resting stop on your BTC short.'])
  expect(two.next).toBe('/lab-trades check')
})

test('"matches" only where every compare passes: across every case above, never on a difference, a wait, a stale or failed read', () => {
  const cases: [string, CheckOut][] = [
    ['A2', check([TAKE])],
    ['A3', check([trigger('BTC', 'A', '45000', 'Stop Market'), TAKE])],
    ['A4', check([STOP])],
    ['A5', check([sized('BTC', 'A', '45235', 'Stop Market', '0.1'), TAKE])],
    ['A7', check([STOP, TAKE], { state: stateOf([posRow('BTC', '0.25', '47120.0', '45800.0')]) })],
    ['A9', check([sized('BTC', 'A', '45235', 'Stop Market', '0.25', { reduceOnly: false }), TAKE])],
    ['A10', check([STOP, TAKE], { state: stateOf([posRow('BTC', '0.25', '47400.0', '41200.0')]) })],
    ['A14', check([limit('BTC', 'B', '47120', '0.25'), limit('BTC', 'B', '47120', '0.25')], { state: FLAT })],
    ['A15', check([STOP, TAKE], { plan: { ...PLAN, size: 1000 } })],
    ['A18', check([STOP, TAKE], { read: { status: 'failed', at: READ } })],
    ['A18b', check([STOP, TAKE], { read: { status: 'hung', at: READ } })],
    ['A19', check([STOP, TAKE], { isFreshRead: false, read: { status: 'ok', at: READ - 45_000 }, now: READ })],
    ['another stop', check([STOP, trigger('BTC', 'A', '46900', 'Stop Market'), TAKE])],
    ['another take profit', check([STOP, TAKE, trigger('BTC', 'A', '47500', 'Take Profit Market')])],
    ['a plain limit that closes it', check([STOP, TAKE, limit('BTC', 'A', '47500', '0.25')])],
    ['A20', check([limit('BTC', 'B', '47120', '0.15'), STOP, TAKE], { state: stateOf([posRow('BTC', '0.1', '47120.0', '41200.0')]) })],
    ['waiting entry at the plan, stop and take resting, no position', check([limit('BTC', 'B', '47120', '0.25'), STOP, TAKE], { state: FLAT })],
  ]
  for (const [, o] of cases) {
    expect(o.verdict).not.toBe('matches')
    expect(o.lines.join(' ')).not.toMatch(/matches/)
  }
})

test('the tolerances are named and small', () => {
  expect(ENTRY_NEAR).toBe(0.001)
  expect(PRICE_SAME).toBeLessThan(ENTRY_NEAR)
  expect(SIZE_SAME).toBeLessThan(1e-3)
  expect(CHECK_FRESH_MS).toBe(30_000)
})

test('rowsOf (L2-1): sizes kept, a tied order with size 0 is the whole position, a same-side trigger is an entry, a plain closing limit is neither', () => {
  const orders = [
    sized('BTC', 'A', '49500', 'Take Profit Market', '0.25', { oid: 11 }),
    sized('BTC', 'A', '45235', 'Stop Market', '0.25', { oid: 12 }),
    trigger('BTC', 'A', '44000', 'Stop Market', { oid: 13 }),
    sized('BTC', 'B', '48000', 'Stop Market', '0.1', { oid: 14, reduceOnly: false }),
    limit('BTC', 'A', '52000', '0.25', { oid: 15, reduceOnly: true }),
    limit('ETH', 'A', '3500', '1', { oid: 16 }),
  ]
  const rows = rowsOf(orders, 'BTC', 'long', null, 47120)
  expect(rows.map(r => [r.oid, r.kind, r.size, r.isWhole, r.isReduceOnly, r.isTrigger])).toEqual([
    [11, 'take', 0.25, false, true, true],
    [12, 'stop', 0.25, false, true, true],
    [13, 'stop', null, true, true, true],
    [14, 'entry', 0.1, false, false, true],
    [15, 'other', 0.25, false, true, false],
  ])
  expect(rows[2]).toMatchObject({ trigger: 44000, limit: 44000, side: 'A', coin: 'BTC', isStopLimit: false, children: [] })
  expect(hasStop(rows)).toBe(true)
  expect(looseRows(rows)).toEqual([])
  const p = parsePosition(LONG, orders, 'BTC') as Position
  expect(restingLine(rows, p)).toBe('Resting orders: stop 45,235 for 0.25 BTC · take profit 49,500 for 0.25 BTC · stop 44,000 for the whole position.')
  // Not a list, or rows of other coins: nothing.
  expect(rowsOf({ error: 'x' }, 'BTC', 'long', null)).toEqual([])
  expect(rowsOf([limit('ETH', 'A', '3500', '1')], 'BTC', 'long', null)).toEqual([])
  // A short: side B closes it; its stop is over the price.
  expect(rowsOf([sized('BTC', 'B', '49000', 'Stop Market', '0.25'), limit('BTC', 'A', '47500', '0.25')], 'BTC', 'short', null, 47120).map(r => r.kind)).toEqual(['stop', 'entry'])
  // Orders that wait on another are read too, with the parent's coin when they leave theirs out.
  const parent = limit('BTC', 'B', '47120', '0.25', { children: [{ side: 'A', isTrigger: true, triggerPx: '45235', orderType: 'Stop Market', reduceOnly: true, sz: '0.25' }] })
  expect(rowsOf([parent], 'BTC', 'long', null, 47120)[0]?.children.map(r => [r.coin, r.kind, r.size])).toEqual([['BTC', 'stop', 0.25]])
})

test('rowsOf agrees with the drawing (ordersOf in position.ts): its reduce-only or tied closing triggers are the position stops and take profits', () => {
  // tests/position.test.tsx's own long case, copied: the drawing reads stops [45235] and takes [49005, 50100].
  const orders = [
    trigger('BTC', 'A', '45235', 'Stop Market'),
    trigger('BTC', 'A', '49005', 'Take Profit Market'),
    { coin: 'BTC', side: 'A', isTrigger: true, triggerPx: 50_100, reduceOnly: true, isPositionTpsl: false },
    { coin: 'BTC', side: 'B', isTrigger: true, triggerPx: '44000', reduceOnly: true },
    { coin: 'BTC', side: 'A', isTrigger: false, triggerPx: '0.0', reduceOnly: true, limitPx: '52000' },
    { coin: 'BTC', side: 'A', isTrigger: true, triggerPx: '51000', reduceOnly: false, isPositionTpsl: false },
    trigger('ETH', 'B', '3300', 'Stop Market'),
    { coin: 'BTC', isTrigger: true, triggerPx: 'n/a', reduceOnly: true },
  ]
  const state = stateOf([posRow('BTC', '0.25', '47120.0', '41200.0', '142.5'), posRow('ETH', '-2.0', '3100.0', '3500.0')])
  const drawn = (list: unknown[], price: number | null) => {
    const p = parsePosition(state, list, 'BTC', price) as Position
    const rows = rowsOf(list, 'BTC', p.side, price, p.entry).filter(r => r.isReduceOnly && r.trigger !== null)
    const of = (kind: 'stop' | 'take') => [...new Set(rows.filter(r => r.kind === kind).map(r => r.trigger as number))].sort((a, b) => Math.abs(a - p.entry) - Math.abs(b - p.entry)).slice(0, 3)
    expect({ stops: of('stop'), takes: of('take') }).toEqual({ stops: p.stops, takes: p.takes })
    return { p, rows: rowsOf(list, 'BTC', p.side, price, p.entry) }
  }
  const { p, rows } = drawn(orders, null)
  expect(p.stops).toEqual([45235])
  expect(p.takes).toEqual([49005, 50100])
  // The one the drawing leaves out for not being reduce-only is named in the line, with what it would do.
  expect(looseRows(rows).map(r => r.trigger)).toEqual([51000])
  expect(restingLine(rows, p)).toBe(`Resting orders: stop 45,235 for the whole position · take profit 49,005 for the whole position · take profit 50,100 · take profit 51,000, not reduce-only: ${wouldOpen('long')}.`)
  // The order kinds and the price-or-entry rule read the same.
  drawn([trigger('BTC', 'A', '45000', 'Stop Limit'), trigger('BTC', 'A', '49500', 'Take Profit Limit')], null)
  const plain = [{ coin: 'BTC', side: 'A', isTrigger: true, triggerPx: '48000', reduceOnly: true }]
  for (const price of [48500, 47500, null]) drawn(plain, price)
  expect(rowsOf(plain, 'BTC', 'long', 48500, 47120)[0]?.kind).toBe('stop')
  expect(rowsOf(plain, 'BTC', 'long', null, 47120)[0]?.kind).toBe('take')
})

test('restingLine: a stop that is not reduce-only is named; up to six, nearest the entry first, then the count; none, no line', () => {
  const p = parsePosition(LONG, [], 'BTC') as Position
  const loose = rowsOf([sized('BTC', 'A', '45235', 'Stop Market', '0.25', { reduceOnly: false })], 'BTC', 'long', null, 47120)
  expect(restingLine(loose, p)).toBe('Resting orders: stop 45,235 for 0.25 BTC, not reduce-only: once the position closes it would open a short.')
  expect(looseRows(loose)).toHaveLength(1)
  // Five closing triggers: all five named.
  const five = ['46000', '45500', '45000', '48000', '48500'].map((px, k) => sized('BTC', 'A', px, Number(px) < 47120 ? 'Stop Market' : 'Take Profit Market', '0.05', { oid: 30 + k }))
  expect(restingLine(rowsOf(five, 'BTC', 'long', null, 47120), p)).toBe('Resting orders: take profit 48,000 for 0.05 BTC · stop 46,000 for 0.05 BTC · take profit 48,500 for 0.05 BTC · stop 45,500 for 0.05 BTC · stop 45,000 for 0.05 BTC.')
  // Eight: six, then "and 2 more".
  const eight = [...five, sized('BTC', 'A', '44500', 'Stop Market', '0.05'), sized('BTC', 'A', '44000', 'Stop Market', '0.05'), sized('BTC', 'A', '50000', 'Take Profit Market', '0.05')]
  const line = restingLine(rowsOf(eight, 'BTC', 'long', null, 47120), p)
  expect(line.split(' · ')).toHaveLength(MAX_RESTING)
  expect(line).toMatch(/ and 2 more\.$/)
  // No trigger on the closing side (a same-side trigger, plain limits): no line.
  expect(restingLine(rowsOf([sized('BTC', 'B', '48000', 'Stop Market', '0.1', { reduceOnly: false }), limit('BTC', 'A', '50000', '0.25')], 'BTC', 'long', null, 47120), p)).toBe('')
  // The sentence Y swaps in the conflict case is position.ts's own, unchanged.
  expect(ordersWords({ ...p, stops: [], takes: [] })).toBe('No resting stop on it.')
})

test('real rows (a public vault): 16 plain limits on BTC read with their sizes; no stop, no take profit, no line; a check never says "matches"', () => {
  const p = parsePosition(VAULT_STATE, VAULT_BTC_ORDERS, 'BTC') as Position
  expect(p).toMatchObject({ coin: 'BTC', side: 'long', size: 0.14958, entry: 44859.8, liquidation: null, stops: [], takes: [] })
  const rows = rowsOf(VAULT_BTC_ORDERS, 'BTC', p.side, null, p.entry)
  expect(rows).toHaveLength(16)
  expect(rows.every(r => r.size !== null && r.size > 0 && !r.isWhole && !r.isTrigger && !r.isReduceOnly && r.trigger === null && r.limit !== null && r.oid !== null)).toBe(true)
  expect(rows.filter(r => r.kind === 'entry')).toHaveLength(8)
  expect(rows.filter(r => r.kind === 'other')).toHaveLength(8)
  expect(hasStop(rows)).toBe(false)
  expect(restingLine(rows, p)).toBe('')
  const plan = { price: 44860, stop: 44000, take: 46000 }
  const o = planCheck({ coin: 'BTC', plan, others: 0, position: p, rows, read: { status: 'ok', at: READ }, now: READ, isPractice: false, hasWallet: true, isFreshRead: true })
  expect(o.verdict).toBe('waiting')
  expect(o.lines).toEqual([
    'Entry still waiting: 0.34265 of 0.49223 BTC. 0.14958 BTC is open.',
    "They wait at 44,776, 44,745, 44,675 and 5 more; your plan's entry is 44,860.",
    'No live stop on it.',
    SCREEN,
    READ_LINE,
    'Only orders resting on your exchange close a trade. The desk can tell you when price gets to 44,000, while Claude Code is open.',
  ])
  expect(o.next).toBe('/lab-alert BTC 44000')
  // No liquidation price on the account: no liquidation line, whatever the plan.
  expect(o.lines.join(' ')).not.toMatch(/Liquidation/)
})

/** One fill in Hyperliquid's shape. */
const fill = (side: 'B' | 'A', sz: string, start: string, time: number, coin = 'BTC') => ({ coin, px: '47120.0', sz, side, time, startPosition: start, dir: 'x', closedPnl: '0.0', fee: '0.1', oid: time, tid: time, crossed: false, feeToken: 'USDC', hash: '0x' })
const T = (h: number, m: number, s: number) => Date.UTC(2026, 11, 21, h, m, s)

test('entryParts (L1): the entry filled in parts since the position left zero, from the 1:1 fills', () => {
  const p = parsePosition(stateOf([posRow('BTC', '0.4', '47120.0', '41200.0')]), [], 'BTC') as Position
  const fills: Fill[] = parseFills([fill('B', '0.1', '0.0', T(13, 58, 0)), fill('B', '0.2', '0.1', T(14, 0, 30)), fill('B', '0.1', '0.3', T(14, 2, 11))])
  expect(entryParts(fills, p, undefined, READ)).toBe('Your entry filled in 3 parts, 0.4 BTC in all, the last at 14:02:11 UTC.')
  // One part: no line.
  expect(entryParts(parseFills([fill('B', '0.4', '0.0', T(14, 0, 0))]), p, undefined, READ)).toBe('')
  // The moment it left zero is older than the fills given (or than the plan): no line.
  expect(entryParts(fills.slice(1), p, undefined, READ)).toBe('')
  expect(entryParts(fills, p, T(14, 0, 0), READ)).toBe('')
  // A flip from short counts only the part past zero; a part close in between is not an entry part.
  const flip = parseFills([fill('B', '0.5', '-0.2', T(14, 0, 0)), fill('A', '0.1', '0.3', T(14, 1, 0)), fill('B', '0.2', '0.2', T(14, 2, 0))])
  expect(entryParts(flip, p, undefined, READ)).toBe('Your entry filled in 2 parts, 0.5 BTC in all, the last at 14:02:00 UTC.')
  // An earlier round trip in the same fills is not this one; other coins are left out; another day shows its date.
  const again = parseFills([fill('B', '0.3', '0.0', T(9, 0, 0)), fill('A', '0.3', '0.3', T(10, 0, 0)), fill('B', '0.1', '0.0', T(11, 0, 0)), fill('B', '1', '0.0', T(11, 30, 0), 'ETH'), fill('B', '0.3', '0.1', T(12, 0, 0))])
  expect(entryParts(again, p, undefined, READ)).toBe('Your entry filled in 2 parts, 0.4 BTC in all, the last at 12:00:00 UTC.')
  expect(entryParts(again, p, undefined, READ + 86_400_000)).toBe('Your entry filled in 2 parts, 0.4 BTC in all, the last at 2026-12-21 12:00:00 UTC.')
  // In the check: the parts line after the findings, before the screen line.
  const o = planCheck({ coin: 'BTC', plan: PLAN, others: 0, position: parsePosition(stateOf([posRow('BTC', '0.4', '47120.0', '41200.0')]), [STOP, TAKE], 'BTC'), rows: rowsOf([STOP, TAKE], 'BTC', 'long', null, 47120), read: { status: 'ok', at: READ }, now: READ, isPractice: false, hasWallet: true, isFreshRead: true, fills })
  expect(o.lines).toEqual(['Your BTC long matches your plan: entry 47,120, stop 45,235 for the whole position, take profit 49,005.', 'Your entry filled in 3 parts, 0.4 BTC in all, the last at 14:02:11 UTC.', SCREEN, READ_LINE])
})

test('every word the check can say: no banned word, no "Next:", no AI model named, the read-only promise kept', () => {
  const outs: CheckOut[] = []
  const states = [LONG, FLAT, stateOf([posRow('BTC', '-0.25', '47120.0', '45000.0')]), stateOf([posRow('BTC', '0.1', '47120.0', '45800.0')])]
  const lists: unknown[][] = [[], [STOP, TAKE], [TAKE], [limit('BTC', 'B', '47120', '0.15')], [sized('BTC', 'A', '45235', 'Stop Limit', '0.1', { reduceOnly: false, limitPx: '45100' })], [limit('BTC', 'B', '47120', '0.1'), limit('BTC', 'B', '47120', '0.1'), limit('BTC', 'B', '40000', '0.1')], [STOP, trigger('BTC', 'A', '46900', 'Stop Market'), TAKE, trigger('BTC', 'A', '47500', 'Take Profit Market'), limit('BTC', 'A', '48000', '0.1')], [limit('BTC', 'B', '40000', '0.1'), sized('BTC', 'A', '45000', 'Stop Limit', '0.1', { reduceOnly: false, limitPx: '44900' })]]
  for (const state of states) for (const list of lists) for (const over of [{}, { plan: { ...PLAN, size: 2 } }, { second: { price: 46000, stop: 45000, take: 50000 }, others: 2 }, { isFreshRead: false, now: READ + 60_000 }]) outs.push(check(list, { state, ...over }))
  const all = outs.flatMap(o => [...o.lines, o.next]).join('\n')
  expect(all).not.toMatch(banned)
  expect(all).not.toMatch(/\b(GPT|Claude Opus|Sonnet|Haiku|Gemini|Llama)\b/)
  expect(all).not.toMatch(/\b(place|placed|placing) (an? )?order|cancel|exchange key|private key|sign\b/i)
  expect(new Set(outs.map(o => o.verdict)).size).toBeGreaterThan(4)
})
