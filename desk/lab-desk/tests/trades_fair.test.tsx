// Your trades, fixes of the wider audit (22 Dec 2026, items 1 and 8 to 13): the review's money is money, a read that
// stopped partway is never said as the whole, one trade counts once, closes on older positions are said, an open
// trade shows what is still open, and another address's trades never stay on a chart.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle } from '../types'
import { TRADE_LAYER, alertHabits, habitsText, moveAfter, olderFills, olderText, parseFills, roundTrips, tripList, tripPins, tripsText, windowText } from '../hooks/fills'
import type { Trip } from '../hooks/fills'
import { seededRandom } from '../hooks/honest'
import type { TvAlert } from '../hooks/live'
import { LOOK_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import { leaksNow, reviewText, reviewTrips } from '../hooks/review'
import type { Gap } from '../hooks/review'
import { nextSuggestion } from '../hooks/tour'
import { NOW, candlesFixture, engine, typed, rowsIn } from './fixtures'
import type { WorldOptions } from './fixtures'

const M = 60_000
const H = 3_600_000
const D = 24 * H
const T0 = NOW - 20 * D
const W = '0x' + 'ab'.repeat(20)
const W2 = '0x' + 'ef'.repeat(20)
const W3 = '0x' + '12'.repeat(20)
const banned = /\b(buy|buying|sell|selling|signals?|targets?|edge|expected move)\b/i
const sum = <T,>(list: readonly T[], f: (x: T) => number) => list.reduce((a, x) => a + f(x), 0)

/** One fill as Hyperliquid sends it. */
function raw(coin: string, side: 'B' | 'A', sz: number, px: number, time: number, start: number, closedPnl = 0, fee = 1, tid?: number): Record<string, unknown> {
  return { coin, px: String(px), sz: String(sz), side, time, startPosition: String(start), dir: 'x', closedPnl: String(closedPnl), fee: String(fee), ...(tid === undefined ? {} : { oid: tid, tid }) }
}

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

// ---- 1. The review's money

/** A finished trip of `usd` dollars that made `ret` of it. */
function sized(coin: string, i: number, usd: number, ret: number, side: 'long' | 'short' = 'long'): Trip {
  return { coin, side, open: T0 + i * 5 * H, close: T0 + i * 5 * H + H, entry: 100, exit: 100, size: usd / 100, net: usd * ret, fees: 0, fills: 2 }
}

/** The audit's trader: on BTC 12 trips of $500 that lose 3% and 8 of $50,000 that win 0.8%; 40 on ETH of $5,000. */
function mixedTrader(): Trip[] {
  const rand = seededRandom(9)
  return Array.from({ length: 60 }, (_, i) => {
    if (i % 3 !== 0) return sized('ETH', i, 5000, (rand() - 0.45) * 0.02)
    const isBig = (i / 3) % 5 < 2
    return sized('BTC', i, isBig ? 50_000 : 500, isBig ? 0.008 : -0.03)
  })
}

test('review: per $1,000 traded is money (net over dollars traded), and a split that made money is no leak', () => {
  const trips = mixedTrader()
  const r = reviewTrips(trips, 999)
  const btc = r.all.find(g => g.key === 'coin:BTC') as Gap
  // $3,020 on $406,000 traded: $7.44 per $1,000, better than the other trips' $1.25.
  expect(Math.round(btc.net)).toBe(3020)
  expect(Math.abs(btc.perK - (3020 / 406_000) * 1000)).toBeLessThan(1e-9)
  const eth = trips.filter(t => t.coin === 'ETH')
  const rest = sum(eth, t => t.net) / 200_000
  expect(Math.abs(btc.restPerK - rest * 1000)).toBeLessThan(1e-9)
  // What it made against the same dollars at the other trips' rate: more, not less.
  expect(Math.abs(btc.cost - (3020 - 406_000 * rest))).toBeLessThan(1e-6)
  expect(btc.cost).toBeGreaterThan(0)
  // The average trip did worse (and stands out), the money better: neither a leak nor the best split, and said as it is.
  expect(btc.adjusted).toBeLessThan(0.05)
  expect(r.leaks.map(g => g.key)).not.toContain('coin:BTC')
  expect(r.strengths.map(g => g.key)).not.toContain('coin:BTC')
  const text = reviewText(r, W, 90)
  const line = text.split('\n').find(l => l.startsWith('· On BTC:')) ?? ''
  expect(line).toMatch(/^· On BTC: 20 trips, net \+\$3,020, made money 40% of the time; per \$1,000 traded \+\$7\.44 against \+\$1\.25 on your other trips, about \$2,511 more than at their rate\. Average trip -1\.48% against \+0\.13%\. /)
  expect(line).toMatch(/the money and the average trip point different ways/i)
  expect(text.indexOf('Stands out from chance, but not a leak:')).toBeGreaterThan(0)
  expect(text.indexOf('Stands out from chance, but not a leak:')).toBeLessThan(text.indexOf(line))
  expect(text).not.toMatch(/^Leaks \(/m)
  expect(text).not.toMatch(banned)
  // The trades on ETH are all the others: that split is the same fact from the other side, so it is not said again.
  expect(btc.twin).toBe('coin:ETH')
  expect(text).not.toMatch(/^· On ETH:/m)
  // Nor does the second look get it as a reason against a trade on BTC.
  expect(leaksNow(r, trips, 'BTC', 'long', NOW).map(g => g.key)).not.toContain('coin:BTC')
})

test('review: a leak lost money and did worse both ways; one that made less than the rest is not called a leak', () => {
  const rand = seededRandom(4)
  // BTC loses about 1% a trip, whatever the size; the rest makes 0.5%.
  const losing = Array.from({ length: 90 }, (_, i) => sized(i % 3 ? 'ETH' : 'BTC', i, 1000 * (1 + Math.floor(rand() * 5)), (i % 3 ? 0.005 : -0.01) + (rand() - 0.5) * 0.004))
  const r = reviewTrips(losing, 999)
  const leak = r.leaks[0] as Gap
  expect(leak.key).toBe('coin:BTC')
  expect(leak.adjusted).toBeLessThan(0.05)
  const text = reviewText(r, W, 90)
  const usd = Math.abs(leak.net).toLocaleString('en-US', { maximumFractionDigits: 0 })
  const less = Math.abs(leak.cost).toLocaleString('en-US', { maximumFractionDigits: 0 })
  expect(text).toMatch(/^Leaks \(worse than your own usual, and it stands out from chance\):\n· On BTC: 30 trips, /m)
  expect(text).toContain(`net -$${usd}, made money 0% of the time; per $1,000 traded -$`)
  expect(text).toContain(`about $${less} less than at their rate.`)
  // The same trader, BTC now making 0.1%: less than the rest and it stands out, but it made money.
  const less2 = reviewTrips(losing.map((t, i) => (i % 3 ? t : { ...t, net: t.net + t.entry * t.size * 0.013 })), 999)
  const slow = less2.all.find(g => g.key === 'coin:BTC') as Gap
  expect(slow.net).toBeGreaterThan(0)
  expect(slow.cost).toBeLessThan(0)
  expect(slow.adjusted).toBeLessThan(0.05)
  expect(less2.leaks.map(g => g.key)).not.toContain('coin:BTC')
  const words = reviewText(less2, W, 90)
  expect(words).toMatch(/^Stands out from chance, but not a leak:\n(?:· .*\n)*· On BTC: .* It lost no money, it only made less per dollar than your other trips\.$/m)
  expect(words).not.toMatch(/^Leaks \(/m)
})

test('review: money lost on a few big trades is listed, though the average trip did fine; it is no leak and no best split', () => {
  // On BTC 24 trips of $1,000 that make 0.5% on average and one of $100,000 that loses 1%: -$880. On ETH a little of both.
  const trips = Array.from({ length: 75 }, (_, i) => (i % 3 ? sized('ETH', i, 5000, i % 2 ? 0.03 : -0.029) : sized('BTC', i, i === 30 ? 100_000 : 1000, i === 30 ? -0.01 : i % 2 ? 0.03 : -0.02)))
  const r = reviewTrips(trips, 999)
  const btc = r.all.find(g => g.key === 'coin:BTC') as Gap
  expect(Math.round(btc.net)).toBe(-880)
  expect(btc.perTrip).toBeGreaterThan(btc.restPerTrip)
  expect(btc.adjusted >= 0.05).toBe(true)
  expect(r.leaks.map(g => g.key)).not.toContain('coin:BTC')
  const text = reviewText(r, W, 90)
  expect(text).toMatch(/^Worse than usual, but could be chance:\n(?:· .*\n)*· On BTC: 25 trips, net -\$880, .* less than at their rate\. .* The money and the average trip point different ways: the size of the trades makes the difference\.$/m)
  expect(text).not.toMatch(/^Best split: On BTC/m)
})

test('review: over 150 made-up traders every figure is the money, and no leak made money', { timeoutMs: 60_000 }, () => {
  let looked = 0
  for (let seed = 1; seed <= 150; seed++) {
    const rand = seededRandom(7000 + seed)
    // The biggest tenth of the trades about 13 times the smallest tenth, as in the audit's run.
    const trips = Array.from({ length: 120 }, (_, i) => sized(['BTC', 'ETH', 'SOL'][Math.floor(rand() * 3)] as string, i, 1000 * Math.exp((rand() + rand() + rand() - 1.5) * 2), (rand() - 0.5) * 0.04, rand() < 0.5 ? 'long' : 'short'))
    const r = reviewTrips(trips, 1)
    for (const g of r.all) {
      looked++
      expect(g.net === 0 || Math.sign(g.perK) === Math.sign(g.net)).toBe(true)
      expect(Math.sign(g.cost)).toBe(Math.sign(g.perK - g.restPerK))
      if (!g.key.startsWith('coin:')) continue
      const rest = trips.filter(t => `coin:${t.coin}` !== g.key)
      expect(Math.abs(g.restPerK - (sum(rest, t => t.net) / sum(rest, t => t.entry * t.size)) * 1000)).toBeLessThan(1e-6)
    }
    expect(r.leaks.every(g => g.net < 0 && g.perK < g.restPerK)).toBe(true)
    expect(r.strengths.every(g => g.perK > g.restPerK)).toBe(true)
  }
  expect(looked).toBeGreaterThan(1000)
})

// ---- 8. A read that stopped partway

/** BTC round trips of `hold` over `days` days: the last 20 days lose $30 each, the days before win $10. */
function busyFills(n = 1300, days = 60, hold = 10 * M): Record<string, unknown>[] {
  const all: Record<string, unknown>[] = []
  for (let i = 0; i < n; i++) {
    const t = NOW - days * D + Math.round((i * days * D) / n)
    all.push(raw('BTC', 'B', 0.01, 97_000, t, 0, 0, 0.4, 2 * i), raw('BTC', 'A', 0.01, 97_010, t + hold, 0.01, t > NOW - 20 * D ? -30 : 10, 0.4, 2 * i + 1))
  }
  return all.filter(f => Number(f.time) <= NOW)
}

/** The desk with a wallet whose reads of fills fail when `isFailing` says so (by their number since it was set to 0). */
function fillsDesk(on: On, all: (user: string) => Record<string, unknown>[], now: () => number = () => NOW) {
  const world: { reads: number; isFailing: (n: number) => boolean } = { reads: 0, isFailing: () => false }
  const opts: WorldOptions = {
    candles: () => candlesFixture(400),
    fills: (user, start, end) => all(user).filter(f => Number(f.time) >= start && Number(f.time) <= Math.min(end, now())).slice(0, 2000),
    delay: body => {
      opts.isFetchDown = body.includes('userFillsByTime') && world.isFailing(++world.reads)
      return undefined
    },
  }
  const w = engine(on, opts)
  return Object.assign(world, { w })
}

test('fills: a later page that fails is asked once more, and the read is then whole', { timeoutMs: 60_000 }, async ($, on) => {
  let world = busyFills()
  const desk = fillsDesk(on, () => world)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => {
    let text: string | null = null
    const asked = $.command.run(typed('lab-trades', args)).then(r => (text = r.text ?? ''))
    for (let k = 0; k < 50 && text === null; k++) await clock.advance(100)
    await asked
    return text ?? ''
  }
  desk.isFailing = n => n === 2
  const text = await run(W)
  expect(text).toMatch(/^Trades of 0xabab…abab over the last 90 days: 1300 finished round trips/)
  expect(text).not.toMatch(/missing/)
  // The two pages it takes, and the one asked again.
  expect(desk.reads).toBe(3)
  await run('off')
  // One second ask a read, as for funding: another page failing later in it stops it there.
  desk.reads = 0
  desk.isFailing = n => n === 2 || n === 7
  world = busyFills(6000, 20, 2 * M).slice(-10_000)
  expect(await run(W)).toMatch(/^The newest trades are missing: Hyperliquid stopped answering partway\./)
  expect(desk.reads).toBe(7)
  await run('off')
})

test('fills: a read that stopped partway says which dates it covers, everywhere, and is not used again as the whole', { timeoutMs: 60_000 }, async ($, on) => {
  const all = busyFills()
  const desk = fillsDesk(on, () => all)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const waited = async (asked: Promise<string>) => {
    let text: string | null = null
    void asked.then(x => (text = x))
    for (let k = 0; k < 50 && text === null; k++) await clock.advance(100)
    return asked
  }
  const run = (args: string) => waited($.command.run(typed('lab-trades', args)).then(r => r.text ?? ''))
  const look = () => waited($.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long BTC here' } as never).then(r => String(r.result ?? '')))
  // The first page comes, the second never does: 2000 fills, 1000 trips, the last 14 days missing.
  const first = (fails: boolean) => {
    desk.reads = 0
    desk.isFailing = n => fails && n >= 2
  }
  const upTo = new Date(Number(all[1999]?.time)).toISOString().slice(0, 16).replace('T', ' ')
  first(true)
  const text = await run(W)
  expect(text).toMatch(/^The newest trades are missing: Hyperliquid stopped answering partway\. Ask again in a minute\.\n/)
  expect(text).toContain(`Trades of 0xabab…abab since 2026-08-18, read only up to ${upTo} UTC: 1000 finished round trips`)
  expect(text).not.toMatch(/over the last 90 days/)
  first(true)
  const review = await run('review')
  expect(review).toMatch(/^The newest trades are missing: /)
  expect(review).toContain(`Trade review of 0xabab…abab, since 2026-08-18, read only up to ${upTo} UTC: 1000 finished trips`)
  // The week is wholly in the missing part: never "No trades closed".
  first(true)
  const week = await run('week')
  expect(week).toBe(`The newest trades are missing: Hyperliquid stopped answering partway. Ask again in a minute.\nThe read stops at ${upTo} UTC, before the last 7 days, so nothing of that time is in it.\nNext: /lab-trades week\nMarket data: Hyperliquid public API`)
  first(true)
  const month = await run('month')
  expect(month).toMatch(/^The newest trades are missing: /)
  expect(month).toContain(`closed since 2026-10-17, read only up to ${upTo} UTC: `)
  // The second look and what the chart draws do without: no "last trip" that is weeks old.
  first(true)
  const brief = await look()
  expect(brief).toMatch(/Their own trades could not be read from Hyperliquid just now/)
  expect(brief).not.toMatch(/Their last trip/)
  for (const t of [text, review, week, month]) expect(t).not.toMatch(banned)
  // Asked again at once, Hyperliquid well again: read anew, not the part kept for a minute.
  first(false)
  const whole = await run('week')
  expect(whole).toMatch(/^Trades of 0xabab…abab closed in the last 7 days: 15\d round trips, net -\$/)
  // A whole read is still used for a minute.
  const reads = desk.reads
  expect(reads).toBeGreaterThan(0)
  expect(await run('')).toMatch(/^Trades of 0xabab…abab over the last 90 days: 1300 finished round trips/)
  expect(desk.reads).toBe(reads)
  expect(store.get('tvWallet')).toBe(W)
  await run('off')
})

test('fills: an address with more fills than a read holds says up to when it reads', { timeoutMs: 90_000 }, async ($, on) => {
  // 12,000 fills in 20 days; Hyperliquid gives the newest 10,000 only, oldest first, 2,000 an answer.
  const given = busyFills(6000, 20, 2 * M).slice(-10_000)
  const desk = fillsDesk(on, () => given)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run(typed('lab-trades', W))).text ?? ''
  const at = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ')
  const newest = Math.max(...given.filter(f => f.side === 'B').map(f => Number(f.time)))
  // The newest trade is in it, or the reply says up to when it reads.
  if (!text.includes(`- ${at(newest)} UTC · BTC long`)) {
    const read = /since \d{4}-\d\d-\d\d, read only up to (\d{4}-\d\d-\d\d \d\d:\d\d) UTC: /.exec(text)?.[1] ?? 'not said'
    expect(read).toMatch(/^2026-11-16 /)
    expect(Date.parse(`${read.replace(' ', 'T')}Z`)).toBeLessThan(NOW)
    expect(text).toMatch(/^The newest trades are missing: this address has more fills than the desk reads at once\./)
    expect(text).not.toMatch(/Ask again in a minute/)
  } else expect(text).not.toMatch(/missing/)
  // Nothing failed: the read is used for a minute as before, not fifteen pages again.
  const reads = desk.reads
  await $.command.run(typed('lab-trades', 'week'))
  expect(desk.reads).toBe(reads)
  await clock.advance(100)
  await $.command.run(typed('lab-trades', 'off'))
})

test('fills: the second round of a busy address failing leaves the first one, said as the part it is', { timeoutMs: 90_000 }, async ($, on) => {
  // An odd number of them, so the read stops between an opening and its close.
  const given = busyFills(6000, 20, 2 * M).slice(-9999)
  const desk = fillsDesk(on, () => given)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  // Five pages come, the sixth read and its second ask fail.
  desk.isFailing = n => n === 6 || n === 7
  let text = ''
  const asked = $.command.run(typed('lab-trades', W)).then(r => (text = r.text ?? ''))
  for (let k = 0; k < 50 && text === ''; k++) await clock.advance(100)
  await asked
  expect(desk.reads).toBe(7)
  expect(text).toMatch(/^The newest trades are missing: Hyperliquid stopped answering partway\. Ask again in a minute\.\nTrades of 0xabab…abab since 2026-10-3\d, read only up to 2026-11-16 \d\d:\d\d UTC: 4\d\d\d finished round trips, 1 still open/)
  expect(text).not.toMatch(/\bmay\b/)
  await $.command.run(typed('lab-trades', 'off'))
})

test('fills: a later round failing early keeps the fuller read of the round before', { timeoutMs: 90_000 }, async ($, on) => {
  // 12,000 fills in 60 days: the first five pages reach 6 November, the first page of the next round only 27 September.
  const given = busyFills(6000, 60, 2 * M)
  const desk = fillsDesk(on, () => given)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (failing: number[]) => {
    desk.reads = 0
    desk.isFailing = n => failing.includes(n)
    let text: string | null = null
    const asked = $.command.run(typed('lab-trades', W)).then(r => (text = r.text ?? ''))
    for (let k = 0; k < 50 && text === null; k++) await clock.advance(100)
    await asked
    return text ?? ''
  }
  const first = await run([6, 7])
  expect(first).toMatch(/^Trades of 0xabab…abab since 2026-09-17, read only up to 2026-11-06 \d\d:\d\d UTC: 4998 finished round trips/m)
  // The second page of the next round and its second ask fail: the same as if none of that round had come.
  expect(await run([7, 8])).toBe(first)
  // The last page of the last round failing: that round got further than the ones before, so it is the one given.
  expect(await run([15, 16])).toMatch(/^Trades of 0xabab…abab since 2026-10-04, read only up to 2026-11-1\d \d\d:\d\d UTC: 3998 finished round trips/m)
  // No failure: the newest are in it, the oldest are not.
  expect(await run([])).toMatch(/^Trades of 0xabab…abab since 2026-10-04: 4315 finished round trips/)
  await $.command.run(typed('lab-trades', 'off'))
})

test('fills: alerts from after the point the read stopped at are not said as skipped', { timeoutMs: 60_000 }, async ($, on) => {
  const all = busyFills()
  const desk = fillsDesk(on, () => all)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  // Every alert was answered a minute later: 15 before the read stops, 15 after it.
  const opens = all.filter(f => f.side === 'B').map(f => Number(f.time))
  const cut = Number(all[1999]?.time)
  const answered = [...opens.filter(t => t < cut).slice(-15), ...opens.filter(t => t > cut).slice(5, 20)]
  store.set('tvAlerts', answered.map((t, i) => ({ id: (100 + i).toString(16), at: t - M, name: 'dip', coin: 'BTC', ticker: 'BTCUSDT', interval: '1h', side: 'long', price: 97_000 })))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async () => {
    let text: string | null = null
    const asked = $.command.run(typed('lab-trades', W)).then(r => (text = r.text ?? ''))
    for (let k = 0; k < 50 && text === null; k++) await clock.advance(100)
    await asked
    return text ?? ''
  }
  desk.isFailing = n => n >= 2
  const part = await run()
  expect(part).toMatch(/^The newest trades are missing: /)
  expect(part).toMatch(/^Of 15 long or short alerts on coins you trade, you took 15 and skipped 0 /m)
  expect(part).not.toMatch(/skipped ones median/)
  desk.isFailing = () => false
  expect(await run()).toMatch(/^Of 30 long or short alerts on coins you trade, you took 30 and skipped 0 /m)
  await $.command.run(typed('lab-trades', 'off'))
})

test('second look: on an address with more fills than a read holds, the last trip and what is open say as of when', { timeoutMs: 90_000 }, async ($, on) => {
  const given = busyFills(6000, 20, 2 * M).slice(-9999)
  let world = given
  fillsDesk(on, () => world)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  store.set('tvWallet', W)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const look = async () => String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long BTC here' } as never)).result ?? '')
  const text = await look()
  if (text.includes('Still open: long BTC')) expect(text).toMatch(/^· Newest trades missing: the address has more fills than the desk reads at once\. Their trades here are as of 2026-11-16 \d\d:\d\d UTC\.\n· Their last trip: long BTC, /m)
  expect(text).not.toMatch(banned)
  // A read that holds them all says nothing of it.
  world = given.slice(-1000)
  await clock.advance(61_000)
  const whole = await look()
  expect(whole).toMatch(/^· Their last trip: long BTC, /m)
  expect(whole).not.toMatch(/missing/)
  await $.command.run(typed('lab-trades', 'off'))
})

test('fills: in bar replay before the point the read stopped at, nothing is missing', { timeoutMs: 60_000 }, async ($, on) => {
  const all = busyFills()
  const desk = fillsDesk(on, () => all)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 380'))
  desk.isFailing = n => n >= 2
  let text: string | null = null
  const asked = $.command.run(typed('lab-trades', W)).then(r => (text = r.text ?? ''))
  for (let k = 0; k < 50 && text === null; k++) await clock.advance(100)
  await asked
  expect(text ?? '').toMatch(/^Trades of 0xabab…abab over the last 90 days: 9\d\d finished round trips/)
  await $.command.run(typed('lab-chart', 'replay off'))
  await $.command.run(typed('lab-trades', 'off'))
})

// ---- 9 and 10. Your trades next to the alerts

const alertAt = (id: number, at: number, side: 'long' | 'short' = 'long', interval = '1h'): TvAlert => ({ id: String(id), at, coin: 'BTC', interval, side, name: 'dip' })

test('habits: alerts older than the candles held give no moves to compare', () => {
  const start = NOW - 17 * D
  const c: Candle[] = Array.from({ length: 4896 }, (_, i) => ({ t: start + i * 5 * M, o: 100 + i, h: 102 + i, l: 99 + i, c: 101 + i, v: 1 }))
  const old = Array.from({ length: 24 }, (_, i) => alertAt(i, NOW - (60 - i) * D, 'long', '5m'))
  const trips = roundTrips(parseFills(old.flatMap((a, i) => (i % 2 ? [raw('BTC', 'B', 1, 100, a.at + M, 0), raw('BTC', 'A', 1, 101, a.at + H, 1, 1)] : []))))
  const text = habitsText(alertHabits(old, trips, a => a.coin ?? null), a => moveAfter(a, c))
  expect(text).toMatch(/you took 12 and skipped 12 /)
  expect(text).toMatch(/Taken vs skipped moves: 0 taken and 0 skipped graded so far; each side needs 10, so no numbers yet\./)
})

/** `n` trips of +$100 net, a day apart, each with `each` hourly alerts in the hours before it. */
function alertedTrips(n: number, each: number): { alerts: TvAlert[]; trips: Trip[] } {
  const fills: Record<string, unknown>[] = []
  const alerts: TvAlert[] = []
  for (let i = 0; i < n; i++) {
    const open = T0 + i * D
    fills.push(raw('BTC', 'B', 1, 100, open, 0, 0, 0), raw('BTC', 'A', 1, 200, open + H, 1, 100, 0))
    for (let k = each; k >= 1; k--) alerts.push(alertAt(i * 10 + k, open - k * H))
  }
  return { alerts, trips: roundTrips(parseFills(fills)) }
}

test('habits: one trade counts once, however many alerts came before it', () => {
  // 6 trips of +$100, two alerts before each: $600, and too few for numbers.
  const six = alertedTrips(6, 2)
  const few = habitsText(alertHabits(six.alerts, six.trips, a => a.coin ?? null), () => 0.01)
  expect(few).toMatch(/^Of 12 long or short alerts on coins you trade, you took 12 and skipped 0 \(.*\)\. The 12 taken led to 6 trades; below, each trade counts once\.$/m)
  expect(few).not.toMatch(/Trips that followed an alert/)
  expect(few).not.toMatch(/Median time from alert/)
  expect(few).toMatch(/Taken vs skipped moves: 6 taken and 0 skipped graded so far; each side needs 10, so no numbers yet\./)
  // 12 trips: the net is the 12 trips' own, and the wait is from the first alert each one answered.
  const more = alertedTrips(12, 2)
  const text = habitsText(alertHabits([...more.alerts].reverse(), more.trips, a => a.coin ?? null), () => 0.01)
  expect(text).toMatch(/you took 24 and skipped 0/)
  expect(text).toMatch(/^Trips that followed an alert: net \+\$1,200, made money 100%\.$/m)
  expect(text).toMatch(/^Median time from alert to your trade: 2\.0 hours\.$/m)
  // One alert a trade: the words are as they were.
  const plain = alertedTrips(3, 1)
  expect(habitsText(alertHabits(plain.alerts, plain.trips, a => a.coin ?? null), () => null)).toMatch(/^Of 3 long or short alerts on coins you trade, you took 3 and skipped 0 \(taken = a trip opened its way within 3 of its candles\)\.$/m)
  for (const t of [few, text]) expect(t).not.toMatch(banned)
})

// ---- 11. Positions opened before the read

test('fills on a position opened before the read are counted apart, and only those', () => {
  const fills = parseFills([
    raw('ETH', 'A', 2, 3400, NOW - 5 * D, 10, 1800),
    raw('ETH', 'B', 1, 3400, NOW - 4 * D, 8),
    // The rest closes and flips short: the closing part belongs to the old one, the short is a new trip.
    raw('ETH', 'A', 12, 3500, NOW - 3 * D, 9, 900),
    raw('ETH', 'B', 3, 3400, NOW - 2 * D, -3, 300),
    raw('BTC', 'B', 1, 97_000, NOW - 2 * D, 0),
    raw('BTC', 'A', 1, 97_500, NOW - D, 1, 500),
  ])
  const older = olderFills(fills)
  expect(older.map(x => `${x.coin} ${x.isClose ? 'close' : 'add'} ${x.pnl}`)).toEqual(['ETH close 1800', 'ETH add 0', 'ETH close 900'])
  expect(roundTrips(fills)).toHaveLength(2)
  expect(olderText(older, 'these 90 days')).toBe('On positions opened before these 90 days, so not counted here: ETH 1 add and 2 closes, realised +$2,700 before fees.')
  expect(olderText([], 'these 90 days')).toBe('')
})

/** ETH long of 10 opened 100 days ago, three part closes this week, +$6,000. */
const OLD_ETH = [raw('ETH', 'A', 2, 3400, NOW - 5 * D, 10, 1800, 1, 1), raw('ETH', 'A', 2, 3500, NOW - 3 * D, 8, 2000, 1, 2), raw('ETH', 'A', 2, 3600, NOW - D, 6, 2200, 1, 3)]
const BTC_ETH = [raw('BTC', 'B', 1, 97_000, NOW - 9 * H, 0, 0, 1, 11), raw('BTC', 'A', 1, 97_500, NOW - 7 * H, 1, 500, 1, 12), raw('ETH', 'B', 1, 3400, NOW - 6 * H, 0, 0, 1, 13), raw('ETH', 'A', 1, 3300, NOW - 5 * H, 1, -100, 1, 14)]
const SOL_ONLY = [raw('SOL', 'B', 1, 200, NOW - 9 * H, 0, 0, 1, 21), raw('SOL', 'A', 1, 210, NOW - 7 * H, 1, 10, 1, 22)]

test('/lab-trades says the closes on an older position; "No perp trades" only when there are no fills', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { fills: (user, start) => (user === W ? OLD_ETH : user === W2 ? [...OLD_ETH, ...BTC_ETH.slice(0, 2)] : []).filter(f => Number(f.time) >= start), candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run(typed('lab-trades', args))).text ?? ''
  const text = await run(W)
  expect(text).toBe(
    [
      'No round trip of 0xabab…abab started in the last 90 days.',
      'On positions opened before these 90 days, so not counted here: ETH 3 closes, realised +$6,000 before fees.',
      'Next: /lab-chart ETH',
      'Market data: Hyperliquid public API',
    ].join('\n'),
  )
  expect(nextSuggestion(text)).toBe('/lab-chart ETH')
  const week = await run('week')
  expect(week).toMatch(/^No round trip finished in the last 7 days\.\nOn positions opened before these 90 days, so not counted here: ETH 3 closes, realised \+\$6,000 before fees\.\nNext: /)
  // In a shorter window, only the closes in it.
  expect(await run('2 days')).toMatch(/^No round trip finished in the last 2 days\.\nOn positions opened before these 90 days, so not counted here: ETH 1 close, realised \+\$2,200 before fees\.$/m)
  expect(await run('1 day')).toMatch(/ETH 1 close, /)
  // With other trades too.
  const both = await run(W2)
  expect(both).toMatch(/^Trades of 0xefef…efef over the last 90 days: 1 finished round trip /)
  expect(both).toMatch(/^On positions opened before these 90 days, so not counted here: ETH 3 closes, realised \+\$6,000 before fees\.$/m)
  expect(await run('week')).toMatch(/^Trades of 0xefef…efef closed in the last 7 days: 1 round trip.*\n(?:.*\n)*On positions opened before these 90 days, so not counted here: ETH 3 closes/m)
  // No fills at all: the words as before.
  expect(await run(W3)).toMatch(/^No perp trades for 0x1212…1212 in the last 90 days\. A vault or sub-account has its own address/)
  expect(await run('week')).toMatch(/^No trades closed in the last 7 days\.\nNext: /)
  for (const t of [text, week, both]) expect(t).not.toMatch(banned)
  await run('off')
})

// ---- 12. What is still open

test('an open trade shows what is still open of it, on the list and on its pin', () => {
  // 1 ETH, half closed, half added again: 1 still open of the 1.5 traded.
  const part = roundTrips(parseFills([raw('ETH', 'B', 1, 3000, T0, 0), raw('ETH', 'A', 0.5, 3100, T0 + H, 1, 50), raw('ETH', 'B', 0.5, 3050, T0 + 2 * H, 0.5)]))
  expect(tripList(part)).toMatch(/ETH long 1\.50 at 3016\.7 · 1\.00 still open$/)
  expect(tripPins(part, 'ETH').map(p => p.label)).toEqual(['long 1.00 open'])
  // 0.9 of 1 closed: 0.1 is open, a short the same way.
  const tenth = roundTrips(parseFills([raw('ETH', 'A', 1, 3000, T0, 0), raw('ETH', 'B', 0.9, 2900, T0 + H, -1, 90)]))
  expect(tripList(tenth)).toMatch(/ETH short 1\.00 at 3000\.0 · 0\.100 still open$/)
  expect(tripPins(tenth, 'ETH')[0]?.label).toBe('short 0.100 open')
  // Nothing closed yet, and a finished one: as before.
  const all = roundTrips(parseFills([raw('BTC', 'B', 1, 100, T0, 0), raw('BTC', 'B', 0.5, 100, T0 + H, 1)]))
  expect(tripList(all)).toMatch(/BTC long 1\.50 at 100\.00 · open$/)
  expect(tripPins(all, 'BTC')[0]?.label).toBe('long 1.50')
  const done = roundTrips(parseFills([raw('BTC', 'B', 2, 100, T0, 0), raw('BTC', 'A', 1, 110, T0 + H, 2, 10), raw('BTC', 'A', 1, 110, T0 + 2 * H, 1, 10)]))
  expect(tripList(done)).toMatch(/BTC long 2\.00 at 100\.00 → 110\.00, \+\$17$/)
  expect(tripPins(done, 'BTC')[0]?.label).toBe('long 2.00')
  // A pin's label has 24 characters at most on the chart.
  const big = roundTrips(parseFills([raw('kPEPE', 'A', 123_456_789, 0.01, T0, 0), raw('kPEPE', 'B', 1_000_000, 0.01, T0 + H, -123_456_789)]))
  expect(tripPins(big, 'kPEPE')[0]?.label.length ?? 99).toBeLessThanOrEqual(24)
  expect(tripsText(part, W, 90)).toMatch(/0 finished round trips, 1 still open/)
  expect(windowText(part, W, 7, NOW)).toMatch(/Still open: long ETH since /)
})

// ---- 13. Another address

test('another address: no chart keeps the last one\'s trades, and one read once is not pinned', { timeoutMs: 60_000 }, async ($, on) => {
  const fillsOf: Record<string, Record<string, unknown>[]> = { [W2]: BTC_ETH, [W3]: SOL_ONLY, [W]: BTC_ETH.slice(2) }
  engine(on, { fills: (user, start) => (fillsOf[user] ?? []).filter(f => Number(f.time) >= start), candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (name: string, args: string) => (await $.command.run(typed(name, args))).text ?? ''
  const tool = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: TRADES_TOOL_NAME, ...input } as never)).result ?? '')
  const layers = () => rowsIn<{ name: string; coin: string }>(store.get('layers'))
  const pinned = () => layers().filter(l => l.name === TRADE_LAYER).map(l => l.coin).sort()
  await run('lab-chart', 'BTC 1h')
  await run('lab-trades', W2)
  await run('lab-chart', 'ETH 1h')
  expect(await run('lab-trades', '')).toMatch(/^Pinned on ETH 1h in purple: 2 on the candles shown/m)
  expect(pinned()).toEqual(['BTC', 'ETH'])
  // Another address read once by Claude: its trades are said, not pinned under "Your trades".
  const once = await tool({ wallet: W3 })
  expect(once).toMatch(/^Trades of 0x1212…1212 /)
  expect(once).toMatch(/^Not pinned: only the trades of the address set with \/lab-trades go on the chart\.$/m)
  expect(once).not.toMatch(/Pinned on/)
  expect(once).toMatch(/was read once and not kept/)
  expect(pinned()).toEqual(['BTC', 'ETH'])
  // Nor does one that trades the coin on the chart change their own pins there.
  const own = JSON.stringify(layers())
  expect(await tool({ wallet: W })).toMatch(/^Not pinned: /m)
  expect(JSON.stringify(layers())).toBe(own)
  // The same address again: its pins stay.
  await run('lab-trades', `${W2} week`)
  expect(pinned()).toEqual(['BTC', 'ETH'])
  // Another address kept, one that trades SOL only: nothing of the last one stays on BTC or ETH.
  await run('lab-trades', W3)
  expect(pinned()).toEqual(['SOL'])
  // The same through Claude's keep, whatever it asks next; other layers stay.
  await $.tool.call({ tool: 'mcp__lab-desk__chart', layers: [{ name: 'mine', pins: [{ time: '2026-11-16T08:00', label: 'a' }] }] } as never)
  await tool({ wallet: W2, keep: true, position: true })
  expect(pinned()).toEqual([])
  expect(layers().map(l => l.name)).toEqual(['mine'])
  await run('lab-trades', 'off')
})

for (const next of ['another', 'none'] as const)
  test(`the address ${next === 'another' ? 'changed' : 'forgotten'} while its chart was still opening: its trades do not stay on it`, { timeoutMs: 60_000 }, async ($, on) => {
    const fillsOf: Record<string, Record<string, unknown>[]> = { [W2]: BTC_ETH, [W3]: SOL_ONLY }
    let release = () => {}
    let isHeld = false
    const gate = new Promise<void>(r => (release = r))
    engine(on, {
      fills: (user, start) => (fillsOf[user] ?? []).filter(f => Number(f.time) >= start),
      candles: () => candlesFixture(400),
      delay: body => {
        if (isHeld || !body.includes('candleSnapshot') || !body.includes('BTC')) return undefined
        isHeld = true
        return gate
      },
    })
    const clock = mock.clock(on, { now: NOW })
    const store = memStore(on)
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
    const run = async (args: string) => (await $.command.run(typed('lab-trades', args))).text ?? ''
    // The first address trades BTC and ETH: the BTC chart is opening for its pins when the next words come.
    const first = run(W2)
    for (let k = 0; k < 50 && !isHeld; k++) await clock.advance(20)
    expect(isHeld).toBe(true)
    await run(next === 'another' ? `${W3} week` : 'off')
    release()
    const text = await first
    expect(((store.get('layers') ?? []) as { name: string }[]).filter(l => l.name === TRADE_LAYER)).toEqual([])
    expect(text).not.toMatch(/^Pinned on/m)
    expect(text).toMatch(/^Not pinned: only the trades of the address set with \/lab-trades go on the chart\.$/m)
    await run('off')
  })
