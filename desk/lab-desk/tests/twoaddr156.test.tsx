// Two addresses asked at the same moment (1.5.6): each reply, and the chart's own look at when a position opened, holds
// only its own address's trades, whichever answer comes first. An address asked once, or twice at once, is as before.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { LOOK_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import type { WorldOptions } from './fixtures'
import { START, WALLET, gate, memStore } from './fixtures-r2'
import { LONG, OTHER, fill, posRow, stateOf } from './fixtures-y'

const H = 3_600_000
const D = 24 * H
const LONG_RUN = { timeoutMs: 60_000 }
/** An address with more fills than the desk reads at once: one every 4 s for two days, a round trip on SOL per pair. */
const BUSY = `0x${'ef'.repeat(20)}`

/** `n` finished round trips on a coin, one every 5 h from `days` days ago on. */
const trips = (coin: string, n: number, days: number): Record<string, unknown>[] =>
  Array.from({ length: n }, (_, i) => {
    const open = NOW - days * D + i * 5 * H
    return [fill(1000 * days + 2 * i, open, '1', '0', { coin }), fill(1000 * days + 2 * i + 1, open + H, '1', '1', { coin, side: 'A', closedPnl: String(5 + i) })]
  }).flat()

function busyFills(from: number, to: number): Record<string, unknown>[] {
  const start = NOW - 2 * D
  const rows: Record<string, unknown>[] = []
  for (let i = Math.max(0, Math.ceil((from - start) / 4000)); start + i * 4000 <= to && rows.length < 2000; i++) rows.push(fill(i + 1, start + i * 4000, '1', i % 2 ? '1' : '0', { coin: 'SOL', side: i % 2 ? 'A' : 'B', closedPnl: i % 2 ? '2' : '0' }))
  return rows
}

type Fills = Record<string, Record<string, unknown>[]>

/** A desk whose fills answers the test holds back: from its `skip`-th request on, an address waits for its gate. */
async function world($: Engine, on: On, books: Fills, opts: WorldOptions & { kept?: string } = {}) {
  const holds = new Map<string, { gate: ReturnType<typeof gate>; skip: number }>()
  const w = engine(on, {
    markets: true,
    fills: (user, from, to) => (user === BUSY ? busyFills(from, to) : (books[user] ?? []).filter(f => Number(f.time) >= from && Number(f.time) <= to)),
    delay: body => {
      const ask = JSON.parse(body) as { type: string; user?: string }
      const hold = ask.type === 'userFillsByTime' ? holds.get(ask.user ?? '') : undefined
      return hold && hold.skip-- <= 0 ? hold.gate.wait : undefined
    },
    ...opts,
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, opts.kept ? { tvWallet: opts.kept } : {})
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start(START)
  const call = async (tool: string, input: Record<string, unknown>) => String((await $.tool.call({ tool, ...input } as never)).result ?? '')
  /** The addresses whose fills were asked for since `from` requests, in order. */
  // The trips' reads, which go back over a month; the reader of the open trades asks for the last 7 days (1.5.7).
  const askedOf = (from = 0) =>
    w.requests
      .slice(from)
      .map(b => JSON.parse(b) as { type: string; user?: string; startTime?: number })
      .filter(b => b.type === 'userFillsByTime' && (b.startTime ?? 0) < NOW - 30 * 24 * H)
      .map(b => b.user)
  return {
    w,
    clock,
    askedOf,
    trades: (input: Record<string, unknown>) => call(TRADES_TOOL_NAME, input),
    look: (idea: string) => call(LOOK_TOOL_NAME, { idea }),
    hold: (user: string, skip = 0) => void holds.set(user, { gate: gate(), skip }),
    /** Lets the two answers in, the second `gap` promise turns after the first. */
    answer: async (first: string, second: string, gap: number) => {
      await turns(400)
      holds.get(first)?.gate.open()
      await turns(gap)
      holds.get(second)?.gate.open()
      holds.clear()
    },
  }
}

async function turns(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

/** How long after the first answer the second one comes: at once, and while the first reply is still being made. */
const GAPS = [0, 10, 30, 60]
const KINDS: [string, Record<string, unknown>][] = [
  ['trades', {}],
  ['review', { review: true }],
  ['week', { days: 7 }],
]

for (const [name, first, second] of [
  ['the first asked answers first', WALLET, OTHER],
  ['the second asked answers first', OTHER, WALLET],
] as const) {
  for (const [kind, more] of KINDS) {
    test(`two addresses at once, ${kind}: each reply holds only its own trades (${name})`, LONG_RUN, async ($, on) => {
      const d = await world($, on, { [WALLET]: trips('BTC', 25, 8), [OTHER]: trips('ETH', 30, 9) })
      for (const gap of GAPS) {
        await d.clock.advance(61_000)
        d.hold(WALLET)
        d.hold(OTHER)
        const from = d.w.requests.length
        const both = Promise.all([d.trades({ wallet: WALLET, ...more }), d.trades({ wallet: OTHER, ...more })])
        await d.answer(first, second, gap)
        const [mine, theirs] = await both
        // One request each, in the order asked.
        expect(d.askedOf(from)).toEqual([WALLET, OTHER])
        expect(mine).toContain('0x12ab…9f3c')
        expect(theirs).toContain('0xcdcd…cdcd')
        // Word for word what each address says when it is asked alone at this moment.
        expect(mine).toBe(await d.trades({ wallet: WALLET, ...more }))
        expect(theirs).toBe(await d.trades({ wallet: OTHER, ...more }))
        if (kind !== 'review') {
          expect(mine).toMatch(/BTC/)
          expect(mine).not.toMatch(/ETH/)
          expect(theirs).toMatch(/ETH/)
          expect(theirs).not.toMatch(/BTC/)
        }
      }
    })
  }

  test(`a busy address and another at once: "newest trades are missing" stays with the busy one (${name})`, LONG_RUN, async ($, on) => {
    const d = await world($, on, { [WALLET]: trips('BTC', 25, 8) })
    const cut = /^The newest trades are missing: this address has more fills than the desk reads at once\./
    const before = d.w.requests.length
    expect(await d.trades({ wallet: BUSY })).toMatch(cut)
    const pages = d.askedOf(before).length
    const isBusyFirst = first === OTHER
    for (const gap of GAPS) {
      await d.clock.advance(61_000)
      d.hold(WALLET)
      d.hold(BUSY, pages - 1)
      const both = Promise.all([d.trades({ wallet: WALLET }), d.trades({ wallet: BUSY })])
      await turns(4_000)
      await d.answer(isBusyFirst ? BUSY : WALLET, isBusyFirst ? WALLET : BUSY, gap)
      const [mine, busy] = await both
      expect(busy).toMatch(cut)
      expect(busy).toMatch(/ read only up to /)
      expect(busy).toMatch(/SOL/)
      expect(busy).not.toMatch(/BTC/)
      expect(mine).not.toMatch(/missing|read only up to|SOL/)
      expect(mine).toMatch(/^Trades of 0x12ab…9f3c over the last 90 days: 25 finished round trips/)
      expect(mine).toBe(await d.trades({ wallet: WALLET }))
      expect(busy).toBe(await d.trades({ wallet: BUSY }))
    }
  })

  test(`the chart's own read of the kept address still waits when another is asked: its position keeps its own open time, the reply its own trades (${name})`, LONG_RUN, async ($, on) => {
    const entry = Math.round(Number(candlesFixture().at(-1)?.c) - 200)
    const position: WorldOptions['position'] = (user, dex) => (user === WALLET && dex === null ? stateOf([posRow('BTC', '0.25', String(entry), null)]) : stateOf([]))
    const mine = [fill(1, NOW - 20 * H + 60_000, '0.25', '0', { px: String(entry) })]
    const d = await world($, on, { [WALLET]: mine, [OTHER]: trips('ETH', 30, 9) }, { kept: WALLET, position, orders: () => [] })
    d.hold(WALLET)
    d.hold(OTHER)
    await $.command.run(typed('lab-chart', 'BTC 1h'))
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const dot = async () => /<circle cx="[\d.]+" cy="[\d.]+" r="3" fill="#16181c"/.test(String((await pane.find({ type: 'Svg' }))?.props?.source ?? ''))
    await d.clock.advance(31_000)
    // The chart asked for the kept address's fills, and waits; now the other one is asked.
    expect(d.askedOf()).toEqual([WALLET])
    expect(await dot()).toBe(false)
    const ask = d.trades({ wallet: OTHER })
    await d.answer(first, second, 0)
    const theirs = await ask
    expect(d.askedOf()).toEqual([WALLET, OTHER])
    await d.clock.advance(1_000)
    // The hollow dot under the candle it opened on: found in its own fills, at the first look.
    expect(await dot()).toBe(true)
    expect(theirs).toMatch(/^Trades of 0xcdcd…cdcd over the last 90 days: 30 finished round trips/)
    expect(theirs).toMatch(/ETH: 30 trips/)
    await d.clock.advance(61_000)
    expect(theirs).toBe(await d.trades({ wallet: OTHER }))
    await pane.unmount()
  })
}

test('a second look while another address is read: the last trip and the dates said are the kept address\'s own', LONG_RUN, async ($, on) => {
  const d = await world($, on, { [WALLET]: trips('BTC', 25, 8) }, { kept: WALLET, position: () => LONG, orders: () => [] })
  const before = d.w.requests.length
  await d.trades({ wallet: BUSY })
  const pages = d.askedOf(before).length
  for (const gap of GAPS) {
    await d.clock.advance(61_000)
    d.hold(WALLET)
    d.hold(BUSY, pages - 1)
    const both = Promise.all([d.look('long BTC here'), d.trades({ wallet: BUSY })])
    await turns(4_000)
    await d.answer(WALLET, BUSY, gap)
    const [look, busy] = await both
    expect(look).toMatch(/Their last trip: long BTC, closed /)
    expect(look).not.toMatch(/Newest trades missing|SOL, closed/)
    expect(busy).toMatch(/^The newest trades are missing: /)
    expect(busy).not.toMatch(/BTC: /)
  }
})

test('the same address asked twice at once: two requests, two whole replies; asked again within a minute, no request', LONG_RUN, async ($, on) => {
  const d = await world($, on, { [WALLET]: trips('BTC', 25, 8) })
  for (const gap of GAPS) {
    await d.clock.advance(61_000)
    d.hold(WALLET)
    const from = d.w.requests.length
    const both = Promise.all([d.trades({ wallet: WALLET }), d.trades({ wallet: WALLET, days: 7 })])
    await d.answer(WALLET, WALLET, gap)
    const [all, week] = await both
    expect(d.askedOf(from)).toEqual([WALLET, WALLET])
    expect(all).toMatch(/^Trades of 0x12ab…9f3c over the last 90 days: 25 finished round trips/)
    await d.clock.advance(30_000)
    expect(await d.trades({ wallet: WALLET })).toBe(all)
    expect(week).toMatch(/BTC/)
    expect(d.askedOf(from)).toHaveLength(2)
  }
})
