// The names of levels, zones, Fibonacci levels, trend lines and plans on one chart: none stands on another, on the pane
// and on the saved picture (the same drawing).

import { expect, test } from 'claude-code/testing'

import type { Candle, Mark } from '../types'
import { deskSvg } from '../hooks/svg'
import type { DeskInput } from '../hooks/svg'
import { walk } from './fixtures-drag'

type Box = { x0: number; x1: number; y0: number; y1: number; s: string }
const NAME = /^(support|resistance|demand .*|supply .*|swing lows|[\d.]+ \([\d,.]+\)|Stop .*|Entry .*|Take profit .*)$/
/** Every name drawn over the candles, as the box its letters take (7.4 px a letter, 6.6 in the small ones). */
const names = (svg: string): Box[] =>
  [...(svg.split('class="def"')[0] ?? '').matchAll(/<text ([^>]*)>([^<]+)<\/text>/g)].flatMap(m => {
    const at = (k: string) => new RegExp(`(?:^| )${k}="([^"]+)"`).exec(m[1] as string)?.[1]
    const s = m[2] as string
    if (!NAME.test(s)) return []
    const w = s.length * (at('font-size') ? 6 : 6.6)
    const x = Number(at('x')) - (at('text-anchor') === 'end' ? w : at('text-anchor') === 'middle' ? w / 2 : 0)
    return [{ x0: x, x1: x + w, y0: Number(at('y')) - 9, y1: Number(at('y')) + 2, s }]
  })
const onEachOther = (all: Box[]) => all.flatMap((a, i) => all.slice(i + 1).filter(b => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).map(b => `${a.s} / ${b.s}`))

test('the players\' drawings and others like them, on many markets and widths', { timeoutMs: 60_000 }, () => {
  let drawn = 0
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const candles: Candle[] = walk(300, { price: 48_600, seed })
    const end = candles[299] as Candle
    const p = (k: number) => Math.round(end.c * k)
    const plan: Mark = { coin: 'BTC', kind: 'plan', price: p(1), stop: p(0.985), take: p(1.02), t: end.t, at: end.t + 600_000, label: '' }
    const sets: Record<string, Mark[]> = {
      // Find 9: a level at the plan's stop, and a fib whose top is its take profit.
      support: [{ coin: 'BTC', kind: 'level', price: p(0.985), label: 'support' }, plan, { coin: 'BTC', kind: 'fib', price: p(0.98), price2: p(1.02), label: 'fib' }],
      // Find 46: a zone whose foot is the stop.
      demand: [{ coin: 'BTC', kind: 'zone', price: p(0.985), price2: p(0.989), label: 'demand' }, { coin: 'BTC', kind: 'fib', price: p(0.975), price2: p(1.0204), label: 'fib' }, plan],
      two: [{ coin: 'BTC', kind: 'level', price: p(0.99), label: 'support' }, { coin: 'BTC', kind: 'level', price: p(0.99), label: 'resistance' }, { coin: 'BTC', kind: 'zone', price: p(0.98), price2: p(0.991), label: 'supply' }, { coin: 'BTC', kind: 'trend', price: (candles[260] as Candle).l, t: (candles[260] as Candle).t, price2: p(0.99), t2: (candles[290] as Candle).t, label: 'swing lows' }],
    }
    for (const [k, marks] of Object.entries(sets)) for (const width of [560, 720, 1064, 1400]) for (const isFile of [false, true]) {
      const input: DeskInput = { candles, cursor: 0, fan: null, bare: !isFile, width, priceH: 380, studies: [], marks }
      const all = names(deskSvg(input, '1h', 'BTC', null))
      drawn += all.length
      expect([seed, k, width, onEachOther(all)]).toEqual([seed, k, width, []])
      // Each is still said, beside its own line.
      for (const m of marks) if (m.label && m.kind !== 'fib') expect(all.filter(b => b.s.startsWith(m.label)).length).toBe(1)
    }
  }
  expect(drawn).toBeGreaterThan(400)
})

test('a name alone stays where it always stood: over its line at the left edge', () => {
  const candles = walk(300, { price: 48_600 })
  const price = Math.round((candles[299] as Candle).c)
  const svg = deskSvg({ candles, cursor: 0, fan: null, bare: true, width: 900, priceH: 380, studies: [], marks: [{ coin: 'BTC', kind: 'level', price, label: 'support' }] }, '1h', 'BTC', null)
  const line = Number(/<line x1="0" x2="[\d.]+" y1="([\d.]+)"[^>]*stroke-dasharray="6 4"/.exec(svg)?.[1])
  const [box] = names(svg)
  expect([box?.x0, Math.round((box?.y1 ?? 0) - line)]).toEqual([9, -4])
})
