// The chart tool with a coin or a timeframe that is not there: nothing of that call may land on the chart that is open.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { NOW, engine } from './fixtures'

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

const LONG = { timeoutMs: 20000 }

type Desk = { store: Map<string, unknown>; chart: (fields: Record<string, unknown>) => Promise<string>; read: () => Promise<string> }

async function desk($: Engine, on: On): Promise<Desk> {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const said = (r: { result?: unknown; deny?: unknown }) => String(r.result ?? r.deny)
  return {
    store,
    chart: async fields => said(await $.tool.call({ tool: CHART_TOOL_NAME, ...fields })),
    read: async () => said(await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })),
  }
}

const saved = (store: Map<string, unknown>): string => JSON.stringify([store.get('marks') ?? null, store.get('alerts') ?? null, store.get('layers') ?? null, store.get('studies') ?? null])

test('a coin that is not there: its levels, alerts, layers and clears never land on the coin that is open', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.chart({ coin: 'ETH', interval: '1h', marks: [{ price: 1500, label: 'mine' }] })
  const before = saved(d.store)
  expect(before).toContain('1500')
  const text = await d.chart({ coin: 'PEPE2', clear_marks: true, marks: [{ price: 0.00002, label: 'theirs' }], alerts: [{ price: 0.00002 }], layers: [{ name: 'x', values: [1, 2, 3] }], add: ['ema 50'] })
  expect(saved(d.store)).toBe(before)
  expect(text).toMatch(/No Hyperliquid perp named PEPE2/)
  expect(text).toMatch(/nothing on the chart was changed/)
  expect(text).toMatch(/\nNext: /)
  expect(text).not.toMatch(/Try again in a minute/)
  expect(await d.read()).toMatch(/ETH 1h/)
})

test('a timeframe that is not there: an alert or an indicator is not put on the old timeframe', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.chart({ coin: 'ETH', interval: '1h' })
  const before = saved(d.store)
  const text = await d.chart({ interval: '7h', alerts: [{ when: 'rsi < 30' }], add: ['rsi'] })
  expect(saved(d.store)).toBe(before)
  expect(text).toMatch(/Unknown timeframe 7h/)
  expect(text).toMatch(/1m 5m 15m 1h 4h 1d 1w/)
  expect(text).toMatch(/nothing on the chart was changed/)
})

test('a coin or a timeframe alone that is not there still says what stayed; settings of the same call are done and said', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.chart({ coin: 'ETH', interval: '1h' })
  expect(await d.chart({ coin: 'NOPE' })).toMatch(/No Hyperliquid perp named NOPE; kept ETH\./)
  expect(await d.chart({ interval: '7h' })).toMatch(/Unknown timeframe 7h; kept 1h\./)
  const both = await d.chart({ coin: 'NOPE', watchlist: 'BTC SOL', marks: [{ price: 5 }] })
  expect(both).toMatch(/nothing else on the chart was changed/)
  expect(JSON.stringify(d.store.get('watch') ?? d.store.get('watchlist') ?? '')).toContain('SOL')
  expect(JSON.stringify(d.store.get('marks') ?? null)).not.toContain('5')
})
