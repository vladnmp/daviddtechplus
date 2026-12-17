// 1.5.5 stream B2, the chart picture's look: a test's and the Swarm's trades as the desk keeps them (tradeLayer's
// pins and spans, with prices, stops and take profits), on one market read on every timeframe (fixtures-fix1), and
// the picture's input as the pane builds it (the marks, and the legend entries as namedLayers makes them).

import type { Candle, Layer, Mark } from '../types'
import { addLayers, layerMarks } from '../hooks/layers'
import type { DeskInput } from '../hooks/svg'
import { autoPitch, tradeKeyOf } from '../hooks/svg'
import { resultPct } from '../hooks/tester'
import { barsOf } from './fixtures-fix1'
import { NOW, TF } from './fixtures'

export const TEST_INK = '#8bc34a'
export const SWARM_INK = '#e040fb'
/** The market on every timeframe, closed candles only (as the desk holds them). */
export const bars = (interval: string): Candle[] => barsOf(interval)

/** One trade: its entry and exit candles (indexes into the 1h bars), long or short, with a 2% stop and 3% take profit. */
export type Leg = readonly [number, number] | readonly [number, number, 'long' | 'short']

/** A test's (or the Swarm's) trades on the 1h bars as tradeLayer stores them: an arrow at each entry with its result, the trades with their prices. */
export function tradesLayer(legs: readonly Leg[], name = 'test', h1: readonly Candle[] = bars('1h'), levels: { stop?: number; take?: number } = { stop: 0.02, take: 0.03 }): Layer[] {
  const rows = legs.map(([i, j, side = 'long'], k) => {
    const entry = (h1[i] as Candle).c
    const exit = (h1[j] as Candle).c
    const ret = (side === 'long' ? exit / entry - 1 : entry / exit - 1) - 0.0009
    return { t: (h1[i] as Candle).t, t2: (h1[j] as Candle).t, side, entry, exit, ret, no: k + 1, how: `closed after ${j - i} candles` }
  })
  const pins = rows.map(r => ({ time: r.t, dir: r.side === 'long' ? 'up' : 'down', label: resultPct(r.ret), until: r.t2 }))
  const spans = rows.map(r => ({ from: r.t, to: r.t2, trade: r.ret > 0 ? 'won' : 'lost', info: { no: r.no, of: rows.length, side: r.side, entry: r.entry, exit: r.exit, ret: r.ret, how: r.how, ...levels } }))
  return addLayers([], 'BTC', { name, color: name === 'test' ? TEST_INK : name === 'swarm' ? SWARM_INK : '#ff9800', step: TF.h1, anchor: 'close', pins, spans }, h1, NOW).next
}

/** The picture's input for these candles and layers, as the desktop pane builds it (bare, fluid, its own pitch). */
export function inputOf(candles: readonly Candle[], layers: readonly Layer[], extra: Partial<DeskInput> = {}): DeskInput {
  const width = extra.width ?? 1100
  const marks = layerMarks(layers, 'BTC', candles)
  const named = layers.flatMap(l => {
    const own = layerMarks([l], 'BTC', candles)
    const of = Math.max(0, ...(l.spans ?? []).map(s => (s.info as { of?: number } | undefined)?.of ?? 0))
    return own.length > 0 ? [{ name: l.name === 'test' ? 'Past test trades' : l.name === 'swarm' ? 'Past Swarm trades' : l.name, ink: l.ink ?? '', marks: own, of, step: TF.h1, lab: 'trades' as const }] : []
  })
  return { candles, cursor: 0, fan: null, marks, named, bare: true, fluid: true, width, pitch: autoPitch(width), ...extra }
}

/** The Lab trades with prices among the marks, oldest first. */
export const tradesOf = (marks: readonly Mark[] | undefined): Mark[] => (marks ?? []).filter(m => m.kind === 'span' && m.info !== undefined).sort((a, b) => (a.t ?? 0) - (b.t ?? 0))
/** A trade's key as the Trades menu keeps it (pickedKey). */
export const keyOf = tradeKeyOf

/** Each trade's readout group: its number (r3), whether it is the picked one, and its words. */
export function readoutsOf(svg: string): { k: number; isPicked: boolean; isHidden: boolean; svg: string; words: string }[] {
  return svg
    .split('<g class="r r')
    .slice(1)
    .map(part => {
      const body = part.split('<g class="r r')[0] ?? ''
      const k = Number(/^(\d+)/.exec(body)?.[1] ?? NaN)
      return { k, isPicked: /^\d+ rp"/.test(body), isHidden: /^\d+[^>]*display="none"/.test(body), svg: body, words: body.replace(/^[^>]*>/, '').replace(/<[^>]+>/g, '') }
    })
}

/** Each candle's hover group in order, with the trade readouts it names (q3) and the scale labels it hides (z2). */
export function hoversOf(svg: string): { names: number[]; hides: number[]; svg: string }[] {
  const from = svg.indexOf('<g class="c">')
  const to = svg.indexOf('<g class="def">')
  return svg
    .slice(from, to)
    .split('<g class="c">')
    .slice(1)
    .map(g => {
      const cls = (/<g class="h([^"]*)"/.exec(g)?.[1] ?? '').split(' ').filter(Boolean)
      return { names: cls.filter(c => /^q\d+$/.test(c)).map(c => Number(c.slice(1))), hides: cls.filter(c => /^z\d+$/.test(c)).map(c => Number(c.slice(1))), svg: g }
    })
}

/** The words of a picture, its tags left out. */
export const wordsOf = (svg: string) => svg.replace(/<[^>]+>/g, '')
