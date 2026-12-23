// Row 16 of the 1.5.4 plan, tested first (1.5.5): after a timeframe switch the TradingView alert pins are the new
// interval's, and a failed read of the chart left behind never marks the chart now open.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Layer } from '../types'
import { READ_TOOL_NAME } from '../hooks/register'
import { NOW, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const HOOK = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/${'0123456789abcdef0123'}${'AbCdEfGhIjKlMnOpQrStUv_-'}`

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

test('row 16: TradingView alert pins follow a timeframe switch', { timeoutMs: 20000 }, async ($, on) => {
  const alert = (id: string, interval: string, back: number, name: string) => ({ id, at: NOW - back * H, name, interval, side: 'long', coin: 'BTC', ticker: 'BTCUSDT.P' })
  let list: Record<string, unknown>[] = []
  engine(on, { feed: () => ({ status: 200, body: { ok: true, alerts: list } }), candles: () => candlesFixture(400) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  list = [alert('1', '1h', 5, 'Hourly dip'), alert('2', '4h', 9, 'Four hour dip')]
  await clock.advance(61_000)
  const pins = () => ((store.get('layers') as Layer[] | undefined) ?? []).find(l => l.coin === 'BTC' && l.name === 'tv alerts')?.pins?.map(p => p.label) ?? []
  // On the 1h chart: the 1h alert.
  expect(pins()).toEqual(['Hourly dip'])
  // On 4h: the 4h alert, not the 1h one left over from the chart before.
  await $.command.run(typed('lab-chart', 'BTC 4h'))
  expect(pins()).toEqual(['Four hour dip'])
  // On 15m no alert was made: none is pinned.
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  expect(pins()).toEqual([])
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(pins()).toEqual(['Hourly dip'])
})

test('row 16: a failed read of the chart left behind never marks the chart now open', { timeoutMs: 20000 }, async ($, on) => {
  // A BTC candle read that hangs until let go, then fails (busy); every other read answers at once.
  let hold: Promise<void> | null = null
  let isDown = false
  engine(on, {
    candles: () => candlesFixture(400),
    delay: body => (hold && body.includes('"candleSnapshot"') && body.includes('"BTC"') ? hold : undefined),
    candleStatus: coin => (isDown && coin === 'BTC' ? 429 : undefined),
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  let letGo: () => void = () => undefined
  hold = new Promise<void>(r => (letGo = r))
  isDown = true
  // The next refresh of BTC hangs; long after, the person opens ETH, which reads fine.
  await clock.advance(61_000)
  await clock.advance(120_000)
  await $.command.run(typed('lab-chart', 'ETH 1h'))
  await clock.advance(120_000)
  const read = async () => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
  expect(await read()).toMatch(/^Chart: ETH 1h, \d+ candles\.$/m)
  // The hung BTC reads come back failed: ETH's chart is still fine.
  letGo()
  const later = (globalThis as unknown as { setTimeout: (f: () => void, ms: number) => unknown }).setTimeout
  for (let k = 0; k < 20; k++) await new Promise<void>(r => void later(r, 2))
  expect(await read()).toMatch(/^Chart: ETH 1h, \d+ candles\.$/m)
})
