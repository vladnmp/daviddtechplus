// "Since last time": every alert that came true while the member was away, none he was told in this sitting; the pane's
// line and the typed one say the same, also when a missed alert is told after the pane is up.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { READ_TOOL_NAME } from '../hooks/register'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}
const say = async ($: Engine, name: string, args = '') => String(((await $.command.run(typed(name, args))) as { text?: string }).text ?? '')
const sinceOf = (text: string) => text.split('\n').find(l => /^Since (last time|yesterday): /.test(l)) ?? ''
/** The return line in the pane as drawn now. */
const paneLine = async ($: Engine, surface: 'desktop' | 'terminal') => {
  const m = (await $.ui.mount({ ...PANE, surface, props: { ...PANE.props, bodyColumns: 190, scroll: { offset: 0, bodyRows: 48 } } })) as unknown as { find: (q: Record<string, unknown>) => Promise<{ text?: string } | undefined>; unmount: () => Promise<void> }
  const t = (await m.find({ type: 'Text', text: /^Since (last time|yesterday): / }))?.text ?? ''
  await m.unmount()
  return t
}
const saidOnes = (n: number, t: number) => Array.from({ length: n }, (_, k) => ({ text: `BTC is above ${60_000 + k}: now 70,000.`, t: t + k * 60_000 }))
/** Minutes for the look back and the chart alike: BTC at 97,000, and 100,050 for one candle three hours ago. */
const overnight = () => Array.from({ length: 600 }, (_, k) => ({ t: NOW - (599 - k) * 60_000, o: '97000', h: k === 419 ? '100050' : '97100', l: '96900', c: '97000', v: '10' }))
const LAST = { at: NOW - 9 * H, coin: 'BTC', tf: '1h', test: 'rsi < 35 hold 24', testOn: 'BTC 1h' }

for (const surface of ['desktop', 'terminal'] as const)
  test(`the next morning, ${surface}: the pane's line has the alert that came overnight, as /lab says it`, { timeoutMs: 60_000 }, async ($, on) => {
    // Overnight BTC reached 100,000.
    engine(on, { candles: () => overnight() })
    const clock = mock.clock(on, { now: NOW })
    memStore(on, {
      tourStep: 0,
      lastVisit: LAST,
      triesTotal: { 'BTC 1h': 1 },
      alerts: [{ coin: 'BTC', dir: 'above', price: 100_000, note: '', at: NOW - 9 * H }, { coin: 'BTC', dir: 'above', price: 190_000, note: '', at: NOW - 9 * H }],
      alertsSeenAt: NOW - 8 * H,
    })
    on('ui.toast', () => ({ value: undefined }))
    on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
    on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
    await $.session.start({ cwd: '/', surface, isInteractive: true })
    await say($, 'lab-chart', 'BTC 1h')
    expect(await paneLine($, surface)).toMatch(/^Since last time: last test BTC 1h/)
    await clock.advance(36_000)
    const typedLine = sinceOf(await say($, 'lab'))
    expect(typedLine).toMatch(/^Since last time: 1 alert came true · last test BTC 1h/)
    expect(await paneLine($, surface)).toBe(typedLine)
  })

/** Eight alerts set and all told on the screen in this sitting. */
async function eightTold($: Engine, on: On, isSent = true) {
  const w = engine(on, { candles: () => candlesFixture(400) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 0, lastVisit: { ...LAST, at: NOW - H }, triesTotal: {} })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: isSent ? { isSent: true, channel: 'client' as const } : { isSent: false, reason: 'off' } as never }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await say($, 'lab-chart', 'BTC 1h')
  const price = w.price('BTC')
  for (let k = 1; k <= 8; k++) expect(await say($, 'lab-alert', `BTC above ${Math.round(price + k * 10)}`)).toMatch(/^Alert set/)
  w.setPrice('BTC', price + 500)
  await clock.advance(31_000)
  expect(store.get('alerts')).toEqual([])
  return { store, price }
}

test('told on the screen in this sitting is no news in "Since last time", and the note keeps all of them for the next one', { timeoutMs: 60_000 }, async ($, on) => {
  const { store } = await eightTold($, on)
  expect(sinceOf(await say($, 'lab'))).toBe('Since last time: last test BTC 1h: rsi < 35 hold 24.')
  expect((store.get('alertsSaid') as unknown[]).length).toBe(8)
})

test('chart_read lists every alert said lately, each once', { timeoutMs: 60_000 }, async ($, on) => {
  const { price } = await eightTold($, on)
  const lately = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })).result ?? '').split('\n').find(l => l.startsWith('Alerts said lately')) ?? ''
  for (let k = 1; k <= 8; k++) expect([k, lately.split(`above ${Math.round(price + k * 10).toLocaleString('en-US')}:`).length]).toEqual([k, 2])
})

test('chart_read names every alert whose notification did not go out, not the newest five', { timeoutMs: 60_000 }, async ($, on) => {
  const { price } = await eightTold($, on, false)
  const line = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })).result ?? '').split('\n').find(l => l.startsWith('Said on this PC only')) ?? ''
  for (let k = 1; k <= 8; k++) expect([k, line.split(`above ${Math.round(price + k * 10).toLocaleString('en-US')}`).length]).toEqual([k, 2])
})

test('told in an earlier sitting after the last visit: all of them count, whatever wrote the note', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0, lastVisit: { at: NOW - 9 * H, coin: 'BTC', tf: '1h' }, triesTotal: {}, alertsSaid: saidOnes(8, NOW - 5 * H) })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await say($, 'lab-chart', 'BTC 1h')
  expect(sinceOf(await say($, 'lab'))).toBe('Since last time: 8 alerts came true.')
  expect(await paneLine($, 'desktop')).toBe('Since last time: 8 alerts came true.')
})
