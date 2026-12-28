import { expect, test } from 'claude-code/testing'
import type { Candle } from '../types'
import { anchorIndex } from '../hooks/draw'
import { WEEK } from './fixtures-rev'

test('DEEP WEEK: a Binance week trade (Monday weeks) on a Hyperliquid 1w chart (Thursday weeks) sits on the candle it was entered in', () => {
  const thu = Date.UTC(2026, 9, 1)
  const c = Array.from({ length: 8 }, (_, i): Candle => ({ t: thu + i * WEEK, o: 1, h: 1, l: 1, c: 1, v: 1 }))
  // Signal week Mon 5 Oct, entered at its close: Mon 12 Oct 00:00, inside the chart's 8 Oct candle.
  const i = (anchorIndex as unknown as (c: readonly Candle[], t: number, step: number, kind: string) => number)(c, Date.UTC(2026, 9, 5), WEEK, 'close')
  expect(new Date(c[i]?.t ?? 0).toISOString().slice(0, 10)).toBe('2026-10-08')
})

