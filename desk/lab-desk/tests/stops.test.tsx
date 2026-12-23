// 1.5.0: a stop and a take profit in the test (filled inside the candle, as TradingView's Strategy Tester fills them),
// the test picture, and deep history kept under the desk's file size.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle } from '../types'
import { fmtPrice, parseCandles } from '../hooks/data'
import { packCapped, unpackCandles } from '../hooks/deep'
import { strategyPine } from '../hooks/export'
import { honestTest, parseTest, runTest, specKey, specWords, stopFill } from '../hooks/honest'
import type { TestSpec } from '../hooks/honest'
import { TEST_TOOL_NAME, parseTestWords } from '../hooks/register'
import { closedWords, lastTrades, outcomeOf, pctText, resultPct, resultWords, spreadTags, testerSvg } from '../hooks/tester'
import { NOW, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const T0 = Date.UTC(2025, 0, 1)
const BANNED = /\b(buy|buying|sell|selling|signal|signals|target|targets|edge)\b/i

function spec(o: Parameters<typeof parseTest>[0]): TestSpec {
  const s = parseTest(o)
  if ('error' in s) throw new Error(s.error)
  return s
}

const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ t: T0 + i * H, o, h, l, c, v: 1 })

function memFiles(on: On): Map<string, string> {
  const files = new Map<string, string>()
  const store = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('fs.write', (_, e) => (files.set(e.path, e.text), { value: undefined }))
  return files
}

test('stop and take profit words read, say back and read again as the same rule', () => {
  for (const w of ['rsi < 30 exit rsi > 50 stop 4% take profit 10%', 'rsi < 30 exit rsi > 50 stop loss 4 tp 10', 'rsi < 30 exit rsi > 50 sl 4% take 10%']) {
    const t = parseTestWords(w)
    expect(t?.stop).toBe(4)
    expect(t?.take).toBe(10)
    expect(t?.exit).toBe('rsi > 50')
    const s = spec(t ?? { enter: '' })
    expect(s.stop).toBe(0.04)
    expect(s.take).toBe(0.1)
    const again = spec(parseTestWords(specWords(s)) ?? { enter: '' })
    expect(specKey(again)).toBe(specKey(s))
  }
  expect(specWords(spec({ enter: 'rsi < 30', hold: 12, stop: 2.5, side: 'short' }))).toBe('rsi < 30 hold 12 short stop 2.5% fee 0.045')
  // Without them the rule's key is as before, so earlier tries in the ledger stay the same tries.
  expect(specKey(spec({ enter: 'rsi < 30', exit: 'rsi > 50' }))).toMatch(/^enter .+ · exit .+ · long$/)
  expect('error' in parseTest({ enter: 'rsi < 30', hold: 5, stop: 60 })).toBe(true)
  expect('error' in parseTest({ enter: 'rsi < 30', hold: 5, take: 'abc' })).toBe(true)
})

test('a stop or take profit fills as TradingView fills it: at the open past it, else the side nearer the open first', () => {
  // Long from 100, stop 96, take 110.
  expect(stopFill('long', bar(1, 95, 97, 94, 96), 96, 110)).toEqual({ price: 95, why: 'stop' })
  expect(stopFill('long', bar(1, 112, 113, 109, 111), 96, 110)).toEqual({ price: 112, why: 'take' })
  // Both inside one candle: the open is nearer the high, so the high (the take profit) comes first.
  expect(stopFill('long', bar(1, 108, 111, 95, 100), 96, 110)).toEqual({ price: 110, why: 'take' })
  expect(stopFill('long', bar(1, 97, 111, 95, 100), 96, 110)).toEqual({ price: 96, why: 'stop' })
  expect(stopFill('long', bar(1, 100, 105, 97, 101), 96, 110)).toBe(null)
  // Short from 100: stop above (104), take profit below (90).
  expect(stopFill('short', bar(1, 105, 106, 103, 104), 104, 90)).toEqual({ price: 105, why: 'stop' })
  expect(stopFill('short', bar(1, 92, 105, 89, 95), 104, 90)).toEqual({ price: 90, why: 'take' })
  expect(stopFill('short', bar(1, 103, 105, 89, 95), 104, 90)).toEqual({ price: 104, why: 'stop' })
})

test('the test with a stop: out at the stop price inside the candle, next entry from the candle after', () => {
  const closes = [100, 100, 100, 100, 100, 100, 100, 100, 100, 100]
  const cs = closes.map((c, i) => bar(i, c, c + 0.5, c - 0.5, c))
  // Candle 3 falls through the stop of a long opened at candle 2's close.
  cs[3] = bar(3, 100, 100.2, 95, 97)
  const s = spec({ enter: 'close > 0', hold: 5, stop: 3, fee: 0 })
  const trades = runTest(s, cs, [], 1)
  const first = trades[0]
  expect(first?.i).toBe(1)
  expect(first?.j).toBe(3)
  expect(first?.why).toBe('stop')
  expect(first?.px).toBe(97)
  expect(Math.abs((first?.ret ?? 0) + 0.03) < 1e-12).toBe(true)
  expect(trades[1]?.i).toBe(4)
  // Without stops nothing changes: out after the hold, at the close.
  const plain = runTest(spec({ enter: 'close > 0', hold: 5, fee: 0 }), cs, [], 1)
  expect(plain[0]?.j).toBe(6)
  expect(plain[0]?.why).toBe(undefined)
})

test('the strategy in Pine sets the same stop and take profit, and opens again only after a stopped trade is out', () => {
  const s = spec({ enter: 'rsi < 30', exit: 'rsi > 50', stop: 4, take: 10 })
  const pine = strategyPine({ ...s, name: 'dip', rule: specWords(s), coin: 'BTC', interval: '4h', venue: 'Binance', from: T0, cut: T0 + 1000 * H }) ?? ''
  expect(pine).toContain('strategy.exit("stops", "rule", stop = close * 0.96, limit = close * 1.1)')
  expect(pine).toContain('else if strategy.position_size == 0 or closes_if')
  const short = strategyPine({ ...spec({ enter: 'rsi > 70', hold: 6, side: 'short', stop: 2 }), name: 'top', rule: 'x', coin: 'BTC', interval: '1h', venue: 'Binance', from: T0, cut: T0 + 1000 * H }) ?? ''
  expect(short).toContain('strategy.exit("stops", "rule", stop = close * 1.02)')
  // A rule without them writes the same script as before.
  expect(strategyPine({ ...spec({ enter: 'rsi < 30', exit: 'rsi > 50' }), name: 'dip', rule: 'x', coin: 'BTC', interval: '4h', venue: 'Binance', from: T0, cut: T0 + 1000 * H })).not.toContain('strategy.exit')
  // A deep run names TradingView's twin chart, the same Binance perp candles.
  expect(strategyPine({ ...spec({ enter: 'rsi < 30', exit: 'rsi > 50' }), name: 'dip', rule: 'x', coin: 'BTC', interval: '4h', venue: 'Binance', from: T0, cut: T0 + 1000 * H, chart: 'BINANCE:BTCUSDT.P', to: T0 + 1400 * H })).toMatch(/^\/\/ Open it on BINANCE:BTCUSDT\.P, 4h: the same Binance perp candles the Lab read\.$/m)
})

test('deep history kept under the desk file size: the newest candles stay', () => {
  const rows = Array.from({ length: 30_000 }, (_, i) => ({ t: T0 + i * H, o: 0.000123456, h: 0.000124567, l: 0.000122345, c: 0.000123987, v: 123456789.123 }))
  const kept = packCapped(rows, 1_000_000)
  expect(kept.text.length).toBeLessThanOrEqual(1_000_000)
  expect(kept.rows.at(-1)?.t).toBe(rows.at(-1)?.t)
  expect(unpackCandles(kept.text).length).toBe(kept.rows.length)
  expect(packCapped(rows.slice(0, 10), 1_000_000).rows.length).toBe(10)
})

test('the picture: the answer first, plain words in every outcome, real minus signs, the last trades labelled', () => {
  const raw = parseCandles(candlesFixture(3000))
  const s = spec({ enter: 'close > open', hold: 3, stop: 1, take: 2 })
  const r = honestTest(s, { enter: 'close > open' }, raw, [], 1, { venue: 'Hyperliquid' })
  const svg = testerSvg({ result: r, candles: raw, name: 'BTC', interval: '1h', at: NOW })
  expect(svg).toContain('Running total')
  expect(svg).toContain('Never seen from here')
  expect(svg).toContain('Just holding BTC, same stretch')
  expect(svg).toContain('stop 1%, take profit 2%')
  expect(svg).toMatch(/The last (3 trades|2 trades|trade)/)
  expect(BANNED.test(svg)).toBe(false)
  const words = { beat: 'On history, this rule beat luck.', luck: 'This rule does not stand out from luck.', lost: 'This rule lost on the part it never saw.', few: 'Too few trades to judge this rule.' }
  expect(svg).toContain(words[outcomeOf(r)])
  // Each answer, forced, reads as itself.
  const beat = testerSvg({ result: { ...r, unseen: { ...r.unseen, total: 0.3, avg: 0.01, n: 40 }, luck: { p: 0.02, survives: true, family: 1, draws: 2000, block: 10, isLowPower: true } }, candles: raw, name: 'BTC', interval: '1h', at: NOW, theme: 'light' })
  expect(beat).toContain('Beats luck')
  expect(beat).toContain('about 2% of the time, on under 50 trades')
  const few = testerSvg({ result: { ...r, unseen: { ...r.unseen, n: 12 } }, candles: raw, name: 'BTC', interval: '1h', at: NOW })
  expect(few).toContain('12 trades on the part it never saw; 30 are needed.')
  expect(pctText(-0.246)).toBe('−24.6%')
  expect(pctText(12.405)).toBe('+1,240.5%')
  // A trade's result and how it closed: a tiny result keeps two decimals, never 0.0%.
  expect(resultWords(-0.041)).toBe('Lost 4.1%')
  expect(resultWords(0.099)).toBe('Won 9.9%')
  expect(resultWords(-0.0004)).toBe('Lost 0.04%')
  expect(resultWords(0.00001)).toBe('Flat 0.00%')
  expect(resultPct(-0.0004)).toBe('−0.04%')
  expect(resultPct(-0.243, true)).toBe('−24%')
  const ex = { i: 0, j: 1, t: 0, t2: 1, ret: -0.041, gross: -0.04, funding: 0 }
  expect(closedWords({ ...ex, px: 96, why: 'stop' }, s)).toBe('closed at the stop')
  expect(closedWords({ ...ex, px: 110, why: 'take' }, s)).toBe('closed at the take profit')
  expect(closedWords(ex, s)).toBe('closed after 3 candles')
  expect(closedWords({ ...ex, open: true }, s)).toBe('still open')
  expect(closedWords(ex, spec({ enter: 'rsi < 30', exit: 'rsi > 50', hold: 20 }), () => true)).toBe('closed by the rule')
  expect(closedWords(ex, spec({ enter: 'rsi < 30', exit: 'rsi > 50', hold: 20 }), () => false)).toBe('closed after 20 candles')
  // The last 3 trades, newest first, each up close however long it ran.
  const long = [1, 2, 3, 4].map(k => ({ i: k * 10, j: k * 10 + 400, t: k, t2: k + 1, ret: 0.1, gross: 0.1, funding: 0 }))
  expect(lastTrades(long).map(t => t.t)).toEqual([4, 3, 2])
  // Price tags at least the gap apart, the entry where it is, all inside the panel.
  const tags = spreadTags([{ y: 50, isAnchor: true }, { y: 55 }, { y: 45 }, { y: 140 }], 20, 10, 100)
  expect(tags.map(t => t.y)).toEqual([30, 50, 70, 100])
  expect(spreadTags([{ y: 95, isAnchor: true }, { y: 99 }], 20, 10, 100).map(t => t.y)).toEqual([80, 100])
})

test('the picture: fits any width, each trade drawn like a position, the stop and take profit as zones', () => {
  const raw = parseCandles(candlesFixture(3000))
  const s = spec({ enter: 'close > open', hold: 3, stop: 1, take: 2 })
  const r = honestTest(s, { enter: 'close > open' }, raw, [], 1, { venue: 'Hyperliquid' })
  const svg = testerSvg({ result: r, candles: raw, name: 'BTC', interval: '1h', at: NOW })
  // 720 wide on its own, narrower in a narrow window: never cut at the right.
  const h = /viewBox="0 0 720 (\d+)"/.exec(svg)?.[1]
  expect(Number(h)).toBeGreaterThan(700)
  expect(svg).toContain(`width="720" height="${h}" style="max-width:100%;height:auto"`)
  // The last trade's levels, priced from its entry and the rule's %.
  const last = r.unseen.trades.at(-1)
  expect(last).toBeDefined()
  const entry = (raw[last?.i ?? 0] as Candle).c
  expect(svg).toContain(`Entry ${fmtPrice(entry)}`)
  expect(svg).toMatch(/>Take profit [\d,.]+</)
  expect(svg).toMatch(/>Stop [\d,.]+</)
  // The four facts under the trades.
  for (const w of ['Trades', 'Trades won', 'Average trade', 'Deepest drop']) expect(svg).toContain(`>${w}<`)
  // Without a stop or take profit: no zones named, the exit priced instead.
  const plain = honestTest(spec({ enter: 'close > open', hold: 3 }), { enter: 'close > open' }, raw, [], 1, { venue: 'Hyperliquid' })
  const bare = testerSvg({ result: plain, candles: raw, name: 'BTC', interval: '1h', at: NOW, theme: 'light' })
  expect(bare).not.toContain('Take profit')
  expect(bare).not.toMatch(/>Stop /)
  expect(bare).toMatch(/>Exit [\d,.]+</)
  expect(BANNED.test(bare)).toBe(false)
  // No trades on the part it never saw: said in words, no empty panels.
  const none = testerSvg({ result: { ...plain, unseen: { ...plain.unseen, trades: [], n: 0, total: 0, avg: 0, winShare: 0, maxDrawdown: 0 } }, candles: raw, name: 'BTC', interval: '1h', at: NOW })
  expect(none).toContain('No trades on the part it never saw')
})

test('/lab-test with a stop and a take profit: the exits counted, the picture saved and named', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(3000) })
  mock.clock(on, { now: NOW })
  const files = memFiles(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run(typed('lab-test', 'close > open hold 3 stop 1% take profit 2% on 1h'))).text ?? ''
  expect(text).toMatch(/^Test: BTC 1h on Hyperliquid, long, enter when close > open, exit after 3 candles, stop 1%, take profit 2%\./m)
  expect(text).toMatch(/^Unseen exits: \d+ at the stop, \d+ at the take profit, \d+ by the rule\.$/m)
  const pic = /^Picture: (lab-charts\/btc_1h_test_\d{4}-\d\d-\d\d_\d{4}\.svg) /m.exec(text)?.[1] ?? ''
  expect(pic).not.toBe('')
  // The engine hands the path on in the platform's own way (a backslash on Windows): matched by its name.
  expect([...files.entries()].find(([k]) => k.replace(/\\/g, '/').endsWith(pic))?.[1] ?? [...files.keys()].join(', ')).toContain('Never seen from here')
  // The try is kept with its stop and take profit: the same rule through the tool, as Claude sends it, is the same try;
  // another stop is another.
  const tries = (s: string) => /judged on its own, the first try on BTC 1h/.test(s) ? 1 : Number(/judged with all (\d+) tries on BTC 1h/.exec(s)?.[1] ?? NaN)
  expect(tries(text)).toBe(1)
  const r = await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 3, stop: 1, take: 2, interval: '1h' })
  expect(tries(String(r.result))).toBe(1)
  const other = (await $.command.run(typed('lab-test', 'close > open hold 3 stop 1.5% take profit 2% on 1h'))).text ?? ''
  expect(tries(other)).toBe(2)
  // Said twice, two ways: one asks to say it once.
  const twice = await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open hold 3 stop 1%', stop: 2 })
  expect(String(twice.result)).toMatch(/"stop" is said in enter and in its own field/)
})
