import { expect, test } from 'claude-code/testing'
import { LONG, WEEK, desk } from './fixtures-rev'

for (const [other, is] of [['ETH kraken', 'control'], ['ETH binance', 'BUG'], ['ETH coinbase', 'BUG'], ['ETH bybit', 'BUG']] as const)
  test(`WEEKS 1 ${is}: a Hyperliquid 1w chart compared with ${other} has a line`, LONG, async ($, on) => {
    const d = await desk($, on, { step: WEEK, count: 300 })
    await d.cmd('lab-chart', 'BTC 1w')
    const said = await d.cmd('lab-chart', `compare ${other}`)
    expect(said.slice(0, 280)).toMatch(/Compare: ETH/)
  })

test('WEEKS 2: a Kraken 1w test says nothing false of the older candles (Kraken gave all it has)', LONG, async ($, on) => {
  const d = await desk($, on, { step: WEEK, count: 300 })
  const real = d.wrap.f
  // Kraken lists it since 2022 (about 250 weeks); Binance since 2020.
  d.wrap.f = (url, r, now) => {
    const got = real?.(url, r, now)
    if (!url.includes('kraken') || !url.includes('OHLC') || !got) return got
    const o = JSON.parse(got.text) as { result: Record<string, unknown> }
    for (const k of Object.keys(o.result)) if (Array.isArray(o.result[k])) o.result[k] = (o.result[k] as number[][]).filter(x => (x[0] as number) * 1000 >= Date.UTC(2022, 0, 1))
    return { status: 200, text: JSON.stringify(o) }
  }
  const said = await d.cmd('lab-test', 'SOL rsi < 50 hold 4 on 1w kraken')
  const line = said.split('\n').filter(l => /older|newest/.test(l)).join(' | ')
  expect(line.slice(0, 280)).toBe('')
})

test('WEEKS: in practice the compared coin of another broker brings no price from after that time', LONG, async ($, on) => {
  // A Saturday: Kraken's week is two days old, Binance's (from Monday) six; one week back, that Binance week was still open.
  const d = await desk($, on, { step: WEEK, count: 120, start: Date.UTC(2026, 10, 14, 12) })
  await d.cmd('lab-chart', 'btc kraken 1w')
  await d.tool('chart', { compare: 'ETH Binance' })
  const said = async () => /Compare: [^.]*\.?[^(]*/.exec(await d.tool('chart_read', { candles: 1 }))?.[0] ?? ''
  const live = await said()
  expect(live).toMatch(/ETH\/USDT Binance/)
  await d.cmd('lab-chart', 'practice 1')
  const one = await said()
  await d.cmd('lab-chart', 'practice off')
  await d.cmd('lab-chart', 'practice 2')
  await d.tool('chart', { replay: 'next' })
  // The same moment reached from further back: the same line.
  expect(await said()).toBe(one)
  expect(one).toMatch(/ETH\/USDT Binance/)
  const pct = (s: string) => /Binance ([+-][\d.]+%)/.exec(s)?.[1]
  expect(pct(one)).not.toBe(pct(live))
})
