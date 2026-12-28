// 1.5.6 B7: the no-stop notice. While a public address is kept, the desk reads its open positions and resting orders
// with a chart open or not, and says once per position that no stop rests on it, or that one is not reduce-only: a toast, a notification and the next chart_read. Silent in practice, off with /lab-trades notice off,
// and never after a read that failed (that is "Position not read since", B4). Read-only: two public reads, nothing else.
// 1.5.7: one reader for the list of open trades, the notice and the bell: the positions every 10 s, the pair every 30 s
// (tests/open_reads.test.tsx has the rest of it).

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, READ_TOOL_NAME, TRADES_TOOL_NAME, noticeSet } from '../hooks/register'
import { READS_IN_ROW, dueNotices, noticeSetText, noticeText, openNow, seenAfter, toldAfter, toldFrom, toldId, toldMerged, toldWith } from '../hooks/stopnotice'
import type { OpenNow, Seen, Told } from '../hooks/stopnotice'
import { NOW, PANE, engine, everyFake, typed } from './fixtures'
import type { WorldOptions } from './fixtures'
import { START, WALLET, banned, gate, memStore, posRow, said, stateOf, stopRow } from './fixtures-r2'

const HALF = 30_000
const MIN = 60_000
const NO_STOP = 'Your BTC long has no stop on Hyperliquid.'
/** What the notice says in chart_read. */
const SAID = /(has|have) no stop on|resting stop/

/** The wallet's rows on the main dex and the markets' dex, changed by the test as it goes; null: Hyperliquid answers 503. */
type Book = { main: { pos: unknown[]; orders: unknown[] } | null; xyz: { pos: unknown[]; orders: unknown[] } }

const book = (pos: unknown[], orders: unknown[] = []): Book => ({ main: { pos, orders }, xyz: { pos: [], orders: [] } })
const answers = (b: Book): Pick<WorldOptions, 'position' | 'orders'> => ({
  position: (user, dex) => (user !== WALLET ? stateOf([]) : dex === 'xyz' ? stateOf(b.xyz.pos as Record<string, unknown>[]) : b.main === null ? null : stateOf(b.main.pos as Record<string, unknown>[])),
  orders: (user, dex) => (user !== WALLET ? [] : dex === 'xyz' ? b.xyz.orders : b.main === null ? null : b.main.orders),
})

/** A desk with the address kept from an earlier session (no chart, no alert), its watch due every 10 s. `reads`: the positions and the orders asked for, on the main dex or the markets'. */
async function deskOf($: Engine, on: On, b: Book, more: WorldOptions = {}, kept: Record<string, unknown> = {}) {
  const w = engine(on, { ...answers(b), now: () => clock.now(), ...more })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on, { tvWallet: WALLET, ...kept })
  const s = said(on)
  await $.session.start(START)
  const reads = (dex?: string) => ['clearinghouseState', 'frontendOpenOrders'].map(t => w.requests.filter(r => r.includes(`"${t}"`) && r.includes('"dex"') === (dex !== undefined)).length)
  const readTool = async () => String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)
  return { w, clock, store, s, reads, readTool }
}

// ---- the rule by itself ----------------------------------------------------------------------------------------------

test('pure: what rests on each open position: none, a stop, or one that is not reduce-only; an answer that cannot be read is null', () => {
  const state = stateOf([posRow('BTC', '0.25', '47120.0'), posRow('ETH', '-2.0', '3100.0'), posRow('SOL', '10', '180')])
  const orders = [stopRow('ETH', 'B', '3300'), stopRow('SOL', 'A', '150', false), stopRow('SOL', 'A', '170', false), stopRow('SOL', 'A', '160'), stopRow('BTC', 'B', '50000'), { ...stopRow('BTC', 'A', '49000'), orderType: 'Take Profit Market' }]
  const now = openNow(WALLET, '', state, orders, () => null) as OpenNow[]
  expect(now.map(p => [p.coin, p.side, p.found, p.stops])).toEqual([
    // A take profit, and a stop on the opening side, are no stop.
    ['BTC', 'long', 'none', []],
    ['ETH', 'short', 'ok', []],
    // The nearest to the entry first; the reduce-only one beside them is not named.
    ['SOL', 'long', 'loose', [170, 150]],
  ])
  // A market's rows come from its own dex, with or without the prefix.
  expect(openNow(WALLET, 'xyz', stateOf([posRow('GOLD', '1', '3800')]), [stopRow('xyz:GOLD', 'A', '3700')], () => null)?.map(p => [p.coin, p.found])).toEqual([['xyz:GOLD', 'ok']])
  for (const [st, or] of [[[], []], [state, null], [state, { error: 'x' }], [null, []], ['down', []]] as const) expect(openNow(WALLET, '', st, or, () => null)).toBeNull()
  expect(openNow(WALLET, '', stateOf([]), [], () => null)).toEqual([])
})

test('pure: the words, one text however many positions there are', () => {
  const p = (coin: string, side: 'long' | 'short', found: OpenNow['found'], stops: number[] = []): OpenNow => ({ key: `${WALLET}|${coin}|${side}`, coin, side, size: 1, entry: 100, found, stops })
  expect(noticeText([p('BTC', 'long', 'none')])).toBe(NO_STOP)
  expect(noticeText([p('BTC', 'long', 'none'), p('ETH', 'short', 'none'), p('xyz:GOLD', 'long', 'none')])).toBe('Your BTC long and 2 more have no stop on Hyperliquid.')
  expect(noticeText([p('xyz:GOLD', 'short', 'none')])).toBe('Your Gold short has no stop on Hyperliquid.')
  expect(noticeText([p('BTC', 'long', 'loose', [45_235])])).toBe("Your BTC long's stop at 45,235 is not reduce-only: once the position closes it would open a short.")
  expect(noticeText([p('ETH', 'short', 'loose', [3300, 3400])])).toBe("Your ETH short's stops at 3,300.0 and 3,400.0 are not reduce-only: once the position closes they would open a long.")
  expect(noticeText([p('SOL', 'long', 'none'), p('BTC', 'long', 'loose', [45_235]), p('ETH', 'long', 'loose', [3000])])).toBe("Your SOL long has no stop on Hyperliquid. Your BTC long's stop at 45,235 is not reduce-only: once the position closes it would open a short. 1 more of your positions has a stop like that.")
  expect(noticeText([])).toBe('')
  expect(noticeSetText(false, true)).toBe('No-stop notice off. /lab-trades notice on turns it back on.\nNext: /lab-trades notice on')
  expect(noticeSetText(true, true)).toBe('No-stop notice on: the desk tells you once when a position of yours has no stop on Hyperliquid. /lab-trades notice off stops it.\nNext: /lab-trades check')
  expect(noticeSetText(true, false)).toMatch(/No address set yet\.\nNext: ask Claude "set my Hyperliquid address for the Lab"$/)
  for (const t of [noticeText([p('BTC', 'long', 'loose', [1, 2, 3, 4, 5])]), noticeSetText(true, false), noticeSetText(false, true)]) expect(t).not.toMatch(banned)
})

test('pure: due only after 2 minutes and two reads in a row that found the same; one the desk cannot follow for a moment starts the row again', () => {
  const row: OpenNow = { key: 'k', coin: 'BTC', side: 'long', size: 1, entry: 100, found: 'none', stops: [] }
  let seen: Seen[] = []
  const at = (ms: number, r: OpenNow[] = [row]) => (seen = seenAfter(seen, '', r, NOW + ms))
  at(0)
  at(HALF)
  expect(seen[0]?.inRow).toBe(READS_IN_ROW)
  expect(dueNotices(seen, [])).toEqual([])
  at(2 * MIN - 1)
  expect(dueNotices(seen, [])).toEqual([])
  at(2 * MIN)
  expect(dueNotices(seen, []).map(p => p.coin)).toEqual(['BTC'])
  // Its row could not be read, or it was gone from one read.
  seen = seenAfter(seen, '', [], NOW + 2 * MIN, () => true)
  expect(dueNotices(seen, [])).toEqual([])
  at(3 * MIN)
  expect(dueNotices(seen, [])).toEqual([])
  at(3 * MIN + HALF)
  expect(dueNotices(seen, [])).toHaveLength(1)
  // Told once; the other kind of notice on the same position is its own.
  const told = toldWith([], seen)
  expect(dueNotices(seen, told)).toEqual([])
  at(4 * MIN, [{ ...row, found: 'loose', stops: [90] }])
  at(4 * MIN + HALF, [{ ...row, found: 'loose', stops: [90] }])
  expect(dueNotices(seen, told).map(p => p.found)).toEqual(['loose'])
  // The biggest position first.
  const two = [{ ...row, key: 'a', coin: 'ETH', size: 1, entry: 3000 }, { ...row, key: 'b', coin: 'BTC', size: 0.25, entry: 47_120 }]
  let both = seenAfter([], '', two, NOW)
  both = seenAfter(both, '', two, NOW + 2 * MIN)
  expect(dueNotices(both, []).map(p => p.coin)).toEqual(['BTC', 'ETH'])
})

test('pure: a told position stays told through an add and a partial close; closed and opened again it is a new one', () => {
  const row = (size: number, entry: number): OpenNow => ({ key: 'k', coin: 'BTC', side: 'long', size, entry, found: 'none', stops: [] })
  const first = seenAfter([], '', [row(1, 100)], NOW)
  const told = toldWith([], first)
  const id = toldId({ key: 'k', entry: 100 })
  expect(told).toEqual([{ id, dex: '', kinds: ['none'], row: `nostop:${id}` }])
  const part = seenAfter(first, '', [row(0.5, 100)], NOW + HALF)
  expect(toldAfter(told, first, part, '')).toEqual(told)
  const added = seenAfter(part, '', [row(2, 110)], NOW + MIN)
  const moved = toldAfter(told, part, added, '')
  expect(moved.map(t => t.id)).toEqual([toldId({ key: 'k', entry: 110 })])
  // The bell's row keeps the name of the first notice.
  expect(moved.map(t => t.row)).toEqual([`nostop:${id}`])
  expect(added[0]?.firstAt).toBe(NOW)
  // Closed and opened again with less size and another entry, between two reads.
  const again = seenAfter(added, '', [row(1, 120)], NOW + 2 * MIN)
  expect(again[0]?.firstAt).toBe(NOW + 2 * MIN)
  expect(toldAfter(moved, added, again, '')).toEqual([])
  // Gone from a read; those of the other dex stay.
  const gold: Told = { id: 'z', dex: 'xyz', kinds: ['none'] }
  expect(toldAfter([...moved, gold], added, [], '')).toEqual([gold])
  // A new session knows the position by its entry alone.
  expect(toldAfter(moved, [], seenAfter([], '', [row(2, 110)], NOW), '')).toEqual(moved)
  expect(toldFrom([{ id: 'a', dex: '', kinds: ['none', 'x'] }, { id: 'b' }, null, 'c', { id: 'd', dex: '', kinds: [] }])).toEqual([{ id: 'a', dex: '', kinds: ['none'] }])
  expect(toldFrom('junk')).toEqual([])
  expect(toldMerged([{ id: 'a', dex: '', kinds: ['none'] }], [{ id: 'a', dex: '', kinds: ['none', 'loose'] }, gold])).toEqual([{ id: 'a', dex: '', kinds: ['none', 'loose'] }, gold])
})

// ---- on the desk -------------------------------------------------------------------------------------------------------

test('B7-1: with no chart open, nothing before 2 minutes, then one toast, one notification and the next chart_read; the store keeps no position', { timeoutMs: 60_000 }, async ($, on) => {
  const { clock, store, s, readTool } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')]))
  await clock.advance(MIN)
  await clock.advance(MIN)
  expect(s.toasts).toEqual([])
  expect(await readTool()).not.toMatch(SAID)
  await clock.advance(MIN)
  expect(s.toasts).toEqual([NO_STOP])
  expect(s.stays).toEqual([15_000])
  expect(s.notes).toEqual([NO_STOP])
  const lines = (await readTool()).split('\n')
  expect(lines).toContain(NO_STOP)
  expect(lines.filter(l => l.startsWith('Next: '))).toEqual(['Next: /lab-trades check'])
  expect(await readTool()).not.toMatch(SAID)
  for (let k = 0; k < 20; k++) await clock.advance(HALF)
  expect([s.toasts.length, s.notes.length]).toEqual([1, 1])
  // Told, as a fingerprint only: no address, coin, size or price of the position.
  const kept = JSON.stringify(store.get('noStopTold'))
  expect(kept).toMatch(/^\[\{"id":"([0-9a-z]+)","dex":"","kinds":\["none"\],"row":"nostop:\1"\}\]$/)
  expect([...store.entries()].filter(([k]) => k !== 'tvWallet').map(([, v]) => JSON.stringify(v)).join(' ')).not.toMatch(/0x12ab|95000|entryPx|assetPositions/)
})

test('B7-1: the address set now starts the watch; its reply reads no position by itself', { timeoutMs: 60_000 }, async ($, on) => {
  const b = book([posRow('BTC', '0.25', '95000.0')])
  const w = engine(on, { ...answers(b), now: () => clock.now() })
  const clock = mock.clock(on, { now: NOW })
  const main = (type: string) => w.requests.filter(r => r.includes(`"${type}"`) && !r.includes('"dex"')).length
  memStore(on)
  const s = said(on)
  await $.session.start(START)
  await clock.advance(MIN)
  expect(w.tally.clearinghouseState).toBeUndefined()
  await $.command.run(typed('lab-trades', WALLET))
  expect(w.tally.clearinghouseState).toBeUndefined()
  // The same address again keeps the same watch.
  await $.command.run(typed('lab-trades', WALLET))
  for (let k = 0; k < 5; k++) await clock.advance(HALF)
  expect([main('clearinghouseState'), main('frontendOpenOrders')]).toEqual([15, 5])
  expect(s.toasts).toEqual([NO_STOP])
})

test('B7-2: silent while a stop rests; the same position without it again is not told twice, one closed and opened again is', { timeoutMs: 60_000 }, async ($, on) => {
  const b = book([posRow('BTC', '0.25', '95000.0')])
  const { clock, store, s } = await deskOf($, on, b)
  await clock.advance(3 * MIN)
  expect(s.toasts).toHaveLength(1)
  b.main = { pos: [posRow('BTC', '0.25', '95000.0')], orders: [stopRow('BTC', 'A', '92000')] }
  await clock.advance(5 * MIN)
  b.main = { pos: [posRow('BTC', '0.25', '95000.0')], orders: [] }
  await clock.advance(5 * MIN)
  expect(s.toasts).toHaveLength(1)
  b.main = { pos: [], orders: [] }
  // Gone for five reads: no answer that left it out by mistake.
  await clock.advance(3 * HALF)
  expect(store.get('noStopTold')).toEqual([])
  b.main = { pos: [posRow('BTC', '0.25', '95000.0')], orders: [] }
  await clock.advance(2 * MIN)
  expect(s.toasts).toHaveLength(1)
  await clock.advance(MIN)
  expect(s.toasts).toEqual([NO_STOP, NO_STOP])
})

test('a new session does not tell the same position again', { timeoutMs: 60_000 }, async ($, on) => {
  const told = [{ id: toldId({ key: `${WALLET}|BTC|long`, entry: 95_000 }), dex: '', kinds: ['none'] }]
  const { clock, store, s, readTool } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0'), posRow('ETH', '1', '3000')]), {}, { noStopTold: told })
  await clock.advance(4 * MIN)
  expect(s.toasts).toEqual(['Your ETH long has no stop on Hyperliquid.'])
  expect(await readTool()).toContain('Your ETH long has no stop on Hyperliquid.')
  expect(store.get('noStopTold')).toHaveLength(2)
})

test('B7-3: a read that failed says nothing of a stop; the next good one is the second in the row', { timeoutMs: 60_000 }, async ($, on) => {
  const b = book([posRow('BTC', '0.25', '95000.0')])
  let isOrdersDown = false
  const { clock, s, w } = await deskOf($, on, b, { orders: () => (isOrdersDown ? null : []) })
  await clock.advance(2 * MIN)
  // The read at 2:30 would tell; its orders fail.
  isOrdersDown = true
  await clock.advance(HALF)
  expect(s.toasts).toEqual([])
  isOrdersDown = false
  await clock.advance(HALF)
  expect(s.toasts).toEqual([NO_STOP])
  // One failed read is no health line.
  expect(w.statuses.filter(t => t?.includes('not read'))).toEqual([])
})

test('an answer in a shape the desk cannot read is never taken for "no stop"; three in a row and it says so', { timeoutMs: 60_000 }, async ($, on) => {
  let isOdd = true
  const { clock, s, w, readTool } = await deskOf($, on, book([]), { position: () => stateOf([posRow('BTC', '0.25', '95000.0')]), orders: () => (isOdd ? { error: 'busy' } : [stopRow('BTC', 'A', '92000')]) })
  await clock.advance(10 * MIN)
  expect(s.toasts).toEqual([])
  expect(w.statuses.at(-1)).toBe('Lab desk READ-ONLY · Position not read since 12:00 UTC')
  expect(await readTool()).toContain("Position not read since 12:00 UTC: Hyperliquid's answer could not be read.")
  isOdd = false
  await clock.advance(HALF)
  expect(w.statuses.at(-1)).toBeUndefined()
})

test('a market position seen open keeps being read when the markets\' answer turns unreadable, and the desk says it cannot read it', { timeoutMs: 60_000 }, async ($, on) => {
  let isOdd = false
  const { clock, w } = await deskOf($, on, book([]), {
    markets: true,
    position: (_, dex) => (dex !== 'xyz' ? stateOf([]) : isOdd ? 'busy' : stateOf([posRow('xyz:GOLD', '1', '3800')])),
    orders: (_, dex) => (dex === 'xyz' ? [stopRow('xyz:GOLD', 'A', '3700')] : []),
  })
  // The chart on Gold reads it; the watch goes on with the chart closed.
  await $.command.run(typed('lab-chart', 'Gold 1h'))
  await clock.advance(MIN)
  await $.command.run(typed('lab-chart', 'close'))
  await clock.advance(MIN)
  isOdd = true
  await clock.advance(2 * MIN)
  expect(w.statuses.at(-1)).toBe('Lab desk READ-ONLY · Position not read since 12:02 UTC')
})

test('B7-4: /lab-trades off ends the reads, the told list and the "not read" line', { timeoutMs: 60_000 }, async ($, on) => {
  const b = book([posRow('BTC', '0.25', '95000.0')])
  const { clock, store, s, w, readTool } = await deskOf($, on, b)
  await clock.advance(3 * MIN)
  expect(store.get('noStopTold')).toHaveLength(1)
  b.main = null
  await clock.advance(2 * MIN)
  expect(w.statuses.at(-1)).toMatch(/Position not read since 12:02 UTC$/)
  await $.command.run(typed('lab-trades', 'off'))
  expect(w.statuses.at(-1)).toBeUndefined()
  expect(store.has('noStopTold')).toBe(false)
  const n = w.requests.length
  await clock.advance(5 * MIN)
  expect(w.requests.length).toBe(n)
  expect(await readTool()).not.toMatch(/resting stop|no stop on|not read since/)
  expect(s.toasts).toHaveLength(1)
})

for (const [when, waited, told] of [['before it was told', 2 * MIN, 0], ['after it was told', 3 * MIN, 1]] as const)
  test(`an address taken off while its read still waits, ${when}: nothing told, nothing kept`, { timeoutMs: 60_000 }, async ($, on) => {
    const g = gate()
    let isHung = false
    const { clock, store, s } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')]), { delay: body => (isHung && /clearinghouseState/.test(body) ? g.wait : undefined) })
    await clock.advance(waited)
    expect(s.toasts).toHaveLength(told)
    isHung = true
    await clock.advance(HALF)
    await $.command.run(typed('lab-trades', 'off'))
    g.open()
    await clock.advance(MIN)
    expect(s.toasts).toHaveLength(told)
    expect(store.has('noStopTold')).toBe(false)
  })

test('two beats that end on the same late read count it once, not as two in a row', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  let isHung = false
  const b = book([posRow('BTC', '0.25', '95000.0')])
  const { clock, s } = await deskOf($, on, b, { delay: body => (isHung && /clearinghouseState/.test(body) ? g.wait : undefined) })
  await clock.advance(3 * HALF)
  b.main = null
  await clock.advance(HALF)
  // The beats at 2:30 and 3:00 both wait, then both answers come: one read, the first in the row since the failed one.
  b.main = { pos: [posRow('BTC', '0.25', '95000.0')], orders: [] }
  isHung = true
  await clock.advance(MIN)
  isHung = false
  g.open()
  await clock.advance(1_000)
  expect(s.toasts).toEqual([])
  await clock.advance(HALF)
  expect(s.toasts).toEqual([NO_STOP])
})

test('the position asked for while the watch\'s read hangs: an answer in 8 s, no read of its own and no miss; asked again once that read came, it is there', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  const { w, clock, reads } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')], [stopRow('BTC', 'A', '92000')]), { delay: body => (/clearinghouseState/.test(body) ? g.wait : undefined) })
  await clock.advance(20_000)
  expect(reads()).toEqual([1, 1])
  let text = ''
  const ask = () =>
    $.tool.call({ tool: TRADES_TOOL_NAME, position: true } as never).then(r => {
      text = String(r.result)
    })
  const p = ask()
  await clock.advance(4_000)
  await clock.advance(3_900)
  expect(text).toBe('')
  await clock.advance(100)
  await p
  expect(text).toMatch(/^Could not read the position from Hyperliquid just now; try again in a minute\.\n/)
  expect(text).not.toMatch(banned)
  expect(reads()).toEqual([1, 1])
  g.open()
  await clock.advance(1_000)
  await ask()
  expect(text).toMatch(/^Your BTC long: 0\.25 BTC from 95,000/)
  expect(reads()).toEqual([1, 1])
  await clock.advance(MIN)
  expect(w.statuses.filter(t => t?.includes('not read'))).toEqual([])
})

test('B7-5: a stop that is not reduce-only is named so, not counted as missing', { timeoutMs: 60_000 }, async ($, on) => {
  const { clock, s, readTool } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')], [stopRow('BTC', 'A', '92000', false)]))
  await clock.advance(4 * MIN)
  const line = "Your BTC long's stop at 92,000 is not reduce-only: once the position closes it would open a short."
  expect(s.toasts).toEqual([line])
  expect(await readTool()).toContain(line)
  expect(s.toasts.join()).not.toMatch(SAID)
})

test('several positions at once: one toast, one notification', { timeoutMs: 60_000 }, async ($, on) => {
  const { clock, s, readTool } = await deskOf($, on, book([posRow('ETH', '-2', '3100'), posRow('BTC', '0.25', '95000.0'), posRow('SOL', '10', '180')]))
  await clock.advance(5 * MIN)
  expect(s.toasts).toEqual(['Your BTC long and 2 more have no stop on Hyperliquid.'])
  expect(s.notes).toHaveLength(1)
  expect((await readTool()).split('\n')).toContain('Your BTC long and 2 more have no stop on Hyperliquid.')
})

test('B7-6: crypto: the positions every 10 s, the orders every 30 s (52 a minute in weight); twice that with a market position; before one was seen the markets take 4', { timeoutMs: 60_000 }, async ($, on) => {
  const b = book([posRow('BTC', '0.25', '95000.0')], [stopRow('BTC', 'A', '92000')])
  const { clock, s, reads } = await deskOf($, on, b, { markets: true })
  await clock.advance(MIN)
  const [s0 = 0, o0 = 0] = reads()
  await clock.advance(MIN)
  const [s1 = 0, o1 = 0] = reads()
  // 2 for each read of the positions, 20 for each read of the orders.
  expect([s1 - s0, o1 - o0, (s1 - s0) * 2 + (o1 - o0) * 20]).toEqual([6, 2, 52])
  // The markets: one pair at the first look, so a position there is found; then their positions every 30 s.
  expect(reads('xyz')).toEqual([4, 1])
  b.xyz = { pos: [posRow('xyz:GOLD', '1', '3800')], orders: [] }
  // A plan on Gold: the markets' positions are read too, and the open one keeps them read once the plan is gone.
  await $.command.run(typed('lab-chart', 'Gold 1h'))
  await $.command.run(typed('lab-mark', 'plan 3800 stop 3700 take 4000'))
  await $.command.run(typed('lab-chart', 'close'))
  await clock.advance(MIN)
  await $.command.run(typed('lab-mark', 'clear'))
  await clock.advance(HALF)
  const both = () => reads().map((n, i) => n + (reads('xyz')[i] ?? 0))
  const [s2 = 0, o2 = 0] = both()
  await clock.advance(MIN)
  const [s3 = 0, o3 = 0] = both()
  expect((s3 - s2) * 2 + (o3 - o2) * 20).toBe(104)
  await clock.advance(MIN)
  expect(s.toasts).toEqual(['Your Gold long has no stop on Hyperliquid.'])
  // The market position closed: once it is out of the list, back to the slow reads there.
  b.xyz = { pos: [], orders: [] }
  await clock.advance(35 * MIN)
  const [s4 = 0] = reads('xyz')
  await clock.advance(MIN)
  expect((reads('xyz')[0] ?? 0) - s4).toBe(2)
})

test('with a chart open the chart reuses the watch\'s read: one pair per 30 s, the positions every 10 s, and the position is on the chart', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const { clock, reads, readTool } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')], [stopRow('BTC', 'A', '92000')]))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(MIN)
  const [s0 = 0, o0 = 0] = reads()
  await clock.advance(5 * MIN)
  const [s1 = 0, o1 = 0] = reads()
  expect([s1 - s0, o1 - o0]).toEqual([30, 10])
  expect(await readTool()).toContain('Your BTC long: 0.25 BTC from 95,000')
})

test('the chart takes in what the watch read: a position closed between its refreshes is forgotten, so one opened later has its own start', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const b = book([posRow('BTC', '0.25', '95000.0')], [stopRow('BTC', 'A', '92000')])
  const fills: Record<string, unknown>[] = []
  const fill = (time: number, side: string, sz: string, startPosition: string, dir: string) => fills.push({ coin: 'BTC', px: '95000.0', sz, side, time, startPosition, dir, closedPnl: '0', fee: '1', oid: fills.length + 1, tid: fills.length + 1 })
  fill(NOW - 20 * 3_600_000, 'B', '0.25', '0', 'Open Long')
  const { w, clock } = await deskOf($, on, b, { fills: (_, from, to) => fills.filter(f => (f.time as number) >= from && (f.time as number) <= to) })
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  /** Where the open position's lines start on the chart: the dot of its entry. */
  const start = async () => /<circle cx="([\d.]+)" cy="[\d.]+" r="3" fill="#16181c"/.exec(String((await pane.find({ type: 'Svg' }))?.props?.source ?? ''))?.[1]
  await clock.advance(HALF + 10_000)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(3 * MIN)
  const first = await start()
  expect(first).toBeDefined()
  const looks = () => (w.tally.userFillsByTime ?? []).length
  const before = looks()
  // Times inside the candles of the test's chart, which stand still.
  fill(NOW - 10 * 3_600_000, 'A', '0.25', '0.25', 'Close Long')
  b.main = { pos: [], orders: [] }
  await clock.advance(MIN)
  expect(await start()).toBeUndefined()
  // Opened again, bigger and elsewhere: a new position to the chart.
  fill(NOW - 5 * 3_600_000, 'B', '0.5', '0', 'Open Long')
  b.main = { pos: [posRow('BTC', '0.5', '97000.0')], orders: [stopRow('BTC', 'A', '92000')] }
  await clock.advance(MIN + HALF)
  expect(Number(await start())).toBeGreaterThan(Number(first))
  // The fills were read when a trade changed, not at every look.
  expect(looks() - before).toBeLessThanOrEqual(4)
  await pane.unmount()
})

test('practice: no read, no toast, nothing in chart_read; told once the chart is live again', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const { clock, s, reads, readTool } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')]))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(MIN)
  await $.command.run(typed('lab-chart', 'practice 10'))
  await clock.advance(1_000)
  const before = reads()
  await clock.advance(5 * MIN)
  expect(reads()).toEqual(before)
  expect(s.toasts).toEqual([])
  expect(await readTool()).not.toMatch(SAID)
  await $.command.run(typed('lab-chart', 'practice off'))
  await clock.advance(MIN)
  expect(s.toasts).toEqual([NO_STOP])
  // A notice told but not yet read out waits through practice, not used up.
  await $.command.run(typed('lab-chart', 'practice 10'))
  expect(await readTool()).not.toMatch(SAID)
  await $.command.run(typed('lab-chart', 'practice off'))
  await clock.advance(HALF)
  // With its position on the chart, chart_read says it in that line, not twice (1.5.7); the Next is the notice's.
  const text = await readTool()
  expect(text).toMatch(/^Your BTC long: .*No resting stop on it\./m)
  expect(text).toContain('Next: /lab-trades check')
})

test('practice started while the read was on its way: nothing told until the chart is live again', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const g = gate()
  let isHung = false
  const { clock, s } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')]), { delay: body => (isHung && /clearinghouseState/.test(body) ? g.wait : undefined) })
  await clock.advance(2 * MIN)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  // The read of this beat is the one that would tell.
  isHung = true
  await clock.advance(HALF)
  await $.command.run(typed('lab-chart', 'practice 10'))
  isHung = false
  g.open()
  await clock.advance(1_000)
  expect(s.toasts).toEqual([])
  await $.command.run(typed('lab-chart', 'practice off'))
  await clock.advance(MIN)
  expect(s.toasts).toEqual([NO_STOP])
})

test('notice and the bell\'s trades off: nothing told and nothing read with no chart; a chart still reads the position it draws; on again it tells at the next look, as the reads for the chart followed the position', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const { clock, store, s, reads, readTool } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')]), {}, { stopNotice: false, bellOff: ['trades'] })
  await clock.advance(5 * MIN)
  expect([...reads(), ...reads('xyz')]).toEqual([0, 0, 0, 0])
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(5 * MIN)
  expect(reads()[0]).toBeGreaterThanOrEqual(9)
  expect(await readTool()).toContain('Your BTC long: 0.25 BTC from 95,000')
  expect(s.toasts).toEqual([])
  store.set('stopNotice', true)
  await clock.advance(HALF)
  expect(s.toasts).toEqual([NO_STOP])
  // Off again after it was told: chart_read no longer brings it up.
  store.set('stopNotice', false)
  await clock.advance(HALF)
  expect(await readTool()).not.toContain(NO_STOP)
})

test('no bell in this version: with the notice off and no chart open nobody reads the address, as before 1.5.7; a chart still does', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const { clock, s, reads } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')]), {}, { stopNotice: false })
  await clock.advance(5 * MIN)
  expect([...reads(), ...reads('xyz')]).toEqual([0, 0, 0, 0])
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(MIN)
  expect(reads()[0]).toBeGreaterThanOrEqual(2)
  expect(s.toasts).toEqual([])
})

test('noticeSet keeps the choice where the watch reads it: off ends the reads with no chart, on starts them again', { timeoutMs: 60_000 }, async ($, on) => {
  // With the bell's trades off as well: each switch silences only its own voice.
  const { clock, store, s, reads } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')]), {}, { bellOff: ['trades'] })
  // The function alone, on the desk's own store; typed and through chart_trades it is tested where those are wired.
  const only = { clock: { now: async () => NOW, after: () => ({ cancel: () => undefined }) }, store: { set: async (key: string, value: unknown) => void store.set(key, value) } } as never
  await clock.advance(2 * MIN)
  expect(reads()).toEqual([12, 4])
  expect(await noticeSet(only, false)).toMatch(/^No-stop notice off\. /)
  expect(store.get('stopNotice')).toBe(false)
  await clock.advance(5 * MIN)
  expect([...reads(), s.toasts.length]).toEqual([12, 4, 0])
  expect(await noticeSet(only, true)).toMatch(/^No-stop notice on: /)
  expect(store.get('stopNotice')).toBe(true)
  await clock.advance(3 * MIN)
  expect([...reads(), ...s.toasts]).toEqual([30, 10, NO_STOP])
})

test('B4-4: three reads of the position missed: said in the status line and in chart_read, never in the chart tool; gone at the first good read', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const b = book([posRow('BTC', '0.25', '95000.0')], [stopRow('BTC', 'A', '92000')])
  const { w, clock, s, readTool } = await deskOf($, on, b)
  await clock.advance(MIN)
  b.main = null
  await clock.advance(MIN)
  expect(w.statuses.filter(t => t?.includes('not read'))).toEqual([])
  await clock.advance(HALF)
  expect(w.statuses.at(-1)).toBe('Lab desk READ-ONLY · Position not read since 12:00 UTC')
  expect((await readTool()).split('\n')).toContain('Position not read since 12:00 UTC: Hyperliquid did not answer.')
  // With a chart up: right after the head of its own status line, and not in the chart tool's reply.
  const chart = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', interval: '1h' } as never)).result)
  expect(chart).not.toContain('not read since')
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · Position not read since 12:00 UTC · as of /)
  // Practice reads no position on purpose: no line.
  await $.command.run(typed('lab-chart', 'practice 10'))
  expect(w.statuses.at(-1)).not.toContain('not read since')
  await $.command.run(typed('lab-chart', 'practice off'))
  b.main = { pos: [posRow('BTC', '0.25', '95000.0')], orders: [] }
  await clock.advance(HALF)
  expect(w.statuses.at(-1)).not.toContain('not read since')
  expect(await readTool()).not.toContain('not read since')
  expect(s.toasts).toEqual([])
})

test('B4: the watch and a 1m chart both try in one round: one miss a round, not two', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const b = book([posRow('BTC', '0.25', '95000.0')], [stopRow('BTC', 'A', '92000')])
  const { w, clock } = await deskOf($, on, b)
  await $.command.run(typed('lab-chart', 'BTC 1m'))
  await clock.advance(MIN)
  b.main = null
  await clock.advance(MIN + 15_000)
  expect(w.statuses.at(-1)).not.toContain('not read since')
  await clock.advance(HALF)
  expect(w.statuses.at(-1)).toContain('Position not read since 12:01 UTC')
})

test('B4: a read that hangs is passed over 30 s later and counts one miss a round; closing the chart with the notice off takes the line off', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const g = gate()
  let isHung = false
  const { w, clock } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')]), { delay: body => (isHung && /clearinghouseState/.test(body) ? g.wait : undefined) }, { stopNotice: false, bellOff: ['trades'] })
  // Only the chart needs the position here (the notice is off).
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(HALF)
  isHung = true
  await clock.advance(3 * HALF)
  expect(w.statuses.at(-1)).not.toContain('not read since')
  await clock.advance(HALF)
  expect(w.statuses.at(-1)).toContain('Position not read since 12:00 UTC')
  await $.command.run(typed('lab-chart', 'close'))
  await clock.settle()
  expect(w.statuses.at(-1)).toBeUndefined()
})

test('B4: the line goes at the next beat when nobody needs the read any more: the notice turned off in another window, or the plan on a market gone', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const b = book([])
  let isXyzDown = false
  const { w, clock, store } = await deskOf($, on, b, { markets: true, position: (_, dex) => (dex === 'xyz' ? (isXyzDown ? null : stateOf([])) : b.main === null ? null : stateOf([])) })
  await $.command.run(typed('lab-chart', 'Gold 1h'))
  await $.command.run(typed('lab-mark', 'plan 3800 stop 3700 take 4000'))
  await $.command.run(typed('lab-chart', 'close'))
  await clock.advance(MIN)
  isXyzDown = true
  await clock.advance(2 * MIN)
  expect(w.statuses.at(-1)).toBe('Lab desk READ-ONLY · Position not read since 12:01 UTC')
  await $.command.run(typed('lab-mark', 'clear'))
  await clock.advance(HALF)
  expect(w.statuses.at(-1)).toBeUndefined()
  b.main = null
  await clock.advance(2 * MIN)
  expect(w.statuses.at(-1)).toMatch(/Position not read since/)
  store.set('stopNotice', false)
  store.set('bellOff', ['trades'])
  await clock.advance(HALF)
  expect(w.statuses.at(-1)).toBeUndefined()
})

test('the desk near Hyperliquid\'s limit holds the watch back: a miss with its own reason, no notice and no error', { timeoutMs: 60_000, options: { forecast: 'off' } }, async ($, on) => {
  const { w, clock, s, reads, readTool } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')], [stopRow('BTC', 'A', '92000')]), { candles: () => Array.from({ length: 5_000 }, (_, i) => ({ t: NOW - (5_000 - i) * 3_600_000, o: '1', h: '1', l: '1', c: '1', v: '1' })) })
  await clock.advance(MIN)
  const [tick] = reads()
  // Every look at another coin weighs over 100: well past 1,000 in each minute, all asked.
  const COINS = ['ETH', 'SOL', 'HYPE', 'kPEPE', 'BTC', 'ETH', 'SOL', 'HYPE', 'kPEPE', 'BTC', 'ETH', 'SOL']
  for (let round = 0; round < 3; round++) {
    for (const coin of COINS) await $.tool.call({ tool: CHART_TOOL_NAME, coin, interval: '1h' } as never)
    await clock.advance(HALF)
  }
  expect(reads()[0]).toBe(tick)
  expect(w.statuses.at(-1)).toContain('Position not read since 12:00 UTC')
  expect(await readTool()).toContain('Position not read since 12:00 UTC: the desk held back its own reads.')
  expect(s.toasts).toEqual([])
})

test('B5: the watch the engine ended starts again with the next command, once; a reset ends it', { timeoutMs: 60_000 }, async ($, on) => {
  const beats = everyFake(on, 10_000, 1)
  const { clock, reads } = await deskOf($, on, book([posRow('BTC', '0.25', '95000.0')], [stopRow('BTC', 'A', '92000')]))
  await clock.advance(3 * MIN)
  expect([beats.asked(), beats.refused(), reads()[0]]).toEqual([2, 1, 1])
  beats.allow(1_000)
  await $.command.run(typed('lab-alert', ''))
  await $.command.run(typed('lab-alert', ''))
  expect(beats.asked()).toBe(3)
  await clock.advance(MIN)
  expect(reads()[0]).toBe(7)
  await $.command.run(typed('lab-chart', 'reset'))
  await $.command.run(typed('lab-chart', 'reset everything'))
  await clock.advance(5 * MIN)
  expect(reads()[0]).toBe(7)
})

test('another address: what was watched and told of the last one goes, and its own positions start anew', { timeoutMs: 60_000 }, async ($, on) => {
  const other = `0x${'cd'.repeat(20)}`
  const { clock, s, store } = await deskOf($, on, book([]), { position: (_, dex) => stateOf(dex === 'xyz' ? [] : [posRow('BTC', '0.25', '95000.0')]), orders: () => [] })
  await clock.advance(3 * MIN)
  expect(s.toasts).toHaveLength(1)
  await $.command.run(typed('lab-trades', other))
  expect(store.has('noStopTold')).toBe(false)
  await clock.advance(2 * MIN)
  expect(s.toasts).toHaveLength(1)
  await clock.advance(MIN)
  expect(s.toasts).toEqual([NO_STOP, NO_STOP])
})
