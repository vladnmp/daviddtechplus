// 1.5.12, the brokers: a broker's name in the member's own words (a mark's label, an idea) and the coin a second look is on.
import { expect, test } from 'claude-code/testing'

import { LONG, desk, withPepe } from './fixtures-br'
import type { Wrap } from './fixtures-br'

test("a broker's name in a mark's label or a Workshop idea is a word of the member's own", LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  const labels: string[] = []
  for (const [typed, price, label] of [['47500 kraken floor', 47500, 'kraken floor'], ['47600 my kraken entry', 47600, 'my kraken entry'], ['47700 floor on kraken', 47700, 'floor on kraken'], ['47800 kraken', 47800, 'kraken'], ['46000 46500 kraken demand zone', 46000, 'kraken demand zone'], ['btc kraken 47900 roof', 47900, 'roof']] as const) {
    const said = await d.cmd('lab-mark', typed)
    expect([typed, said]).toEqual([typed, expect.stringMatching(/^Drew /)])
    const mark = (d.store.get('marks') as { price: number; label: string; coin: string }[]).find(m => m.price === price)
    labels.push(mark?.label ?? 'none')
    expect([typed, mark?.label, mark?.coin]).toEqual([typed, label, 'kraken:BTC/USD'])
  }
  // Another coin named before the price: nothing is drawn on this chart.
  expect(await d.cmd('lab-mark', 'eth kraken 1500')).toMatch(/^The chart shows BTC\/USD Kraken, so nothing was drawn for ETH Kraken\. Open it first\.\nNext: \/lab-chart ETH kraken$/)
  const idea = await d.cmd('lab-workshop', 'dips on kraken after midnight')
  expect(idea).toMatch(/Workshop ready in the prompt box/)
  expect(d.w.fills.at(-1)).toContain('dips on kraken after midnight')
})

test('a second look is on the coin, the money and the broker of the idea, and on the chart\'s broker for a coin named alone', LONG, async ($, on) => {
  const d = await desk($, on)
  const on1 = async (idea: string, extra: Record<string, unknown> = {}) => /(?:^|\s)([A-Z]+(?:\/[A-Z]+ \w+)?) [\d,.]+, [+-]?[\d.]+% in 24h/.exec(await d.tool('chart_second_look', { idea, ...extra }))?.[1]
  expect(await on1('short btc/eur kraken, looks heavy')).toBe('BTC/EUR Kraken')
  expect(await on1('long btc/eur on kraken, it holds 45000')).toBe('BTC/EUR Kraken')
  expect(await on1('long btc kraken here')).toBe('BTC/USD Kraken')
  expect(await on1('long sol on coinbase')).toBe('SOL/USD Coinbase')
  expect(await on1('long btc here')).toBe('BTC')
  await d.cmd('lab-chart', 'eth/eur kraken 1h')
  expect(await on1('long btc here')).toBe('BTC/EUR Kraken')
  expect(await on1('long here')).toBe('ETH/EUR Kraken')
  expect(await on1('short it', { coin: 'SOL' })).toBe('SOL/EUR Kraken')
  expect(await on1('long btc hyperliquid')).toBe('BTC')
})

test('pepe is kPEPE at Hyperliquid, said with its thousand; a price said for one pepe sets nothing', LONG, async ($, on) => {
  const d = await desk($, on, { mainExtra: [{ name: 'kPEPE', markPx: '0.0070', prevDayPx: '0.0068' }] })
  d.wrap.f = withPepe as Wrap
  for (const typed of ['pepe 1h', 'pepe hyperliquid 1h', '1000pepe 1h']) expect([typed, await d.cmd('lab-chart', typed)]).toEqual([typed, expect.stringMatching(/^kPEPE 1h chart open/)])
  expect(await d.cmd('lab-chart', 'pepe 4h')).toMatch(/kPEPE is 1,000 PEPE/)
  await d.cmd('lab-watch', 'pepe kraken, pepe')
  expect(d.store.get('watch')).toEqual(['kraken:PEPE/USD', 'kPEPE'])
  const said = await d.cmd('lab-alert', 'pepe above 0.000008')
  expect(said).toMatch(/no alert was set/)
  expect(said).toMatch(/Next: \/lab-alert kPEPE above 0\.008$/)
  expect(await d.tool('chart', { alerts: [{ coin: 'pepe', price: 0.000008 }] })).toMatch(/kPEPE is 1,000 PEPE/)
  expect(await d.cmd('lab-alert', 'list')).toMatch(/^No alerts set/)
  expect(await d.cmd('lab-alert', 'pepe rsi < 5')).toMatch(/^Alert set: kPEPE/)
  // A name nobody lists is said as typed, never by the desk's own form.
  expect(await d.cmd('lab-chart', 'nope hyperliquid 1h')).not.toContain('hyperliquid:')
})
