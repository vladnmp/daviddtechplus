// The audit fixes of 1.5.6 together (22 Dec 2026): what three reviews of the whole stack found that each fix alone did
// not show. Alerts after a missed check, a source that is late, closes in the scorecard, the forecast range in an outage.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { PriceAlert } from '../types'
import { INTERVALS } from '../hooks/data'
import { NOW, engine, typed } from './fixtures'
import type { WorldOptions } from './fixtures'

const S = 1000
const M = 60 * S
const H = 60 * M
const D = 24 * H

/** A store that is kept, a clock at `now`, the toasts, and a typed command's or a tool's words. */
async function desk($: Engine, on: On, opts: WorldOptions & { at?: number } = {}, store = new Map<string, unknown>()) {
  const world = engine(on, opts)
  const clock = mock.clock(on, { now: opts.at ?? NOW })
  const toasts: string[] = []
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('ui.toast', (_, e) => (toasts.push(e.text), { value: undefined }))
  on('config.set', (_, e) => ({ value: e.value }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  return {
    world,
    clock,
    toasts,
    store,
    run: async (command: string, args: string) => String((await $.command.run(typed(command, args))).text ?? ''),
    tool: async (name: string, input: Record<string, unknown>) => String((await $.tool.run({ tool: `mcp__lab-desk__${name}`, ...input } as never)).result ?? ''),
  }
}

test('one missed check, then a coin whose candles do not come: each other coin is read once, that one is asked less and less, and told once it is read', { timeoutMs: 60_000 }, async ($, on) => {
  const asks: string[] = []
  const net = { isDown: false, isSolDown: true }
  let last = { coin: '', interval: '1m', from: 0, to: 0 }
  const reached = NOW + 2 * M + 40 * S
  const d = await desk(
    $,
    on,
    {
      delay: body => {
        if (body.includes('metaAndAssetCtxs') && net.isDown) throw new Error('down')
        if (!body.includes('"candleSnapshot"')) return undefined
        const { req } = JSON.parse(body) as { req: { coin: string; interval: string; startTime: number; endTime: number } }
        last = { coin: req.coin, interval: req.interval, from: req.startTime, to: req.endTime }
        asks.push(req.coin)
        if (req.coin === 'SOL' && net.isSolDown) throw new Error('down')
        return undefined
      },
      // SOL was at 200 for 20 seconds while the desk was not checking.
      candles: coin => {
        const len = INTERVALS[last.interval] ?? H
        const rows: Record<string, unknown>[] = []
        for (let t = Math.ceil(last.from / len) * len; t <= last.to; t += len) rows.push({ t, T: t + len - 1, s: coin, i: last.interval, o: '182', c: '182', l: '181', h: coin === 'SOL' && t <= reached && reached < t + len ? '201' : '183', v: '1', n: 5 })
        return rows
      },
    },
    new Map<string, unknown>([
      ['alerts', [['BTC', 9e6], ['ETH', 9e6], ['SOL', 200]].map(([coin, price]) => ({ coin, dir: 'above', price, note: '', at: NOW - H }) as PriceAlert)],
      ['alertsSeenAt', NOW - 10 * S],
    ]),
  )
  await d.clock.advance(2 * M)
  expect(asks).toEqual([])
  net.isDown = true
  await d.clock.advance(30 * S)
  net.isDown = false
  for (let i = 0; i < 20; i++) await d.clock.advance(30 * S)
  const n = (coin: string) => asks.filter(x => x === coin).length
  // Before: 60 in these ten minutes. Now SOL is asked at once again, then with 1, 2 and 4 checks left out.
  expect({ BTC: n('BTC'), ETH: n('ETH') }).toEqual({ BTC: 1, ETH: 1 })
  expect(n('SOL')).toBeGreaterThan(3)
  expect(n('SOL')).toBeLessThanOrEqual(6)
  expect(d.toasts.filter(t => t.startsWith('Alert:'))).toEqual([])
  net.isSolDown = false
  for (let i = 0; i < 6; i++) await d.clock.advance(30 * S)
  expect(d.toasts.filter(t => t.startsWith('Alert:'))).toEqual([expect.stringMatching(/^Alert: SOL got to 200 while the desk was not checking \(16 Nov, about 12:02 UTC\)\./)])
  const after = asks.length
  for (let i = 0; i < 6; i++) await d.clock.advance(30 * S)
  expect(asks.length).toBe(after)
})

// ---- words and next steps -------------------------------------------------------------------------------------------

const HIGH = 'close > highest(high, 20)'
const why = (n: number, end: 'highest' | 'lowest' = 'highest') => `close ${end === 'highest' ? '>' : '<'} ta.${end}(${end === 'highest' ? 'high' : 'low'}, ${n}) can never be true, as the last ${n} candles include this one`

test('a condition no candle can make true is refused by /lab-after, chart_history, /lab-scan and the alerts, with the one that works', { timeoutMs: 20000 }, async ($, on) => {
  const d = await desk($, on)
  const next = 'high >= ta.highest(high, 20)'
  expect(await d.run('lab-after', `BTC ${HIGH} on 1h`)).toBe(`History: ${why(20)}.\nNext: /lab-after BTC ${next} on 1h`)
  expect(await d.tool('chart_history', { mode: 'after', when: `rsi < 60 and ${HIGH}`, coin: 'ETH', interval: '4h', ahead: 5 })).toBe(`History: ${why(20)}.\nNext: /lab-after ETH rsi < 60 and ${next} on 4h ahead 5`)
  expect(await d.run('lab-scan', `${HIGH} on 4h`)).toBe(`Scan: ${why(20)}.\nNext: /lab-scan ${next} on 4h`)
  expect(await d.run('lab-scan', `rsi < 60 and ${HIGH}`)).toBe(`Scan: ${why(20)}.\nNext: /lab-scan rsi < 60 and ${next}`)
  expect(await d.run('lab-alert', `BTC ${HIGH} on 1h`)).toBe(`No alert is set: ${why(20)}.\nNext: /lab-alert BTC ${next} on 1h`)
  // The chart tool says why first; its Next goes under the chart's own lines.
  const refused = await d.tool('chart', { coin: 'BTC', alerts: [{ coin: 'BTC', when: `${HIGH} on 4h` }] })
  expect(refused).toContain(`No alert is set: ${why(20)}.\nChart: BTC 1h`)
  expect(refused).toContain(`\nNext: /lab-alert BTC ${next} on 4h\nMarket data: `)
  expect(d.store.get('alerts') ?? []).toEqual([])
  // Each next step runs.
  expect(await d.run('lab-scan', `${next} on 4h`)).not.toContain('can never be true')
  expect(await d.run('lab-after', `BTC ${next} on 1h`)).toMatch(/^History: BTC 1h, /)
  expect(await d.run('lab-alert', `BTC ${next} on 1h`)).not.toContain('No alert is set')
  // Close to it, and true at times: as before.
  expect(await d.run('lab-scan', 'close > highest(low, 20) on 4h')).not.toContain('can never be true')
})

test('an entry and an exit that can never be true are both said in one reply: the test, the Swarm and the Workshop', { timeoutMs: 20000 }, async ($, on) => {
  const d = await desk($, on)
  const [enter, exit] = [HIGH, 'close < ta.lowest(low, 10)']
  const both = `${why(20)}; ${why(10, 'lowest')}`
  const works = 'high >= ta.highest(high, 20), and low <= ta.lowest(low, 10) as the exit'
  expect(await d.tool('chart_test', { enter, exit, coin: 'BTC', interval: '1h' })).toBe(`Test: ${both}. Nothing ran, so no try is counted.\nNext: ask Claude "the same test with ${works}"`)
  expect(await d.tool('chart_test', { enter: 'rsi < 40', exit, coin: 'BTC', interval: '1h' })).toBe(`Test: ${why(10, 'lowest')}. Nothing ran, so no try is counted.\nNext: ask Claude "the same test with low <= ta.lowest(low, 10) as the exit"`)
  expect(await d.tool('chart_swarm', { rules: [`${enter} exit ${exit}`, 'rsi < 30 hold 5'], coin: 'BTC', interval: '1h' })).toBe(`Swarm: only 1 rule to run, 2 needed. Left out: ${both}; ${works} can.\nNext: ask Claude "the same rules with ${works}"`)
  expect(await d.tool('chart_workshop', { action: 'card', name: 'break', rule: `${enter} exit ${exit}`, coin: 'BTC', interval: '1h', deep: false })).toBe(`Workshop: ${both}, so no card was made.\nNext: ask Claude "the same idea with ${works}"`)
  expect(d.store.get('triesTotal')).toBe(undefined)
})

const waitingAlerts = (n: number) => Array.from({ length: n }, (_, i): PriceAlert => ({ coin: 'BTC', dir: 'above', price: 200_000 + i, note: '', at: NOW - H }))

test('alerts that do not all fit say how many must go first', { timeoutMs: 20000 }, async ($, on) => {
  const d = await desk($, on, {}, new Map<string, unknown>([['alerts', waitingAlerts(10)]]))
  const pair = 'BTC above 105,000 or below 90,000'
  expect(await d.run('lab-alert', pair)).toBe('10 alerts at most and 10 wait, so none of the 2 is set. Take 2 off first: /lab-alert remove 1 takes one off.\nNext: /lab-alert list')
  expect(await d.run('lab-alert', 'BTC above 105,000')).toBe('10 alerts at most. /lab-alert remove 1 makes room.\nNext: /lab-alert list')
  await d.run('lab-alert', 'remove 1')
  expect(await d.run('lab-alert', pair)).toBe('10 alerts at most and 9 wait, so none of the 2 is set. Take 1 off first: /lab-alert remove 1.\nNext: /lab-alert list')
  await d.run('lab-alert', 'remove 1')
  expect(await d.run('lab-alert', pair)).toMatch(/^Alerts? set: /)
  expect(d.store.get('alerts')).toHaveLength(10)
})

test('the chart tool: an alert set in practice waits, as the typed one says; clearing none while setting one does not say "No alerts were set"', { timeoutMs: 20000 }, async ($, on) => {
  const d = await desk($, on)
  await d.run('lab-chart', 'BTC 1h')
  const set = await d.tool('chart', { clear_alerts: true, alerts: [{ coin: 'BTC', price: 200_000 }] })
  expect(set).toMatch(/Alert set: BTC above 200,000/)
  expect(set).toContain(' The desk tells you once when it gets there, while Claude Code is open.')
  expect(set).not.toContain('No alerts were set')
  await d.run('lab-chart', 'practice 10')
  const waits = 'It waits while you practise; once the chart is live again, the desk tells you once when it gets there, while Claude Code is open.'
  expect(await d.run('lab-alert', 'BTC above 210,000')).toContain(waits)
  expect(await d.tool('chart', { alerts: [{ coin: 'BTC', price: 220_000, direction: 'above' }] })).toContain(waits)
  await d.run('lab-chart', 'practice off')
  await d.run('lab-alert', 'remove 3')
  await d.run('lab-alert', 'remove 2')
  expect(await d.tool('chart', { clear_alerts: true })).toContain('1 alert cleared.')
  expect(await d.tool('chart', { clear_alerts: true })).toContain('No alerts were set.')
})

test('the forecast setting says when DaviddTech+ is asked', { timeoutMs: 20000 }, async ($, on) => {
  const d = await desk($, on)
  await d.run('lab-chart', 'BTC 1h')
  expect(await d.tool('chart', { settings: { forecast: 'on' } })).toContain('Forecast range on the chart: on (DaviddTech+ is asked when a chart opens, then every 6 hours while it is open).')
})

/** 1,500 candles of 1h near 100, then a rise to 130 in the last fifth: "close > 115" trades only in the unseen part. */
const late = () =>
  Array.from({ length: 1500 }, (_, i) => {
    const at = (n: number) => 100 + 2 * Math.sin(n / 5) + (n > 1200 ? ((n - 1200) / 300) * 30 : 0)
    const [o, c] = [at(i), at(i + 1)]
    const t = NOW - (1500 - i) * H
    return { t, T: t + H - 1, s: 'BTC', i: '1h', o: String(o), c: String(c), h: String(Math.max(o, c) + 0.2), l: String(Math.min(o, c) - 0.2), v: '10', n: 5 }
  })

test('a test with no funding history and no seen trade: no funding cost, its neighbours do not stand for it, and how drops are counted is said once', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on, { candles: late })
  const text = await d.tool('chart_test', { enter: 'close > 115', hold: 2, coin: 'BTC', interval: '1h' })
  expect(text).toMatch(/funding not counted \(no history\)/)
  expect(text).toMatch(/^Unseen costs: fees -\d+\.\d\d% \(summed over trades\)\.$/m)
  expect(text).toMatch(/^Seen \(first 70%\): no trades\.$/m)
  expect(text).toMatch(/^Nearby settings \(seen part, each number moved 10-20%\): \d+ of \d+ made money, from [+-][\d.]+% to [+-][\d.]+%; this one did not trade at all\.$/m)
  expect(text).not.toContain('holds up around')
  expect(text.split('at trade closes')).toHaveLength(2)
  const swarm = await d.tool('chart_swarm', { rules: ['close > 99 hold 2', 'close > 100 hold 3', 'rsi < 40 hold 5'], coin: 'BTC', interval: '1h' })
  expect(swarm.split('at trade closes')).toHaveLength(2)
})
