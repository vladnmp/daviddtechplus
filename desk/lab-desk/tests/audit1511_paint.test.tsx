// Repairs of the second audit part (28 Dec 2026): painted pins and spans, notes in the Pine export, the Python export.

import { expect, test } from 'claude-code/testing'

import { pineScript, pythonScript } from '../hooks/export'
import { MAX_PINS, MAX_SPANS, addLayers, timeOf } from '../hooks/layers'
import type { Candle } from '../types'

import { NOW } from './fixtures'

const H = 3_600_000
const BANNED = /\b(buy|sell|signals?|targets?|edge)\b/i
const bars: Candle[] = Array.from({ length: 300 }, (_, i) => ({ t: NOW - (300 - i) * H, o: 90_000, h: 90_100, l: 89_900, c: 90_050, v: 1 }))

test('painted pins and spans: past the most a layer holds the newest stay, and that is said', async () => {
  const pins = Array.from({ length: 260 }, (_, i) => ({ time: NOW - (260 - i) * H }))
  const spans = Array.from({ length: 25 }, (_, i) => ({ from: NOW - (25 - i) * 4 * H, to: NOW - (25 - i) * 4 * H + H }))
  const got = addLayers([], 'BTC', [{ name: 'rule', pins, spans }], bars, NOW)
  const layer = got.next[0]!
  expect(layer.pins!.length).toBe(MAX_PINS)
  expect(Math.max(...layer.pins!.map(p => p.t))).toBe(NOW - H)
  expect(layer.spans!.length).toBe(MAX_SPANS)
  expect(Math.max(...layer.spans!.map(p => p.t))).toBe(NOW - 4 * H)
  expect(got.notes).toContain('"rule": kept the newest 200 of 260 pins.')
  expect(got.notes).toContain('"rule": kept the newest 20 of 25 spans.')
  // Newest first in the list: the same ones stay.
  const back = addLayers([], 'BTC', [{ name: 'rule', pins: [...pins].reverse() }], bars, NOW)
  expect(Math.max(...back.next[0]!.pins!.map(p => p.t))).toBe(NOW - H)
  // Just as many as fit: all stay, in the order given, and nothing is said.
  const all = addLayers([], 'BTC', [{ name: 'rule', pins: pins.slice(-MAX_PINS).reverse() }], bars, NOW)
  expect(all.next[0]!.pins!.map(p => p.t)).toEqual(pins.slice(-MAX_PINS).reverse().map(p => p.time))
  expect(all.notes).toEqual([])
})

test('painted pins and spans whose time cannot be read are said, as for points', async () => {
  const got = addLayers([], 'BTC', [{ name: 'rule', pins: [{ time: NOW - H }, { time: 'last week' }, { time: '' }], spans: [{ from: NOW - 2 * H, to: NOW - H }, { from: 'then', to: NOW }] }], bars, NOW)
  expect(got.next[0]!.pins!.length).toBe(1)
  expect(got.next[0]!.spans!.length).toBe(1)
  expect(got.notes).toContain('"rule": 2 pin(s) had no readable time (use ms or ISO UTC like 2026-11-24T08:00).')
  expect(got.notes).toContain('"rule": 1 span(s) had no readable time (use ms or ISO UTC like 2026-11-24T08:00).')
  expect(got.notes.join('\n')).not.toMatch(BANNED)
})

test('a time without a zone is UTC in every form it is written in, never the day of the PC', async () => {
  const day = Date.UTC(2026, 10, 24)
  for (const s of ['2026-11-24', '2026/11/24', 'Nov 24, 2026', '24 Nov 2026', '2026-11-24T00:00', '2026-11-24 00:00', '2026-11-24T00:00Z', '2026-11-24 00:00 UTC', '2026-11-24 00:00:00 GMT', 'Tue, 24 Nov 2026 00:00:00 GMT', '2026-11-24T02:00+02:00', '2026-11-24 02:00+0200', String(day), String(day / 1000)]) expect([s, timeOf(s)]).toEqual([s, day])
  expect(timeOf('Nov 24, 2026 08:30')).toBe(day + 8.5 * H)
  expect(timeOf('2026-11-24T08:30:15.250')).toBe(day + 8.5 * H + 15_250)
  for (const s of ['', 'last week', 'UTC', 'GMT']) expect(timeOf(s)).toBeNull()
})

test('a note in the Pine export stands on the candle that holds its time, as on the chart', async () => {
  const at = Date.UTC(2026, 10, 24, 9)
  const pine = pineScript(['ema 50'], 'BTC', '4h', [{ coin: 'BTC', kind: 'note', price: 0, t: at, label: 'news' }])
  expect(pine).toContain(`if time <= ${at} and ${at} < time_close`)
  expect(pine).not.toContain('if time ==')
})

test('the Python export prints the prices of a very cheap coin, and an RSI with too few candles is an empty column', async () => {
  const py = pythonScript(['ema 50', 'plot ta.rsi(ta.sma(close, 500), 14)'], 'PEPE', '1h')
  expect(py).not.toContain('round(4)')
  expect(py).toContain('else f"{x:.6g}"')
  expect(py).toContain('if held else [None] * k')
})
