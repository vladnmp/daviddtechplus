// 1.5.12, the brokers: lists of coins and brokers, a coin that cannot be had, and next steps that work on this chart.
import { expect, test } from 'claude-code/testing'

import { brokerWords } from '../hooks/venues'
import { LONG, desk } from './fixtures-br'
import type { Desk } from './fixtures-br'

const last = (s: string): string => s.trim().split('\n').at(-1) ?? ''
const watched = (d: Desk): unknown => d.store.get('watch')

test('in a list without commas each broker belongs to the coin before it, also when the list ends on a coin', () => {
  const read = (s: string) => brokerWords(s).asked.map(a => `${a.id}:${a.coin}`).join(' ')
  expect(read('btc kraken eth coinbase sol')).toBe('kraken:btc coinbase:eth')
  expect(read('btc kraken eth')).toBe('kraken:btc')
  expect(read('rsi < 30 hold 10 across btc kraken eth coinbase sol on 1h')).toBe('kraken:btc coinbase:eth')
  expect(read('btc, eth kraken, sol')).toBe('kraken:eth')
  expect(read('btc, eth and sol on kraken')).toBe('kraken:btc kraken:eth kraken:sol')
  // A list that opens with a broker is said the other way round all through.
  expect(read('kraken btc bybit eth')).toBe('kraken:btc bybit:eth')
})

test('a mixed list in the watchlist: each coin at the broker behind it', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-watch', 'btc kraken eth coinbase sol')
  expect(watched(d)).toEqual(['kraken:BTC/USD', 'coinbase:ETH/USD', 'SOL'])
  await d.cmd('lab-watch', 'btc kraken eth')
  expect(watched(d)).toEqual(['kraken:BTC/USD', 'ETH'])
})

test('a mixed list in a test across coins: each coin at the broker behind it', LONG, async ($, on) => {
  const d = await desk($, on)
  const across = await d.cmd('lab-test', 'close > open hold 3 across btc kraken eth coinbase sol on 4h')
  expect(across).toContain('BTC/USD Kraken 0.8%')
  expect(across).toMatch(/ETH\/USD Coinbase 0\.9%/)
  expect(across).not.toMatch(/SOL\/USD Coinbase|ETH\/USD Kraken/)
})

test('a mixed list in the chart tool: each coin at the broker behind it', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.tool('chart', { watchlist: 'eth kraken btc coinbase sol' })
  expect(watched(d)).toEqual(['kraken:ETH/USD', 'coinbase:BTC/USD', 'SOL'])
})

test('a list that can be read two ways is asked back with its commas, and nothing is changed', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-watch', 'btc')
  const said = await d.cmd('lab-watch', 'btc eth kraken sol')
  expect(said).toContain('two ways')
  expect(watched(d)).toEqual(['BTC'])
  expect(last(said)).toBe('Next: /lab-watch btc, eth kraken, sol')
  await d.cmd('lab-watch', last(said).replace('Next: /lab-watch ', ''))
  expect(watched(d)).toEqual(['BTC', 'kraken:ETH/USD', 'SOL'])
  const across = await d.cmd('lab-test', 'close > open hold 3 across btc eth kraken sol on 4h')
  expect(last(across)).toBe('Next: /lab-test close > open hold 3 across btc, eth kraken, sol on 4h')
  expect(await d.cmd('lab-test', last(across).replace('Next: /lab-test ', ''))).toContain('ETH/USD Kraken 0.8%')
})

test('one coin a broker does not have is named; the others are watched', LONG, async ($, on) => {
  const d = await desk($, on)
  const said = await d.cmd('lab-watch', 'btc kraken, matic binance, sol bybit')
  expect(watched(d)).toEqual(['kraken:BTC/USD', 'bybit:SOL/USDT'])
  expect(said).toMatch(/Binance has no MATIC pair/)
  expect(said).toMatch(/BTC\/USD Kraken, SOL\/USDT Bybit/)
  const tool = await d.tool('chart', { watchlist: 'eth kraken, matic binance' })
  expect(watched(d)).toEqual(['kraken:ETH/USD'])
  expect(tool).toMatch(/Binance has no MATIC pair/)
})

test('a broker that is down: the reply says what was not done, and its next step works now', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  await d.cmd('lab-watch', 'btc eth')
  d.b.how.kraken = { status: 503, text: '' }
  for (const [name, args, undone, works] of [
    ['lab-alert', 'btc kraken 90000', /No alert was set/, /^Alert set/],
    ['lab-watch', 'btc eth/eur kraken', /watchlist stays as it was/, /^Your watchlist: BTC, ETH\./],
    ['lab-test', 'btc kraken 1h rsi < 30 hold 10', /Nothing was tested/, /^Test: BTC 1h/],
    ['lab-after', 'btc kraken rsi < 30', /Nothing was looked up/, /BTC 1h/],
    ['lab-chart', 'sol kraken 1h', /could not be opened/, /^SOL 1h chart open/],
  ] as const) {
    const said = await d.cmd(name, args)
    expect([name, said]).toEqual([name, expect.stringMatching(undone)])
    const next = /^Next: \/(\S+) (.*)$/.exec(last(said))
    expect([name, next?.[1]]).toEqual([name, name])
    expect([last(said), await d.cmd(next?.[1] ?? '', next?.[2] ?? '')]).toEqual([last(said), expect.stringMatching(works)])
  }
})

test("on another broker's chart a next step about Hyperliquid's coin opens Hyperliquid's coin", LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-watch', 'btc eth')
  await d.cmd('lab-chart', 'btc kraken 1h')
  const now = await d.cmd('lab-scan', 'now')
  const next = /^Next: \/lab-chart (.*)$/.exec(last(now))?.[1] ?? ''
  expect(next).toMatch(/^(?:BTC|ETH) hyperliquid 1h$/)
  expect(await d.cmd('lab-chart', next)).toMatch(/^(?:BTC|ETH) 1h chart open/)
})

test("coins typed alone in the watchlist are the chart's broker's, as in every other command", LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc/eur kraken 1h')
  await d.cmd('lab-watch', 'btc, eth and sol')
  expect(watched(d)).toEqual(['kraken:BTC/EUR', 'kraken:ETH/EUR', 'kraken:SOL/EUR'])
  await d.cmd('lab-watch', 'btc, eth hyperliquid, sol')
  expect(watched(d)).toEqual(['kraken:BTC/EUR', 'ETH', 'kraken:SOL/EUR'])
  await d.cmd('lab-chart', 'btc hyperliquid 1h')
  await d.cmd('lab-watch', 'btc eth')
  expect(watched(d)).toEqual(['BTC', 'ETH'])
})

test('a watchlist whose broker does not answer names that broker, and the coins stay', LONG, async ($, on) => {
  const d = await desk($, on, { saved: { watch: ['kraken:BTC/USD', 'kraken:ETH/EUR', 'binance:SOL/USDT', 'ETH'] } })
  d.b.how.kraken = { status: 503, text: '' }
  const said = await d.cmd('lab-watch', '')
  expect(said).not.toMatch(/Not on Hyperliquid/)
  expect(said).toContain('Kraken does not answer just now: BTC/USD, ETH/EUR. They stay in the list.')
  expect(watched(d)).toEqual(['kraken:BTC/USD', 'kraken:ETH/EUR', 'binance:SOL/USDT', 'ETH'])
})
