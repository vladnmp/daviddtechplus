// 1.5.2, before the public show: a funding read that stops partway holds the verdict (a test and the Swarm), a place
// Binance does not serve runs the test on Hyperliquid's own candles, a candle file over 4 MiB, plain words for making
// room in the desk's notes, and a trade whose price moved one way while its result went the other.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'

import { parseCandles } from '../hooks/data'
import { honestTest, parseTest } from '../hooks/honest'
import type { TestSpec } from '../hooks/honest'
import { fullNote } from '../hooks/register'
import { testerSvg } from '../hooks/tester'
import { NOW, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000

/** Hourly funding rows from `start` to NOW, 500 a page as Hyperliquid answers; `busy(ask)` true answers 429 to that ask. */
function fundingPages(busy: (ask: number) => boolean, log?: (start: number) => void) {
  let asks = 0
  return (_coin: string, start: number) => {
    asks++
    log?.(start)
    if (busy(asks)) return null
    const rows: Record<string, unknown>[] = []
    for (let t = Math.ceil(start / H) * H; t < NOW && rows.length < 500; t += H) rows.push({ coin: 'BTC', fundingRate: '0.0000125', premium: '0', time: t })
    return rows
  }
}

/** A test's own words when it is the first try on BTC 1h: judged on its own, or one try so far. */
const FIRST = /the first try on BTC 1h|\b1 try on BTC 1h so far/

const run = async ($: Engine, name: string, args: string) => (await $.command.run(typed(name, args))).text ?? ''

/** The same, moving the mocked clock 100 ms at a time while the command runs (a failed funding page waits before it is asked again). */
async function runTicking($: Engine, clock: MockClock, name: string, args: string): Promise<string> {
  let done = false
  const pending = run($, name, args).then(t => ((done = true), t))
  for (let k = 0; k < 300 && !done; k++) await clock.advance(100)
  return pending
}

test('funding that stops partway holds the verdict, counts no try, and the next ask reads on from what was kept', { timeoutMs: 20000 }, async ($, on) => {
  // 1100 hourly candles: 3 funding pages. Hyperliquid answers the first, then is busy (the page asked again too).
  let isBusy = true
  const starts: number[] = []
  engine(on, { candles: () => candlesFixture(1100), funding: fundingPages(ask => isBusy && ask >= 2, s => starts.push(s)) })
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const held = await runTicking($, clock, 'lab-test', 'rsi < 50 exit rsi > 55')
  expect(held).toMatch(/Hyperliquid was busy partway through BTC's funding/)
  expect(held).toMatch(/what came is kept/)
  expect(held).toMatch(/Try again in a minute\.\nNext: \/lab-test /)
  expect(held).not.toMatch(/^Luck check/m)
  expect(held).not.toMatch(/^Unseen part/m)
  expect(held).not.toMatch(/^Picture: /m)
  // The busy page was asked twice (once more after it failed), then the read stopped.
  expect(starts.length).toBe(3)
  expect(starts[2]).toBe(starts[1])
  const first = starts[0] as number
  isBusy = false
  starts.length = 0
  const again = await run($, 'lab-test', 'rsi < 45 exit rsi > 55')
  // The held ask counted nothing: another rule is the first try. And the read went on from where the kept rows end.
  expect(again).toMatch(FIRST)
  expect(again).not.toMatch(/busy/)
  expect(Math.min(...starts)).toBeGreaterThan(first)
})

test('a funding page that fails once is asked again, and the test runs whole', { timeoutMs: 20000 }, async ($, on) => {
  let asks = 0
  engine(on, { candles: () => candlesFixture(1100), funding: fundingPages(ask => ask === 2, () => asks++) })
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = await runTicking($, clock, 'lab-test', 'rsi < 50 exit rsi > 55')
  expect(text).not.toMatch(/busy/)
  expect(text).toMatch(FIRST)
  // Page 1, page 2 (busy), page 2 again, page 3.
  expect(asks).toBe(4)
})

test('a long funding read asks its pages back to back (a wait counts in a slash command\'s 10 s); only a failed page waits, once a read', { timeoutMs: 60_000 }, async ($, on) => {
  const at: number[] = []
  const clock = mock.clock(on, { now: NOW })
  // 5000 hourly candles: 10 pages. Each answers; the read takes no time of the clock's.
  let busyAt = 0
  engine(on, { candles: () => candlesFixture(5000), funding: fundingPages(ask => ask === busyAt, () => at.push(clock.now())) })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = await runTicking($, clock, 'lab-test', 'rsi < 50 exit rsi > 55')
  expect(text).not.toMatch(/busy/)
  expect(at.length).toBe(10)
  expect((at.at(-1) as number) - (at[0] as number)).toBe(0)
})

test('a funding read waits 500 ms before it asks a failed page again, and a second failure holds the test', { timeoutMs: 60_000 }, async ($, on) => {
  const at: number[] = []
  const clock = mock.clock(on, { now: NOW })
  // 5000 hourly candles: 10 pages. Page 4 fails once (asked again 500 ms later), then page 7 fails: no second wait.
  engine(on, { candles: () => candlesFixture(5000), funding: fundingPages(ask => ask === 4 || ask === 8, () => at.push(clock.now())) })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const held = await runTicking($, clock, 'lab-test', 'rsi < 50 exit rsi > 55')
  expect(held).toMatch(/Hyperliquid was busy partway through BTC's funding/)
  // Pages 1-3, page 4, page 4 again, pages 5-6, page 7 (busy): the read stops there.
  expect(at.length).toBe(8)
  expect((at[4] as number) - (at[3] as number)).toBe(500)
  expect((at[7] as number) - (at[0] as number)).toBe(500)
})

test('the Swarm holds too when funding stops partway: nothing is judged and no rule counts as a try', { timeoutMs: 20000 }, async ($, on) => {
  let isBusy = true
  engine(on, { candles: () => candlesFixture(1200), funding: fundingPages(ask => isBusy && ask >= 2) })
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const held = await runTicking($, clock, 'lab-swarm', 'BTC 1h: rsi < 40 hold 6; rsi > 60 hold 6 short')
  expect(held).toMatch(/^Swarm: Hyperliquid was busy partway through BTC's funding/)
  expect(held).toMatch(/what came is kept/)
  expect(held).not.toMatch(/^Luck check/m)
  isBusy = false
  // The two rules were not counted: a new test is the first try on BTC 1h.
  expect(await run($, 'lab-test', 'rsi < 45 exit rsi > 55 on 1h')).toMatch(/1 try on BTC 1h so far/)
})

const GEO = JSON.stringify({ code: 0, msg: 'Service unavailable from a restricted location.' })

test('a place Binance does not serve: the same test runs on Hyperliquid\'s own candles, said in one line', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(1100), get: url => (url.includes('binance.com') ? { status: 451, text: GEO } : undefined) })
  mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = await run($, 'lab-test', 'rsi < 50 exit rsi > 55 on 1h deep')
  const lines = text.split('\n')
  expect(lines[0]).toBe("Binance does not serve this location, so this test ran on Hyperliquid's own candles instead of years of Binance's.")
  expect(text).toMatch(/^Test: BTC 1h on Hyperliquid, long/m)
  expect(text).toMatch(FIRST)
  // It never points back to a venue that refused: no "deep" in its hints.
  expect(lines.slice(1).join('\n')).not.toMatch(/"deep"|\bdeep\b/)
  // The tool, as Claude calls it, does the same.
  const tool = String((await $.tool.call({ tool: 'mcp__lab-desk__chart_test', mark: false, deep: true, enter: 'rsi < 45', exit: 'rsi > 55', coin: 'BTC', interval: '1h' } as never)).result ?? '')
  expect(tool).toMatch(/^Binance does not serve this location, so this test ran on Hyperliquid's own candles/)
  expect(tool).toMatch(/^Test: BTC 1h on Hyperliquid/m)
})

/** A CSV of hourly candles ending at NOW, as many rows as asked, oldest first unless `newestFirst`. */
function bigCsv(rows: number, newestFirst = false): string {
  const lines: string[] = []
  for (let i = rows; i >= 1; i--) {
    const t = NOW - i * H
    const p = 400 + Math.sin(i / 7) * 20 + (i % 5)
    lines.push(`${t / 1000},${p.toFixed(2)},${(p + 3).toFixed(2)},${(p - 3).toFixed(2)},${(p + 1).toFixed(2)},${(1000 + (i % 97)).toFixed(1)}`)
  }
  return ['time,open,high,low,close,volume', ...(newestFirst ? lines.reverse() : lines)].join('\n')
}

/** The file at lab-charts/SPY_1h.csv: its size from stat, and reads as the engine gives them (4 MiB at most a read). */
function bigFile(on: On, text: string) {
  const reads: { offset?: number; length?: number }[] = []
  const at = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '').endsWith('lab-charts/SPY_1h.csv')
  on('fs.stat', (_, e, next) => (at(e.path) ? { value: { kind: 'file', size: text.length, mtimeMs: NOW, isLink: false } } : next(e)))
  on('fs.read', (_, e, next) => {
    if (!at(e.path)) return next(e)
    reads.push({ ...(e.offset !== undefined ? { offset: e.offset } : {}), ...(e.length !== undefined ? { length: e.length } : {}) })
    const from = e.offset ?? 0
    const to = e.length !== undefined ? from + e.length : text.length
    if (to - from > 4 * 1024 * 1024) throw new Error('over 4 MiB')
    return { value: text.slice(from, to) }
  })
  return reads
}

test('a candle file over 4 MiB: its last part is read in ranges, never said to be a wrong path', { timeoutMs: 60_000 }, async ($, on) => {
  const text = bigCsv(110_000)
  expect(text.length).toBeGreaterThan(4 * 1024 * 1024)
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  mock.store(on)
  const reads = bigFile(on, text)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const out = String((await $.tool.call({ tool: 'mcp__lab-desk__chart_test', file: 'lab-charts/SPY_1h.csv', coin: 'SPY', enter: 'rsi < 30', hold: 5, mark: false } as never)).result ?? '')
  expect(out).not.toMatch(/could not read/)
  expect(out).toMatch(/SPY_1h\.csv \(its last 50,000 candles\)/)
  expect(out).toMatch(/^Test: SPY \(file\) 1h on your file/m)
  // Every read a range of 4 MiB at most.
  expect(reads.every(r => r.length !== undefined && r.length <= 4 * 1024 * 1024)).toBe(true)
})

test('a candle file over 4 MiB, newest first: its first part holds the latest candles, and that is what is read', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  mock.store(on)
  bigFile(on, bigCsv(110_000, true))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const out = String((await $.tool.call({ tool: 'mcp__lab-desk__chart_test', file: 'lab-charts/SPY_1h.csv', coin: 'SPY', enter: 'rsi < 30', hold: 5, mark: false } as never)).result ?? '')
  expect(out).toMatch(/SPY_1h\.csv \(its last 50,000 candles\)/)
  // The latest candle read is the file's latest: the test ends at NOW's last closed hour.
  expect(out).toMatch(new RegExp(`to ${new Date(NOW - H).toISOString().slice(0, 10)}`))
})

test('the full-notes line says how to make room in plain words, never a tool field', () => {
  const s = fullNote('BTC 1h')
  expect(s).not.toMatch(/[a-z]_[a-z]/)
  expect(s).toContain('To make room, ask Claude to take old layers off the chart, or clear old TradingView alerts.')
})

function spec(o: Parameters<typeof parseTest>[0]): TestSpec {
  const s = parseTest(o)
  if ('error' in s) throw new Error(s.error)
  return s
}

test('the picture: a trade whose price moved its way but lost to costs says both, in one muted line', () => {
  const raw = parseCandles(candlesFixture(3000))
  const s = spec({ enter: 'close > open', hold: 3 })
  const r = honestTest(s, { enter: 'close > open' }, raw, [], 1, { venue: 'Hyperliquid' })
  const trades = r.unseen.trades.slice()
  const last = trades.at(-1)
  if (!last) throw new Error('no trades')
  // Price +0.07% the trade's way, fees and funding −0.09%: a loss of 0.02%.
  trades[trades.length - 1] = { ...last, gross: 0.0007, funding: 0, ret: -0.0002 }
  const cost = testerSvg({ result: { ...r, fundingFrom: NOW - 1000 * H, unseen: { ...r.unseen, trades } }, candles: raw, name: 'BTC', interval: '1h', at: NOW })
  expect(cost).toContain('>Lost 0.02%<')
  expect(cost).toContain('>price +0.07%<')
  expect(cost).toContain('>fees and funding −0.09%<')
  // With no funding read (a candle file), the costs are the fees alone.
  const file = testerSvg({ result: { ...r, fundingFrom: null, unseen: { ...r.unseen, trades } }, candles: raw, name: 'SPY', interval: '1h', at: NOW })
  expect(file).toContain('>fees −0.09%<')
  // Plain wins say neither.
  const wins = trades.map(t => ({ ...t, gross: 0.012, funding: 0, ret: 0.011 }))
  const plain = testerSvg({ result: { ...r, unseen: { ...r.unseen, trades: wins } }, candles: raw, name: 'BTC', interval: '1h', at: NOW })
  expect(plain).not.toMatch(/>price [+−]/)
})
