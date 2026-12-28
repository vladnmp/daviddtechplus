import { expect, test } from 'claude-code/testing'
import { candleRows } from '../hooks/data'
import { HOUR, LONG, desk, home } from './fixtures-rev'

test('ROWS 1: a candle that came twice is one candle', () => {
  const rows = home('BTC', HOUR, 5, Date.UTC(2026, 10, 1))
  const got = candleRows([...rows.slice(0, 3), rows[2], ...rows.slice(3)])
  expect(got.is === 'rows' ? got.rows.length : -1).toBe(5)
})

test('ROWS 3: gaps, a double and exponent prices in Hyperliquid candles: a test runs and says its span', LONG, async ($, on) => {
  const d = await desk($, on, { step: HOUR, more: { candles: (() => { const r = home('BTC', HOUR, 600, Date.UTC(2026, 10, 16, 12, 34)); r.splice(100, 7); r.splice(300, 0, r[300] as never); return r.map(x => ({ ...x, o: Number(x.o).toExponential(12), v: '1e1' })) }) as never } })
  const said = (await d.cmd('lab-test', 'BTC rsi < 45 hold 4 on 1h')).replace(/\s+/g, ' ')
  expect(said.slice(0, 200)).toMatch(/^Test: BTC 1h/)
})


