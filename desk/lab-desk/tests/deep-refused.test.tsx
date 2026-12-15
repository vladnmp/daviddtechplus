// A place Binance does not serve: the deep read says so plainly, once. A single test then runs on Hyperliquid's own
// candles (1.5.2); across coins points to the same run without "deep".
import { expect, mock, test } from 'claude-code/testing'

import { NOW, candlesFixture, engine } from './fixtures'

const GEO = JSON.stringify({ code: 0, msg: 'Service unavailable from a restricted location.' })
const binance = (status: number, text: string) => (url: string) => (url.includes('binance.com') ? { status, text } : undefined)

test('a 451 from Binance says the location is not served: one test runs on Hyperliquid, across ends with a Next line without deep', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { get: binance(451, GEO), candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const one = String((await $.tool.call({ tool: 'mcp__lab-desk__chart_test', mark: false, deep: true, enter: 'rsi < 30', hold: 6, coin: 'BTC', interval: '1d' } as never)).result ?? '')
  expect(one).toContain("Binance does not serve this location, so this test ran on Hyperliquid's own candles")
  expect(one).toMatch(/^Test: BTC 1d on Hyperliquid/m)
  expect(one).not.toContain('try again in a minute')
  const across = String((await $.tool.call({ tool: 'mcp__lab-desk__chart_test', mark: false, deep: true, enter: 'rsi < 30', hold: 6, coins: ['BTC', 'ETH'], interval: '1d' } as never)).result ?? '')
  expect(across).toContain('does not serve this location')
  expect(across).not.toMatch(/Next:[^\n]* deep\./)
})
