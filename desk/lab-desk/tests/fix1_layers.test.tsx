// Review 1 of the 1.5.4 checkpoint, the layer findings: a layer kept by 1.5.3 stays quiet in practice everywhere it is
// drawn, past cases and look-alikes as 1.5.3 really kept them too, a trade stretched by a gap never names a longer
// interval, and a month is no fixed length.
import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Candle, Layer } from '../types'
import { addLayers, layerMarks, layersFromStore, madeOn, quietLegacy } from '../hooks/layers'
import { INTERVALS } from '../hooks/data'
import { EXIT_CELL } from '../hooks/cells'
import { NOW, PANE, TF, engine, timeframes, tradeItems, typed } from './fixtures'
import { mountOf, rasterOf } from './fixtures-fix1'
import type { Mounted } from './fixtures-fix1'

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}
const rowsOf = (cs: readonly Candle[], iv: string, ms: number) => cs.map(c => ({ t: c.t, T: c.t + ms - 1, s: 'BTC', i: iv, o: c.o.toFixed(2), c: c.c.toFixed(2), h: c.h.toFixed(2), l: c.l.toFixed(2), v: c.v.toFixed(5), n: 100 }))
/** The diamonds in the terminal's chart: the way out of a trade that came in left of it, in the colour of its result. */
const diamondsOf = async (m: Mounted): Promise<number> => (await rasterOf(m)).join('').split(String.fromCodePoint(EXIT_CELL)).length - 1
const EXIT_DOTS = /<circle cx="([\d.-]+)" cy="[\d.-]+" r="3" fill="#[0-9a-f]{6}"\/>/g

test('practice on 15m with a 1h test kept by 1.5.3 (no step, closed by the rule): the pane, the terminal and the saved chart show no result', { timeoutMs: 60_000 }, async ($, on) => {
  const { m15, h1 } = timeframes(600)
  const rows: Record<string, Record<string, unknown>[]> = { '15m': rowsOf(m15, '15m', TF.m15), '1h': rowsOf(h1, '1h', TF.h1) }
  let asked = '1h'
  engine(on, { candleStatus: (_coin, iv) => void (asked = iv), candles: () => rows[asked] ?? rows['1h'] ?? [] })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const written: string[] = []
  on('fs.write', (_, e) => {
    written.push(e.text)
    return { value: undefined }
  })
  // The layer as 1.5.3 kept it: no step, no anchor, every trade closed by the rule (madeOn cannot tell the interval).
  // The newest trade exits with the 09:00 hour (index 597; the last 1h candle, 11:00, is 599), so its result is known at 10:00.
  // The oldest exits with it too and came in two days before, left of the chart: the terminal draws such a way out.
  const old = addLayers([], 'BTC', { name: 'test', color: '#8bc34a', ...tradeItems(h1, [[549, 597], [580, 584], [593, 597]], k => `RES${k}`, () => 'closed by the rule') }, h1, NOW).next
  expect(madeOn(old[0] as Layer)).toBe(null)
  expect((h1[597] as Candle).t).toBe(NOW - 3 * TF.h1)
  store.set('layers', old)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  // Practice from the 09:15 quarter: 15 minutes into the exit hour, 45 minutes before the result exists.
  expect((await $.command.run(typed('lab-chart', 'replay 10'))).text).toMatch(/10 later candles hidden/)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  await pane.unmount()
  expect(svg.length).toBeGreaterThan(1000)
  expect(svg).not.toMatch(/>RES\d</)
  expect([...svg.matchAll(EXIT_DOTS)].length).toBe(0)
  // The terminal's cells mark no way out either.
  const term = await mountOf($, 'terminal', 100, 34)
  expect((await rasterOf(term)).length).toBeGreaterThan(10)
  expect(await diamondsOf(term)).toBe(0)
  await term.unmount()
  // The saved chart is drawn from the same marks.
  await $.command.run(typed('lab-chart', 'save'))
  expect(written.some(w => w.includes('<svg'))).toBe(true)
  expect(written.some(w => /RES\d/.test(w))).toBe(false)
  // The stored layer is as it was.
  expect((layersFromStore(store.get('layers'))[0] as Layer).pins?.map(p => p.label)).toEqual(['RES0', 'RES1', 'RES2'])
  // Out of practice the same terminal marks that way out: the check above looks where a result would be drawn.
  await $.command.run(typed('lab-chart', 'replay off'))
  const live = await mountOf($, 'terminal', 100, 34)
  expect(await diamondsOf(live)).toBe(1)
  await live.unmount()
})

test('quietLegacy hides the results of past cases and look-alikes as 1.5.3 really kept them (pins with no until)', () => {
  const { h1 } = timeframes(96)
  const k = (i: number) => h1[i] as Candle
  // rc153 register.tsx runAfter: { time, dir: ret >= 0 ? 'up' : 'down', label: pct(ret) }; runLike: { time, dir: 'dot', price, label }.
  const cases = addLayers([], 'BTC', { name: 'cases', pins: [{ time: k(50).t, dir: 'down', label: '-0.8%' }, { time: k(40).t, dir: 'up', label: '+1.2%' }] }, h1, NOW).next
  const like = addLayers([], 'BTC', { name: 'like now', pins: [{ time: k(50).t, dir: 'dot', price: k(50).c, label: '+3.1%' }] }, h1, NOW).next
  // Practice on the layer's own 1h chart, the case candle the last one shown: what came after it is not on the chart.
  const shown = h1.slice(0, 51)
  const pinsOf = (l: Layer[]) => layerMarks(quietLegacy(l), 'BTC', shown).filter(m => m.kind === 'pin').map(m => [m.dir, m.label, m.price])
  expect(pinsOf(cases)).toEqual([['dot', '', k(50).c], ['dot', '', k(40).c]])
  expect(pinsOf(like)).toEqual([['dot', '', k(50).c]])
  // The workshop's cases (an arrow for the rule's side, no label: no result in it) and any other layer's labelled pins pass.
  const sides: Layer = { coin: 'BTC', name: 'cases', pane: 'price', at: NOW, pins: [{ t: k(31).t, dir: 'up' }] }
  expect(quietLegacy([sides])[0]).toBe(sides)
  const news = addLayers([], 'BTC', { name: 'news', pins: [{ time: k(30).t, dir: 'up', label: 'CPI' }] }, h1, NOW).next
  expect(quietLegacy(news)[0]).toBe(news[0])
  // Cases made by 1.5.4 know their interval: they pass, and layerMarks holds their results back itself.
  const made = addLayers([], 'BTC', { name: 'cases', step: TF.h1, anchor: 'close', pins: [{ time: k(50).t, dir: 'down', label: '-0.8%', until: k(55).t, isResult: true }] }, h1, NOW).next
  expect(quietLegacy(made)[0]).toBe(made[0])
  expect(layerMarks(quietLegacy(made), 'BTC', shown).filter(m => m.kind === 'pin').map(m => [m.dir, m.label])).toEqual([['dot', '']])
})

test('a month is no fixed length: a layer made on 1M does not know its step, is placed as 1.5.3 and keeps its results back in practice', () => {
  // October 2026 has 31 days. Daily candles from 1 Sep; monthly candles open on the 1st.
  const D = 86_400_000
  const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
  const d1: Candle[] = []
  for (let t = day('2026-09-01'), p = 100; t <= day('2026-12-05'); t += D, p += 1) d1.push({ t, o: p, h: p + 2, l: p - 2, c: p + 1, v: 1 })
  const months = ['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'].map(s => ({ t: day(s), o: 1, h: 2, l: 0.5, c: 1.5, v: 1 }))
  // Entry at September's close, exit at October's close (the 1 Oct candle closes at 1 Nov 00:00).
  const step = INTERVALS['1M'] as number
  const stamped = addLayers([], 'BTC', { name: 'test', ...tradeItems(months, [[0, 1]], () => 'RES', () => 'closed by the rule') }, months, NOW).next.map((l): Layer => ({ ...l, step, anchor: 'close' }))
  // As pinLayer stamps it; the layer's own word is not taken for a month, in memory or read back from the store.
  expect(madeOn(stamped[0] as Layer)).toBeNull()
  expect(layersFromStore(stamped)[0]?.step).toBeUndefined()
  expect(addLayers([], 'BTC', { name: 'test', step, anchor: 'close', ...tradeItems(months, [[0, 1]]) }, months, NOW).next[0]?.step).toBeUndefined()
  // Practice on 1d: the last candle shown is 30 Oct; October's candle closes with the 31 Oct candle, a day later.
  const shown = d1.filter(c => c.t <= day('2026-10-30'))
  const marks = layerMarks(quietLegacy(stamped), 'BTC', shown)
  expect(marks.filter(m => m.kind === 'pin').map(m => m.label)).toEqual([''])
  expect(marks.filter(m => m.kind === 'span' && m.info).length).toBe(0)
  // Nothing moves on any chart: placed as 1.5.3 did.
  expect(layerMarks(stamped, 'BTC', d1).some(m => m.drawT !== undefined || m.drawT2 !== undefined)).toBe(false)
  // Every other interval is still known.
  for (const k of Object.keys(INTERVALS).filter(x => x !== '1M')) expect(madeOn({ ...(stamped[0] as Layer), step: INTERVALS[k] as number })?.step).toBe(INTERVALS[k] as number)
})

test('a trade stretched by a gap never names a longer interval: Friday to Monday on 1d, missing candles on 1m and 15m', () => {
  const D = 86_400_000
  const M = 60_000
  // A market closed at weekends, one hold trade Friday to Monday; every Friday of 12 weeks (any day number mod 3).
  const mon = Date.UTC(2026, 9, 5)
  const days: Candle[] = []
  for (let k = 0, p = 100; k < 90; k++) {
    const t = mon + k * D
    const wd = new Date(t).getUTCDay()
    if (wd === 0 || wd === 6) continue
    days.push({ t, o: p, h: p + 2, l: p - 2, c: p + 1, v: 1 })
    p += 1
  }
  const fridays = days.map((c, i) => (new Date(c.t).getUTCDay() === 5 ? i : -1)).filter(i => i >= 0 && i + 1 < days.length)
  expect(fridays.length).toBeGreaterThan(10)
  expect(new Set(fridays.map(i => ((days[i] as Candle).t / D) % 3)).size).toBe(3)
  for (const fri of fridays) {
    const old = addLayers([], 'SPX', { name: 'test', ...tradeItems(days, [[fri, fri + 1]], () => 'RES') }, days, NOW).next
    expect(madeOn(old[0] as Layer)).toBeNull()
    // On its own 1d chart nothing moves: as 1.5.3.
    expect(layerMarks(old, 'SPX', days).some(m => m.drawT !== undefined || m.drawT2 !== undefined)).toBe(false)
  }
  // Two such trades agree with each other and still name no interval a test runs on.
  const two = addLayers([], 'SPX', { name: 'test', ...tradeItems(days, [[fridays[0] as number, (fridays[0] as number) + 1], [fridays[1] as number, (fridays[1] as number) + 1]]) }, days, NOW).next
  expect(madeOn(two[0] as Layer)).toBeNull()
  // 1m with four minutes missing (it would read 5m), 15m with three quarters missing (1h), one with one missing (30m).
  const gapped = (step: number, skip: number): Candle[] => {
    const out: Candle[] = []
    for (let k = 0; k < 40; k++) if (k <= 20 || k > 20 + skip) out.push({ t: NOW - (60 - k) * step, o: 10, h: 11, l: 9, c: 10.5, v: 1 })
    return out
  }
  for (const [step, skip] of [[M, 4], [M, 2], [15 * M, 3], [15 * M, 1], [60 * M, 3]] as const) {
    const cs = gapped(step, skip)
    const old = addLayers([], 'BTC', { name: 'swarm', ...tradeItems(cs, [[20, 21]]) }, cs, NOW).next
    expect((cs[21] as Candle).t - (cs[20] as Candle).t).toBe((skip + 1) * step)
    expect(madeOn(old[0] as Layer)).toBeNull()
    // With other trades beside it that sit off the longer grid, still not.
    const more = addLayers([], 'BTC', { name: 'swarm', ...tradeItems(cs, [[20, 21], [3, 6], [9, 10]], undefined, (i, j) => (i === 20 ? 'closed after 1 candle' : 'closed by the rule')) }, cs, NOW).next
    expect(madeOn(more[0] as Layer)).toBeNull()
  }
  // Two 15m trades that each run over three missing quarters agree on 1h; the trades beside them open off the hour.
  const slots = Array.from({ length: 80 }, (_, k) => k).filter(k => ![21, 22, 23, 41, 42, 43].includes(k))
  const quarters = slots.map((k): Candle => ({ t: NOW - (80 - k) * 15 * M, o: 10, h: 11, l: 9, c: 10.5, v: 1 }))
  const at = (k: number) => slots.indexOf(k)
  const legs = [[at(3), at(6)], [at(20), at(24)], [at(40), at(44)], [at(50), at(57)]] as const
  const how = (i: number) => (i === at(20) || i === at(40) ? 'closed after 1 candle' : 'closed by the rule')
  const agreed = addLayers([], 'BTC', { name: 'test', ...tradeItems(quarters, legs, undefined, how) }, quarters, NOW).next
  expect(agreed[0]?.spans?.filter(s => s.t2 - s.t === TF.h1).length).toBe(2)
  expect(madeOn(agreed[0] as Layer)).toBeNull()
  // What still tells it exactly: a trade of two candles or more, or two one-candle trades that agree, all on the grid.
  const { h1 } = timeframes(96)
  const long = addLayers([], 'BTC', { name: 'test', ...tradeItems(h1, [[30, 34]]) }, h1, NOW).next
  expect(madeOn(long[0] as Layer)).toEqual({ step: TF.h1, anchor: 'close' })
  const pair = addLayers([], 'BTC', { name: 'test', ...tradeItems(h1, [[30, 31], [40, 41]]) }, h1, NOW).next
  expect(madeOn(pair[0] as Layer)).toEqual({ step: TF.h1, anchor: 'close' })
  const one = addLayers([], 'BTC', { name: 'test', ...tradeItems(h1, [[30, 31]]) }, h1, NOW).next
  expect(madeOn(one[0] as Layer)).toBeNull()
  // A weekly test: weeks open on Mondays, off the grid counted from 1970, and are still read.
  const weeks: Candle[] = Array.from({ length: 30 }, (_, k) => ({ t: mon + k * 7 * D, o: 1, h: 2, l: 0.5, c: 1.5, v: 1 }))
  const weekly = addLayers([], 'BTC', { name: 'test', ...tradeItems(weeks, [[3, 5], [9, 12]]) }, weeks, NOW).next
  expect(madeOn(weekly[0] as Layer)).toEqual({ step: 7 * D, anchor: 'close' })
})
