// Review round 3, tool replies: a price-style condition alert is set, an unknown coin is said (never swapped for the
// chart's), a whole rule in enter is split, two intervals in a history question are said, placeholders are never a
// suggestion, skipped marks give their own reason, a second look on an unknown coin builds nothing, repeated Swarm
// rules are said, an empty alert list points at /lab-tv on, and the export field promises only what it gives.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { ALERTS_TOOL_NAME, CHART_TOOL_NAME, HISTORY_TOOL_NAME, LOOK_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import { NOW, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

const text = (r: { result?: unknown; deny?: unknown }) => String(r.result ?? r.deny ?? '')

test('chart tool alerts: "> price" is set, clear plus set in one call keeps the new one, an unknown coin is said', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const p = Math.round(w.price('BTC') * 1.05)
  expect(text(await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ when: `> ${p}` }] }))).toMatch(/Alert set: BTC above [\d,]+\./)
  const moved = text(await $.tool.call({ tool: CHART_TOOL_NAME, clear_alerts: true, alerts: [{ when: `> ${p + 100}` }] }))
  expect(moved).toMatch(/1 alert cleared\./)
  expect(moved).toMatch(/Alert set: BTC above [\d,]+\./)
  expect(text(await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ when: 'rsi' }] }))).toMatch(/needs a comparison/)
  expect(text(await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ price: 4000, coin: 'ETH-PERP' }] }))).toMatch(/No Hyperliquid perp named ETH-PERP; nothing set\./)
  expect(text(await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ when: 'rsi < 30', coin: 'BTC-PERP' }] }))).toMatch(/No Hyperliquid perp named BTC-PERP; nothing set\./)
  expect(text(await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ price: 4000, coin: 'eth' }] }))).toMatch(/Alert set: ETH above 4,000\./)
  const kept = (store.get('alerts') as { coin: string; price: number }[] | undefined) ?? []
  expect(kept.some(a => a.coin === 'BTC' && a.price === 4000)).toBe(false)
  expect((await $.command.run(typed('lab-alert', 'ETH-PERP 4000'))).text).toMatch(/^No Hyperliquid perp named ETH-PERP\./)
})

test('chart_test reads a whole rule in enter, and says a part given two ways', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(text(await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi < 30 exit rsi > 50' }))).toMatch(/enter when rsi < 30, exit when rsi > 50/)
  expect(text(await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi > 70 hold 6 short fee 0.045' }))).toMatch(/short, enter when rsi > 70, exit after 6 candles/)
  expect(text(await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi < 30 exit rsi > 50', exit: 'rsi > 60' }))).toMatch(/^Test: "exit" is said in enter and in its own field/)
  expect(text(await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi < 30 hold 10 on 4h', interval: '1h' }))).toMatch(/^One interval for the whole test/)
})

test('chart_history says two intervals instead of running on one', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(text(await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', when: 'rsi < 30 on 4h', interval: '1h' }))).toBe('One interval at a time, said once, e.g. rsi < 30 on 4h (this one says 1h and 4h).')
  expect(text(await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', when: 'rsi < 30 on 4h', interval: '4h' }))).not.toMatch(/One interval/)
})

test('a "0x…" placeholder is never put in the prompt box', () => {
  expect(nextSuggestion('x\nNext: /lab-trades 0x… with your Hyperliquid address, then /lab-trades review.')).toBeNull()
  expect(nextSuggestion('x\nNext: /lab-trades 0x… with the address that trades.')).toBeNull()
  expect(nextSuggestion('x\nNext: /lab-chart SOL 4h opens it.')).toBe('/lab-chart SOL 4h')
})

test('skipped marks say why; a second look on an unknown coin builds nothing; repeated Swarm rules are said', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const trend = text(await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ kind: 'trend', time: '2026-11-15T00:00', price: 95000 }] }))
  expect(trend).toMatch(/1 mark\(s\) skipped: a trend line needs time, price, time2 and to/)
  expect(text(await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ label: 'x' }] }))).toMatch(/skipped: a level needs a price, a note a time inside the chart\./)
  const look = text(await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'short btc at 120', coin: 'BTC-PERP' } as never))
  expect(look).toMatch(/^Second look: no Hyperliquid perp named BTC-PERP\./)
  expect(look).not.toMatch(/exactly the 3 strongest/)
  expect(text(await $.tool.call({ tool: SWARM_TOOL_NAME, rules: ['rsi < 30 hold 10', 'rsi < 30 hold 10'] } as never))).toBe('Swarm: the 2 rules given are the same rule; give at least 2 different ones.')
})

test('an empty TradingView list points at /lab-tv on; the export field promises Python only the indicators', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  const regs: { name: string; inputSchema?: unknown }[] = []
  on('tool.register', (_, e) => {
    regs.push(e as { name: string; inputSchema?: unknown })
    return { value: { tool: `mcp__lab-desk__${e.name}` } }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(text(await $.tool.call({ tool: ALERTS_TOOL_NAME, action: 'list' } as never))).toMatch(/^Next: \/lab-tv on sets them up\.$/m)
  const read = JSON.stringify(regs.find(r => r.name === 'chart_read')?.inputSchema ?? {})
  expect(read).toMatch(/Pine Script v6 \(with its marks\) or Python/)
  expect(read).not.toMatch(/indicators and marks as Pine Script v6 or Python/)
})
