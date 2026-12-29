// The small fixes that came with the docs pass: a 13th mark says the oldest came off; /lab says "is open" only when
// the pane opened; practice with under 30 candles says so plainly.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { MAX_MARKS } from '../hooks/marks'
import { CHART_TOOL_NAME } from '../hooks/register'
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

const full = (coin: string) => Array.from({ length: MAX_MARKS }, (_, k) => ({ coin, kind: 'level', price: 1000 + k, label: `m${k}` }))

test('Claude\'s chart tool says when a 13th mark took the oldest off', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  store.set('marks', full('ETH'))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'eth', marks: [{ price: 3000, label: 'support' }] })
  const text = String(r.result ?? r.deny)
  expect(text).toMatch(/ETH keeps 12 marks, so the oldest one came off\./)
  const eth = (store.get('marks') as { coin: string; price: number }[]).filter(x => x.coin === 'ETH')
  expect(eth).toHaveLength(MAX_MARKS)
  expect(eth.some(x => x.price === 1000)).toBe(false)
  // Room left: nothing is said.
  const again = await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'btc', marks: [{ price: 60000, label: 'level' }] })
  expect(String(again.result ?? again.deny)).not.toMatch(/came off/)
  // The same mark drawn again replaces itself: nothing came off.
  const same = await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'eth', marks: [{ price: 3000, label: 'support' }] })
  expect(String(same.result ?? same.deny)).not.toMatch(/came off/)
})

test('/lab-mark says when a 13th mark took the oldest off', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  store.set('marks', full('BTC'))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = (await $.command.run(typed('lab-mark', '65000 resistance'))).text ?? ''
  expect(text).toMatch(/^Drew level 65,000 resistance on BTC\. BTC keeps 12 marks, so the oldest came off\.\nNext: \/lab-alert 65000$/)
  const room = (await $.command.run(typed('lab-mark', 'clear'))).text
  expect(room).toBe('Marks cleared on BTC.\nNext: /lab-mark undo')
  expect((await $.command.run(typed('lab-mark', '64000 floor'))).text).not.toMatch(/came off/)
})

test('/lab says "is open" only when the chart pane opened', { timeoutMs: 20000 }, async ($, on) => {
  // This engine's pane cannot open: the welcome says so instead of calling the desk open.
  engine(on, { noPane: 'panes are off here' })
  mock.clock(on, { now: NOW })
  memStore(on)
  const text = (await $.command.run(typed('lab', ''))).text ?? ''
  expect(text).toMatch(/^The chart pane could not open here \(panes are off here\)\. Lab desk: BTC 1 hour, live prices, read-only\./)
  expect(text).not.toMatch(/is open/)
})

test('practice with under 30 candles says why, not "open a chart first"', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(20) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = (await $.command.run(typed('lab-chart', 'replay 10'))).text ?? ''
  expect(text).toMatch(/Practice needs at least 30 candles on the chart\. Wait a moment for them to load, or pick a shorter timeframe\./)
  expect(text).not.toMatch(/Open a chart first/)
})
