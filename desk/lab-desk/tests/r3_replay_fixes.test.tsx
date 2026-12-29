import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { READ_TOOL_NAME } from '../hooks/register'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => { m.set(e.key, e.value); return { value: undefined } })
  on('store.delete', (_, e) => { m.delete(e.key); return { value: undefined } })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}
const DAY = 86_400_000
const daily = (n: number) => candlesFixture(n).map((r, k, a) => {
  const t = Math.floor(NOW / DAY) * DAY - (a.length - k) * DAY
  return { ...r, t, T: t + DAY - 1, i: '1d' }
})
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

for (const iv of ['1h', '1d'] as const) {
  test(`T1-1 practice names one moment everywhere (${iv})`, { timeoutMs: 20000 }, async ($, on) => {
    const w = engine(on, { candles: () => (iv === '1h' ? candlesFixture(120) : daily(120)) })
    mock.clock(on, { now: NOW })
    memStore(on)
    on('ui.toast', () => ({ value: undefined }))
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await $.command.run(typed('lab-chart', 'BTC ' + iv))
    const reply = (await $.command.run(typed('lab-chart', 'replay 10'))).text ?? ''
    const status = String(w.statuses.at(-1) ?? '')
    const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 2 } as never) as { result?: unknown }).result ?? '')
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const ask = (await pane.find({ type: 'Text', text: /^It is / }))?.text ?? ''
    await pane.unmount()
    const term = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: 40 } } })
    const termLine = (await term.find({ type: 'Text', text: /^REPLAY/ }))?.text ?? ''
    await term.unmount()
    // The pane's moment ("It is 16 Nov, 02:00 UTC.") in utcText's form ("2026-11-16 02:00").
    const m = /^It is (\d+) (\w{3}), (\d\d):(\d\d) UTC\./.exec(ask)
    expect(m).toBeTruthy()
    const utc = new Date(Date.UTC(2026, MON.indexOf(m![2]!), Number(m![1]), Number(m![3]), Number(m![4]))).toISOString().slice(0, 16).replace('T', ' ')
    expect(reply).toContain(`${utc} UTC`)
    expect(status).toContain(`${utc} UTC`)
    expect(read).toContain(`${utc} UTC`)
    expect(termLine).toContain(`REPLAY ${utc} UTC`)
  })
}

test('T1-2 a refused alert does not end with "/lab-alert lists them."', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect((await $.command.run(typed('lab-alert', 'BTC rsi < 30 and'))).text).not.toMatch(/lists them|lab-alert list/)
  expect((await $.command.run(typed('lab-alert', 'SOL close > 1'))).text).not.toMatch(/lists them|lab-alert list/)
  expect((await $.command.run(typed('lab-alert', 'SOL rsi < 30 on 4h'))).text).toMatch(/^Alert set: .+\nNext: \/lab-alert list$/)
})

test('T1-3 the Swarm does not credit the whole need to "its averages"', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const t = (await $.command.run(typed('lab-swarm', 'rsi < 40 hold 5; close > ema 900 hold 5'))).text ?? ''
  expect(t).toMatch(/close > ema 900 hold 5 \(needs 1515 candles or more/)
  expect(t).not.toMatch(/its averages need \d+ candles/)
})
