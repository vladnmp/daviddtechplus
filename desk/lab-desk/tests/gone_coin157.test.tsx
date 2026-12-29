// A coin Hyperliquid no longer trades, asked for by hand (1.5.7, seen in the real app on 24 Dec 2026: "Alert set: MATIC
// above 1", "No candles for FTM 1h; check the coin name", "sent no candles for MKR"): the desk says what it knows at once.

import { expect, test } from 'claude-code/testing'

import { started } from './fixtures-r1'
import type { Rig } from './fixtures-r1'
import { banned } from './fixtures-r2'

const LONG = { timeoutMs: 90_000 }
const CHART_TOOL = 'mcp__lab-desk__chart'
const NOT_SET = 'Hyperliquid no longer trades OLDIE, so an alert on it can never come. No alert is set.'

/** OLDIE is on the list, marked as no longer traded, its price frozen at 0.37; it has no candles. */
const oldie = (d: Rig['door']): void => {
  d.gone = { OLDIE: '0.37' }
  d.how = ask => (ask.type === 'candleSnapshot' && ask.coin === 'OLDIE' ? { status: 200, text: '[]' } : null)
}

test('an alert on a coin that is no longer traded is not set, and says why: typed and by the AI, a price and a condition', LONG, async ($, on) => {
  const r = await started($, on, {}, {}, oldie)
  const ai = async (alerts: unknown[]) => String((await $.tool.call({ tool: CHART_TOOL, alerts } as never)).result ?? '')
  for (const typed of ['OLDIE above 1', 'oldie 1', 'OLDIE above 1 or below 0.2', 'OLDIE rsi < 30', 'OLDIE rsi < 30 on 4h']) expect((await r.run('lab-alert', typed)).split('\nNext: /lab-')[0]).toBe(NOT_SET)
  for (const asked of [{ coin: 'OLDIE', price: 1 }, { coin: 'OLDIE', when: 'rsi < 30 on 1h' }, { coin: 'OLDIE', when: 'price > 1' }]) {
    const text = await ai([asked])
    expect(text.split('\n')[0]).toBe(NOT_SET)
    expect(text).not.toContain('Alert set')
  }
  expect(r.store.get('alerts') ?? []).toEqual([])
  expect(NOT_SET).not.toMatch(banned)
  // Nothing waits, so nothing is told later either.
  await r.beats(3)
  expect(r.heard.toasts.filter(t => t.includes('OLDIE'))).toEqual([])
  // Beside one that is traded, that one is set.
  const both = await ai([{ coin: 'OLDIE', price: 1 }, { coin: 'BTC', price: 900_000 }])
  expect(both).toContain(NOT_SET)
  expect(both).toContain('Alert set: BTC above 900,000.')
  expect(r.store.get('alerts')).toHaveLength(1)
})

test('a chart of a coin that is no longer traded says so, not only that no candles came', LONG, async ($, on) => {
  const r = await started($, on, {}, {}, oldie)
  await r.run('lab-chart', 'OLDIE 1h')
  await r.beats(1)
  expect(await r.read()).toContain('Hyperliquid sent no candles for OLDIE: it no longer trades that coin. Pick another coin from the Coin menu.')
})
