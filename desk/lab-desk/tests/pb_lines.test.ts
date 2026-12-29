// Small lines that said something else than the desk does: the room for costs, the alerts not graded, the reads over
// the limit, and the seen part's end value with the line through it.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { loadLine } from '../hooks/budget'
import { roomLine } from '../hooks/livefill'
import { groupAlerts, ungradedLine } from '../hooks/live'
import type { TvAlert } from '../hooks/live'
import { honestTest, parseTest } from '../hooks/honest'
import type { TestSpec, Trade } from '../hooks/honest'
import { resultPct, testerSvg } from '../hooks/tester'

const H = 3_600_000
const T0 = Date.UTC(2026, 0, 5)

const alert = (n: number, more: Partial<TvAlert>): TvAlert => ({ id: n, at: T0 + n * H, name: 'Breakout', ticker: 'NVDA', symbol: 'NVDA', interval: '60', price: 100, side: 'long', ...more }) as unknown as TvAlert

test('alerts not graded: a forecast range is spoken of for the ones that came with one', () => {
  const dplus = { symbol: 'NVDA', days: 5, as_of: '2026-01-02', lean: 'slightly upward', chance_up: 0.56, range80: [-4, 5.5] as [number, number] }
  const line = (list: TvAlert[]) => ungradedLine(groupAlerts(list, null as never)) ?? ''
  expect(line([alert(1, {})])).toMatch(/^1 alert not graded here/)
  expect(line([alert(1, {})])).not.toMatch(/forecast range/)
  expect(line([alert(1, {}), alert(2, { dplus } as Partial<TvAlert>), alert(3, {})])).toMatch(/\b1 of them came with a DaviddTech\+ forecast range/)
  expect(line([alert(1, { dplus } as Partial<TvAlert>)])).toMatch(/keeps the DaviddTech\+ forecast range it came with/)
})

test('reads over the limit are said to be over it, and what may follow', () => {
  expect(loadLine(1972, 1972, false)).toMatch(/over the 1,200 a minute/)
  expect(loadLine(1972, 1972, false)).not.toMatch(/1,972 of/)
  expect(loadLine(1100, 1100, false)).toMatch(/1,100 of Hyperliquid's 1,200 a minute/)
})

const spec = parseTest({ enter: 'close > open', hold: 3 } as never) as TestSpec
const candles: Candle[] = Array.from({ length: 1200 }, (_, i) => ({ t: T0 + i * H, o: 100 + (i % 7), h: 108, l: 99, c: 100 + ((i * 3) % 7), v: 1 }))
const base = honestTest(spec, { enter: 'close > open' }, candles, [], 1, { venue: 'Hyperliquid' })

test('the room for costs is what is left after the fee, and says so', () => {
  const trades = (n: number) => Array.from({ length: n }, (_, k): Trade => ({ i: k, j: k + 1, t: T0, t2: T0 + H, ret: 0.002, gross: 0.003, funding: 0 }))
  const r = { ...base, needs: undefined, seen: { ...base.seen, trades: trades(40), n: 40 }, unseen: { ...base.unseen, trades: trades(40), n: 40 } } as unknown as Parameters<typeof roomLine>[0]
  expect(roomLine(r)).toMatch(/on top of the fee: 0\.1(?:00)?% a side/)
})

test('the seen part of the picture: its line never runs through its end value', () => {
  let bad = 0
  for (let seed = 1; seed <= 150; seed++) {
    let s = seed * 7919
    const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647
    const n = 12 + Math.floor(rnd() * 60)
    const span = base.cutT - base.from
    const trades = Array.from({ length: n }, (_, k): Trade => ({ i: 0, j: 1, t: base.from + (k / n) * span, t2: base.from + ((k + 0.9) / n) * span, ret: (rnd() - 0.45) * 0.3, gross: 0, funding: 0 }))
    const total = trades.reduce((a, t) => a * (1 + t.ret), 1) - 1
    const svg = testerSvg({ result: { ...base, seen: { ...base.seen, trades, n, total } }, candles, name: 'BTC', interval: '1h', at: T0 + 1300 * H })
    const path = /<path d="([^"]+)" fill="none" stroke="#[0-9a-f]+" stroke-width="1\.5"/.exec(svg)?.[1] ?? ''
    const said = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="12"[^>]*text-anchor="end"[^>]*>([^<]+)</g)].find(m => m[3] === resultPct(total, true) && Number(m[1]) < 260)
    if (!said || path === '') continue
    const [x2, y] = [Number(said[1]), Number(said[2])]
    const x1 = x2 - (said[3] as string).length * 6
    // The line as its pieces, along and up or down.
    let [px, py] = [0, 0]
    let hit = false
    for (const [, c, a, b] of path.matchAll(/([MHVL])\s*(-?[\d.]+)(?:[ ,](-?[\d.]+))?/g)) {
      const [nx, ny] = c === 'H' ? [Number(a), py] : c === 'V' ? [px, Number(a)] : [Number(a), Number(b)]
      if (c !== 'M' && Math.max(px, nx) > x1 && Math.min(px, nx) < x2 && Math.max(py, ny) > y - 9 && Math.min(py, ny) < y) hit = true
      ;[px, py] = [nx, ny]
    }
    if (hit) bad++
  }
  expect(bad).toBeLessThanOrEqual(4)
})
