// Plain words in a chart tool alert: "price above 65000" and "close above 65000" are price alerts, as the scan words say.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME } from '../hooks/register'
import { NOW, engine, typed } from './fixtures'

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

test('"price above" and "close above" in a chart tool alert set a price alert', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const p = Math.round(w.price('BTC') * 1.05)
  for (const said of [`price above ${p}`, `close above ${p}`]) {
    const r = await $.tool.call({ tool: CHART_TOOL_NAME, clear_alerts: true, alerts: [{ when: said }] })
    expect(String(r.result ?? r.deny)).toMatch(/Alert set: BTC above [\d,]+\./)
  }
})
