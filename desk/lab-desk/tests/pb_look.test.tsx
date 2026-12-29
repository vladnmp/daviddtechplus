// The second look: what could not be read (the member's rules, the candles) is said, never taken as "none"; its RSI
// says which candle it stands on. And marks: every one that did not fit is named.

import { expect, test } from 'claude-code/testing'

import { H, LONG, desk, rowsOf, wave } from './fixtures-pb'

const RULES = '/data/lab-desk/my-trading-rules.md'
const look = (d: { tool: (name: string, f: Record<string, unknown>) => Promise<string> }, more: Record<string, unknown> = {}) => d.tool('chart_second_look', { idea: 'long BTC here', ...more })

test('a rules file that is there but locked is no "no rules yet", and nobody offers to write new ones', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(wave(600, H), H) })
  await d.cmd('lab-chart', 'btc 1h')
  // None written yet: said as that, with the offer.
  expect(await look(d)).toMatch(/No rules written yet.*offer to write/)
  await d.cmd('lab-rules', 'add no trades at night')
  expect(d.files.get(RULES)).toContain('no trades at night')
  expect(await look(d)).toMatch(/Their own rules.*\n(?:.*\n)*?\d\. no trades at night/)
  d.locked.add(RULES)
  const text = await look(d)
  expect(text).not.toMatch(/No rules written|offer to write/)
  expect(text).toMatch(/rules could not be read just now.*not held against them/)
})

test('candles that could not be read are said, and the RSI of the last close says so where the chart shows another', LONG, async ($, on) => {
  let isDown = false
  // The candle still open stands 6% higher than the last close, so the chart's RSI is another one.
  const rows = () => {
    const cs = wave(600, H)
    const last = cs[cs.length - 1] as (typeof cs)[number]
    return rowsOf([...cs, { t: last.t + H, o: last.c, h: last.c * 1.06, l: last.c, c: last.c * 1.06, v: 1 }], H)
  }
  const d = await desk($, on, { candles: rows, candleStatus: () => (isDown ? 503 : undefined) })
  await d.cmd('lab-chart', 'btc 1h')
  await d.cmd('lab-ind', 'rsi')
  const chart = Number(/RSI 14:? (\d+)/i.exec(await d.tool('chart_read', { candles: 1 }))?.[1])
  const line = /^· rsi 14: (\d+) on 1h.*$/m.exec(await look(d))
  expect(chart).toBeGreaterThan(0)
  expect(Math.abs(Number(line?.[1]) - chart)).toBeGreaterThan(2)
  expect(line?.[0]).toMatch(/at the last close/)
  isDown = true
  await d.wait(10 * 60_000)
  const text = await look(d, { idea: 'long ETH here' })
  expect(text).not.toMatch(/^· rsi/m)
  expect(text).toMatch(/ETH's 1h and 1d candles could not be read just now/)
})

test('more marks in one call than fit: those left out are named, whether they were there before or came with the call', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(wave(300, H), H) })
  await d.cmd('lab-chart', 'btc 1h')
  const at = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ price: from + i }))
  const text = await d.tool('chart', { marks: at(14, 90) })
  const lost = (all: string) => /^.*keeps 12 marks.*$/m.exec(all)?.[0] ?? ''
  const head = lost(text)
  expect(head).toMatch(/keeps 12 marks/)
  expect(head).toMatch(/\b90\b/)
  expect(head).toMatch(/\b91\b/)
  expect(head).not.toMatch(/\b92\b/)
  // Two more later: the two that make room are named.
  const next = await d.tool('chart', { marks: at(2, 110) })
  const said = lost(next)
  expect(said).toMatch(/\b92\b/)
  expect(said).toMatch(/\b93\b/)
  expect(said).not.toMatch(/\b94\b/)
})
