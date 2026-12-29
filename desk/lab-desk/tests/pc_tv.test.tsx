// 1.5.12, the brokers: a TradingView alert keeps the exchange, the pair and the money it was made on.
import { expect, test } from 'claude-code/testing'

import { alertLine, alertPins, groupAlerts } from '../hooks/live'
import type { TvAlert } from '../hooks/live'
import { NOW } from './fixtures'
import { HOUR, LONG, desk } from './fixtures-br'

// Made here like a feed address, of nobody.
const LINK = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/${'0123456789abcdef0123'}${'AbCdEfGhIjKlMnOpQrStUv_-'}`
const one = (id: number, exchange: string | undefined, ticker: string, coin: string | undefined, over: Partial<TvAlert> = {}): TvAlert =>
  ({ id: id.toString(16), at: NOW - (20 - id) * HOUR, name: 'Dip', ticker, interval: '1h', side: 'long', price: 45400, ...(exchange ? { exchange } : {}), ...(coin ? { coin } : {}), ...over }) as TvAlert

test('the line of an alert names its broker, its pair and its money', () => {
  for (const [exchange, ticker, coin, want] of [
    ['KRAKEN', 'BTCEUR', 'BTC', 'Dip · BTC/EUR Kraken 1h · long at 45400 EUR'],
    ['COINBASE', 'ETHUSD', 'ETH', 'Dip · ETH/USD Coinbase 1h · long at 45400'],
    ['BYBIT', 'SOLUSDT.P', 'SOL', 'Dip · SOL/USDT Bybit 1h · long at 45400'],
    ['BINANCE', '1000PEPEUSDT.P', 'kPEPE', 'Dip · 1000PEPE/USDT Binance 1h · long at 45400'],
    ['BITSTAMP', 'BTCEUR', 'BTC', 'Dip · BTC/EUR Bitstamp 1h · long at 45400 EUR'],
    [undefined, 'BTCEUR', 'BTC', 'Dip · BTC/EUR 1h · long at 45400 EUR'],
    // As before: no exchange said, Hyperliquid's own, a stock.
    [undefined, 'SOLUSDT', 'SOL', 'Dip · SOL 1h · long at 45400'],
    ['HYPERLIQUID', 'BTCUSDC.P', 'BTC', 'Dip · BTC 1h · long at 45400'],
    ['NASDAQ', 'NVDA', undefined, 'Dip · NVDA 1h · long at 45400'],
  ] as const) expect(alertLine(one(1, exchange, ticker, coin))).toBe(want)
})

test("an alert is pinned on its own broker's chart, in its own money, and a euro price never on a dollar chart", () => {
  const kept = [one(1, 'KRAKEN', 'BTCEUR', 'BTC', { side: 'close', price: 41310 }), one(2, 'BYBIT', 'SOLUSDT.P', 'SOL'), one(3, 'KRAKEN', 'BTCUSD.P', 'BTC')]
  const on = (coin: string) => alertPins(kept, coin, '1h', null)
  expect(on('kraken:BTC/EUR').map(p => p.price)).toEqual([41310])
  expect(on('bybit:SOL/USDT')).toHaveLength(1)
  // A perp at Kraken is not the spot pair.
  expect(on('kraken:BTC/USD')).toHaveLength(0)
  expect(on('BTC').map(p => p.price)).toEqual([undefined, undefined])
  // The score is one for the coin, as before.
  expect(groupAlerts(kept, null).map(g => g.coin)).toEqual(['BTC', 'SOL'])
})

test('on the desk: the toast, the list, the tool, the chart and the score all name the broker of an alert', LONG, async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  const all: TvAlert[] = [one(1, 'KRAKEN', 'BTCEUR', 'BTC')]
  const d = await desk($, on, { feed: () => ({ status: 200, body: { ok: true, alerts: all } }) })
  await d.cmd('lab-chart', 'btc/eur kraken 1h')
  await d.cmd('lab-tv', `link ${LINK}`)
  all.push(one(19, 'KRAKEN', 'BTCEUR', 'BTC', { price: 41310, at: d.now() + 5_000 }))
  for (let i = 0; i < 4; i++) await d.wait(10_000)
  expect(await d.cmd('lab-tv', 'list')).toContain('Dip · BTC/EUR Kraken 1h · long at 41310 EUR')
  expect(toasts.join('\n')).toContain('BTC/EUR Kraken 1h · long at 41310 EUR')
  expect(await d.tool('chart_alerts', { action: 'list' })).toContain('BTC/EUR Kraken 1h · long at 41310 EUR')
  expect(JSON.stringify(await d.tool('chart_read', {}))).toMatch(/tv alerts/)
  expect(await d.cmd('lab-tv', 'score dip')).toMatch(/graded on Hyperliquid's candles/)
})
