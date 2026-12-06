// Late review fixes: an alert's note with "and" stays a note, two intervals in one test are said, the mood line counts
// only trades with no mood at all, and an object key is never a formula function.

import { expect, test } from 'claude-code/testing'

import { parseWhenAlert } from '../hooks/alerts'
import { parseFormula } from '../hooks/formula'
import { intervalClash, moodLine, parseTest } from '../hooks/honest'
import type { MoodRow, TestSpec } from '../hooks/honest'

const market = { at: 0, coins: { BTC: { coin: 'BTC', price: 60000, prevDay: 60000, funding: null, openInterest: null, dayVolume: null } } }

test('a price alert whose note has "and" stays a price alert; "and" with a second condition is not a price alert', () => {
  expect(parseWhenAlert('BTC > 65000 breakout and retest', market, null, null, 1)).toBeNull()
  expect(parseWhenAlert('BTC > 65000 and rsi < 30', market, null, null, 1)).not.toBeNull()
})

test('two intervals in one test are said, not quietly dropped; one interval said twice is fine', () => {
  const spec = (enter: string, exit?: string) => parseTest({ enter, exit, hold: 5 }) as TestSpec
  expect(intervalClash(spec('rsi < 30 on 4h', 'rsi > 50 on 1h'))).toBe('One interval for the whole test, said once at the end, e.g. rsi < 30 exit rsi > 50 on 4h (this one says 4h and 1h).')
  expect(intervalClash(spec('rsi < 30 on 4h'), '1h')).toMatch(/\(this one says 1h and 4h\)\.$/)
  expect(intervalClash(spec('rsi < 30 on 4h'), '4h')).toBeNull()
  expect(intervalClash(spec('rsi < 30'), '1d', undefined)).toBeNull()
  expect(intervalClash(spec('rsi < 30 on 4h', 'rsi > 50'))).toBeNull()
})

test('the mood line counts only the trades with no mood at all', () => {
  const row = (name: string, n: number): MoodRow => ({ name, what: name, n, avg: 0.001, win: 0.5, sd: 0.01 })
  // 30 trades: 26 have a trend mood, 24 a calm or wild one, so 4 have none (not 6).
  const line = moodLine([row('rising', 14), row('falling', 12), row('calm', 12), row('wild', 12)], 30) ?? ''
  expect(line).toMatch(/; 4 opened before the 200-candle averages settled and have none\): /)
})

test('constructor(close) and other object keys are not functions: a plain error, never a crash', () => {
  for (const f of ['constructor(close)', '__proto__(close)', 'hasOwnProperty(close)', 'toString(close)']) {
    const n = parseFormula(f, { allowConst: true })
    expect('error' in n ? n.error : 'read').toMatch(/is not one of the functions here/)
  }
})

test('alerts read the plain words for a condition; a price said in words stays a price alert; "65,000" works with "and"', () => {
  expect(parseWhenAlert('BTC rsi below 30', market, null, null, 1)).toMatchObject({ coin: 'BTC', when: 'ta.rsi(close, 14) < 30' })
  expect(parseWhenAlert('BTC rsi drops below 30 on 4h', market, null, null, 1)).toMatchObject({ when: 'ta.rsi(close, 14) crosses below 30', interval: '4h' })
  for (const t of ['BTC above 65000', 'BTC is above 65000', 'price is over 65k', 'BTC 65000']) expect(parseWhenAlert(t, market, 'BTC', '1h', 1)).toBeNull()
  expect(parseWhenAlert('BTC > 65,000 and rsi < 30', market, null, null, 1)).toMatchObject({ when: 'close > 65000 and ta.rsi(close, 14) < 30' })
  expect(parseWhenAlert('BTC > 65k and rsi under 30', market, null, null, 1)).toMatchObject({ when: 'close > 65000 and ta.rsi(close, 14) < 30' })
  expect(parseWhenAlert('BTC price above ema 200', market, null, null, 1)).toMatchObject({ when: 'close > ta.ema(close, 200)' })
  const both = parseWhenAlert('BTC < 70000 and > 60000', market, null, null, 1)
  expect(both !== null && 'error' in both ? both.error : 'no error').toBe('One price per alert: /lab-alert BTC below 70,000, then /lab-alert BTC above 60,000.')
})
