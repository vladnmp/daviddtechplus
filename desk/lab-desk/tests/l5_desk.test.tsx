// Live-like fills ("fill live", "size"), room for costs and the thin market now in the test reply (1.5.6): one l2Book
// read per single-coin Hyperliquid test, asked before the history and taken at reply time; none in practice, deep, a
// candle file or across. The luck line stays the close fills' own and the only one; the same rule is the same try.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { FILE_HEADER } from '../hooks/files'
import { TEST_TOOL_NAME, parseTestWords } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import { NOW, candlesFixture, engine, typed } from './fixtures'
import type { WorldOptions } from './fixtures'
import { BANNED, BTC_BOOK, GOLD_BOOK, TRB_BOOK, binanceDays, memStore } from './fixtures-t'

const D = 86_400_000

type Clock = ReturnType<typeof mock.clock>

/** The desk on 3000 hourly candles, a chart on BTC 1h, tools registered. */
async function desk($: Engine, on: Parameters<typeof engine>[0], opts: WorldOptions | ((clock: Clock) => WorldOptions) = {}) {
  const clock = mock.clock(on, { now: NOW })
  const w = engine(on, { candles: () => candlesFixture(3000), ...(typeof opts === 'function' ? opts(clock) : opts) })
  const mem = memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  return { w, clock, mem }
}

const run = async ($: Engine, args: Record<string, unknown>) => String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 3, interval: '1h', ...args } as never)).result ?? '')
const books = (w: { tally: Record<string, number[]> }) => w.tally.l2Book?.length ?? 0
const lineOf = (text: string, re: RegExp) => text.split('\n').filter(x => re.test(x))
const luck = (text: string) => lineOf(text, /^Luck check/)

/** The words every reply keeps: one luck line, one Next line, bare when it is new, no banned word. */
function plain(text: string) {
  expect(luck(text)).toHaveLength(1)
  expect(lineOf(text, /^Next: /)).toHaveLength(1)
  expect(text).not.toMatch(BANNED)
  expect(text).not.toMatch(/\bbp\b/)
}

test('L5-1: fill live on a deep book: the close result and its luck line as they were, one live-like line after the room for costs, one l2Book read', { timeoutMs: 60_000 }, async ($, on) => {
  const { w } = await desk($, on, { book: () => BTC_BOOK })
  const close = await run($, {})
  expect(books(w)).toBe(1)
  plain(close)
  // BTC's book costs far under the fee: no thin-market line; the room for costs on every test.
  expect(close).not.toMatch(/Thin market now|Live-like/)
  const lines = close.split('\n')
  const costs = lines.findIndex(x => x.startsWith('Unseen costs:'))
  expect(lines[costs + 1]).toMatch(/^Room for costs on top of the fee: \d+\.\d{3}% a side across all [\d,]+ trades\.$/)
  expect(lines[costs + 2]).toMatch(/^Nearby settings/)
  const live = await run($, { fill: 'live' })
  expect(books(w)).toBe(2)
  plain(live)
  const lv = live.split('\n')
  const at = lv.findIndex(x => x.startsWith('Unseen costs:'))
  expect(lv[at + 1]).toBe(lines[costs + 1])
  const unseen = /all together ([+-][\d.]+%)/.exec(lines.find(x => x.startsWith('Unseen (last 30%')) ?? '')?.[1]
  expect(lv[at + 2]).toMatch(new RegExp(`^Live-like fills, (?:under )?0\\.00\\d% a side worse \\(order book now, \\$10,000\\): unseen [+-][\\d.]+% instead of \\${unseen}\\.$`))
  expect(lineOf(live, /Live-like|Thin market/)).toHaveLength(1)
  // L5-5: the same rule with fill live is the same try: the luck line word for word.
  expect(luck(live)).toEqual(luck(close))
  // The test's own words, up to the luck line, as the close test said them.
  const core = (t: string) => {
    const ls = t.split('\n')
    return ls.slice(0, ls.findIndex(x => x.startsWith('Luck check')) + 1).filter(x => !x.startsWith('Live-like'))
  }
  expect(core(live)).toEqual(core(close))
})

test('B13: a thin book says the thin market now, the Next line stays the test\'s own; with fill live the live-like line replaces it', { timeoutMs: 60_000 }, async ($, on) => {
  const { w } = await desk($, on, { book: () => TRB_BOOK })
  const close = await run($, {})
  plain(close)
  const lines = close.split('\n')
  const costs = lines.findIndex(x => x.startsWith('Unseen costs:'))
  expect(lines[costs + 2]).toBe('Thin market now: a $10,000 order costs about 0.18% a side, 4 times the fee, from the order book now.')
  // The rule held, so the next step is other coins, as on a deep book; a rule that lost is not sent to live-like fills.
  expect(lineOf(close, /^Next: /)[0]).toBe('Next: /lab-test close > open hold 3 across ETH SOL on 1h')
  const lost = await run($, { hold: 5 })
  expect(lost).toMatch(/^Luck check: on the unseen part it lost/m)
  expect(lost).toMatch(/^Thin market now: a \$10,000 order costs about 0\.18% a side/m)
  expect(lineOf(lost, /^Next: /)[0]).toBe('Next: ask Claude "find me something different on BTC 1h"')
  const again = (await $.command.run(typed('lab-test', 'close > open hold 3 on 1h fill live'))).text ?? ''
  plain(again)
  expect(books(w)).toBe(3)
  expect(again).not.toMatch(/Thin market now/)
  expect(lineOf(again, /^Live-like fills, \d\.\d{3}% a side worse \(order book now, \$10,000\): unseen [+-][\d.]+% instead of [+-][\d.]+%\.$/)).toHaveLength(1)
  // The same rule is no new try: only the other rule tested in between joined the luck check.
  expect(luck(again)).toEqual(luck(await run($, {})))
  // A size given without fill live sizes the thin-market line.
  const small = await run($, { size: 1000 })
  expect(small).toMatch(/^Thin market now: a \$1,000 order costs about 0\.059% a side, 1\.3 times the fee, from the order book now\.$/m)
  expect(small).not.toMatch(/Size is for/)
  // A size the book cannot fill: the thin market says so.
  const big = await run($, { size: 100_000 })
  expect(big).toMatch(/^Thin market now: a \$100,000 order does not fill in the order book now \(about \$19,000 on the thinner side\)\.$/m)
  for (const t of [small, big]) expect(lineOf(t, /^Next: /)).toEqual(lineOf(close, /^Next: /))
})

test('L5-2: a size the book cannot fill is said with the size that fits, named in the Next line; the verdict is unchanged', { timeoutMs: 60_000 }, async ($, on) => {
  await desk($, on, { book: () => TRB_BOOK })
  const close = await run($, {})
  const big = await run($, { fill: 'live', size: 100_000 })
  plain(big)
  expect(big).toMatch(/^Live-like fills: \$100,000 does not fill in the order book now \(about \$19,000 on the thinner side\)\. Size 10000 fits\.$/m)
  expect(big).not.toMatch(/Thin market now/)
  const unseen = (t: string) => lineOf(t, /^Unseen \(last 30%/)
  expect(unseen(big)).toEqual(unseen(close))
  expect(luck(big)).toEqual(luck(close))
  const next = lineOf(big, /^Next: /)[0] ?? ''
  expect(next).toBe('Next: /lab-test close > open hold 3 on 1h fill live size 10000')
  expect(nextSuggestion(big)).toBe(next.slice('Next: '.length))
  // Typed back as it is: it fills now.
  const fits = (await $.command.run(typed('lab-test', next.slice('Next: /lab-test '.length)))).text ?? ''
  expect(fits).toMatch(/^Live-like fills, \d\.\d{3}% a side worse \(order book now, \$10,000\): /m)
})

test('typed: "fill live" and "size" anywhere, a coin named last still read; "size abc" and "fill" alone say what they take', { timeoutMs: 60_000 }, async ($, on) => {
  const { w } = await desk($, on, { book: () => BTC_BOOK })
  const one = (await $.command.run(typed('lab-test', 'close > open hold 3 on 1h fill live size 1000'))).text ?? ''
  expect(one).toMatch(/^Live-like fills, \d\.\d{3}% a side worse \(order book now, \$1,000\): /m)
  const eth = (await $.command.run(typed('lab-test', 'close > open hold 3 fill live on eth 1h'))).text ?? ''
  expect(eth).toMatch(/^Test: ETH 1h on Hyperliquid/)
  expect(eth).toMatch(/^Live-like fills, /m)
  expect(w.requests.filter(b => b.includes('"l2Book"')).at(-1)).toBe(JSON.stringify({ type: 'l2Book', coin: 'ETH' }))
  const before = w.requests.length
  expect((await $.command.run(typed('lab-test', 'close > open hold 3 size abc'))).text).toBe('Test: "size" takes a dollar amount, e.g. size 1000.\nNext: /lab-test rsi < 30 exit rsi > 50 fill live size 1000')
  expect((await $.command.run(typed('lab-test', 'close > open hold 3 fill'))).text).toBe('Test: "fill" takes live or close, e.g. fill live.\nNext: /lab-test rsi < 30 exit rsi > 50 fill live size 1000')
  // The tool's own fields (and a typed size 0), checked before anything is read.
  const tryLive = '\nNext: /lab-test rsi < 30 exit rsi > 50 fill live size 1000'
  expect(await run($, { size: -5 })).toBe(`Test: size takes a dollar amount, e.g. size 1000.${tryLive}`)
  expect(await run($, { size: 'lots' })).toBe(`Test: size takes a dollar amount, e.g. size 1000.${tryLive}`)
  expect(await run($, { fill: 'fast' })).toBe(`Test: fill takes live or close, e.g. fill live.${tryLive}`)
  expect((await $.command.run(typed('lab-test', 'close > open hold 3 size 0'))).text).toBe(`Test: size takes a dollar amount, e.g. size 1000.${tryLive}`)
  expect(w.requests.length).toBe(before)
  // Commas between the words, as people type them.
  for (const said of ['close > open hold 3 fill live, size 1000', 'close > open hold 3, fill live, size 1,000 on 1h'])
    expect((await $.command.run(typed('lab-test', said))).text).toMatch(/^Live-like fills, \d\.\d{3}% a side worse \(order book now, \$1,000\): /m)
  // Written into enter, as an AI might: taken out, the same test.
  const inEnter = await run($, { enter: 'close > open fill live size 1000', hold: 3, coin: 'BTC' })
  expect(inEnter).toMatch(/^Test: BTC 1h on Hyperliquid, long, enter when close > open, exit after 3 candles\./)
  expect(inEnter).toMatch(/^Live-like fills, \d\.\d{3}% a side worse \(order book now, \$1,000\): /m)
  // fill close is the test as it always was.
  const closeFill = await run($, { fill: 'close' })
  expect(closeFill).not.toMatch(/Live-like/)
})

test('under 10 unseen trades: the live-like line says the cost a side and no result, as the test holds its own numbers back; the Next line keeps the words where they run', { timeoutMs: 60_000 }, async ($, on) => {
  await desk($, on, { book: coin => (coin === 'xyz:GOLD' ? GOLD_BOOK : TRB_BOOK), markets: true })
  const few = await run($, { hold: 200, fill: 'live' })
  plain(few)
  expect(few).toMatch(/^Unseen \(last 30%, the part that counts\): \d trades .*: under 10, no numbers/m)
  expect(lineOf(few, /Live-like/)).toEqual([expect.stringMatching(/^Live-like fills, 0\.\d{3}% a side worse \(order book now, \$10,000\); under 10 unseen trades, no numbers\.$/)])
  // Too few trades is the thing to mend: "deep" (no live-like fills there), never the same few trades at another size.
  const deep = 'Next: /lab-test close > open hold 200 deep'
  expect(lineOf(few, /^Next: /)).toEqual([deep])
  const big = await run($, { hold: 200, fill: 'live', size: 100_000 })
  expect(big).toMatch(/^Live-like fills: \$100,000 does not fill in the order book now \(about \$19,000 on the thinner side\)\. Size 10000 fits\.$/m)
  expect(lineOf(big, /^Next: /)).toEqual([deep])
  // A market has no "deep": its shorter interval runs live-like fills too, so the command is named as it was asked.
  const gold = await run($, { coin: 'gold', interval: '4h', hold: 200, fill: 'live', size: 1000 })
  expect(gold).toMatch(/^Test: Gold 4h on Hyperliquid/)
  expect(lineOf(gold, /^Next: /)).toEqual(['Next: /lab-test close > open hold 200 on 1h fill live size 1000'])
  expect(nextSuggestion(gold)).toBe('/lab-test close > open hold 200 on 1h fill live size 1000')
  const goldAway = await run($, { coin: 'gold', interval: '4h', hold: 200, fill: 'live', mark: false })
  expect(lineOf(goldAway, /^Next: /)).toEqual(['Next: /lab-test close > open hold 200 on 1h fill live'])
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const goldAsk = await run($, { coin: 'gold', interval: '4h', hold: 200, fill: 'live', mark: false })
  expect(lineOf(goldAsk, /^Next: /)).toEqual(['Next: ask Claude "test close > open hold 200 on Gold 1h with fill live"'])
  for (const t of [few, big, gold, goldAsk]) expect(t).not.toMatch(/unseen [+-]\d/)
})

test('nothing asked is passed over in silence: a size without fill live, and fill live with no unseen trade, each get one line', { timeoutMs: 60_000 }, async ($, on) => {
  const { w } = await desk($, on, { book: () => BTC_BOOK, get: binanceDays })
  const close = await run($, {})
  const size = await run($, { size: 1000 })
  plain(size)
  expect(lineOf(size, /^Size is for|Live-like|Thin market/)).toEqual(['Size is for live-like fills: add fill live.'])
  expect(size.split('\n').filter(x => !x.startsWith('Size is for'))).toEqual((await run($, {})).split('\n'))
  expect(luck(size)).toEqual(luck(close))
  // Added as it says, typed: priced at that size.
  expect((await $.command.run(typed('lab-test', 'close > open hold 3 size 1000 fill live'))).text).toMatch(/^Live-like fills, .*\(order book now, \$1,000\): /m)
  // "fill close" is a choice: the test as it always was.
  expect(await run($, { fill: 'close', size: 1000 })).not.toMatch(/Size is for|Live-like/)
  // Where live-like fills cannot run, the size gets that reason, not "add fill live".
  const before = books(w)
  expect(lineOf(await run($, { size: 1000, deep: true, interval: '1d' }), /Size is for|Live-like/)).toEqual([`Live-like fills read Hyperliquid's order book, so they run without "deep".`])
  expect((await run($, { size: 1000, coins: ['BTC', 'ETH'] })).split('\n')[1]).toBe('Live-like fills run on one coin at a time.')
  expect(books(w)).toBe(before)
  // No trade at all: nothing to price, said so.
  const none = await run($, { enter: 'close > 1000000', fill: 'live' })
  expect(none).toMatch(/^Unseen \(last 30%, the part that counts\): no trades\.$/m)
  expect(lineOf(none, /Live-like/)).toEqual(['Live-like fills: no unseen trades to price.'])
  for (const t of [size, none]) expect(t).not.toMatch(BANNED)
})

test('the Swarm runs on close fills only, so a rule with "fill live" or "size" in it is not understood there, never run without a word', { timeoutMs: 60_000 }, async ($, on) => {
  const { mem } = await desk($, on, { book: () => BTC_BOOK })
  const text = (await $.command.run(typed('lab-swarm', 'BTC 1h: close > open hold 3 fill live; close > open hold 5 size 1000'))).text ?? ''
  expect(text).toMatch(/Not understood: close > open hold 3 fill live · close > open hold 5 size 1000\./)
  expect(text).not.toMatch(/Best on the seen part/)
  expect(mem.store.has('ledger')).toBe(false)
  // parseTestWords reads a rule's own words only: the test takes the fill words out before it.
  expect(parseTestWords('rsi < 30 hold 3')).toEqual({ enter: 'rsi < 30', hold: 3 })
  expect(parseTestWords('rsi < 30 hold 3 fill live')?.enter).toBe('rsi < 30 fill live')
})

test('L5-4: no book in practice, deep, a candle file or across, each said in one line when live-like fills are asked; a market reads its own book', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, mem } = await desk($, on, { book: coin => (coin === 'xyz:GOLD' ? GOLD_BOOK : BTC_BOOK), markets: true, get: binanceDays })
  // Across: the line under the first, no book read.
  const across = await run($, { fill: 'live', coins: ['BTC', 'ETH'] })
  expect(across.split('\n')[1]).toBe('Live-like fills run on one coin at a time.')
  expect(books(w)).toBe(0)
  // Deep: Binance's candles and fees, no book.
  const deep = await run($, { fill: 'live', deep: true, interval: '1d' })
  expect(deep).toMatch(/^Test: BTC 1d on Binance/)
  expect(deep).toMatch(/^Live-like fills read Hyperliquid's order book, so they run without "deep"\.$/m)
  expect(books(w)).toBe(0)
  // A candle file: no book.
  const rows = Array.from({ length: 700 }, (_, i) => {
    const t = NOW - (700 - i) * D
    const o = 400 + 20 * Math.sin(i / 9)
    const c = o + 3 * Math.sin(i * 1.3)
    return `${new Date(t).toISOString().slice(0, 10)},${o},${Math.max(o, c) + 1},${Math.min(o, c) - 1},${c},1000`
  })
  mem.files.set('lab-charts/SPY_1d.csv', [FILE_HEADER, ...rows].join('\n'))
  const file = await run($, { fill: 'live', file: 'lab-charts/SPY_1d.csv', coin: 'SPY', interval: undefined, fee: 0.01 })
  expect(file).toMatch(/^Test: SPY \(file\) 1d on your file SPY_1d\.csv/)
  expect(file).toMatch(/^Live-like fills need a Hyperliquid coin's order book; a candle file has none\.$/m)
  // B12 on a candle file too: a file that gains, so the room for costs is above zero.
  const up = Array.from({ length: 700 }, (_, i) => {
    const o = 400 * 1.002 ** i * (1 + 0.004 * Math.sin(i * 1.3))
    const c = o * (1 + 0.003 + 0.004 * Math.sin(i * 0.7))
    return `${new Date(NOW - (700 - i) * D).toISOString().slice(0, 10)},${o},${Math.max(o, c) * 1.001},${Math.min(o, c) * 0.999},${c},1000`
  })
  mem.files.set('lab-charts/UP_1d.csv', [FILE_HEADER, ...up].join('\n'))
  const upText = await run($, { file: 'lab-charts/UP_1d.csv', coin: 'UP', interval: undefined, fee: 0.01 })
  expect(upText).toMatch(/^Room for costs on top of the fee: \d+\.\d{3}% a side across all [\d,]+ trades\.$/m)
  expect(upText).not.toMatch(/Thin market|Live-like/)
  expect(books(w)).toBe(0)
  // A market: its own book (the coin as the candles are asked, xyz kept).
  const gold = await run($, { fill: 'live', coin: 'gold' })
  expect(gold).toMatch(/^Test: Gold 1h on Hyperliquid/)
  expect(gold).toMatch(/^Live-like fills, \d\.\d{3}% a side worse \(order book now, \$10,000\): /m)
  expect(w.requests.filter(b => b.includes('"l2Book"'))).toEqual([JSON.stringify({ type: 'l2Book', coin: 'xyz:GOLD' })])
  // Practice (Replay): the book is now and the chart is not.
  await $.command.run(typed('lab-chart', 'replay 10'))
  const practice = await run($, { fill: 'live' })
  expect(practice).toMatch(/^Live-like fills read the order book now, so they wait while Practice \(Replay\) is on\.$/m)
  expect(lineOf(await run($, { size: 1000 }), /Size is for|Live-like/)).toEqual(['Live-like fills read the order book now, so they wait while Practice (Replay) is on.'])
  const practiceClose = await run($, {})
  expect(practiceClose).not.toMatch(/Live-like|Thin market/)
  expect(books(w)).toBe(1)
  for (const t of [across, deep, file, gold, practice]) expect(t).not.toMatch(BANNED)
})

test('no book: an unknown coin (HTTP 500) or "[]" drops the book lines; fill live then says no book came; a slow book waits 1.5 s at most', { timeoutMs: 60_000 }, async ($, on) => {
  let status: number | undefined = 500
  let slow = false
  const { w, clock } = await desk($, on, c => ({ book: () => BTC_BOOK, bookStatus: () => status, delay: body => (slow && body.includes('"l2Book"') ? c.sleep(10_000) : undefined) }))
  const close = await run($, {})
  expect(books(w)).toBe(1)
  expect(close).not.toMatch(/Live-like|Thin market/)
  const live = await run($, { fill: 'live' })
  expect(live).toMatch(/^Live-like fills: no order book came back just now, so this reply has close fills only\.$/m)
  expect(luck(live)).toEqual(luck(close))
  status = undefined
  // A book that has not answered when the test is done: waited for 1.5 s on the clock, then the reply goes without it.
  slow = true
  let done = false
  let waited = 0
  const asked = run($, { fill: 'live' }).then(r => ((done = true), r))
  for (let k = 0; k < 100 && !done; k++) {
    await clock.advance(100)
    waited += 100
  }
  const late = await asked
  // It waited on the clock (a book that answers in time adds no wait), and not for the whole 10 s the book took.
  expect(waited).toBeGreaterThanOrEqual(1_500)
  expect(waited).toBeLessThan(10_000)
  expect(late).toMatch(/^Live-like fills: no order book came back just now/m)
  expect(luck(late)).toEqual(luck(close))
  await clock.advance(10_000)
})

test('a fixture with no book option answers "[]": no book lines, and the reply is the close reply', { timeoutMs: 60_000 }, async ($, on) => {
  const { w } = await desk($, on)
  const close = await run($, {})
  expect(books(w)).toBe(1)
  expect(close).not.toMatch(/Live-like|Thin market/)
  plain(close)
})

test('a market named last in the rule, with "fill live" after it, is still the one tested, with its own book', { timeoutMs: 60_000 }, async ($, on) => {
  const { w } = await desk($, on, { book: coin => (coin === 'xyz:GOLD' ? GOLD_BOOK : BTC_BOOK), markets: true, mainExtra: [{ name: 'SPX', markPx: '1.2', prevDayPx: '1.1' }] })
  const gold = await run($, { enter: 'close > open on gold fill live', interval: undefined })
  expect(gold).toMatch(/^Test: Gold 1h on Hyperliquid/)
  expect(gold).toMatch(/^Live-like fills, \d\.\d{3}% a side worse \(order book now, \$10,000\): /m)
  expect(w.requests.filter(b => b.includes('"l2Book"'))).toEqual([JSON.stringify({ type: 'l2Book', coin: 'xyz:GOLD' })])
  // SPX, the crypto coin, named in the rule: its note as without the words, first or last.
  for (const enter of ['spx close > open hold 3 fill live', 'close > open hold 3 on spx fill live']) {
    const spx = (await run($, { enter, hold: undefined })).split('\n')
    expect(spx[0]).toMatch(/^Test: SPX 1h on Hyperliquid/)
    expect(spx[1]).toBe('SPX here is a crypto coin; the S&P 500 is sp500.')
    expect(spx.filter(x => /^Live-like fills, /.test(x))).toHaveLength(1)
  }
})
