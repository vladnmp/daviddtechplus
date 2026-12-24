// The plan check on the desk (1.5.6, B1, L1, L2): chart_trades check and /lab-trades check against a pair read fresh,
// the check in chart_read and in the position reply from the read the desk holds, the "Resting orders" line, how the
// entry filled from the 1:1 fills, and the no-stop notice's switch. The rules themselves are tests/plancheck.test.ts.

import { expect, test } from 'claude-code/testing'

import { LOOSE_STOP_WORDS, NO_STOP_WORDS, TRADES_TOOL } from '../hooks/register'
import { PRACTICE_LINE } from '../hooks/plancheck'
import { ordersWords, parsePosition } from '../hooks/position'
import { nextSuggestion } from '../hooks/tour'
import { WALLET, banned, gate } from './fixtures-r2'
import type { Desk } from './fixtures-y'
import { LONG, OTHER, PLAN, STOP, T0, TAKE, desk, fill, limit, posRow, sized, stateOf, trigger } from './fixtures-y'

const LONG_RUN = { timeoutMs: 60_000 }
const SCREEN = "Your exchange's own screen shows the resting orders too."
const READ = 'Read 14:02:10 UTC.'
const AGAIN = 'Next: /lab-trades check'
const CLOSES = 'Only orders resting on your exchange close a trade.'
const B2 = `${CLOSES} The desk can tell you when price gets to 45,235, while Claude Code is open.`
const MATCH = 'Your BTC long matches your plan: entry 47,120, stop 45,235 for the whole position, take profit 49,005.'
const NO_ADDRESS = 'No address set yet.\nNext: ask Claude "set my Hyperliquid address for the Lab"'
const reply = (...lines: string[]) => lines.join('\n')
const flat = stateOf([])

/** Every reply of the check: no banned word, and one bare Next, its last line, which the prompt box suggests whole. */
function isGood(text: string): void {
  expect(text).not.toMatch(banned)
  const next = text.match(/^Next: .*$/gm) ?? []
  expect(next).toHaveLength(1)
  expect(text.split('\n').at(-1)).toBe(next[0])
  expect(next[0]).toMatch(/^Next: (\/lab-[a-z]+( \S+)*|ask Claude ".+")$/)
}

/** The check through the tool and typed: a fresh pair each time (and the `far` dex's, when given) and nothing else but the 1:1 fills and the market's prices, the same words. */
async function check(d: Desk, more: { size?: number; dex?: string; far?: string } = {}): Promise<string> {
  const pair = (more.far === undefined ? [more.dex] : [more.dex, more.far]).flatMap(dex => [
    { type: 'clearinghouseState', user: WALLET, ...(dex ? { dex } : {}) },
    { type: 'frontendOpenOrders', user: WALLET, ...(dex ? { dex } : {}) },
  ])
  d.asked()
  const tool = await d.trades({ check: true, ...(more.size === undefined ? {} : { size: more.size }) })
  const one = d.asked()
  expect(one.filter(b => b.type !== 'userFillsByTime' && b.type !== 'metaAndAssetCtxs')).toEqual(pair)
  expect(one.filter(b => b.type === 'userFillsByTime').every(b => b.aggregateByTime === false)).toBe(true)
  const typed = await d.type(more.size === undefined ? 'check' : `check size ${more.size}`)
  // The market read is for the price of now, so the reply never works with one the chart kept.
  expect(d.asked().filter(b => b.type !== 'userFillsByTime' && b.type !== 'metaAndAssetCtxs')).toEqual(pair)
  expect(typed).toBe(tool)
  isGood(tool)
  return tool
}

test('A1 to A10 and A15, by tool and typed: a fresh pair each time, "matches" only when every order is where the plan says', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  const at = async (orders: unknown[], state: unknown = LONG, size?: number) => {
    d.book.main = state
    d.book.orders = orders
    return check(d, size === undefined ? {} : { size })
  }
  // A1, and A6: a tied stop with size 0 is the whole position.
  expect(await at([STOP, TAKE])).toBe(reply(MATCH, SCREEN, READ, AGAIN))
  // A2: no resting stop: B2's fact right before the Next, an alert at the plan's stop.
  expect(await at([TAKE])).toBe(reply("No resting stop on your BTC long. Your plan's stop is 45,235.", SCREEN, READ, B2, 'Next: /lab-alert BTC 45235'))
  // A3, A4.
  expect(await at([trigger('BTC', 'A', '45000', 'Stop Market'), TAKE])).toBe(reply('Your stop rests at 45,000; your plan says 45,235.', SCREEN, READ, AGAIN))
  expect(await at([STOP, trigger('BTC', 'A', '49500', 'Take Profit Market')])).toBe(reply('Your take profit rests at 49,500; your plan says 49,005.', SCREEN, READ, AGAIN))
  expect(await at([STOP])).toBe(reply("No resting take profit; your plan's is 49,005.", SCREEN, READ, AGAIN))
  // A5.
  expect(await at([sized('BTC', 'A', '45235', 'Stop Market', '0.10'), TAKE])).toBe(reply('Your stop at 45,235 covers 0.1 of your 0.25 BTC.', SCREEN, READ, AGAIN))
  // A7.
  expect(await at([STOP, TAKE], stateOf([posRow('BTC', '0.25', '47120.0', '45800.0')]))).toBe(reply('Liquidation 45,800 comes before your stop 45,235.', SCREEN, READ, AGAIN))
  // A8.
  expect(await at([trigger('BTC', 'A', '45235', 'Stop Limit', { limitPx: '45100' }), TAKE])).toBe(reply(MATCH, 'Your stop is a stop-limit: 45,235, limit 45,100.', SCREEN, READ, AGAIN))
  // A9.
  expect(await at([sized('BTC', 'A', '45235', 'Stop Market', '0.25', { reduceOnly: false }), TAKE])).toBe(reply('Stop 45,235 is not reduce-only: once the position closes it would open a short.', SCREEN, READ, AGAIN))
  // A10.
  expect(await at([STOP, TAKE], stateOf([posRow('BTC', '0.25', '47400.0', '41200.0')]))).toBe(reply('Your entry is 47,400; your plan says 47,120.', SCREEN, READ, AGAIN))
  // A15: the plan's size, in coins with the unit named, never dollars.
  expect(await at([STOP, TAKE], LONG, 0.25)).toBe(reply('Your BTC long matches your plan: entry 47,120, 0.25 BTC, stop 45,235 for the whole position, take profit 49,005.', SCREEN, READ, AGAIN))
  expect(await at([STOP, TAKE], LONG, 1000)).toBe(reply('Your position is 0.25 BTC; your plan says 1,000 BTC.', SCREEN, READ, AGAIN))
  expect(await at([STOP, TAKE], stateOf([posRow('BTC', '0.40', '47120.0', '41200.0')]), 0.25)).toBe(reply('Your position is 0.4 BTC; your plan says 0.25 BTC.', SCREEN, READ, AGAIN))
})

test('A11 to A14 and A20: a short, a market on its own dex, two plans, two entry orders, an entry still waiting', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  // A14: no position yet, two entry orders near the plan's entry.
  Object.assign(d.book, { main: flat, orders: [limit('BTC', 'B', '47120', '0.25'), limit('BTC', 'B', '47125', '0.25')] })
  expect(await check(d)).toBe(reply('Two entry orders rest near 47,120 (0.25 and 0.25 BTC): one may be a repeat.', SCREEN, READ, AGAIN))
  // A20: part of it is open; no closing stop, then one.
  Object.assign(d.book, { main: stateOf([posRow('BTC', '0.10', '47120.0', '41200.0')]), orders: [limit('BTC', 'B', '47120', '0.15')] })
  const waiting = await check(d)
  expect(waiting).toBe(reply('Entry still waiting: 0.15 of 0.25 BTC. 0.1 BTC is open.', 'No live stop on it.', SCREEN, READ, B2, 'Next: /lab-alert BTC 45235'))
  d.book.orders = [limit('BTC', 'B', '47120', '0.15'), STOP, TAKE]
  expect(await check(d)).toBe(reply('Entry still waiting: 0.15 of 0.25 BTC. 0.1 BTC is open.', SCREEN, READ, AGAIN))
  // Nothing open, nothing waiting.
  Object.assign(d.book, { main: flat, orders: [] })
  expect(await check(d)).toBe(reply('No open BTC position now, and no entry order waiting for your plan from 47,120.', READ, AGAIN))
  // A13: a second plan on the coin, the newest first, one line each.
  Object.assign(d.book, { main: LONG, orders: [STOP, TAKE] })
  await d.chart({ marks: [{ kind: 'plan', price: 46000, stop: 45000, take: 50000 }] })
  const two = await check(d)
  expect(two.split('\n')).toEqual([
    'Plan from 46,000: Your entry is 47,120; this plan says 46,000. Your stop rests at 45,235; this plan says 45,000. Your take profit rests at 49,005; this plan says 50,000.',
    'Plan from 47,120: Your BTC long matches this plan: entry 47,120, stop 45,235 for the whole position, take profit 49,005.',
    SCREEN,
    READ,
    AGAIN,
  ])
  // A third: two are checked, the last is counted.
  await d.chart({ marks: [{ kind: 'plan', price: 48000, stop: 47000, take: 50000 }] })
  const three = await check(d)
  expect(three).toMatch(/^Plan from 48,000: .*\nPlan from 46,000: .*\n1 more plan on BTC is not checked\.\n/)
  // A11: a short.
  await d.chart({ clear_marks: true, marks: [{ kind: 'plan', price: 47120, stop: 49005, take: 45235 }] })
  Object.assign(d.book, { main: stateOf([posRow('BTC', '-0.25', '47120.0', '52000.0')]), orders: [trigger('BTC', 'B', '49005', 'Stop Market'), trigger('BTC', 'B', '45235', 'Take Profit Market')] })
  const short = await check(d)
  expect(short).toBe(reply('Your BTC short matches your plan: entry 47,120, stop 49,005 for the whole position, take profit 45,235.', SCREEN, READ, AGAIN))
  expect(short).not.toMatch(/long/)
  // A12: Gold, read on the markets' dex, its rows with and without the prefix.
  await d.chart({ coin: 'Gold' })
  await d.chart({ marks: [{ kind: 'plan', price: 3790, stop: 3700, take: 3900 }] })
  Object.assign(d.book, { xyz: stateOf([posRow('xyz:GOLD', '1.5', '3790.0', '3300.0')]), orders: [trigger('GOLD', 'A', '3700', 'Stop Market'), trigger('xyz:GOLD', 'A', '3900', 'Take Profit Market')] })
  expect(await check(d, { dex: 'xyz' })).toBe(reply('Your Gold long matches your plan: entry 3,790.0, stop 3,700.0 for the whole position, take profit 3,900.0.', SCREEN, READ, AGAIN))
  expect(d.toasts.filter(t => /stop/.test(t))).toEqual([])
})

test('A16 and A17: no address, and practice: nothing is asked of Hyperliquid, by tool and typed', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { wallet: false })
  expect(await d.trades({ check: true })).toBe(NO_ADDRESS)
  expect(await d.type('check')).toBe(NO_ADDRESS)
  expect(await d.type('check size 0.25')).toBe(NO_ADDRESS)
  expect(d.asked()).toEqual([])
  isGood(NO_ADDRESS)
  expect(nextSuggestion(NO_ADDRESS)).toBe('set my Hyperliquid address for the Lab')
  await d.type(WALLET)
  // With a read of the position held, too.
  expect(await d.trades({ check: true })).toMatch(/matches your plan/)
  await d.chart({ replay: '20' })
  d.asked()
  const hidden = reply(PRACTICE_LINE, 'Next: /lab-chart practice off')
  expect(await d.trades({ check: true })).toBe(hidden)
  expect(await d.type('check')).toBe(hidden)
  // chart_read says nothing of the plan's check while the person practises, and the position waits too.
  const read = await d.read()
  expect(read).toMatch(/Bar replay is on/)
  expect(read).not.toMatch(/your plan|Resting orders|Your BTC long/)
  expect(d.asked().filter(b => b.type !== 'candleSnapshot')).toEqual([])
  isGood(hidden)
})

test('A18: a read that failed or cannot be read is said, never answered from the read held before', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  expect(await check(d)).toMatch(/matches your plan/)
  const failed = reply('Could not read your position from Hyperliquid just now.', AGAIN)
  d.book.orders = null
  expect(await check(d)).toBe(failed)
  Object.assign(d.book, { main: { error: 'busy' }, orders: [STOP, TAKE] })
  expect(await check(d)).toBe(failed)
  // The good read before it stays what the chart draws.
  expect(await d.read()).toMatch(/^Your BTC long: 0\.25 BTC from 47,120, /m)
})

test('A18b: a read that hangs: the typed check answers in 6 s and the tool in 8 s, before the engine gives up', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  const g = gate()
  d.book.hold = body => (body.includes('frontendOpenOrders') ? g.wait : undefined)
  const late = reply('Could not read your position from Hyperliquid in time.', AGAIN)
  for (const [ms, ask] of [
    [6_000, () => d.type('check')],
    [8_000, () => d.trades({ check: true })],
  ] as const) {
    let text = ''
    const p = ask().then(t => {
      text = t
    })
    await d.clock.advance(ms - 100)
    expect(text).toBe('')
    await d.clock.advance(100)
    // Said by now, not when the engine gives up on the hook.
    expect(text).toBe(late)
    await p
    isGood(text)
  }
  g.open()
})

test('A19: chart_read checks the read the desk holds while it is under 30 s old, else says its age, with one Next; it asks nothing', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  // Nothing held yet: no line, and no "matches".
  expect(await d.read()).not.toMatch(/your plan:|Read \d/)
  await d.trades({ check: true })
  d.asked()
  const fresh = await d.read()
  expect(fresh).toContain(`\n${MATCH}\n${SCREEN}\n${READ}\n`)
  expect(fresh.match(/^Next: .*$/gm)).toEqual([AGAIN])
  expect(d.asked()).toEqual([])
  // Hyperliquid stops answering: 45 s on, the read held is 45 s old.
  d.book.orders = null
  await d.clock.advance(45_000)
  d.asked()
  const old = await d.read()
  expect(old).toContain('\nRead 45 s ago: stop 45,235, take profit 49,005. A check reads it fresh.\n')
  expect(old).not.toMatch(/matches/)
  expect(old.match(/^Next: .*$/gm)).toEqual([AGAIN])
  expect(old).not.toMatch(banned)
  expect(d.asked()).toEqual([])
  // Over 2 minutes: the position is not said at all, and neither is the check.
  await d.clock.advance(90_000)
  expect(await d.read()).not.toMatch(/Your BTC long|Read \d+ (s|min) ago/)
  // The chart tool's own reply never carries the check.
  d.book.orders = [STOP, TAKE]
  await d.trades({ check: true })
  const chart = await d.chart({ coin: 'BTC' })
  expect(chart).toMatch(/^Your BTC long: /m)
  expect(chart).not.toMatch(/matches your plan|^Read 1/m)
})

test('chart_read when the no-stop notice and the check both speak: the notice first, then the check, and one Next', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  d.book.orders = [TAKE]
  await d.clock.advance(150_000)
  const notice = 'Your BTC long has no stop on Hyperliquid.'
  expect(d.toasts).toEqual([notice])
  const both = await d.read()
  // The position's own line says it, so the notice does not say it a second time (1.5.7); its Next stands.
  expect(both).toMatch(/^Your BTC long: .*No resting stop on it\./m)
  expect(both).not.toContain(notice)
  expect(both).toContain("\nNo resting stop on your BTC long. Your plan's stop is 45,235.\n")
  expect(both).toContain(`\n${B2}\n${AGAIN}\n`)
  expect(both.match(/^Next: .*$/gm)).toEqual([AGAIN])
  // It counts as said; from then on the check's own Next stands, the alert at the plan's stop.
  const later = await d.read()
  expect(later).not.toContain(notice)
  expect(later.match(/^Next: .*$/gm)).toEqual(['Next: /lab-alert BTC 45235'])
})

test('the position reply with a plan drawn: its resting orders, then the check on the same read, and one Next', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  const text = await d.trades({ position: true })
  const lines = text.split('\n')
  expect(d.asked().map(b => b.type)).toEqual(['clearinghouseState', 'frontendOpenOrders'])
  expect(lines[0]).toMatch(/^Your BTC long: 0\.25 BTC from 47,120, now 47,690 \(\+1\.2%, \+\$143\)\. Liquidation 41,200, 13\.6% away\. Your stop 45,235 · your take profit 49,005\. /)
  expect(lines.slice(1)).toEqual(['Resting orders: stop 45,235 for the whole position · take profit 49,005 for the whole position.', MATCH, SCREEN, READ, AGAIN, 'Market data: Hyperliquid public API'])
  // No stop: the Next is the check's own.
  d.book.orders = [TAKE]
  await d.clock.advance(31_000)
  const none = await d.trades({ position: true })
  expect(none.match(/^Next: .*$/gm)).toEqual(['Next: /lab-alert BTC 45235'])
  expect(none).toContain(`\n${B2}\nNext: `)
  // An answer that cannot be read: the last good read for two minutes, with its time; then said so, never "No open BTC
  // position …, no entry order waiting".
  d.book.main = { error: 'busy' }
  await d.clock.advance(31_000)
  expect(await d.trades({ position: true })).toMatch(/^Hyperliquid could not be read just now: this is from 14:02:\d\d UTC\.\nYour BTC long: 0\.25 BTC /)
  await d.clock.advance(120_000)
  expect(await d.trades({ position: true })).toBe('Could not read the position from Hyperliquid just now; try again in a minute.\nMarket data: Hyperliquid public API')
})

test('resting orders with no plan drawn (L2): every stop and take profit with its size, in the position reply, chart_read and chart', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false })
  const at = async (orders: unknown[]) => {
    d.book.orders = orders
    await d.clock.advance(31_000)
    return d.trades({ position: true })
  }
  const text = await at([sized('BTC', 'A', '45235', 'Stop Market', '0.25'), TAKE, limit('BTC', 'A', '50000', '0.1'), trigger('ETH', 'A', '3000', 'Stop Market')])
  const line = 'Resting orders: stop 45,235 for 0.25 BTC · take profit 49,005 for the whole position.'
  // The words, the resting orders, then the Next (1.5.7: the Next last, as everywhere).
  expect(text.split('\n').slice(1)).toEqual([line, 'Next: /lab-second-look long BTC here sets it against your own rules and the market now.', 'Market data: Hyperliquid public API'])
  expect(nextSuggestion(text)).toBe('/lab-second-look long BTC here')
  // chart_read and chart say it right after the position's words.
  for (const reply of [await d.read(), await d.chart({ coin: 'BTC' })]) expect(reply).toMatch(/^Your BTC long: .* orders\.\nResting orders: stop 45,235 for 0\.25 BTC · take profit 49,005 for the whole position\.$/m)
  // Five triggers on the closing side, every one named, the nearest to the entry first; one on the opening side is not listed.
  const five = await at([
    sized('BTC', 'A', '45235', 'Stop Market', '0.1'),
    sized('BTC', 'A', '44000', 'Stop Market', '0.05'),
    sized('BTC', 'A', '43000', 'Stop Market', '0.05'),
    sized('BTC', 'A', '42000', 'Stop Market', '0.05'),
    TAKE,
    sized('BTC', 'B', '48000', 'Stop Market', '0.3', { reduceOnly: false }),
  ])
  expect(five).toContain('\nResting orders: stop 45,235 for 0.1 BTC · take profit 49,005 for the whole position · stop 44,000 for 0.05 BTC · stop 43,000 for 0.05 BTC · stop 42,000 for 0.05 BTC.\n')
  expect(five).not.toMatch(/48,000/)
  // None on the closing side: no line, the words say it.
  const none = await at([])
  expect(none).toMatch(/No resting stop on it\./)
  expect(none).not.toMatch(/Resting orders/)
  // No position: as before.
  d.book.main = flat
  expect(await at([STOP])).toMatch(/^No open BTC position for 0x12ab…9f3c\. .*\nNext: \/lab-trades shows the trips closed in the last 90 days\.\nMarket data: Hyperliquid public API$/)
})

test('a stop that is not reduce-only: never "No resting stop" above a line that names one', LONG_RUN, async ($, on) => {
  // The sentence looked for is position.ts's own for a position with no orders at all: a change there fails here.
  const p = parsePosition(LONG, [], 'BTC')
  expect(p && ordersWords(p)).toBe(NO_STOP_WORDS)
  const d = await desk($, on, { plan: false })
  d.book.orders = [sized('BTC', 'A', '45235', 'Stop Market', '0.25', { reduceOnly: false }), TAKE]
  const text = await d.trades({ position: true })
  expect(text).toContain(` ${LOOSE_STOP_WORDS} Your take profit 49,005. `)
  expect(text).not.toContain(NO_STOP_WORDS)
  expect(text).toContain('\nResting orders: stop 45,235 for 0.25 BTC, not reduce-only: once the position closes it would open a short · take profit 49,005 for the whole position.\n')
  expect(text).not.toMatch(banned)
  const read = await d.read()
  expect(read).toContain(LOOSE_STOP_WORDS)
  expect(read).not.toContain(NO_STOP_WORDS)
  // With none at all, and with only the take profit, the old sentence.
  d.book.orders = [TAKE]
  await d.clock.advance(31_000)
  expect(await d.trades({ position: true })).toContain(` ${NO_STOP_WORDS} Your take profit 49,005. `)
})

/** An entry filled in three parts after the plan was drawn, and the same as Hyperliquid joins them for the trips. */
const PARTS = [fill(11, T0 + 1_000, '0.1', '0'), fill(12, T0 + 1_000, '0.1', '0.1'), fill(13, T0 + 3_000, '0.2', '0.2'), fill(30, T0 + 3_500, '1', '0', { coin: 'ETH' })]
const JOINED = [fill(11, T0 + 1_000, '0.2', '0'), fill(13, T0 + 3_000, '0.2', '0.2')]
const PARTS_LINE = 'Your entry filled in 3 parts, 0.4 BTC in all, the last at 14:02:13 UTC.'
const LONG_4 = stateOf([posRow('BTC', '0.4', '47120.0', '41200.0')])

test('the entry in parts (L1): read 1:1 since the plan was drawn, kept apart from the trips, and read on from the last fill', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  Object.assign(d.book, { main: LONG_4, fills: PARTS, joined: JOINED })
  await d.clock.advance(61_000)
  const trips = await d.type('')
  d.asked()
  const text = await d.trades({ check: true })
  expect(text.split('\n')).toEqual([MATCH, PARTS_LINE, SCREEN, 'Read 14:03:11 UTC.', AGAIN])
  isGood(text)
  // From the plan's own moment, one row per fill.
  expect(d.asked('userFillsByTime')).toEqual([{ type: 'userFillsByTime', user: WALLET, startTime: T0, endTime: T0 + 61_000, aggregateByTime: false }])
  // The trips are as they were: their rows are never mixed with the 1:1 ones, and are not read again for it.
  expect(await d.type('')).toBe(trips)
  expect(d.asked('userFillsByTime')).toEqual([])
  // An add: the next check reads on from the last fill, whose repeat is dropped.
  d.book.fills = [...PARTS, fill(14, T0 + 61_500, '0.1', '0.4')]
  d.book.main = stateOf([posRow('BTC', '0.5', '47120.0', '41200.0')])
  await d.clock.advance(1_000)
  d.asked()
  expect(await d.type('check')).toContain('\nYour entry filled in 4 parts, 0.5 BTC in all, the last at 14:03:11 UTC.\n')
  expect(d.asked('userFillsByTime').map(b => b.startTime)).toEqual([T0 + 3_500])
  // Fills that do not lead to the position as it is now say nothing of its parts.
  d.book.main = stateOf([posRow('BTC', '0.7', '47120.0', '41200.0')])
  expect(await d.type('check')).not.toMatch(/filled in/)
  // The address forgotten, or another one kept for a while: what was read of it goes, so the fills are read from the plan on.
  for (const gone of [() => d.type('off'), () => d.trades({ keep: false }), () => d.type(OTHER), () => d.trades({ keep: true, wallet: OTHER, notice: 'on' })]) {
    await gone()
    // Asked once without keeping it: from the plan on, each time.
    d.asked()
    for (let k = 0; k < 2; k++) expect(await d.trades({ check: true, wallet: WALLET })).toContain('was read once and not kept')
    expect(d.asked('userFillsByTime').map(b => b.startTime)).toEqual([T0, T0])
    await d.type(WALLET)
    d.asked()
    await d.type('check')
    expect(d.asked('userFillsByTime').map(b => b.startTime)).toEqual([T0])
  }
})

test('a position opened before the plan was drawn, or in one part: no line of parts', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  await d.clock.advance(10_000)
  Object.assign(d.book, { main: LONG_4, fills: [fill(12, T0 - 60_000, '0.1', '0.1'), fill(13, T0 + 3_000, '0.2', '0.2')] })
  expect(await d.trades({ check: true })).not.toMatch(/filled in/)
  await d.type('off')
  await d.type(WALLET)
  d.book.fills = [fill(21, T0 + 4_000, '0.4', '0')]
  expect(await d.trades({ check: true })).toContain(`${MATCH}\n${SCREEN}`)
})

test('a slow fills read never holds the check: the typed reply comes inside 6 s without its parts and without a word on it; the next one has them', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  Object.assign(d.book, { main: LONG_4, fills: PARTS })
  await d.clock.advance(4_000)
  const g = gate()
  d.book.hold = body => (body.includes('"aggregateByTime":false') ? g.wait : undefined)
  let text = ''
  const p = d.type('check').then(t => {
    text = t
  })
  await d.clock.advance(5_900)
  expect(text).toBe('')
  await d.clock.advance(100)
  await p
  expect(text.split('\n')).toEqual([MATCH, SCREEN, 'Read 14:02:14 UTC.', AGAIN])
  // It comes a second later: the next check has it, though Hyperliquid is slow again.
  await d.clock.advance(1_000)
  g.open()
  await d.clock.advance(100)
  const again = gate()
  d.book.hold = body => (body.includes('"aggregateByTime":false') ? again.wait : undefined)
  const q = d.type('check').then(t => {
    text = t
  })
  await d.clock.advance(6_000)
  await q
  expect(text).toContain(`\n${PARTS_LINE}\n`)
  again.open()
  // A fills read that fails: the check without it, at once.
  d.book.hold = body => (body.includes('"aggregateByTime":false') ? Promise.reject(new Error('down')) : undefined)
  expect(await d.trades({ check: true })).toMatch(/matches your plan/)
})

test('with no plan drawn the check says the position as it is: the no-stop notice sends the member here', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false })
  const ask = 'Next: ask Claude "help me draw my plan for BTC: entry, stop and take profit"'
  d.book.orders = [TAKE]
  const none = await check(d)
  expect(none.split('\n').map(l => l.slice(0, 40))).toEqual([
    'No plan drawn on BTC yet, so there is nothing to compare.',
    'Your BTC long: 0.25 BTC from 47,120, now 47,690',
    'Resting orders: take profit 49,005 for the whole position.',
    READ,
    CLOSES,
    ask,
  ].map(l => l.slice(0, 40)))
  expect(none).toContain(NO_STOP_WORDS)
  d.book.orders = [STOP, TAKE]
  expect(await check(d)).not.toContain(CLOSES)
  // No position on the chart's coin: the ones that are open, and which of them has no stop.
  Object.assign(d.book, { main: stateOf([posRow('ETH', '2', '3100.0', null)]), orders: [] })
  expect(await check(d)).toMatch(/\nNo open BTC position for 0x12ab…9f3c\. Open now: ETH long\. .*\nYour ETH long has no stop on Hyperliquid\.\nRead 14:02:10 UTC\.\n/)
  // Told by the notice, that one is the position checked.
  await d.clock.advance(150_000)
  expect(d.toasts).toContain('Your ETH long has no stop on Hyperliquid.')
  const eth = await d.type('check')
  expect(eth).toMatch(/^No plan drawn on ETH yet, so there is nothing to compare\.\nYour ETH long: 2 ETH from 3,100\.0, .*No resting stop on it\./)
  expect(eth).toMatch(/Next: ask Claude "help me draw my plan for ETH: entry, stop and take profit"$/)
})

test('which plan is checked: the one on the chart\'s coin, else the newest, with the coin named; other positions with no stop are said too', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  await d.chart({ coin: 'SOL' })
  expect(await check(d)).toBe(reply('Your plan is on BTC; the chart shows SOL.', MATCH, SCREEN, READ, AGAIN))
  // chart_read is about the chart's coin alone: nothing of BTC's plan there.
  expect(await d.read()).not.toMatch(/\bplan\b.*position|no entry order waiting|matches/)
  d.book.main = stateOf([posRow('BTC', '0.25', '47120.0', '41200.0'), posRow('ETH', '2', '3100.0', null)])
  expect(await check(d)).toBe(reply('Your plan is on BTC; the chart shows SOL.', MATCH, SCREEN, 'Your ETH long has no stop on Hyperliquid.', READ, AGAIN))
  // The notice turned off: the check stays with the plan.
  await d.type('notice off')
  expect(await check(d)).not.toMatch(/ETH/)
  // A plan on the chart's coin comes first, though BTC's is as new.
  await d.chart({ coin: 'ETH' })
  await d.chart({ marks: [{ kind: 'plan', price: 3100, stop: 3000, take: 3300 }] })
  await d.chart({ coin: 'BTC' })
  expect(await check(d)).toBe(reply(MATCH, SCREEN, READ, AGAIN))
  await d.chart({ coin: 'SOL' })
  expect(await check(d)).toMatch(/^Your plan is on ETH; the chart shows SOL\.\nNo resting stop on your ETH long\. Your plan's stop is 3,000\.0\./)
})

const GOLD = posRow('xyz:GOLD', '1.5', '3790.0', '3300.0')
const ON_GOLD = 'Your plan is on BTC; the chart shows Gold.'
const LATER = 'Read 14:05:30 UTC.'
/** The plan on BTC, a long on Gold with no stop, the Gold chart open: 200 s on the no-stop notice has said so. */
async function goldDesk(...args: Parameters<typeof desk>): Promise<Desk> {
  const d = await desk(...args)
  await d.chart({ coin: 'Gold' })
  d.book.xyz = stateOf([GOLD])
  await d.trades({ position: true })
  await d.clock.advance(200_000)
  expect(d.toasts).toEqual(['Your Gold long has no stop on Hyperliquid.'])
  return d
}

test('the notice about Gold with the plan on BTC: the check it sends to reads Gold too, and says what rests there now', LONG_RUN, async ($, on) => {
  const d = await goldDesk($, on)
  expect(await check(d, { far: 'xyz' })).toBe(reply(ON_GOLD, MATCH, SCREEN, 'Your Gold long has no stop on Hyperliquid.', LATER, AGAIN))
  // One that is not reduce-only, in the notice's words.
  d.book.orders = [STOP, TAKE, sized('xyz:GOLD', 'A', '3700', 'Stop Market', '1.5', { reduceOnly: false })]
  expect(await check(d, { far: 'xyz' })).toBe(reply(ON_GOLD, MATCH, SCREEN, "Your Gold long's stop at 3,700.0 is not reduce-only: once the position closes it would open a short.", LATER, AGAIN))
  // A stop put on it a moment ago, though the watch has not seen it: nothing more to say of Gold.
  d.book.orders = [STOP, TAKE, sized('xyz:GOLD', 'A', '3700', 'Stop Market', '1.5')]
  expect(await check(d, { far: 'xyz' })).toBe(reply(ON_GOLD, MATCH, SCREEN, LATER, AGAIN))
  // Once the watch has seen that stop, a check does not read the markets.
  await d.clock.advance(31_000)
  expect(await check(d)).not.toMatch(/Gold long/)
  // The stop gone, as the watch sees; then the position closed a moment ago: read, and nothing to say of it.
  d.book.orders = [STOP, TAKE]
  await d.clock.advance(31_000)
  expect(await check(d, { far: 'xyz' })).toContain('\nYour Gold long has no stop on Hyperliquid.\n')
  d.book.xyz = flat
  expect(await check(d, { far: 'xyz' })).not.toMatch(/Gold long/)
  // Out of five reads in a row, the watch follows it no more: a check does not read the markets.
  await d.clock.advance(91_000)
  expect(await check(d)).not.toMatch(/Gold long/)
})

test('the other way round: the plan on Gold, a BTC long with no stop; and with no plan drawn at all', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false })
  d.book.orders = [TAKE]
  await d.chart({ coin: 'Gold' })
  await d.chart({ marks: [{ kind: 'plan', price: 3790, stop: 3700, take: 3900 }] })
  await d.clock.advance(150_000)
  expect(d.toasts).toEqual(['Your BTC long has no stop on Hyperliquid.'])
  expect(await check(d, { dex: 'xyz', far: '' })).toBe(reply('No open Gold position now, and no entry order waiting for your plan from 3,790.0.', 'Your BTC long has no stop on Hyperliquid.', 'Read 14:04:40 UTC.', AGAIN))
  // No plan, both with no stop: the one on the chart's coin is said as it is, the other is named, with what closes a trade.
  d.book.xyz = stateOf([GOLD])
  await d.clock.advance(31_000)
  await d.chart({ clear_marks: true })
  const none = await check(d, { dex: 'xyz', far: '' })
  expect(none).toMatch(/^No plan drawn on Gold yet, so there is nothing to compare\.\nYour Gold long: 1\.5 Gold from 3,790\.0, .*No resting stop on it\./)
  expect(none).toContain(`\nYour BTC long has no stop on Hyperliquid.\nRead 14:05:11 UTC.\n${CLOSES}\nNext: ask Claude `)
})

test('the other dex late, failed or not readable: said so, never taken from what the watch read; the typed check still answers in 6 s, the tool in 8 s', LONG_RUN, async ($, on) => {
  const d = await goldDesk($, on)
  const unread = reply(ON_GOLD, MATCH, SCREEN, 'Could not read your Gold long just now.', LATER, AGAIN)
  d.book.hold = body => (body.includes('"dex":"xyz"') ? Promise.reject(new Error('down')) : undefined)
  expect(await check(d, { far: 'xyz' })).toBe(unread)
  d.book.hold = null
  d.book.xyz = { error: 'busy' }
  expect(await check(d, { far: 'xyz' })).toBe(unread)
  d.book.xyz = stateOf([GOLD])
  const g = gate()
  d.book.hold = body => (body.includes('"dex":"xyz"') ? g.wait : undefined)
  for (const [ms, ask, read] of [
    [6_000, () => d.type('check'), LATER],
    [8_000, () => d.trades({ check: true }), 'Read 14:05:36 UTC.'],
  ] as const) {
    let text = ''
    const p = ask().then(t => {
      text = t
    })
    await d.clock.advance(ms - 100)
    expect(text).toBe('')
    await d.clock.advance(100)
    expect(text).toBe(unread.replace(LATER, read))
    await p
  }
  // The address changed while only that read was still out: nothing of the old one is said.
  let text = ''
  const p = d.trades({ check: true }).then(t => {
    text = t
  })
  await d.clock.advance(100)
  await d.type(OTHER)
  g.open()
  await d.clock.advance(100)
  await p
  expect(text).toBe(reply('Could not read your position from Hyperliquid just now.', AGAIN))
})

test('several positions with no stop, here and on the markets: each named, the chart\'s coin first, then the biggest; more than three as one line', LONG_RUN, async ($, on) => {
  const d = await goldDesk($, on)
  const [btc, eth, sol, hype] = [posRow('BTC', '0.25', '47120.0', '41200.0'), posRow('ETH', '2', '3100.0', null), posRow('SOL', '10', '180.0', null), posRow('HYPE', '1', '30.0', null)]
  const bare = (name: string) => `Your ${name} long has no stop on Hyperliquid.`
  d.book.main = stateOf([sol, btc, eth])
  expect(await check(d, { far: 'xyz' })).toContain(`\n${bare('Gold')} ${bare('ETH')} ${bare('SOL')}\nRead `)
  await d.chart({ coin: 'BTC' })
  expect(await check(d, { far: 'xyz' })).toContain(`\n${bare('ETH')} ${bare('Gold')} ${bare('SOL')}\nRead `)
  d.book.main = stateOf([hype, sol, btc, eth])
  expect(await check(d, { far: 'xyz' })).toContain('\nYour ETH long and 3 more have no stop on Hyperliquid.\nRead ')
  // Not read again: three are named, the rest counted.
  d.book.main = LONG
  d.book.xyz = stateOf([posRow('xyz:TSLA', '1', '300.0', null), posRow('xyz:NVDA', '1', '180.0', null), GOLD, posRow('xyz:SILVER', '1', '50.0', null)])
  await d.clock.advance(31_000)
  d.book.hold = body => (body.includes('"dex":"xyz"') ? Promise.reject(new Error('down')) : undefined)
  expect(await check(d, { far: 'xyz' })).toContain('\nCould not read your Gold long, TSLA long, NVDA long and 1 more just now.\nRead ')
})

test('the notice turned off in an earlier session: the first check after a start names no other position', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { store: { stopNotice: false } })
  d.book.main = stateOf([posRow('BTC', '0.25', '47120.0', '41200.0'), posRow('ETH', '2', '3100.0', null)])
  expect(await check(d)).toBe(reply(MATCH, SCREEN, READ, AGAIN))
  const off = 'The no-stop notice is off. /lab-trades notice on turns it back on.\nNext: /lab-trades notice on'
  expect(await d.type('notice')).toBe(off)
  expect(await d.trades({ notice: 'show' })).toBe(off)
})

test('orders that cannot be read: chart_read and chart say nothing of a stop, as the position reply', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false })
  await d.trades({ position: true })
  expect(await d.read()).toMatch(/^Your BTC long: /m)
  d.book.orders = { error: 'busy' } as never
  await d.clock.advance(31_000)
  // Two minutes on the last good read, with its time (1.5.7); then nothing of a stop.
  for (const text of [await d.read(), await d.chart({ coin: 'BTC' })]) expect(text).toMatch(/^Hyperliquid could not be read just now: this is from 14:0\d:\d\d UTC\.\nYour BTC long: /m)
  await d.clock.advance(120_000)
  for (const text of [await d.read(), await d.chart({ coin: 'BTC' })]) expect(text).not.toMatch(/No resting stop|Your BTC long/)
  expect(await d.trades({ position: true })).toMatch(/^Could not read the position from Hyperliquid just now/)
})

test('the size typed: coins, with or without the coin\'s name; anything else is answered with what the size is', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  expect(await d.type('check size 0.25 BTC')).toBe(await d.type('CHECK SIZE 0.25'))
  expect(await d.type('check size 1,000')).toMatch(/^Your position is 0\.25 BTC; your plan says 1,000 BTC\.\n/)
  d.asked()
  const units = reply("Give your plan's size in coins: 0.25 means 0.25 BTC.", AGAIN)
  for (const bad of ['check size $1000', 'check size 1000 usd', 'check size 0,25', 'check size 1,5', 'check size 0', 'check size big', 'check size 2 ETH']) expect(await d.type(bad)).toBe(units)
  for (const bad of [0, -1, NaN]) expect(await d.trades({ check: true, size: bad })).toBe(units)
  const how = reply("/lab-trades check reads your position now and compares it with your plan. With the plan's size, in coins: /lab-trades check size 0.25.", AGAIN)
  for (const bad of ['check size', 'check now', 'check 0.25']) expect(await d.type(bad)).toBe(how)
  expect(d.asked()).toEqual([])
  isGood(units)
  isGood(how)
})

test('another address is checked once and not kept; the kept one\'s fresh read is the chart\'s from then on', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  const once = await d.trades({ check: true, wallet: OTHER })
  const note = '(0xcdcd…cdcd was read once and not kept; their own address stays 0x12ab…9f3c.)'
  // Under the read it speaks of, so the Next stays last.
  expect(once).toBe(reply(MATCH, SCREEN, READ, note, AGAIN))
  isGood(once)
  expect(d.asked().every(b => b.user === OTHER)).toBe(true)
  expect(await d.read()).not.toMatch(/Your BTC long/)
  // With no stop, what closes a trade stays right before the Next.
  d.book.orders = [TAKE]
  expect(await d.trades({ check: true, wallet: OTHER })).toBe(reply("No resting stop on your BTC long. Your plan's stop is 45,235.", SCREEN, READ, note, B2, 'Next: /lab-alert BTC 45235'))
  // Its other positions are not named: the notice is about the kept address.
  d.book.main = stateOf([posRow('BTC', '0.25', '47120.0', '41200.0'), posRow('ETH', '2', '3100.0', null)])
  expect(await d.trades({ check: true, wallet: OTHER })).not.toMatch(/ETH/)
  d.book.main = LONG
  // Nothing was read: no word of a read.
  d.book.orders = null
  expect(await d.trades({ check: true, wallet: OTHER })).toBe(reply('Could not read your position from Hyperliquid just now.', AGAIN))
  d.book.orders = [STOP, TAKE]
  await d.trades({ check: true })
  d.asked()
  expect(await d.read()).toMatch(/^Your BTC long: 0\.25 BTC from 47,120, /m)
  expect(await d.trades({ position: true })).toMatch(/^Your BTC long/)
  expect(d.asked()).toEqual([])
  // keep and check in one call.
  await d.type('off')
  expect(await d.trades({ wallet: WALLET, keep: true, check: true })).toMatch(/^Kept 0x12ab…9f3c on this PC; it is never sent to DaviddTech\.\nYour BTC long matches your plan: /)
})

test('a good check ends "Position not read since"; a check of another address does not', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  await d.clock.advance(31_000)
  d.book.orders = null
  await d.clock.advance(120_000)
  const unread = /^Position not read since 14:02 UTC: Hyperliquid did not answer\.$/m
  expect(await d.read()).toMatch(unread)
  d.book.orders = [STOP, TAKE]
  expect(await d.trades({ check: true, wallet: OTHER })).toMatch(/matches your plan/)
  expect(await d.read()).toMatch(unread)
  await d.trades({ check: true })
  expect(await d.read()).not.toMatch(/Position not read/)
})

test('the address forgotten, or another one set, while the check reads: nothing of the old one is said or kept', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  for (const [args, says] of [
    [OTHER, reply('Could not read your position from Hyperliquid just now.', AGAIN)],
    ['off', NO_ADDRESS],
  ] as const) {
    const g = gate()
    d.book.hold = body => (body.includes('frontendOpenOrders') ? g.wait : undefined)
    let text = ''
    const p = d.trades({ check: true }).then(t => {
      text = t
    })
    await d.clock.advance(100)
    await d.type(args)
    g.open()
    d.book.hold = null
    await d.clock.advance(100)
    await p
    expect(text).toBe(says)
    expect(await d.read()).not.toMatch(/Your BTC long/)
  }
})

test('the no-stop notice turned off and on, by the tool and typed: the choice is kept and the reads stop and start', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { chart: false, plan: false })
  const off = 'No-stop notice off. /lab-trades notice on turns it back on.\nNext: /lab-trades notice on'
  const back = 'No-stop notice on: the desk tells you once when a position of yours has no stop on Hyperliquid. /lab-trades notice off stops it.\nNext: /lab-trades check'
  // With the bell's trades off too: each switch silences only its own voice, the reads go on for the others (1.5.7).
  d.store.set('bellOff', ['trades'])
  const reads = async () => {
    d.asked()
    await d.clock.advance(61_000)
    return d.asked('clearinghouseState').filter(b => b.dex === undefined).length
  }
  expect(await reads()).toBe(6)
  for (const set of [(x: 'on' | 'off') => d.trades({ notice: x }), (x: 'on' | 'off') => d.type(`notice ${x}`)]) {
    expect(await set('off')).toBe(off)
    expect(d.store.get('stopNotice')).toBe(false)
    expect(await reads()).toBe(0)
    for (const shown of [await d.type('notice'), await d.trades({ notice: 'show' })]) expect(shown).toBe('The no-stop notice is off. /lab-trades notice on turns it back on.\nNext: /lab-trades notice on')
    expect(d.store.get('stopNotice')).toBe(false)
    expect(await set('on')).toBe(back)
    expect(d.store.get('stopNotice')).toBe(true)
    expect(await reads()).toBe(6)
    for (const shown of [await d.type('notice'), await d.trades({ notice: 'show' })]) expect(shown).toBe('The no-stop notice is on. /lab-trades notice off stops it.\nNext: /lab-trades check')
  }
  // With no address it is kept all the same, and says how to set one.
  await d.type('off')
  expect(await d.trades({ notice: 'off' })).toBe(off)
  expect(await d.type('notice on')).toMatch(/No address set yet\.\nNext: ask Claude "set my Hyperliquid address for the Lab"$/)
})

test('the notice asked together with something else: its own line first, then the rest, with one Next; a size alone is a check', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  const [isOff, isOn] = ['No-stop notice off. /lab-trades notice on turns it back on.', 'No-stop notice on: the desk tells you once when a position of yours has no stop on Hyperliquid. /lab-trades notice off stops it.']
  d.book.main = stateOf([posRow('BTC', '0.25', '47120.0', '41200.0'), posRow('ETH', '2', '3100.0', null)])
  const off = await d.trades({ notice: 'off', check: true })
  expect(off).toBe(reply(isOff, MATCH, SCREEN, READ, AGAIN))
  expect(d.store.get('stopNotice')).toBe(false)
  const back = await d.trades({ notice: 'on', check: true, size: 0.25 })
  expect(back).toBe(reply(isOn, MATCH.replace('47,120, stop', '47,120, 0.25 BTC, stop'), SCREEN, 'Your ETH long has no stop on Hyperliquid.', READ, AGAIN))
  expect(d.store.get('stopNotice')).toBe(true)
  for (const text of [off, back]) isGood(text)
  // The position, the review and the last days too.
  const position = await d.trades({ position: true })
  expect(await d.trades({ notice: 'show', position: true })).toBe(`The no-stop notice is on. /lab-trades notice off stops it.\n${position}`)
  for (const more of [{ review: true }, { days: 7 }]) expect(await d.trades({ notice: 'on', ...more })).toBe(`${isOn}\n${await d.trades(more)}`)
  // A size is the plan's: given alone it is a check; with check false, or none given, the trips as before.
  expect(await d.trades({ size: 0.25 })).toBe(await d.trades({ check: true, size: 0.25 }))
  expect(await d.trades({ size: 0.25, check: false })).toBe(await d.trades({}))
  expect(await d.trades({ size: 0 })).toBe(await d.trades({}))
  // No address: said once.
  await d.type('off')
  expect(await d.trades({ notice: 'on', check: true })).toBe(await d.trades({ notice: 'on' }))
  expect(await d.trades({ notice: 'off', check: true })).toBe(reply(isOff, NO_ADDRESS))
})

test('chart_trades in words: check, size and notice as fields, what closes a trade, and no banned word', () => {
  expect(TRADES_TOOL.description).toContain('A plan or an alert closes nothing; orders resting on the exchange do. check reads them back.')
  const p = TRADES_TOOL.inputSchema.properties
  expect(p.size.description).toMatch(/in coins, e\.g\. 0\.25 for 0\.25 BTC/)
  expect(p.notice.enum).toEqual(['on', 'off', 'show'])
  expect(`${TRADES_TOOL.description} ${JSON.stringify(p)} ${TRADES_TOOL.searchHint}`).not.toMatch(banned)
  expect(TRADES_TOOL.searchHint.length).toBeLessThanOrEqual(256)
})
