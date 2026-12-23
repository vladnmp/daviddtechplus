// Review 1 of the 1.5.4 checkpoint, the picture findings, each through the pane on one market read on every timeframe
// (fixtures-fix1): a plan drawn after the newest candle, a note whose cell an average holds, stepping to and picking a
// trade made on a longer interval, the hover's words, a dot in the margin, the size of the drawing, the legend's words.
import { expect, test } from 'claude-code/testing'
import type { Candle, Mark, TradeInfo } from '../types'
import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { deskCells } from '../hooks/cells'
import { addLayers, layerMarks } from '../hooks/layers'
import { FRAME_EDGE, deskSvg, frameRight, tradeLine, tradePrices } from '../hooks/svg'
import { NOW, TF, timeframes, tradeItems, typed } from './fixtures'
import { barsOf, cols, deskOn, mountOf, rasterOf, shownOf, storedTrades, svgOf, textsOf } from './fixtures-fix1'

const M = 60_000
const H = 3_600_000
/** The x of each hollow dot (a trade's entry) in a dark picture. */
const hollows = (svg: string): number[] => [...svg.matchAll(/<circle cx="([\d.-]+)" cy="[\d.-]+" r="3" fill="#16181c" stroke="#d1d4dc" stroke-width="1.3"\/>/g)].map(x => Number(x[1]))
const legendOf = (svg: string): string[] => [...svg.matchAll(/<text class="t" x="[\d.]+" y="\d+">((?:Past|Look)[^<]*)<\/text>/g)].map(x => x[1] as string)
const num = (s: string | undefined) => Number((s ?? 'NaN').replace(/,/g, ''))

test('a plan drawn just after the newest candle held closed is on the chart, desktop and terminal, on 1h and 15m; never on a chart that looks back before it', { timeoutMs: 120_000 }, async ($, on) => {
  const { clock } = await deskOn($, on)
  const last = barsOf('1h').at(-1) as Candle
  expect(last.t).toBe(NOW - H)
  // 31 seconds into the hour whose candle is not held yet.
  await clock.advance(31_000)
  const pe = Math.round(last.c)
  const said = (await $.command.run(typed('lab-mark', `plan ${pe} stop ${Math.round(pe * 0.99)} take ${Math.round(pe * 1.015)}`))).text ?? ''
  expect(said).toMatch(/plan/i)
  for (const iv of ['1h', '15m']) {
    await $.command.run(typed('lab-chart', `BTC ${iv}`))
    const desk = await mountOf($, 'desktop', cols(1400), 34)
    const svg = await svgOf(desk)
    expect([iv, />Take profit [\d,]+/.test(svg), />Entry [\d,]+/.test(svg), />Stop [\d,]+/.test(svg)]).toEqual([iv, true, true, true])
    expect(svg).toContain('Plan')
    // Looking back a page: the chart ends before the plan was drawn, so it shows none of it.
    await desk.press({ key: 'earlier' })
    const back = await svgOf(desk)
    expect(shownOf(back).at(-1)?.t ?? Infinity).toBeLessThan(last.t)
    expect([iv, 'desk', />Take profit [\d,]+/.test(back) || />Stop [\d,]+/.test(back)]).toEqual([iv, 'desk', false])
    await desk.press({ key: 'now' })
    await desk.unmount()
    const term = await mountOf($, 'terminal', 120, 30)
    const rows = (await rasterOf(term)).join('\n')
    expect([iv, /Take profit [\d,]+/.test(rows), /Entry [\d,]+/.test(rows), /Stop [\d,]+/.test(rows)]).toEqual([iv, true, true, true])
    await term.press({ key: 'page-back' })
    const past = (await rasterOf(term)).join('\n')
    expect([iv, /Take profit [\d,]+/.test(past) || /Stop [\d,]+/.test(past)]).toEqual([iv, false])
    // 1.5.5: a timeframe switch keeps a looked-back place, so the terminal goes back to the live chart first.
    await term.press({ key: 'last' })
    await term.unmount()
    await $.command.run(typed('lab-chart', `BTC ${iv}`))
  }
})

test('a plan drawn inside the newest candle is drawn as before, and one drawn 31 seconds past it the very same on that chart', { timeoutMs: 120_000 }, async () => {
  // The same plan with the clock inside the newest candle, at its close and 31 s past it: one picture, one terminal chart.
  const h1 = barsOf('1h')
  const last = h1.at(-1) as Candle
  const plan = (at: number): Mark => ({ coin: 'BTC', kind: 'plan', price: last.c, stop: last.c * 0.99, take: last.c * 1.015, t: last.t, label: 'plan', at })
  const pic = (at: number) => deskSvg({ candles: h1.slice(-300), cursor: 0, fan: null, marks: [plan(at)], fluid: true, width: 1100 }, '1h', 'BTC', null)
  const term = (at: number) => JSON.stringify(deskCells({ candles: h1.slice(-300), cursor: 0, fan: null, studies: [], marks: [plan(at)] }, 120, 30))
  expect(pic(NOW)).toContain('>Take profit ')
  expect(pic(NOW + 31_000)).toBe(pic(NOW))
  expect(pic(NOW + 31_000)).toBe(pic(last.t + 60_000))
  expect(term(NOW + 31_000)).toBe(term(NOW))
})

test('terminal at 120 columns: a note on 15m whose cell over the candle an average holds still shows its arrow and its label', { timeoutMs: 120_000 }, async ($, on) => {
  await deskOn($, on)
  const cs = barsOf('1h')
  const iso = (t: number) => new Date(t).toISOString()
  // Two notes on 1h candles: one with no price (the hour's high), one with a price inside the hour.
  const k1 = cs.at(-14) as Candle
  const k2 = cs.at(-26) as Candle
  const p2 = Math.round(k2.h * 0.3 + k2.l * 0.7)
  await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ time: iso(k1.t + 20 * M), label: 'news' }, { time: iso(k2.t), price: p2, label: 'dip' }] })
  for (const iv of ['1h', '15m']) {
    await $.command.run(typed('lab-chart', `BTC ${iv}`))
    for (const width of [60, 120]) {
      const term = await mountOf($, 'terminal', width, 30)
      const rows = await rasterOf(term)
      const text = rows.join('\n')
      // Each note shown has its arrow; at 120 columns both are in view.
      const seen = ['news', 'dip'].filter(w => text.includes(w))
      if (width === 120) expect([iv, seen]).toEqual([iv, ['news', 'dip']])
      expect([iv, width, (text.match(/[▼▲]/g) ?? []).length >= seen.length]).toEqual([iv, width, true])
      await term.unmount()
    }
  }
})

test('a note keeps to free cells where it finds them: only a cell an average holds is taken, and the drawing is the same where its cell was free', () => {
  const { h1 } = timeframes(96)
  const k = h1[70] as Candle
  const note: Mark = { coin: 'BTC', kind: 'note', price: k.h, t: k.t, label: 'dip' }
  const flat = (v: number) => ({ id: 'ema 20', label: 'EMA 20', kind: 'ema' as const, pane: 'price' as const, series: [{ name: 'ema', values: h1.map(() => v), style: 'line' as const }] })
  const rowsOf = (studies: ReturnType<typeof flat>[]) => {
    const cells = deskCells({ candles: h1, cursor: 0, fan: null, studies, marks: [note] }, 120, 30)
    const out: string[] = []
    for (let y = 0; y < 30; y++) out.push(cells.slice(y * 120, (y + 1) * 120).map(c => String.fromCodePoint(c[0] || 32)).join(''))
    return out
  }
  // An average far from the candle: the note is where it always was.
  const far = rowsOf([flat(k.h * 1.2)]).join('\n')
  expect(far).toContain('dip')
  expect((far.match(/▼/g) ?? []).length).toBe(1)
  // Averages laid through every row over the candle: the arrow still shows, taking a line's cell.
  const hi = Math.max(...h1.map(c => c.h))
  const lo = Math.min(...h1.map(c => c.l))
  const many = Array.from({ length: 60 }, (_, i) => ({ ...flat(lo + ((hi - lo) * i) / 59), id: `ema ${i}` }))
  const crowded = rowsOf(many).join('\n')
  expect((crowded.match(/[▼▲]/g) ?? []).length).toBe(1)
})

test('terminal, a 1h test on 15m: Prev trade puts the readout on the candle that closed at the entry, at 120 and 60 columns', { timeoutMs: 180_000 }, async ($, on) => {
  const { store } = await deskOn($, on)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi < 40', exit: 'rsi > 55', stop: 2, take: 3, interval: '1h' })
  const trades = storedTrades(store)
  expect(trades.length).toBeGreaterThan(5)
  const m15 = barsOf('15m')
  for (const iv of ['1h', '15m']) {
    await $.command.run(typed('lab-chart', `BTC ${iv}`))
    for (const width of [120, 60]) {
      const term = await mountOf($, 'terminal', width, 30)
      for (let press = 1; press <= 3; press++) {
        await term.press({ key: 'trade-prev' })
        const texts = await textsOf(term)
        const no = Number(/^Trade (\d+) of/.exec(texts.find(x => /^Trade \d+ of/.test(x)) ?? '')?.[1] ?? NaN)
        const readout = texts.find(x => / · O [\d,.]+ H /.test(x)) ?? ''
        const entry = trades.find(s => s.info.no === no)?.info.entry ?? NaN
        // The readout's candle closed at the entry (prices are said to the whole dollar).
        expect([iv, width, press, no, Math.abs(num(/ C ([\d,.]+)/.exec(readout)?.[1]) - entry) < 1]).toEqual([iv, width, press, no, true])
        // And the entry's arrow is in view: the trade's own ▲ under that candle.
        expect([iv, width, press, (await rasterOf(term)).join('').includes('▲')]).toEqual([iv, width, press, true])
        if (iv === '15m') {
          // The 15m candle is the quarter that closes the entry hour.
          const t = trades.find(s => s.info.no === no)?.t ?? 0
          const q = m15.find(c => c.t === t + 45 * M)
          expect(Math.abs((q?.c ?? NaN) - entry) < 1).toBe(true)
        }
      }
      await term.unmount()
      await $.command.run(typed('lab-chart', `BTC ${iv}`))
    }
  }
})

test('desktop, a 1h test on 5m and 15m: picking a trade shows the way in, a long trade framed by its entry a few candles from the left', { timeoutMs: 180_000 }, async ($, on) => {
  const { store } = await deskOn($, on)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi < 40', exit: 'rsi > 55', stop: 2, take: 3, interval: '1h' })
  const trades = storedTrades(store)
  for (const [iv, step, width] of [['5m', 5 * M, 720], ['15m', 15 * M, 720], ['15m', 15 * M, 1400], ['1h', H, 720]] as const) {
    await $.command.run(typed('lab-chart', `BTC ${iv}`))
    const desk = await mountOf($, 'desktop', cols(width), 34)
    const menu = await desk.find({ type: 'Select', key: 'trades' })
    // 1.5.5: the menu's rows are the trades (their keys); "Newest trade" and the page turns are not trades.
    const options = ((menu?.props?.options ?? []) as { value: string }[]).filter(o => /^\d+:\d+:\d+$/.test(o.value))
    expect(options.length).toBeGreaterThan(0)
    const held = barsOf(iv)
    let picks = 0
    for (const o of options) {
      const [t, t2, no] = o.value.split(':').map(Number) as [number, number, number]
      // Only trades the chart can reach: well inside the candles held on this interval.
      if (t < (held[200]?.t ?? Infinity)) continue
      picks++
      await desk.select({ key: 'trades', value: o.value })
      const svg = await svgOf(desk)
      const shown = shownOf(svg)
      expect(trades.some(s => s.t === t && s.t2 === t2 && s.info.no === no)).toBe(true)
      // The entry is drawn on the candle that closes with its hour, and that candle is in view with its hollow dot.
      const drawn = t + H - step
      const at = shown.findIndex(c => c.t === drawn)
      expect([iv, width, no, at >= 0]).toEqual([iv, width, no, true])
      const pitch = ((shown[1]?.x ?? 0) - (shown[0]?.x ?? 0)) || 1
      const x = (shown[at]?.x ?? NaN) + pitch / 2
      expect([iv, width, no, hollows(svg).some(h => Math.abs(h - x) < 0.2)]).toEqual([iv, width, no, true])
      // A trade longer than the candles drawn: its entry FRAME_EDGE candles in from the left (unless the chart is at its end).
      const exitAt = shown.findIndex(c => c.t >= t2)
      if (exitAt < 0 && (shown.at(-1)?.t ?? 0) < NOW - 2 * step) expect([iv, width, no, at]).toEqual([iv, width, no, FRAME_EDGE])
    }
    expect([iv, picks > 0]).toEqual([iv, true])
    await desk.unmount()
    await $.command.run(typed('lab-chart', `BTC ${iv}`))
  }
})

test('frameRight: a trade that fits is put in the middle as before; one too long for the view is framed by its entry', () => {
  const cs: Candle[] = Array.from({ length: 400 }, (_, i) => ({ t: i * H, o: 1, h: 2, l: 0.5, c: 1.5, v: 1 }))
  // 40 candles in view, a trade of 11: the middle candle of the trade in the middle of the view, with or without its times.
  expect(frameRight(cs, 105, 40)).toBe(125)
  expect(frameRight(cs, 105, 40, [100 * H, 110 * H])).toBe(125)
  // A trade of 34 candles still fits with FRAME_EDGE each side; 35 do not: the entry FRAME_EDGE in from the left.
  expect(frameRight(cs, 116, 40, [100 * H, 133 * H])).toBe(136)
  expect(frameRight(cs, 117, 40, [100 * H, 134 * H])).toBe(100 - FRAME_EDGE + 39)
  expect(frameRight(cs, 200, 40, [100 * H, 300 * H])).toBe(100 - FRAME_EDGE + 39)
})

test('the hover names the interval once for the way in and the way out, so the exit time reads as the same kind of candle', () => {
  const info: TradeInfo = { no: 9, of: 11, side: 'long', entry: 94_376, exit: 92_488, ret: -0.02, how: 'closed at the stop', stop: 0.02 }
  const t = Date.UTC(2026, 10, 13, 18)
  const t2 = Date.UTC(2026, 10, 14, 11)
  expect(tradeLine(info, t, t2, false, false, '1h')).toBe('Trade 9 on 1h · in 13 Nov 18:00 at 94,376 · out 14 Nov 11:00 at 92,488 · Lost 2.0% · closed at the stop')
  expect(tradeLine(info, t, t2, false, 'head', '1h')).toBe('Trade 9 on 1h · Lost 2.0% · closed at the stop')
  expect(tradePrices(info, t, t2, false)).toBe('in 13 Nov 18:00 at 94,376 · out 14 Nov 11:00 at 92,488')
  // A narrow chart's one line has no other time: it names the candle.
  expect(tradeLine(info, t, t2, false, true, '1h')).toBe('Trade 9 · 1h candle of 13 Nov 18:00 · Lost 2.0% · closed at the stop')
  // On the trade's own interval nothing is added.
  expect(tradeLine(info, t, t2, false)).toBe('Trade 9 · in 13 Nov 18:00 at 94,376 · out 14 Nov 11:00 at 92,488 · Lost 2.0% · closed at the stop')
  expect(tradeLine(info, t, t2, false, 'head')).toBe('Trade 9 · Lost 2.0% · closed at the stop')
  expect(tradeLine(info, t, t2, false, true)).toBe('Trade 9 · Lost 2.0% · closed at the stop')
})

test('a 1h test on 15m and 5m at 1400 px: no dot in the left margin, the words said once, as many candles as before, the legend in one form', { timeoutMs: 180_000 }, async ($, on) => {
  await deskOn($, on)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi < 40', exit: 'rsi > 55', stop: 2, take: 3, interval: '1h' })
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const d15 = await mountOf($, 'desktop', cols(1400), 34)
  const s15 = await svgOf(d15)
  await d15.unmount()
  // Every entry dot sits on a candle shown: none left of the first one's column. 1.5.5 draws each trade's readout
  // once, so this width holds the 130 candles (1.5.4: 108) and the first column starts at the left edge.
  const first = shownOf(s15)[0]?.x ?? NaN
  expect(first).toBeGreaterThanOrEqual(0)
  expect(shownOf(s15).length).toBeGreaterThanOrEqual(108)
  expect(hollows(s15).filter(x => x < first)).toEqual([])
  // The hover: the interval once a line, never on the way in alone.
  expect(s15).toMatch(/Trade \d+ on 1h · in \d+ Nov \d\d:00 at [\d,]+ · (out|now) /)
  expect(s15).not.toContain('in 1h candle of')
  // No bigger than 1.5.3 drew this chart (103,993), well under the 110,000 where hover values go.
  expect(s15.length).toBeLessThan(103_993)
  expect(legendOf(s15)).toEqual([expect.stringMatching(/^Past test trades · 1h · \d+ of 11 in view$/)])
  // 5m: the 130 candles 1.5.3 showed at this width, every one with its hover.
  await $.command.run(typed('lab-chart', 'BTC 5m'))
  const d5 = await mountOf($, 'desktop', cols(1400), 34)
  const s5 = await svgOf(d5)
  await d5.unmount()
  expect(shownOf(s5).length).toBe(130)
  expect(s5.length).toBeLessThanOrEqual(107_000)
  expect(legendOf(s5)).toEqual([expect.stringMatching(/^Past test trades · 1h · \d+ of 11 in view$/)])
})

test('the legend says a layer\'s interval one way: test trades, Swarm trades, past cases and look-alikes all " · 1h"', { timeoutMs: 20000 }, async ($, on) => {
  await deskOn($, on)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi < 40', exit: 'rsi > 55', stop: 2, take: 3, interval: '1h' })
  await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', when: 'rsi < 35', ahead: 5 })
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const desk = await mountOf($, 'desktop', cols(1400), 34)
  // A page back, where a case and two trades are in view together.
  await desk.press({ key: 'earlier' })
  const svg = await svgOf(desk)
  await desk.unmount()
  const names = legendOf(svg)
  expect(names.length).toBe(2)
  expect(names.map(n => / · 1h( ·|$)/.test(n))).toEqual([true, true])
  expect(names.join(' | ')).not.toMatch(/1h test/)
  // Straight through the picture, every kind of Lab layer.
  const { m15, h1 } = timeframes(96)
  const k = (i: number) => (h1[i] as Candle).t
  const layers = [
    ...addLayers([], 'BTC', { name: 'test', color: '#8bc34a', step: TF.h1, anchor: 'close', ...tradeItems(h1, [[86, 88]]) }, h1, NOW).next,
    ...addLayers([], 'BTC', { name: 'swarm', color: '#e040fb', step: TF.h1, anchor: 'close', ...tradeItems(h1, [[89, 90]]) }, h1, NOW).next,
    ...addLayers([], 'BTC', { name: 'cases', color: '#ff9800', step: TF.h1, anchor: 'close', pins: [{ time: k(90), dir: 'up' }] }, h1, NOW).next,
    ...addLayers([], 'BTC', { name: 'like now', color: '#00bcd4', step: TF.h1, anchor: 'close', pins: [{ time: k(91), dir: 'dot', price: (h1[91] as Candle).c }] }, h1, NOW).next,
  ]
  const words: Record<string, string> = { test: 'Past test trades', swarm: 'Past Swarm trades', cases: 'Past cases', 'like now': 'Look-alikes' }
  const named = layers.map(l => ({ name: words[l.name] as string, ink: l.ink ?? '', marks: layerMarks([l], 'BTC', m15), step: TF.h1, lab: l.name === 'test' || l.name === 'swarm' ? ('trades' as const) : ('cases' as const) }))
  const all = deskSvg({ candles: m15, cursor: 0, fan: null, marks: named.flatMap(n => n.marks), named, bare: true, fluid: true, width: 1400 }, '15m', 'BTC', null)
  expect(legendOf(all)).toEqual(['Past test trades · 1h', 'Past Swarm trades · 1h', 'Past cases · 1h', 'Look-alikes · 1h'])
})

test('the open position: the member\'s fill label never covers a tag of the position (its size beside the liquidation price)', { timeoutMs: 180_000 }, async ($, on) => {
  const WALLET = '0x12ab000000000000000000000000000000009f3c'
  const stateOf = (rows: Record<string, unknown>[]) => ({ marginSummary: {}, crossMarginSummary: {}, withdrawable: '0', time: NOW, assetPositions: rows.map(position => ({ type: 'oneWay', position })) })
  const posRow = (coin: string, szi: string, entryPx: string, liquidationPx: string | null) => ({ coin, szi, entryPx, liquidationPx, unrealizedPnl: '0', positionValue: '0', returnOnEquity: '0', leverage: { type: 'cross', value: 10 }, marginUsed: '0' })
  const trigger = (coin: string, side: 'A' | 'B', triggerPx: string) => ({ coin, side, limitPx: triggerPx, sz: '0.0', oid: 1, timestamp: NOW, triggerCondition: 'Price below', isTrigger: true, triggerPx, children: [], isPositionTpsl: true, reduceOnly: true, orderType: 'Stop Market', origSz: '0.0', tif: null, cloid: null })
  const cs = barsOf('1h')
  const last = (cs.at(-1) as Candle).c
  const lo = Math.min(...cs.slice(-80).map(c => c.l))
  const hi = Math.max(...cs.slice(-80).map(c => c.h))
  const entry = Math.round(last - last * 0.002)
  const { clock } = await deskOn($, on, {
    markets: true,
    position: (user: string, dex: string | null) => (user === WALLET && dex !== 'xyz' ? stateOf([posRow('BTC', '0.25', String(entry), String(Math.round(lo * 0.97)))]) : stateOf([])),
    orders: (user: string, dex: string | null) => (user === WALLET && dex === null ? [trigger('BTC', 'A', String(Math.round(lo + 100))), trigger('BTC', 'A', String(Math.round(hi - 100)))] : []),
    fills: (user: string) => (user === WALLET ? [{ coin: 'BTC', px: String(entry), sz: '0.25', side: 'B', time: NOW - 20 * H + 60_000, startPosition: '0', dir: 'Open Long', closedPnl: '0', fee: '1', oid: 1, tid: 1 }] : []),
  })
  await $.command.run(typed('lab-trades', WALLET))
  await clock.advance(31_000)
  let seen = 0
  for (const iv of ['1h', '15m']) {
    await $.command.run(typed('lab-chart', `BTC ${iv}`))
    for (const rows of [34, 50]) {
      const desk = await mountOf($, 'desktop', cols(1400), rows)
      const svg = await svgOf(desk)
      await desk.unmount()
      // The fill's label, and every tag of the position: a knockout or filled box 16 high with its words.
      const lab = /<text class="t" x="([\d.]+)" y="([\d.]+)" fill="#[0-9a-f]{6}" font-size="12" text-anchor="(middle|start|end)"[^>]*>(long 0\.250)<\/text>/.exec(svg)
      const tags = [...svg.matchAll(/<rect (?:class="ko?" )?x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="16" rx="3"(?: fill="#[0-9a-f]{6}")?\/>(?:<path [^>]*\/>)?<text [^>]*>([^<]+)<\/text>/g)].map(x => ({ x: Number(x[1]), y: Number(x[2]), w: Number(x[3]), s: x[4] as string }))
      expect([iv, rows, tags.some(t => /^Liquidation /.test(t.s)), tags.some(t => /^Entry /.test(t.s))]).toEqual([iv, rows, true, true])
      if (!lab) continue
      seen++
      const w = 'long 0.250'.length * 6.9
      const x0 = lab[3] === 'middle' ? Number(lab[1]) - w / 2 : lab[3] === 'end' ? Number(lab[1]) - w : Number(lab[1])
      const y0 = Number(lab[2]) - 10
      const covered = tags.filter(t => x0 < t.x + t.w && x0 + w > t.x && y0 < t.y + 16 && y0 + 13 > t.y).map(t => t.s)
      expect([iv, rows, covered]).toEqual([iv, rows, []])
    }
  }
  expect(seen).toBeGreaterThan(1)
})
