// Plain words, typed: "XYZQ above 5" is a coin it does not know (not an unknown indicator), "exit volume above 5m" is
// five million, and the chart takes "daily", "1 day" or "4 hours".

import { expect, test } from 'claude-code/testing'

import type { Market } from '../types'
import { parseWhenAlert } from '../hooks/alerts'
import { chartWords, parseTestWords } from '../hooks/register'

const ctx = (coin: string, price: number) => ({ coin, price, prevDay: price, funding: null, openInterest: null, dayVolume: null })
const market: Market = { at: 0, coins: { BTC: ctx('BTC', 60000), SOL: ctx('SOL', 180) } }

test('"XYZQ above 5" goes to the price alert, which says the coin is not there; words still make conditions', () => {
  expect(parseWhenAlert('XYZQ above 5', market, 'BTC', '1h', 1)).toBeNull()
  expect(parseWhenAlert('SOL rsi below 30', market, 'BTC', '1h', 1)).toMatchObject({ coin: 'SOL', when: 'ta.rsi(close, 14) < 30' })
  const stoch = parseWhenAlert('stoch > 20', market, 'BTC', '1h', 1)
  expect(stoch !== null && 'error' in stoch ? stoch.error : '').toMatch(/^Alert: "stoch" isn't a word it knows/)
})

test('"exit volume above 5m" is five million, as with ">"; "on 5m" is the interval', () => {
  expect(parseTestWords('rsi < 30 exit volume above 5m')).toEqual({ enter: 'rsi < 30', exit: 'volume above 5m' })
  expect(parseTestWords('rsi < 30 exit rsi > 50 on 5m')).toMatchObject({ interval: '5m' })
})

test('the chart takes daily, weekly, "1 day", "4 hours" and "15 min"', () => {
  expect(chartWords('BTC daily')).toEqual(['BTC', '1d'])
  expect(chartWords('eth 1 day')).toEqual(['eth', '1d'])
  expect(chartWords('sol 4 hours')).toEqual(['sol', '4h'])
  expect(chartWords('BTC 15 min')).toEqual(['BTC', '15m'])
  expect(chartWords('weekly hype')).toEqual(['1w', 'hype'])
  expect(chartWords('BTC 4h')).toEqual(['BTC', '4h'])
  expect(chartWords('BTC 1M')).toEqual(['BTC', '1M'])
})
