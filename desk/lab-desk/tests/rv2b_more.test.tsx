// Review 2b, more probes: the context line while looking back, /lab's "where you left it" for the member's AI, the old
// word standing alone in the new tool replies, and the market's try count in the return line.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import { deskD } from './fixtures-d'

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}
const call = async ($: Engine, tool: string, fields: Record<string, unknown> = {}): Promise<string> => String((await $.tool.call({ tool, ...fields } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string): Promise<string> => String((await $.command.run(typed(command, args) as never)).text ?? '')
const ask = (text: string) => ({ text, origin: { kind: 'composer' }, wait: false }) as never

test('J. looking back, the context line gives the same three readings as chart_read and the pane (they are about now)', { timeoutMs: 120_000 }, async ($, on) => {
  const context: string[][] = []
  on('prompt.submit', (_, e) => (context.push([...(e.context ?? [])]), { text: e.text }))
  await deskD($, on)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const tiles = (s: string) => ['Trend', 'Mood', 'Range'].map(k => new RegExp(`${k} ([A-Z][a-z]+(?: [a-z]+)*)`).exec(s)?.[1] ?? '?')
  const seen: string[] = []
  for (let i = 0; i < 12; i++) {
    await call($, CHART_TOOL_NAME, { view: 'earlier' })
    const read = await call($, READ_TOOL_NAME, { candles: 1 })
    expect(read).toMatch(/Looking back: /)
    await $.prompt.submit(ask('is this a good place?'))
    const line = context.at(-1)?.[0] ?? ''
    expect(line).toMatch(/looking back to /)
    const said = read.split('\n').find(x => x.startsWith('Readings over the chart')) ?? ''
    seen.push(`${tiles(line).join('/')} vs ${tiles(said).join('/')}`)
    expect(tiles(line)).toEqual(tiles(said))
  }
  await pane.unmount()
})

test('L. "open the Lab" through the chart tool opens where the member left it, as /lab does', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0, lastVisit: { at: NOW - 3_600_000, coin: 'ETH', tf: '4h' } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await call($, CHART_TOOL_NAME, {})).toMatch(/Chart: ETH 4h/)
})

test('L2. the same store: /lab opens ETH 4h (the pane side of L)', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0, lastVisit: { at: NOW - 3_600_000, coin: 'ETH', tf: '4h' } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await run($, 'lab', '')).toMatch(/^Lab desk is open: ETH 4 hours, where you left it/)
})

test('M. the new tool replies never say the old word alone: "forecast range", not "DaviddTech+ range"', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  on('config.set', (_, e) => ({ value: e.value }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const first = (s: string) => s.split('\n')[0] ?? ''
  const said = [first(await call($, CHART_TOOL_NAME, { settings: { forecast: 'off' } })), first(await call($, CHART_TOOL_NAME, { show_range: true })), first(await call($, CHART_TOOL_NAME, { settings: { forecast: 'on' } }))]
  await run($, 'lab-chart', 'practice 20')
  said.push(first(await call($, CHART_TOOL_NAME, { show_range: true })))
  for (const s of said) expect(s).not.toMatch(/DaviddTech\+ range/)
})

test('N. the return line counts a market\'s tries as it counts a coin\'s', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400), markets: true })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await run($, 'lab-test', 'gold rsi < 35 hold 24')).toMatch(/^Test: Gold 1h/)
  expect(await run($, 'lab', '')).toMatch(/Since last time: last test Gold 1h: rsi < 35 hold 24 \(1 try there so far\)/)
})
