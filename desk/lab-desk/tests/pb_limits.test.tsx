// A number a run cannot take is said back with the nearest one that runs: never another number in its place, and no try.

import { expect, test } from 'claude-code/testing'

import { H, LONG, desk, noisy, rowsOf } from './fixtures-pb'

test('hold, the candles ahead and the shape of moments like now: outside what they take nothing runs and no try is counted; the nearest runs', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(noisy(0.004, 1500), H) })
  await d.cmd('lab-chart', 'btc 1h')
  const tries = () => JSON.stringify([...d.store].filter(([k]) => /tries|tests|ledger/i.test(k)))
  const none = tries()
  const four = (hold: string) => ['rsi < 30 hold 5', 'rsi < 35 hold 6', 'rsi > 70 hold 6 short', `rsi < 30 hold ${hold}`]
  const asks: [string, () => Promise<string>, number][] = [
    ['typed 0', () => d.cmd('lab-test', 'rsi < 30 hold 0'), 1],
    ['typed 5000', () => d.cmd('lab-test', 'rsi < 30 hold 5000'), 1000],
    ['tool 0', () => d.tool('chart_test', { enter: 'rsi < 30', hold: 0 }), 1],
    ['tool -5', () => d.tool('chart_test', { enter: 'rsi < 30', hold: -5 }), 1],
    ['swarm 5000', () => d.tool('chart_swarm', { rules: four('5000') }), 1000],
    ['swarm 0', () => d.cmd('lab-swarm', four('0').join('; ')), 1],
    ['after typed', () => d.cmd('lab-after', 'rsi < 30 ahead 5000'), 200],
    ['after 0', () => d.cmd('lab-after', 'rsi < 30 ahead 0'), 1],
    ['after tool', () => d.tool('chart_history', { mode: 'after', when: 'rsi < 30', ahead: 500 }), 200],
    ['like ahead', () => d.tool('chart_history', { mode: 'like', ahead: 5000 }), 200],
    ['like long', () => d.tool('chart_history', { mode: 'like', window: 500 }), 200],
    ['like short', () => d.tool('chart_history', { mode: 'like', window: 2 }), 5],
  ]
  for (const [name, ask, near] of asks) {
    const text = await ask()
    // Not run on another number, and the nearest that does run is in the next step.
    expect([name, /Unseen|Best on the seen part|\bmedian\b|closest shapes/.test(text)]).toEqual([name, false])
    expect([name, new RegExp(`^Next: .*\\b${near}\\b`, 'm').test(text)]).toEqual([name, true])
    expect([name, tries()]).toEqual([name, none])
  }
  // The Workshop makes no card of such a rule either.
  expect(await d.tool('chart_workshop', { action: 'card', name: 'long wait', rule: 'rsi < 30 hold 5000', idea: 'a long wait', coin: 'BTC', interval: '1h' })).toMatch(/1 to 1,000 candles/)
  // The edges themselves run.
  expect(await d.tool('chart_test', { enter: 'rsi < 45', hold: 1 })).toMatch(/exit after 1 candle\b/)
  expect(await d.tool('chart_history', { mode: 'after', when: 'rsi < 45', ahead: 200 })).toMatch(/then 200 candles on/)
  expect(await d.tool('chart_history', { mode: 'like', window: 200, ahead: 5 })).toMatch(/last 200 closes/)
  expect(tries()).not.toBe(none)
})
