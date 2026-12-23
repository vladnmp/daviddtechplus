// AI parity (1.5.5, stream P): the chart tool's guess field is practice's Higher and Lower. The person's own guess,
// passed by their AI, is judged as the pane judges it: the same candle shown next, the same score, the same words; a
// guess that ends practice says the score in the reply, never a later candle; practice off says the score too.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

const BANNED = /\b(buy|sell|signals?|targets?|edge)\b|expected move/i
const HOUR = 3_600_000
function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}
const chart = async ($: Engine, fields: Record<string, unknown>): Promise<string> => String((await $.tool.call({ tool: CHART_TOOL_NAME, ...fields } as never)).result ?? '')
const readText = async ($: Engine): Promise<string> => String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? '')

test('guess higher and lower through the chart tool: the pane\'s own result and score, the next candle shown, nothing later said', { timeoutMs: 20000 }, async ($, on) => {
  const rows = candlesFixture(120)
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await readText($)
  // The person: practice 10 candles back, Higher, then Lower, in the pane.
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const line = async () => ((await pane.find({ type: 'Text', text: /Score:|no score/ }))?.text ?? '').replace(/^[✓✗] /, '')
  await pane.press({ key: 'guess-up' })
  const paneFirst = await line()
  await pane.press({ key: 'guess-down' })
  const paneSecond = await line()
  const paneRead = await readText($)
  await pane.unmount()
  // Their AI: the same practice again, the same two guesses as the person says them.
  await $.command.run(typed('lab-chart', 'replay 10'))
  const first = await chart($, { guess: 'higher' })
  const second = await chart($, { guess: 'lower' })
  expect(first.split('\n')[0]).toBe(paneFirst)
  expect(second.split('\n')[0]).toBe(paneSecond)
  expect(await readText($)).toBe(paneRead)
  // The reply asks for the person's own answer next and holds no close after the replay point.
  expect(second).toMatch(/pass their own answer as chart guess \(higher or lower\)/)
  const shown = (rows[111] as { t: number }).t
  const later = rows.filter(k => (k as { t: number }).t > shown).map(k => Number((k as { c: string }).c).toLocaleString('en-US'))
  for (const c of later) expect(second).not.toContain(`close ${c})`)
  // The pane shows the very same line after the AI's guess.
  const again = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(((await again.find({ type: 'Text', text: /Score:|no score/ }))?.text ?? '').replace(/^[✓✗] /, '')).toBe(paneSecond)
  await again.unmount()
  // Practice off: the score, as Back to live says it, in the reply.
  expect(await chart($, { replay: 'off' })).toMatch(/^Practice done: [012] of 2 right\.( Your best: 2 right in a row\.)? The chart is live again\.\n/)
  // Off: a guess says so and counts nothing.
  expect(await chart($, { guess: 'higher' })).toMatch(/^Practice \(Replay\) is off\.\n[^]*\nNext: \/lab-chart practice\nMarket data: /)
  for (const t of [first, second]) expect(t).not.toMatch(BANNED)
  expect(toasts.filter(t => /^Practice done/.test(t))).toEqual([])
})

test('a guess on the last closed candle ends practice: the score in the reply, not a toast', { timeoutMs: 20000 }, async ($, on) => {
  const rows = candlesFixture(120)
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 100'))
  await $.command.run(typed('lab-chart', 'next 97'))
  let reply = ''
  for (let k = 0; k < 4 && !/Practice done|still forming/.test(reply); k++) reply = await chart($, { guess: 'higher' })
  expect(reply).toMatch(/(Practice done: [0-9]+ of [0-9]+ right\.( Your best: \d+ right in a row\.)? The chart is live again\.|The newest candle is still forming)/)
  expect(reply).not.toMatch(/Bar replay is on/)
  expect(toasts.filter(t => /Practice done|still forming/.test(t))).toEqual([])
  void HOUR
})
