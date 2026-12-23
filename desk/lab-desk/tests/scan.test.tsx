// Scan: one condition over the chart coin and the watchlist, on the latest candle, read-only and one request at a time.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { parseCandles } from '../hooks/data'
import { NAMED_SCANS, expandWords, parseScan, scanCandles, scanText } from '../hooks/scan'
import { parseWhenAlert } from '../hooks/alerts'
import { parseCondition } from '../hooks/history'
import { parseTestWords } from '../hooks/register'
import type { Scan } from '../hooks/scan'
import { compute, parseSpec } from '../hooks/indicators'
import type { Spec } from '../hooks/indicators'
import { READ_TOOL_NAME } from '../hooks/register'
import { NOW, candlesFixture, engine, typed } from './fixtures'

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

const scan = (t: string) => {
  const s = parseScan(t)
  if ('error' in s) throw new Error(s.error)
  return s as Scan
}

test('short words read as Pine, and the condition reads back plainly', () => {
  expect(expandWords('rsi < 30')).toBe('ta.rsi(close, 14) < 30')
  expect(expandWords('EMA 20 crosses above ema 50')).toBe('ta.ema(close, 20) crosses above ta.ema(close, 50)')
  expect(expandWords('price > atr 10')).toBe('close > ta.atr(10)')
  expect(expandWords('ta.rsi(close, 7) > 70')).toBe('ta.rsi(close, 7) > 70')
  expect(scan('rsi < 30').text).toBe('ta.rsi(close, 14) < 30')
  expect(scan('rsi 7 >= 70 on 4h').interval).toBe('4h')
  expect(scan('close > ema 200').op).toBe('>')
  expect(scan('ema 20 crosses below ema 50').op).toBe('crosses below')
  for (const bad of ['', 'rsi', 'nope < 3', '30 < 40', 'rsi < ', 'eval(1) > 2']) expect('error' in parseScan(bad)).toBe(true)
})

test('the latest candle decides, with the same RSI as the chart', () => {
  const c = parseCandles(candlesFixture(300))
  const rsi = compute(parseSpec('rsi 14') as Spec, c).series[0]?.values.at(-1) as number
  const hit = scanCandles(scan('rsi < 101'), c)
  expect(hit?.match).toBe(true)
  expect(Math.abs((hit?.left ?? 0) - rsi) < 1e-9).toBe(true)
  expect(scanCandles(scan('rsi > 101'), c)?.match).toBe(false)
  // Too few candles for a 200 EMA: no answer rather than a wrong one.
  expect(scanCandles(scan('close > ema 200'), c.slice(0, 50))).toBeNull()
  // A cross needs the candle before on the other side.
  const up = c.map((k, i) => ({ ...k, c: i === c.length - 1 ? 1e9 : 1 }))
  expect(scanCandles(scan('close crosses above 2'), up)?.match).toBe(true)
  expect(scanCandles(scan('close crosses above 2'), up.slice(0, -1))?.match).toBe(false)
})

test('/lab-scan checks the chart coin and the watchlist and names the matches', { timeoutMs: 20000 }, async ($, on) => {
  // SOL falls hard on its last candles, so only SOL's RSI is low.
  const candles = (coin: string) =>
    candlesFixture().map((r, i, all) => (coin === 'SOL' && i > all.length - 15 ? { ...r, o: '100', h: '100', l: '40', c: String(90 - 3 * (i - all.length + 15)) } : r))
  const w = engine(on, { candles })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-watch', 'ETH SOL'))
  const before = w.requests.length
  const text = (await $.command.run(typed('lab-scan', 'rsi < 30'))).text ?? ''
  expect(text).toMatch(/^Scan: ta\.rsi\(close, 14\) < 30 on 1h, latest candle \(forming candle\), 3 coins\./)
  expect(text).toMatch(/\nMatches: SOL \([\d.]+ vs 30\.00\)\./)
  expect(text).toMatch(/\nNot now: BTC \([\d.]+ vs 30\.00\), ETH /)
  expect(text).toMatch(/\nNext: \/lab-chart SOL 1h opens it/)
  const asked = w.requests.slice(before).map(b => JSON.parse(b) as { type: string; req?: { coin: string } })
  expect(asked.filter(b => b.type === 'candleSnapshot').map(b => b.req?.coin)).toEqual(['BTC', 'ETH', 'SOL'])
  // A second scan inside a minute reuses the candles.
  const again = w.requests.length
  await $.command.run(typed('lab-scan', 'rsi > 70'))
  expect(w.requests.slice(again).filter(b => b.includes('candleSnapshot')).length).toBe(0)
  // Claude scans through chart_read.
  const r = String((await $.tool.call({ tool: READ_TOOL_NAME, scan: 'close > ema 20 on 4h' })).result ?? '')
  expect(r).toMatch(/^Scan: close > ta\.ema\(close, 20\) on 4h/)
  // In bar replay the scan waits: live candles would give it away.
  await $.command.run(typed('lab-chart', 'replay 10'))
  expect((await $.command.run(typed('lab-scan', 'rsi < 30'))).text).toMatch(/^The scan waits while Practice \(Replay\) is on/)
  expect(text + r).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
})

test('scans by name: oversold, uptrend, golden cross, in scans and alerts', () => {
  expect(scan('oversold')).toMatchObject({ text: 'ta.rsi(close, 14) < 30', name: 'oversold', interval: null })
  expect(scan('Golden  Cross on 1d')).toMatchObject({ text: 'ta.sma(close, 50) crosses above ta.sma(close, 200)', name: 'golden cross', interval: '1d' })
  expect(scan('downtrend').text).toBe('close < ta.ema(close, 200)')
  for (const name of Object.keys(NAMED_SCANS)) expect('error' in parseScan(name)).toBe(false)
  expect(scanText(scan('overbought 4h'), '4h', [{ coin: 'BTC', hit: { match: true, left: 75, right: 70 } }])).toMatch(/^Scan: overbought \(ta\.rsi\(close, 14\) > 70\) on 4h/)
  expect(('error' in parseScan('') ? parseScan('') as { error: string } : { error: '' }).error).toMatch(/or by name: oversold, overbought/)
  const market = { at: 0, coins: { SOL: { coin: 'SOL', price: 180, prevDay: 180, funding: null, openInterest: null, dayVolume: null } } }
  expect(parseWhenAlert('SOL oversold', market, 'BTC', '1h', 1)).toMatchObject({ coin: 'SOL', when: 'ta.rsi(close, 14) < 30', interval: '1h' })
  expect(parseWhenAlert('uptrend on 4h', market, 'BTC', '1h', 1)).toMatchObject({ coin: 'BTC', when: 'close > ta.ema(close, 200)', interval: '4h' })
})

test('a bare 5m right after the comparison is five million, not an interval; "on 5m" and a trailing 4h stay intervals', () => {
  const big = parseScan('volume > 5m')
  expect('error' in big).toBe(false)
  if (!('error' in big)) {
    expect(big.interval).toBeNull()
    expect(big.text).toBe('volume > 5000000')
  }
  const on = parseScan('volume > 5m on 5m')
  expect('error' in on ? on.error : on.interval).toBe('5m')
  const tail = parseScan('rsi < 30 4h')
  expect('error' in tail ? tail.error : tail.interval).toBe('4h')
  const cross = parseScan('ema 20 crosses above ema 50 on 1h')
  expect('error' in cross ? cross.error : cross.interval).toBe('1h')
})

test('"and" joins up to 4 conditions: every one must hold, one interval, the numbers of each', { timeoutMs: 20000 }, async ($, on) => {
  const c = parseCandles(candlesFixture(300))
  const both = scan('rsi < 101 and close > 0 on 4h')
  expect(both).toMatchObject({ text: 'ta.rsi(close, 14) < 101 and close > 0', interval: '4h' })
  expect(both.and).toHaveLength(1)
  const hit = scanCandles(both, c)
  expect(hit?.match).toBe(true)
  expect(hit?.parts).toHaveLength(2)
  expect(scanCandles(scan('rsi < 101 and close < 0'), c)?.match).toBe(false)
  // One part still warming up: no answer rather than a wrong one...
  expect(scanCandles(scan('rsi < 101 and close > ema 200'), c.slice(0, 50))).toBeNull()
  // ...unless another part is clearly false: then it is "not now", the warming part said as such.
  const young = scanCandles(scan('rsi < 101 and close < 0 and close > ema 200'), c.slice(0, 50))
  expect(young?.match).toBe(false)
  expect(young?.parts?.[2]).toBeNull()
  const youngText = scanText(scan('rsi < 101 and close < 0 and close > ema 200'), '1h', [{ coin: 'NEW', hit: young ?? null }])
  expect(youngText).toMatch(/^Not now: NEW \([\d.]+ vs 101\.00; [\d.,]+ vs 0\.000?; not enough candles yet\)\.$/m)
  // Names work per part, and the text reads back through the parser (alerts keep it).
  const named = scan('oversold and uptrend')
  expect(named).toMatchObject({ name: 'oversold (ta.rsi(close, 14) < 30) and uptrend (close > ta.ema(close, 200))', text: 'ta.rsi(close, 14) < 30 and close > ta.ema(close, 200)' })
  expect(scan(named.text).text).toBe(named.text)
  expect(scan('volume > 5m and rsi < 30')).toMatchObject({ text: 'volume > 5000000 and ta.rsi(close, 14) < 30', interval: null })
  const err = (t: string) => {
    const r = parseScan(t)
    return 'error' in r ? r.error : 'no error'
  }
  expect(err('rsi < 30 and close > 1 and close > 2 and close > 3 and close > 4')).toBe('Scan: up to 4 conditions joined by "and".')
  expect(err('rsi < 30 on 1h and close > ema 200 on 4h')).toMatch(/^Scan: one interval for all the conditions/)
  // Nothing after (or before) "and": the plain "each side" line, not the formula's.
  expect(err('rsi < 30 and')).toBe('Scan: say a condition on each side of "and", e.g. rsi < 30 and close > ema 200.')
  expect(err('and rsi < 30')).toMatch(/^Scan: say a condition on each side of "and"/)
  const text = scanText(both, '4h', [{ coin: 'BTC', hit: { match: true, left: 28.4, right: 30, parts: [{ left: 28.4, right: 30 }, { left: 61000, right: 59000 }] } }])
  expect(text).toMatch(/\nMatches: BTC \(28\.40 vs 30\.00; 61,000 vs 59,000\)\./)
  // Through the command and Claude's chart_read.
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const typedScan = (await $.command.run(typed('lab-scan', 'rsi < 101 and close > 0'))).text ?? ''
  expect(typedScan).toMatch(/^Scan: ta\.rsi\(close, 14\) < 101 and close > 0 on 1h, latest candle/)
  expect(typedScan).toMatch(/\nMatches: BTC \([\d.]+ vs 101\.00; [\d,.]+ vs 0\.00\)/)
  const r = String((await $.tool.call({ tool: READ_TOOL_NAME, scan: 'oversold and uptrend on 4h' })).result ?? '')
  expect(r).toMatch(/^Scan: oversold \(ta\.rsi\(close, 14\) < 30\) and uptrend \(close > ta\.ema\(close, 200\)\) on 4h, latest candle/)
  const mixed = String((await $.tool.call({ tool: READ_TOOL_NAME, scan: 'uptrend and rsi > 40' })).result ?? '')
  expect(mixed).toMatch(/^Scan: uptrend \(close > ta\.ema\(close, 200\)\) and ta\.rsi\(close, 14\) > 40 on 1h, latest candle/)
  const market = { at: 0, coins: { SOL: { coin: 'SOL', price: 180, prevDay: 180, funding: null, openInterest: null, dayVolume: null } } }
  expect(parseWhenAlert('SOL oversold and uptrend on 4h', market, 'BTC', '1h', 1)).toMatchObject({ coin: 'SOL', when: 'ta.rsi(close, 14) < 30 and close > ta.ema(close, 200)', interval: '4h' })
  for (const t of [typedScan, r, err('rsi < 30 on 1h and close > ema 200 on 4h')]) expect(t).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
})

test('plain words: above, below, drops below; macd, macd avg, macd hist and bb bands read as the chart draws them', () => {
  const t = (s: string) => {
    const r = parseScan(s)
    return 'error' in r ? r.error : r.text
  }
  expect(t('price above ema 200')).toBe(t('close > ema 200'))
  expect(t('rsi is under 30')).toBe(t('rsi < 30'))
  expect(t('rsi drops below 30')).toBe(t('rsi crosses below 30'))
  expect(t('ema 20 crosses over ema 50')).toBe(t('ema 20 crosses above ema 50'))
  expect(t('price above ema 200 and rsi under 40')).toBe(t('close > ema 200 and rsi < 40'))
  expect(t('macd > 0')).toBe(t('ta.ema(close, 12) - ta.ema(close, 26) > 0'))
  expect(t('macd crosses above signal')).toBe(t('macd crosses above macd avg'))
  expect(t('macd 8 21 5 crosses above avg')).toBe(t('ta.ema(close, 8) - ta.ema(close, 21) crosses above ta.ema(ta.ema(close, 8) - ta.ema(close, 21), 5)'))
  expect(t('macd hist > 0')).toBe(t('ta.ema(close, 12) - ta.ema(close, 26) - ta.ema(ta.ema(close, 12) - ta.ema(close, 26), 9) > 0'))
  expect(t('close > bb upper')).toBe(t('close > ta.sma(close, 20) + 2 * ta.stdev(close, 20)'))
  expect(t('close < bb 20 2.5 lower')).toBe(t('close < ta.sma(close, 20) - 2.5 * ta.stdev(close, 20)'))
  expect(t('close < bb lower 30 3')).toBe(t('close < ta.sma(close, 30) - 3 * ta.stdev(close, 30)'))
  expect(t('stoch > 80')).toBe(`Scan: "stoch" isn't a word it knows. Words: price, volume, rsi, ema 50, sma 200, atr, cci, macd, macd avg, macd hist, bb upper, bb lower; or Pine, e.g. ta.ema(close, 20) - ta.ema(close, 50).`)
  // In the history lab "volume above 5m" is five million too, and the test says the part once.
  const big = parseCondition('volume above 5m')
  expect('error' in big ? big.error : big.interval).toBeNull()
  expect(parseTestWords('rsi drops below 30 exit rsi above 50')).toMatchObject({ enter: 'rsi drops below 30', exit: 'rsi above 50' })
  // The numbers are the chart's own on the latest candle.
  const c = parseCandles(candlesFixture(400))
  const last = (spec: string, name: string) => compute(parseSpec(spec) as Spec, c).series.find(s => s.name === name)?.values.at(-1) as number
  const hit = (s: string) => scanCandles(parseScan(s) as Scan, c)
  const near = (a: number | undefined, b: number) => expect(Math.abs((a ?? NaN) - b)).toBeLessThan(1e-9 * Math.max(1, Math.abs(b)))
  near(hit('macd > 0')?.left, last('macd 12 26 9', 'MACD'))
  near(hit('macd avg > 0')?.left, last('macd 12 26 9', 'avg 9'))
  near(hit('macd hist > 0')?.left, last('macd 12 26 9', 'hist'))
  near(hit('bb upper > 0')?.left, last('bb 20 2', 'upper'))
  near(hit('bb lower > 0')?.left, last('bb 20 2', 'lower'))
})

test('the history lab and typed tests read a bare 5m after the comparison as five million too', () => {
  const c = parseCondition('volume > 5m')
  expect('error' in c ? c.error : c.interval).toBeNull()
  if (!('error' in c)) expect(c.text).toBe('volume > 5000000')
  const on = parseCondition('volume > 5m on 4h')
  expect('error' in on ? on.error : on.interval).toBe('4h')
  const both = parseCondition('rsi < 30 and volume > 5m')
  expect('error' in both ? both.error : both.parts).toHaveLength(2)
  expect(parseTestWords('rsi < 30 exit volume > 5m')).toMatchObject({ enter: 'rsi < 30', exit: 'volume > 5m' })
  expect(parseTestWords('rsi < 30 exit volume > 5m')?.interval).toBeUndefined()
  expect(parseTestWords('rsi < 30 exit rsi > 50 on 5m')).toMatchObject({ exit: 'rsi > 50', interval: '5m' })
})
