// The words of hooks/brokersay.ts on their own.
import { expect, test } from 'claude-code/testing'

import { fixedVolume, homeNext, otherBroker } from '../hooks/brokersay'

test('a volume held against a number of its own is another rule at another broker; one held against its own average is not', () => {
  for (const [s, is] of [['volume > 100', true], ['100 < volume', true], ['volume above 5m', true], ['rsi < 30 and volume > 2.5k on 4h', true], ['volume > sma volume 20', false], ['volume > 2 * sma(volume, 20)', false], ['rsi < 30', false], ['close > 100', false]] as const) expect([s, fixedVolume([s])]).toEqual([s, is])
})

test("on another broker's chart a line to type names Hyperliquid with its own coin, and nothing else", () => {
  const listed = { BTC: {}, ETH: {}, kPEPE: {} }
  const at = 'kraken:BTC/USD'
  expect(homeNext('Next: /lab-chart ETH 1h opens the one that moved most.', at, listed)).toBe('Next: /lab-chart ETH hyperliquid 1h opens the one that moved most.')
  expect(homeNext('Next: /lab-test kPEPE rsi < 30, or /lab-like ETH', at, listed)).toBe('Next: /lab-test kPEPE hyperliquid rsi < 30, or /lab-like ETH hyperliquid')
  // A coin the member typed alone is the chart's broker's: only one the desk speaks of is named with Hyperliquid.
  for (const said of ['eth 3000', 'ethereum 3000', '3000 on eth.']) expect(homeNext('Next: /lab-chart ETH', at, listed, said)).toBe('Next: /lab-chart ETH')
  for (const said of ['', 'btc 3000', 'eth hyperliquid 3000']) expect(homeNext('Next: /lab-chart ETH', at, listed, said)).toBe('Next: /lab-chart ETH hyperliquid')
  for (const [s, here] of [['Next: /lab-chart ETH 1h', 'ETH'], ['Next: /lab-chart ETH 1h', null], ['Next: /lab-chart save', at], ['Next: /lab-chart ETH hyperliquid 1h', at], ['Next: /lab-chart kraken:ETH/USD 1h', at], ['Next: /lab-chart eth coinbase 1h', at], ['Open it with /lab-chart ETH 1h', at], ['Next: /lab-watch BTC ETH', at]] as const) expect(homeNext(s, here, listed)).toBe(s)
})

test("a line is said again with another broker's name, a euro pair in dollars where there are dollars only", () => {
  expect(otherBroker('btc kraken 90000', 'kraken', 'hyperliquid')).toBe('btc hyperliquid 90000')
  expect(otherBroker('btc eth/eur kraken', 'kraken', 'hyperliquid')).toBe('btc eth hyperliquid')
  expect(otherBroker('kraken:ETH/EUR 1h rsi < 30', 'kraken', 'coinbase')).toBe('ETH/EUR coinbase 1h rsi < 30')
  expect(otherBroker('across btc, eur/usd and eth binance', 'binance', 'kraken')).toBe('across btc, eur/usd and eth kraken')
})
