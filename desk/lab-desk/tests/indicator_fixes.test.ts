// Indicators, formulas and the code export, held to what they promise: the Python export runs whatever numbers a
// formula holds, the Pine export works every ta.* call out on every candle, a 1m VWAP starts at 00:00 UTC, "bb 20,2.5"
// keeps its 2.5, a stored formula always reads back, a trend line into the future keeps its slope, and the words and
// numbers the chart prints stay plain.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { markerPine, pineScript, pythonScript, strategyPine } from '../hooks/export'
import { PY_FORMULA_HELPERS, formulaWarmup, parseFormula, plainNumber, pythonFormula, splitTop } from '../hooks/formula'
import type { Node } from '../hooks/formula'
import { parseCondition } from '../hooks/history'
import { parseTest } from '../hooks/honest'
import type { Condition } from '../hooks/history'
import { changeList, fmtStudy, parseSpec, plainName, rsi, specId, specsOf, vwap, warmup } from '../hooks/indicators'
import type { Spec, Study } from '../hooks/indicators'
import { markFrom, trendAt } from '../hooks/marks'
import { parseScan } from '../hooks/scan'

const BANNED = /\b(buy|sell|signals?|targets?|edge)\b|expected move/i
const HOUR = 3_600_000
const node = (f: string) => parseFormula(f) as Node
const spec = (t: string) => parseSpec(t) as Spec
const cond = (t: string) => parseCondition(t) as Condition

test('Python export: a part made of numbers only is one number, so no formula column comes out empty', () => {
  // An envelope, a negative number, a constant on the left: the numbers are worked out once, never _bin(number, number).
  expect(pythonFormula(node('ta.sma(close, 20) * (1 + 0.025)'))).toBe('_bin(sma(c, 20), 1.025, lambda x, y: x * y)')
  expect(pythonFormula(node('ta.change(close) * -1'))).toBe('_bin(_change(c, 1), -1, lambda x, y: x * y)')
  expect(pythonFormula(node('-1 * ta.change(close)'))).toBe('_bin(-1, _change(c, 1), lambda x, y: x * y)')
  expect(pythonFormula(node('math.abs(-2) * close'))).toBe('_bin(2, c, lambda x, y: x * y)')
  // x / 0 is na in Pine: na on every candle, as on the chart.
  expect(pythonFormula(node('close / (1 - 1)'))).toBe('_bin(c, 0, lambda x, y: None if y == 0 else x / y)')
  expect(pythonFormula(node('1 / 0 + close'))).toBe('_bin(None, c, lambda x, y: x + y)')
  // A number where a ta.* call reads a series is a full-length list, as Pine reads it.
  expect(pythonFormula(node('ta.sma(2, 3) + close'))).toBe('_bin(sma([2] * len(c), 3), c, lambda x, y: x + y)')
  expect(pythonFormula(node('ta.highest(1 + 1, 5) * close'))).toBe('_bin(_window([2] * len(c), 5, max), c, lambda x, y: x * y)')
  for (const f of ['ta.sma(close, 20) * (1 + 0.025)', 'ta.change(close) * -1', '-1 * ta.change(close)', '-(2 * 3) + ta.ema(-close, 10)', 'volume * 0.0000001'])
    expect(pythonFormula(node(f))).not.toMatch(/_bin\(-?[\d.]+, -?[\d.]+,|e-\d/)
  // The helper itself: two plain numbers give a plain number.
  expect(PY_FORMULA_HELPERS).toContain('if not isinstance(a, list) and not isinstance(b, list):\n        return None if a is None or b is None else f(a, b)')
})

/** Lines where Pine could skip a ta.* call on some candles: after "and"/"or", in a ternary, or inside an if block. */
const lazyTa = (code: string) =>
  code.split('\n').filter(l => !l.trimStart().startsWith('//') && (/\b(and|or)\b.*\bta\./.test(l) || /\?.*\bta\./.test(l) || /^\s+.*\bta\./.test(l)))

test('Pine export: every ta.* call is worked out on every candle, never after "and"/"or", in a ternary or an if block', () => {
  const enter = cond('close > ema 200 and rsi < 40')
  const exit = cond('rsi > 50 and ema 20 crosses below ema 50')
  const at = { from: Date.UTC(2025, 0, 1), cut: Date.UTC(2026, 3, 1) }
  const marker = markerPine({ enter, exit, hold: 12, side: 'long', name: 'dip', rule: 'r', coin: 'BTC', interval: '1h' })?.code ?? ''
  const strat = strategyPine({ enter, exit, hold: 12, side: 'long', fee: 0.00045, name: 'dip', rule: 'r', coin: 'BTC', interval: '1h', venue: 'Hyperliquid', ...at }) ?? ''
  for (const code of [marker, strat]) {
    // Each part its own variable first, then joined.
    expect(code).toContain('opens_if_1 = close > ta.ema(close, 200)\nopens_if_2 = ta.rsi(close, 14) < 40\nopens_if = opens_if_1 and opens_if_2')
    expect(code).toContain('closes_if_1 = ta.rsi(close, 14) > 50\ncloses_if_2 = ta.crossunder(ta.ema(close, 20), ta.ema(close, 50))\ncloses_if = closes_if_1 and closes_if_2')
    expect(lazyTa(code)).toEqual([])
  }
  // One part stays on one line, as before.
  const one = cond('rsi < 30')
  expect(markerPine({ enter: one, exit: null, hold: 5, side: 'long', name: 'x', rule: '', coin: 'BTC', interval: '1h' })?.code).toContain('opens_if = ta.rsi(close, 14) < 30\n')
  // Every indicator, a formula and every kind of mark.
  const ids = ['ema 50', 'sma 20', 'hma 9', 'bb 20 2', 'keltner 20 2 10', 'vwap', 'donchian 20', 'supertrend 10 3', 'plot ta.ema(close, 20) - ta.ema(close, 50)', 'rsi 14', 'macd 12 26 9', 'atr 14', 'stochrsi 3 3 14 14', 'stoch 14 1 3', 'adx 14 14', 'obv', 'plot ta.rsi(close, 14) - 50']
  const pine = pineScript(ids, 'ETH', '1h', [
    { coin: 'ETH', kind: 'level', price: 3000, label: 'r' },
    { coin: 'ETH', kind: 'zone', price: 2800, price2: 2850, label: 'd' },
    { coin: 'ETH', kind: 'note', price: 2900, t: Date.UTC(2026, 10, 24, 8), label: 'n' },
    { coin: 'ETH', kind: 'trend', price: 2800, t: Date.UTC(2026, 10, 24, 8), price2: 2900, t2: Date.UTC(2026, 10, 25), label: '' },
    { coin: 'ETH', kind: 'fib', price: 2700, price2: 3100, label: 'fib' },
  ])
  expect(lazyTa(pine)).toEqual([])
})

test('VWAP on 1m asks for its whole UTC day, so the latest value starts at 00:00 UTC; the Python export reads enough too', () => {
  // Two days of 1m candles up to 23:59 UTC.
  const day0 = Date.UTC(2026, 11, 3)
  const cs: Candle[] = []
  for (let i = 0; i < 2 * 1440; i++) {
    const p = 100 + i * 0.01
    cs.push({ t: day0 + i * 60_000, o: p, h: p + 0.05, l: p - 0.05, c: p, v: 10 + (i % 7) })
  }
  const fromMidnight = vwap(cs).at(-1) as number
  const wanted = Math.min(1500, 300 + warmup(spec('vwap'), '1m')) // as the chart's candlesWanted, under its 1500 cap
  expect(Math.abs((vwap(cs.slice(-wanted)).at(-1) as number) - fromMidnight)).toBeLessThan(1e-9)
  expect(Math.abs((vwap(cs.slice(-300)).at(-1) as number) - fromMidnight)).toBeGreaterThan(1) // 300 candles is 5 hours
  // A day of candles on each intraday interval; none on 1d and 1w, and none without an interval (or with an index).
  expect(['1m', '5m', '15m', '1h', '4h', '1d', '1w'].map(iv => warmup(spec('vwap'), iv))).toEqual([1440, 288, 96, 24, 6, 0, 0])
  expect(warmup(spec('vwap'))).toBe(0)
  expect([spec('vwap')].map(warmup)).toEqual([0])
  // The Python export: at least 1000 candles, more when a warm-up needs them, at most Hyperliquid's 5000.
  const count = (ids: string[], iv: string) => Number(/^COIN, INTERVAL, CANDLES = "BTC", "\w+", (\d+)$/m.exec(pythonScript(ids, 'BTC', iv))?.[1])
  expect(count(['vwap'], '1m')).toBe(1740)
  expect(count(['vwap'], '1h')).toBe(1000)
  expect(count(['ema 1000'], '1h')).toBe(4300)
  expect(count(['rsi 200', 'vwap'], '1m')).toBe(2300)
})

test('/lab-ind bb 20,2.5 keeps the 2.5: a bare number joins the study before it while it takes more, then starts another', () => {
  expect(splitTop('bb 20,2.5')).toEqual(['bb 20 2.5'])
  expect(changeList([], { add: splitTop('bb 20,2.5') }).ids).toEqual(['bb 20 2.5'])
  expect(changeList([], { add: splitTop('keltner 20,1.5,10') }).ids).toEqual(['keltner 20 1.5 10'])
  expect(changeList([], { add: splitTop('macd 5,35,5') }).ids).toEqual(['macd 5 35 5'])
  expect(changeList([], { add: splitTop('rsi, 21') }).ids).toEqual(['rsi 21'])
  expect(changeList([], { add: splitTop('stoch rsi 3, 3, 14, 21') }).ids).toEqual(['stochrsi 3 3 14 21'])
  // Full: another of the same kind, as an older member typing a list means.
  expect(changeList([], { add: splitTop('ema 20, 50, 200') }).ids).toEqual(['ema 20', 'ema 50', 'ema 200'])
  expect(changeList([], { add: splitTop('ema50, 100') }).ids).toEqual(['ema 50', 'ema 100'])
  expect(changeList(['ema 20', 'ema 50', 'rsi 14'], { remove: splitTop('ema 20, 50') }).ids).toEqual(['rsi 14'])
  // Brackets, formulas and words stay as they were.
  expect(changeList([], { add: splitTop('bb(20,2.5)') }).ids).toEqual(['bb 20 2.5'])
  expect(splitTop('ema 20, plot ta.ema(close, 20) - close; rsi and macd')).toEqual(['ema 20', 'plot ta.ema(close, 20) - close', 'rsi', 'macd'])
  expect(splitTop('plot math.max(close, 2), 3')).toEqual(['plot math.max(close, 2)', '3'])
  expect(splitTop('trend, 20')).toEqual(['trend', '20'])
  expect(changeList([], { add: ['constructor'] }).notes[0]).toMatch(/^No indicator called "constructor"/)
})

test('a formula always reads back as stored: plain numbers, and the limit counts what was typed, not the spaces added', () => {
  expect([1e-7, 1.5e-10, 1e21, 1.2345e22, 0.5, 42, -3e-8].map(plainNumber)).toEqual(['0.0000001', '0.00000000015', '1000000000000000000000', '12345000000000000000000', '0.5', '42', '-0.00000003'])
  const tiny = changeList([], { add: ['plot volume * 0.0000001'] })
  expect(tiny.ids).toEqual(['plot volume * 0.0000001'])
  expect(specsOf(tiny.ids)).toHaveLength(1)
  const long = 'plot ta.ema(close,20)-ta.ema(close,50)+ta.ema(close,100)-ta.ema(close,200)+ta.sma(close,20)-ta.sma(close,50)+ta.wma(close,10)-ta.wma(close,30)+close'
  const r = changeList([], { add: [long] })
  expect(r.added).toHaveLength(1)
  expect((r.ids[0] ?? '').length).toBeGreaterThan(165)
  expect(specsOf(r.ids)).toHaveLength(1)
  // No phantom: what is stored is drawn, so it is what counts toward the 6.
  expect(changeList(r.ids, { add: ['ema 1', 'ema 2', 'ema 3', 'ema 4', 'ema 5', 'ema 6'] }).ids).toHaveLength(6)
  for (const f of [long, 'plot volume * 0.0000001', 'plot close * .5 + .25', 'plot close - 100k / 1000', 'plot (close - open) / 2', 'plot +close - -open']) {
    const once = specId(spec(f))
    expect(specId(spec(once))).toBe(once)
  }
  expect(specId(spec('plot close * .5'))).toBe('plot close * 0.5')
  // Still refused when what was typed is over 160.
  expect(parseSpec(`plot close${' + close'.repeat(30)}`)).toEqual({ error: 'Formulas are 160 characters at most.' })
})

test('a trend line whose second point is after the last candle keeps the slope it was drawn with', () => {
  const t0 = Date.UTC(2026, 0, 1)
  const cs: Candle[] = Array.from({ length: 10 }, (_, i) => ({ t: t0 + i * HOUR, o: 10, h: 11, l: 9, c: 10, v: 1 }))
  const last = t0 + 9 * HOUR
  const slope = (30 - 8) / (last + 72 * HOUR - (t0 + 2 * HOUR))
  const m = markFrom('BTC', { kind: 'trend', time: new Date(t0 + 2 * HOUR).toISOString(), price: 8, time2: last + 72 * HOUR, to: 30 }, cs)
  expect(m?.t).toBe(t0 + 2 * HOUR)
  expect(m?.t2).toBe(last)
  expect(Math.abs((m?.price2 ?? 0) - (8 + slope * 7 * HOUR))).toBeLessThan(1e-9)
  // Its value now and three days on are those of the line as drawn.
  expect(Math.abs((m ? trendAt(m, last + 72 * HOUR) ?? 0 : 0) - 30)).toBeLessThan(1e-9)
  // The same with the points given the other way round.
  const back = markFrom('BTC', { kind: 'trend', time: last + 72 * HOUR, price: 30, time2: t0 + 2 * HOUR, to: 8 }, cs)
  expect(back).toEqual(m)
  // Inside the last candle a time still sits on it with its price; a note in the future sits on the last candle.
  expect(markFrom('BTC', { kind: 'trend', time: t0 + 2 * HOUR, price: 8, time2: last + 1000, to: 30 }, cs)?.price2).toBe(30)
  expect(markFrom('BTC', { time: last + 99 * HOUR, label: 'x' }, cs)?.t).toBe(last)
  // From the last candle into the future: the line starts one candle back and still runs through both points.
  for (const [p, q] of [[{ time: last, price: 8 }, { time: last + 72 * HOUR, price: 30 }], [{ time: last + 72 * HOUR, price: 30 }, { time: last, price: 8 }]] as const) {
    const now = markFrom('BTC', { kind: 'trend', time: p.time, price: p.price, time2: q.time, to: q.price }, cs)
    expect([now?.t, now?.t2, now?.price2]).toEqual([last - HOUR, last, 8])
    expect(Math.abs((now ? trendAt(now, last + 72 * HOUR) ?? 0 : 0) - 30)).toBeLessThan(1e-9)
  }
  // Both points in the future, or both on one candle: no line, as before.
  expect(markFrom('BTC', { kind: 'trend', time: last + 5 * HOUR, price: 8, time2: last + 9 * HOUR, to: 30 }, cs)).toBeNull()
  expect(markFrom('BTC', { kind: 'trend', time: last, price: 8, time2: last + 1000, to: 30 }, cs)).toBeNull()
})

test('the legend says "Price bands" and "Trailing line", apart from the Range and Trend readings and drawn trend lines', () => {
  const s = (id: string, label: string, kind: Study['kind']) => plainName({ id, label, kind, pctOf: undefined })
  expect(s('bb 20 2', 'BB 20 2', 'bb')).toBe('Price bands (BB 20 2)')
  expect(s('supertrend 10 3', 'Supertrend 10 3', 'supertrend')).toBe('Trailing line (Supertrend 10 3)')
})

test('MACD and formula panes print plain decimals however small, and 0 as "0"', () => {
  const macd = { id: 'macd 12 26 9', label: 'MACD 12 26 9', kind: 'macd', pane: 'lower', series: [] } as Study
  const f = (n: number) => fmtStudy(macd, n, String)
  expect([0, 1.23e-7, -4.56e-8, 1e-9, 0.0123, 0.5, 5, 512].map(f)).toEqual(['0', '0.000000123', '-0.0000000456', '0.00000000100', '0.0123', '0.500', '5.00', '512'])
})

test("Wilder's averages (RSI, ATR and what is built on them) warm up for 10 lengths; EMAs keep 4", () => {
  const w = (t: string) => warmup(spec(t))
  expect([w('rsi 14'), w('atr 14'), w('supertrend 10 3'), w('adx 14 14'), w('stochrsi 3 3 14 14'), w('keltner 20 2 10')]).toEqual([140, 140, 100, 280, 160, 100])
  expect([w('ema 200'), w('macd 12 26 9'), w('keltner 50 2 10')]).toEqual([800, 140, 200])
  expect([formulaWarmup(node('ta.rsi(close, 14)')), formulaWarmup(node('ta.atr(14)')), formulaWarmup(node('ta.rma(close, 200)')), formulaWarmup(node('ta.ema(close, 20)'))]).toEqual([140, 140, 1000, 80])
  // RSI 14 at the chart's left edge, from the candles the chart asks for, matches the one from all of history.
  let seed = 11
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const closes: number[] = []
  let p = 100
  for (let i = 0; i < 3000; i++) closes.push((p = p * (1 + (rnd() - 0.5) * 0.02)))
  const full = rsi(closes, 14)
  const got = rsi(closes.slice(-(300 + w('rsi 14'))), 14)
  expect(Math.abs((got[w('rsi 14')] as number) - (full[3000 - 300] as number))).toBeLessThan(0.01)
})

test('errors point the right way: which intervals work, one condition at a time, 100k reads, a missing comma', () => {
  const err = (r: unknown) => (r && typeof r === 'object' && 'error' in r ? String((r as { error: string }).error) : 'no error')
  expect(err(parseScan('rsi < 30 on 2h'))).toBe('Scan: there are no 2h candles here. Timeframes: 1m 5m 15m 1h 4h 1d 1w.')
  expect(err(parseCondition('rsi < 30 on 2h'))).toBe('Scan: there are no 2h candles here. Timeframes: 1m 5m 15m 1h 4h 1d 1w.')
  // A test says the part once ("Enter: ...", not "Enter: Scan: ..."); a side left empty says so, not the plot help.
  expect(err(parseTest({ enter: 'close > ema 1500', hold: 5 }))).toBe('Enter: ta.ema: the length must be a whole number from 1 to 1000.')
  expect(err(parseTest({ enter: 'rsi < 30', exit: 'rsi 0 > 50' }))).toMatch(/^Exit: ta\.rsi: /)
  expect(err(parseScan('rsi <'))).toBe('Scan: say what to compare on each side of "<", e.g. rsi < 30.')
  expect(err(parseTest({ enter: '< 30', hold: 5 }))).toBe('Enter: say what to compare on each side of "<", e.g. rsi < 30.')
  // Scans take "and" too now (up to 4), like the history lab; a part with no comparison says so.
  const both = parseScan('close > ema 200 and rsi < 40')
  expect('error' in both ? both.error : both.and).toHaveLength(1)
  expect(err(parseScan('close > ema 200 and rsi'))).toMatch(/^Scan: each condition joined by "and" needs its own <, > or crosses/)
  // A formula still reads one condition and points at the commands that take "and".
  expect(err(parseSpec('plot close and close > 1'))).toMatch(/\/lab-scan, \/lab-alert, \/lab-after and \/lab-test take up to 4/)
  expect(cond('close > ema 200 and rsi < 40').parts).toHaveLength(2)
  const k = parseScan('close > 100k')
  expect('error' in k ? k.error : k.text).toBe('close > 100000')
  const m = parseScan('volume > 1.5m')
  expect('error' in m ? m.error : m.text).toBe('volume > 1500000')
  expect(err(parseSpec('plot ta.ema(close 20)'))).toBe('Formula: Expected ")" before "20" (missing a comma?).')
  for (const e of [err(parseScan('rsi < 30 on 2h')), err(parseScan('close > ema 200 and rsi')), err(parseSpec('plot ta.ema(close 20)'))]) expect(e).not.toMatch(BANNED)
})

test('cleared and painted again in one go: the lines that stayed are neither "added" nor "removed"', () => {
  const r = changeList(['ema 20', 'ema 50', 'vwap'], { clear: true, add: ['ema 20', 'rsi'] })
  expect(r.ids).toEqual(['ema 20', 'rsi 14'])
  expect(r.added).toEqual(['rsi 14'])
  expect(r.removed).toEqual(['ema 50', 'vwap'])
})
