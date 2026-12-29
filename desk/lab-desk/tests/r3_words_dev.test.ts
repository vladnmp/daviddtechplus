// Review round 3, plain words (dev): filler words and notes with above/below stay a price alert while mistyped words are
// still refused, two prices with "and" say one price per alert, and a rule said with "goes" or "jumps" keeps the whole
// command as the suggestion.

import { expect, test } from 'claude-code/testing'

import type { Market } from '../types'
import { parseAlert, parseWhenAlert } from '../hooks/alerts'
import { nextSuggestion } from '../hooks/tour'

const ctx = (coin: string, price: number) => ({ coin, price, prevDay: price, funding: null, openInterest: null, dayVolume: null })
const market: Market = { at: 0, coins: { BTC: ctx('BTC', 97123), SOL: ctx('SOL', 180) } }
const err = (r: ReturnType<typeof parseWhenAlert>) => (r !== null && 'error' in r ? r.error : 'no error')

test('filler words and notes with above/below stay a price alert; mistyped words are still refused', () => {
  for (const t of ['BTC when above 125000', 'BTC if price goes above 125000', 'BTC price above 125000 stop below 90000', 'BTC above 125000 and holds above it', 'tell me when BTC above 125000'])
    expect(parseWhenAlert(t, market, 'BTC', '1h', 1)).toBeNull()
  expect(parseAlert('BTC above 125000 and holds above it', market, 'BTC', 1)).toMatchObject({ coin: 'BTC', dir: 'above', price: 125000, note: 'and holds above it' })
  expect(err(parseWhenAlert('BTC rsl above 70', market, 'BTC', '1h', 1))).toMatch(/^Alert: "rsl" isn't a word it knows/)
  expect(err(parseWhenAlert('BTC above 125000 and rsl below 30', market, 'BTC', '1h', 1))).toMatch(/^Alert: "rsl" isn't a word it knows/)
  expect(parseWhenAlert('BTC above 125000 and rsi below 30', market, 'BTC', '1h', 1)).toMatchObject({ when: 'close > 125000 and ta.rsi(close, 14) < 30' })
})

test('two prices with "and" say: one price per alert', () => {
  expect(parseWhenAlert('BTC above 125000 and below 130000', market, 'BTC', '1h', 1)).toEqual({ error: 'One price per alert: /lab-alert BTC above 125,000, then /lab-alert BTC below 130,000.' })
})

test('a rule said with "goes" or "jumps" keeps the whole command as the suggestion', () => {
  expect(nextSuggestion('Next: /lab-test rsi goes above 70 hold 10 on 1h turns it into a test with fees and funding, or /lab-like finds moments like now.')).toBe('/lab-test rsi goes above 70 hold 10 on 1h')
  expect(nextSuggestion('Next: one coin on its own pins its unseen trades on the chart: /lab-test rsi jumps over 70 hold 5 short on 1h.')).toBe('/lab-test rsi jumps over 70 hold 5 short on 1h')
  expect(nextSuggestion('Next: /lab-chart SOL 4h opens it.')).toBe('/lab-chart SOL 4h')
})

test('a bare price said with when or if is told as soon as it is reached; with a timeframe it is judged at the close', () => {
  for (const t of ['BTC when price goes above 125000', 'SOL if price drops below 150', 'BTC if price goes over 125k']) expect(parseWhenAlert(t, market, 'BTC', '1h', 1)).toBeNull()
  expect(parseWhenAlert('BTC when price goes above 125000 on 4h', market, 'BTC', '1h', 1)).toMatchObject({ when: 'close crosses above 125000', interval: '4h' })
  // With no coin named the chart's own is meant, "when" or not.
  for (const t of ['when rsi below 30', 'if rsi under 30', 'rsi below 30']) expect(parseWhenAlert(t, market, 'BTC', '1h', 1)).toMatchObject({ coin: 'BTC', when: 'ta.rsi(close, 14) < 30' })
})
