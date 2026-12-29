// A run that takes a while pins its trades where they belong and leaves the member on the chart they moved to; and a new
// run's trades are the ones the Trades menu lists, whatever was picked before.

import { expect, test } from 'claude-code/testing'

import { menuOf, mountAt, svgOf } from './fixtures-d'
import { D, H, LONG, desk, noisy, rowsOf, wave } from './fixtures-pb'
import type { Desk } from './fixtures-pb'

const FOUR = 4 * H
/** Rules that go with the waves of these candles, so the strongest is looked at on the unseen part. */
const WINS = ['rsi > 60 hold 5', 'rsi > 60 hold 6', 'rsi < 40 hold 6 short', 'rsi > 55 hold 9']
type Gate = { shut: string | null; open: (() => void) | null }
/** The long read of one coin's 4h candles held while the gate is shut for it. */
const held = (gate: Gate) => (body: string) => {
  const r = JSON.parse(body) as { type?: string; req?: { coin?: string; interval?: string; startTime?: number; endTime?: number } }
  if (gate.shut === null || r.type !== 'candleSnapshot' || r.req?.coin !== gate.shut || r.req?.interval !== '4h' || (r.req.endTime ?? 0) - (r.req.startTime ?? 0) < 1000 * FOUR) return undefined
  return new Promise<void>(go => { gate.open = go })
}
const shown = async (d: Desk) => /\b(BTC|ETH|SOL|DOGE|LINK|SUI) (1m|5m|15m|1h|4h|1d)\b/.exec(await d.tool('chart_read', { candles: 1 }))?.[0]
/** The command an answer gives to open the chart its pins wait on. */
const opens = (text: string) => /(?<=: )\/lab-chart (.+?) opens it/.exec(text)?.[1]

test('the member moved to another chart while a test, a Swarm, a look back or the look-alikes read: it stays, and the answer opens theirs', LONG, async ($, on) => {
  const gate: Gate = { shut: null, open: null }
  const [cs4, cs4wave] = [noisy(0.004, 3000, FOUR), wave(3000, FOUR)]
  const d = await desk($, on, { candles: coin => rowsOf(coin === 'ETH' ? cs4wave : cs4, FOUR), delay: held(gate) })
  const runs: [string, () => Promise<string>, string][] = [
    ['test', () => d.tool('chart_test', { enter: 'rsi < 45', hold: 6, coin: 'SOL', interval: '4h' }), 'SOL 4h'],
    ['swarm', () => d.tool('chart_swarm', { rules: WINS, coin: 'ETH', interval: '4h' }), 'ETH 4h'],
    ['after', () => d.cmd('lab-after', 'doge rsi < 40 on 4h'), 'DOGE 4h'],
    ['test', () => d.cmd('lab-test', 'sui rsi < 45 hold 6 on 4h'), 'SUI 4h'],
    ['like', () => d.cmd('lab-like', 'link 4h'), 'LINK 4h'],
  ]
  for (const [name, run, theirs] of runs) {
    await d.cmd('lab-chart', 'btc 1h')
    ;[gate.shut, gate.open] = [theirs.split(' ')[0] as string, null]
    const answer = run()
    for (let i = 0; i < 400 && !gate.open; i++) await d.wait(5)
    expect([name, gate.open !== null]).toEqual([name, true])
    await d.cmd('lab-chart', 'btc 15m')
    gate.shut = null
    ;(gate.open as unknown as () => void)()
    const text = await answer
    expect([name, await shown(d)]).toEqual([name, 'BTC 15m'])
    // The command printed opens the chart the pins wait on, and they are there.
    expect([name, opens(text)]).toEqual([name, theirs])
    await d.cmd('lab-chart', opens(text) as string)
    expect(await d.tool('chart_read', { candles: 1 })).toMatch(new RegExp(`^Layers: ${name === 'after' ? 'cases' : name === 'like' ? 'like now' : name} \\(\\d+ pins`, 'm'))
  }
})

test('a test on the chart that is open, and another timeframe pressed meanwhile: it stays, and the next step still names the chart of the test', LONG, async ($, on) => {
  const gate: Gate = { shut: null, open: null }
  const d = await desk($, on, { candles: () => rowsOf(noisy(0.004, 3000, FOUR), FOUR), delay: held(gate) })
  // The third one pins nothing (mark false), so nothing of it ever looked at the chart.
  const asks = [
    ['BTC', () => d.cmd('lab-test', 'rsi < 14 hold 6')],
    ['ETH', () => d.cmd('lab-test', 'rsi < 45 hold 6 fill live size 1000')],
    ['SOL', () => d.tool('chart_test', { enter: 'rsi < 13', hold: 6, coin: 'SOL', interval: '4h', mark: false })],
  ] as const
  for (const [coin, ask] of asks) {
    await d.cmd('lab-chart', `${coin} 4h`)
    ;[gate.shut, gate.open] = [coin, null]
    const answer = ask()
    for (let i = 0; i < 400 && !gate.open; i++) await d.wait(5)
    expect([coin, gate.open !== null]).toEqual([coin, true])
    gate.shut = null
    // Moved while its candles are still held.
    await d.cmd('lab-chart', 'doge 1d')
    ;(gate.open as unknown as (() => void) | null)?.()
    const text = await answer
    expect([coin, await shown(d)]).toEqual([coin, 'DOGE 1d'])
    const next = /^Next: (.*)$/m.exec(text)?.[1] ?? ''
    // Typed as printed it would run on the chart that is open now, unless it names its own.
    expect(next).toContain(coin)
    expect(next).toMatch(/\b4h\b/)
  }
})

test('the Workshop leaves the member where they are too, and says where its past cases wait', LONG, async ($, on) => {
  const gate: Gate = { shut: null, open: null }
  const d = await desk($, on, { candles: () => rowsOf(noisy(0.004, 3000, FOUR), FOUR), delay: held(gate) })
  await d.cmd('lab-chart', 'btc 1h')
  const card = await d.tool('chart_workshop', { action: 'card', name: 'dips', rule: 'rsi < 45 hold 6', idea: 'a dip comes back', coin: 'SOL', interval: '4h' })
  expect(card).toMatch(/dips/)
  ;[gate.shut, gate.open] = ['SOL', null]
  const answer = d.tool('chart_workshop', { action: 'run', name: 'dips' })
  for (let i = 0; i < 400 && !gate.open; i++) await d.wait(5)
  await d.cmd('lab-chart', 'btc 15m')
  gate.shut = null
  ;(gate.open as unknown as (() => void) | null)?.()
  const text = await answer
  expect(text).toMatch(/^Past cases: /m)
  expect(await shown(d)).toBe('BTC 15m')
  expect(opens(text)).toBe('SOL 4h')
})

test('not moved: the chart of the run opens, as before', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(noisy(0.004, 3000, FOUR), FOUR) })
  await d.cmd('lab-chart', 'btc 1h')
  const text = await d.tool('chart_test', { enter: 'rsi < 45', hold: 6, coin: 'SOL', interval: '4h' })
  expect(await shown(d)).toBe('SOL 4h')
  expect(opens(text)).toBeUndefined()
})

test('a trade of the Swarm picked, then a test: Trades lists the test it speaks of, and the other way round', LONG, async ($, on) => {
  const cs = wave(3000, H)
  const d = await desk($, on, { candles: () => rowsOf(cs, H) })
  await d.cmd('lab-chart', 'btc 1h')
  const pane = await mountAt($, 'desktop', 110, 34)
  await svgOf(pane)
  const count = async () => Number(/(\d+)/.exec(String((await menuOf(pane)).options[0]?.label ?? ''))?.[1])
  const swarm = await d.tool('chart_swarm', { rules: WINS, coin: 'BTC', interval: '1h' })
  const theirs = Number(/(\d+) (?:of the strongest rule's )?unseen trades/.exec(swarm)?.[1])
  expect(theirs).toBeGreaterThan(5)
  await d.tool('chart', { trade: '2' })
  const reply = await d.cmd('lab-test', 'rsi > 50 hold 3')
  const n = Number(/^Unseen .*?: (\d+) trades/m.exec(reply)?.[1])
  expect(n).toBeGreaterThan(5)
  expect(n).not.toBe(theirs)
  expect(await count()).toBe(n)
  await d.tool('chart', { trade: '3' })
  await d.tool('chart_swarm', { rules: ['rsi > 60 hold 7', 'rsi > 60 hold 8', 'rsi < 40 hold 7 short', 'rsi > 55 hold 8'], coin: 'BTC', interval: '1h' })
  expect(await count()).not.toBe(n)
  await pane.unmount()
})
