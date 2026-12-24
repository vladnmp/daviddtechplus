// The 1.5.3 review: a stop moved past the entry stays a stop, a condition alert is said only for a close after it was
// set, a plan drawn now counts from that moment on any interval, two plans from one entry both stay, and the position
// read never holds the chart, never answers for another coin's dex, and never reads the fills again for an add.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, Mark } from '../types'
import { PALETTES } from '../hooks/draw'
import { addMarks, planOutcome, planOutcomeText, planWords } from '../hooks/marks'
import { lookOf, parsePosition, positionWords } from '../hooks/position'
import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { deskSvg } from '../hooks/svg'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const M5 = 300_000
const WALLET = '0x12ab000000000000000000000000000000009f3c'
const banned = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i

const stateOf = (rows: Record<string, unknown>[]) => ({ assetPositions: rows.map(position => ({ type: 'oneWay', position })) })
const posRow = (coin: string, szi: string, entryPx: string, liquidationPx: string | null) => ({ coin, szi, entryPx, liquidationPx, unrealizedPnl: '0' })
/** A position's tp/sl row as frontendOpenOrders sends it, with its order type. */
const trigger = (coin: string, side: 'A' | 'B', triggerPx: string, orderType: string) => ({
  coin,
  side,
  limitPx: triggerPx,
  sz: '0.0',
  oid: 1,
  timestamp: NOW,
  triggerCondition: `Price ${(side === 'A') === orderType.startsWith('Stop') ? 'below' : 'above'} ${triggerPx}`,
  isTrigger: true,
  triggerPx,
  children: [],
  isPositionTpsl: true,
  reduceOnly: true,
  orderType,
})
const candles: Candle[] = candlesFixture().map(r => ({ t: Number(r.t), o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: Number(r.v) }))
const lastClose = Math.round((candles.at(-1) as Candle).c)
const fmt = (v: number) => v.toLocaleString('en-US')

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

function toastsOf(on: On): string[] {
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  return toasts
}

/** The fixture's candles with the SOL candle that closed at 12:00 at 999,999, and while `isOn()` one more closing 13:00 there. */
function solCandles(isOn: () => boolean = () => false) {
  return (coin: string) => {
    const all = candlesFixture()
    if (coin !== 'SOL') return all
    const last = all[all.length - 1] as Record<string, unknown>
    const jumped = [...all.slice(0, -1), { ...last, h: '1000000', c: '999999' }]
    return isOn() ? [...jumped, { ...last, t: NOW, T: NOW + H - 1, h: '1000000', c: '999999' }] : jumped
  }
}

test('finding 1: a long whose stop was moved over the entry keeps it as a stop, by its order type, in words and in red', () => {
  const state = stateOf([posRow('BTC', '0.25', '47120.0', '41200.0')])
  const p = parsePosition(state, [trigger('BTC', 'A', '48000', 'Stop Market'), trigger('BTC', 'A', '49005', 'Take Profit Market')], 'BTC', 48500)
  expect(p).toMatchObject({ stops: [48000], takes: [49005] })
  const words = positionWords(p, 'BTC', 48500, WALLET)
  expect(words).toContain('Your stop 48,000 · your take profit 49,005.')
  expect(words).not.toMatch(/No resting stop/)
  // A row with no order type: sorted by the price now (under it, a stop), not by the entry.
  const plain = [{ coin: 'BTC', side: 'A', isTrigger: true, triggerPx: '48000', reduceOnly: true }]
  expect(parsePosition(state, plain, 'BTC', 48500)).toMatchObject({ stops: [48000], takes: [] })
  // Drawn on the chart: the moved stop in the stop's red, never the take profit's green.
  const entry = lastClose - 600
  const stop = lastClose - 200
  const take = lastClose + 400
  const drawnPos = parsePosition(stateOf([posRow('BTC', '0.25', String(entry), null)]), [trigger('BTC', 'A', String(stop), 'Stop Market'), trigger('BTC', 'A', String(take), 'Take Profit Market')], 'BTC', lastClose)
  expect(drawnPos).toMatchObject({ stops: [stop], takes: [take] })
  if (!drawnPos) return
  const svg = deskSvg({ candles, cursor: 0, fan: null, theme: 'dark', width: 720, palette: PALETTES.classic, position: lookOf(drawnPos, null) }, '1h', 'BTC', null)
  expect(svg).toMatch(new RegExp(`<text [^>]*fill="#ef5350">Your stop ${fmt(stop)}</text>`))
  expect(svg).not.toMatch(new RegExp(`<text [^>]*fill="#26a69a">Your take profit ${fmt(stop)}</text>`))
  expect(svg).toMatch(new RegExp(`<text [^>]*fill="#26a69a">Your take profit ${fmt(take)}</text>`))
})

test('finding 1: rows with no order type: the chart read says they could not be read, never which they are (1.5.7; until 1.5.6 it sorted them by the price)', { timeoutMs: 20000 }, async ($, on) => {
  let px = 0
  const w = engine(on, {
    position: (user, dex) => (user === WALLET && dex === null ? stateOf([posRow('BTC', '0.25', String(px - 600), null)]) : stateOf([])),
    // Both over the entry; one under the price now (a stop moved up), one over it.
    orders: (user, dex) => (user === WALLET && dex === null ? [{ coin: 'BTC', side: 'A', isTrigger: true, triggerPx: String(px - 200), reduceOnly: true }, { coin: 'BTC', side: 'A', isTrigger: true, triggerPx: String(px + 400), reduceOnly: true }] : []),
  })
  px = Math.round(Math.min(w.price('BTC'), lastClose))
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-trades', WALLET))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(31_000)
  const text = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? '')
  expect(text).toContain('Its stop and other orders could not be read just now.')
  expect(text).not.toMatch(/Your stop [\d,]+|No resting stop/)
})

test('finding 2: a condition alert set after a close from an old read is judged on that close when set, and said only for a close after it', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: solCandles() })
  const clock = mock.clock(on, { now: NOW - 40_000 })
  const store = memStore(on)
  const toasts = toastsOf(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  // 11:59:20: the 11:00 candle is still forming, so the alert waits for its close.
  const a = (await $.command.run(typed('lab-alert', 'SOL close > 500000'))).text ?? ''
  expect(a).toMatch(/^Alert set: SOL when close > 500000 on 1h\. .*\(next 12:00 UTC\)/)
  // 12:00:10, the candles kept from 11:59:20: read again, so the 12:00 close is judged now and refused as already true.
  await clock.advance(50_000)
  const b = (await $.command.run(typed('lab-alert', 'SOL close > 600000'))).text ?? ''
  expect(b).toMatch(/^SOL: close > 600000 on 1h is already true at the 12:00 close \(999,999 vs 600,000\)/)
  expect((store.get('alerts') as { when?: string }[]).map(x => x.when)).toEqual(['close > 500000'])
  // The one set before 12:00 is said for the 12:00 close, once.
  await clock.advance(61_000)
  await clock.advance(61_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual(['Alert: SOL: close > 500000 on 1h was true at the 12:00 close (999,999 vs 500,000). Next: /lab-chart SOL 1h.'])
  for (const t of [a, b, ...toasts]) expect(t).not.toMatch(banned)
})

test('finding 2: kept alerts are never said for a close before they were set; one kept without that time starts at its first check', { timeoutMs: 20000 }, async ($, on) => {
  let isLater = false
  engine(on, { candles: solCandles(() => isLater) })
  const clock = mock.clock(on, { now: NOW + 20 * 60_000 })
  const store = memStore(on)
  const toasts = toastsOf(on)
  // Kept from before the update: one set at 12:10 (after the 12:00 close it is true at), one with no time.
  store.set('alerts', [
    { coin: 'SOL', dir: 'above', price: 0, note: '', at: NOW + 10 * 60_000, when: 'close > 500000', interval: '1h' },
    { coin: 'SOL', dir: 'above', price: 0, note: '', when: 'close > 400000', interval: '1h' },
  ])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(61_000)
  await clock.advance(61_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual([])
  expect(store.get('alerts')).toHaveLength(2)
  // A later close that is true: both are said for it, once each.
  isLater = true
  await clock.advance(42 * 60_000)
  const said = toasts.filter(t => t.startsWith('Alert:'))
  expect(said).toHaveLength(2)
  expect(said.every(t => t.includes('at the 13:00 close'))).toBe(true)
  expect(store.get('alerts')).toEqual([])
})

test('finding 3: a plan drawn now counts only from that moment, the same on 5m and on 1h', () => {
  const start = NOW - H
  const drawn = start + 40 * 60_000
  // Drawn at 11:40: the stop was reached at 11:10, before it was drawn.
  const m: Mark = { coin: 'BTC', kind: 'plan', price: 100, stop: 95, take: 110, t: start, label: 'plan', at: drawn }
  const c = (t: number, o: number, h: number, l: number, cl: number): Candle => ({ t, o, h, l, c: cl, v: 1 })
  const m5 = [c(start - M5, 101, 102, 100.5, 101), c(start, 101, 101, 99.8, 100), c(start + M5, 100, 100, 97, 97), c(start + 2 * M5, 97, 97, 94, 94), c(start + 3 * M5, 94, 96, 94, 96), c(start + 8 * M5, 96, 99, 96, 98)]
  const h1 = [c(start - H, 101, 102, 100.5, 101), c(start, 101, 101, 94, 98)]
  const on5 = planOutcome(m, m5)
  const on1 = planOutcome(m, h1)
  expect(on5.kind).toBe('wait')
  expect(on1.kind).toBe('wait')
  expect(planOutcomeText(on5, m5)).toBe('Entry not reached yet')
  // On 1h no candle has opened since: nothing counts yet, and the words say nothing of how it went.
  expect(planOutcomeText(on1, h1)).toBe('Counts from the next candle')
  expect(planWords(m, 'BTC', h1)).not.toMatch(/reached|Counts/)
  // The next 1h candle reaches the entry, the one after it the take profit: counted from there.
  expect(planOutcome(m, [...h1, c(NOW, 98, 101, 98, 101), c(NOW + H, 101, 111, 101, 110)])).toMatchObject({ kind: 'take', t: NOW + H })
  // A plan Claude draws from a past time keeps that candle's start.
  const past: Mark = { coin: 'BTC', kind: 'plan', price: 100, stop: 95, take: 110, t: start, label: 'plan' }
  expect(planOutcome(past, m5).kind).toBe('stop')
})

test('finding 3: /lab-mark plan and Claude\'s chart tool keep the moment a plan was drawn, and it counts from then', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  const clock = mock.clock(on, { now: NOW + 20 * 60_000 })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(1_000)
  const drawn = NOW + 20 * 60_000 + 1_000
  const e = lastClose
  await $.command.run(typed('lab-mark', `plan ${e} stop ${e - 2000} take ${e + 2000}`))
  await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', marks: [{ kind: 'plan', price: e + 10, stop: e - 1000, take: e + 4000 }] } as never)
  const plans = (store.get('marks') as Mark[]).filter(m => m.kind === 'plan')
  expect(plans.map(m => m.at)).toEqual([drawn, drawn])
  // Drawn from the last candle shown (11:00), counted only from 12:20:01 on.
  expect(plans.every(m => m.t === NOW - H)).toBe(true)
  const list = (await $.command.run(typed('lab-mark', ''))).text ?? ''
  expect(list).toMatch(/plan \(a drawing only\) long from [\d,]+, stop [\d,]+, take profit [\d,]+, from 2026-11-16 12:20: Counts from the next candle\./)
  expect(list).not.toMatch(banned)
})

test('finding 3: the chart draws no exit for a plan drawn now, whatever the candles before it did', () => {
  const k = candles[30] as Candle
  const entry = Math.round((candles[31] as Candle).c)
  const old: Mark = { coin: 'BTC', kind: 'plan', price: entry, stop: entry - 1, take: entry + 900, t: k.t, label: 'plan' }
  const dot = /<circle cx="[\d.]+" cy="[\d.]+" r="2\.6" fill="#[0-9a-f]{6}"\/>/
  // From its start candle the earlier candles reach a side, and the chart draws that exit.
  expect(['stop', 'take']).toContain(planOutcome(old, candles).kind)
  expect(deskSvg({ candles, cursor: 0, fan: null, marks: [old] }, '1h', 'BTC', null)).toMatch(dot)
  // The same plan drawn now (after the last candle opened): no exit drawn, and the legend says it counts from the next candle.
  const now: Mark = { ...old, at: (candles.at(-1) as Candle).t + 1 }
  const svg = deskSvg({ candles, cursor: 0, fan: null, marks: [now] }, '1h', 'BTC', null)
  expect(svg).not.toMatch(dot)
  expect(svg).toContain('Plan, a drawing only · Counts from the next candle')
})

test('finding 3: in bar replay a plan drawn now starts at the close of the last candle shown, and counts as the replay walks on', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  // The last candle shown opens at 01:00 and closes at 02:00 (10 later ones hidden).
  const shown = candlesFixture()[49] as Record<string, unknown>
  const e = Math.round(Number(shown.c))
  await $.command.run(typed('lab-mark', `plan ${e} stop ${e - 5000} take ${e + 5000}`))
  const m = (store.get('marks') as Mark[])[0]
  expect(m?.t).toBe(Number(shown.t))
  expect(m?.at).toBe(Number(shown.t) + H)
  expect((await $.command.run(typed('lab-mark', ''))).text).toMatch(/: Counts from the next candle\./)
  // Two candles on: they are counted (and nothing after them is read).
  await $.command.run(typed('lab-chart', 'next 2'))
  const list = (await $.command.run(typed('lab-mark', ''))).text ?? ''
  expect(list).not.toMatch(/Counts from the next candle/)
  expect(list).toMatch(/: (Entry not reached yet|Neither reached yet)\./)
})

test('finding 4: two plans from one entry and candle with another stop or take profit both stay; the very same plan replaces', { timeoutMs: 20000 }, async ($, on) => {
  const a: Mark = { coin: 'BTC', kind: 'plan', price: 47120, stop: 45235, take: 49005, t: NOW, label: 'plan' }
  const b: Mark = { ...a, stop: 46000, take: 52000 }
  expect(addMarks([a], [b])).toEqual([a, b])
  expect(addMarks([a], [{ ...a, take: 50000 }])).toEqual([a, { ...a, take: 50000 }])
  expect(addMarks([a], [{ ...a }])).toEqual([a])
  // Through Claude's chart tool: both drawn and both kept, each counted toward the coin's marks.
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const e = lastClose
  const r = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', marks: [{ kind: 'plan', price: e, stop: e - 1000, take: e + 4000 }, { kind: 'plan', price: e, stop: e - 1500, take: e + 3000 }] } as never)).result ?? '')
  expect((r.match(/Plan drawn/g) ?? []).length).toBe(2)
  const kept = (store.get('marks') as Mark[]).filter(m => m.kind === 'plan')
  expect(kept.map(m => [m.stop, m.take])).toEqual([
    [e - 1000, e + 4000],
    [e - 1500, e + 3000],
  ])
  expect(r).not.toMatch(banned)
})

test('finding 5: a position read that hangs never holds the chart; the position is drawn when it comes', { timeoutMs: 20000 }, async ($, on) => {
  let release: () => void = () => undefined
  const gate = new Promise<void>(r => {
    release = r
  })
  let isHung = true
  engine(on, {
    position: (user, dex) => (user === WALLET && dex === null ? stateOf([posRow('BTC', '0.25', String(lastClose - 200), null)]) : stateOf([])),
    orders: () => [],
    delay: body => (isHung && body.includes('clearinghouseState') ? gate : undefined),
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-trades', WALLET))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const chip = async () => (await pane.find({ type: 'Text', text: /^Your BTC long/ }))?.text
  // The candles are drawn while the position read still hangs.
  await clock.advance(31_000)
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? '')
  expect(read).toMatch(/Chart: BTC 1h, 60 candles\./)
  expect(String((await pane.find({ type: 'Svg' }))?.props?.source ?? '').length).toBeGreaterThan(1000)
  expect(await chip()).toBeUndefined()
  // It comes: drawn without waiting for the next refresh.
  isHung = false
  release()
  await clock.advance(1_000)
  expect(await chip()).toMatch(/^Your BTC long/)
  await pane.unmount()
})

test('finding 6: a position read still running for one coin\'s dex is never taken for another coin\'s', { timeoutMs: 20000 }, async ($, on) => {
  let release: () => void = () => undefined
  const gate = new Promise<void>(r => {
    release = r
  })
  const asked: (string | null)[] = []
  engine(on, {
    markets: true,
    position: (user, dex) => {
      if (user !== WALLET) return stateOf([])
      return dex === 'xyz' ? stateOf([posRow('xyz:GOLD', '-1', '2650.0', '3010.0')]) : stateOf([posRow('BTC', '0.25', String(lastClose - 200), null)])
    },
    orders: () => [],
    // Each position read as it is asked; the main dex hangs, the xyz dex answers at once.
    delay: body => {
      if (!body.includes('clearinghouseState')) return undefined
      const dex = (JSON.parse(body) as { dex?: string }).dex ?? null
      asked.push(dex)
      return dex === null ? gate : undefined
    },
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-trades', WALLET))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await clock.advance(31_000)
  expect(asked).toContain(null)
  // Switched to Gold while the BTC read hangs: Gold's own dex is read, and its position drawn.
  await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'Gold' } as never)
  await clock.advance(1_000)
  expect(asked).toContain('xyz')
  expect((await pane.find({ type: 'Text', text: /^Your Gold short/ }))?.text).toMatch(/^Your Gold short/)
  // The BTC read lands late: the Gold chart still shows Gold's position only.
  release()
  await clock.advance(1_000)
  expect((await pane.find({ type: 'Text', text: /^Your Gold short/ }))?.text).toMatch(/^Your Gold short/)
  expect(await pane.find({ type: 'Text', text: /^Your BTC long/ })).toBeUndefined()
  await pane.unmount()
})

test('finding 7: an add or a partial close keeps the open time; one closed and opened again reads them', { timeoutMs: 30_000 }, async ($, on) => {
  let size = '0.25'
  let entry = lastClose - 200
  let fillReads = 0
  let openedAt = NOW - 20 * H + 60_000
  engine(on, {
    position: (user, dex) => (user === WALLET && dex === null ? stateOf(size === '0' ? [] : [posRow('BTC', size, String(entry), null)]) : stateOf([])),
    orders: () => [],
    fills: user => {
      fillReads++
      return user === WALLET ? [{ coin: 'BTC', px: String(entry), sz: size, side: 'B', time: openedAt, startPosition: '0', dir: 'Open Long', closedPnl: '0', fee: '1', oid: 1, tid: 1 }] : []
    },
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-trades', WALLET))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const dot = async () => /<circle cx="[\d.]+" cy="[\d.]+" r="3" fill="#16181c"/.test(String((await pane.find({ type: 'Svg' }))?.props?.source ?? ''))
  await clock.advance(31_000)
  await clock.advance(1_000)
  expect(await dot()).toBe(true)
  const reads = fillReads
  // An add (more size, a new average entry), then a partial close (less size, the same entry): the same position.
  size = '0.5'
  entry += 50
  await clock.advance(150_000)
  size = '0.1'
  await clock.advance(150_000)
  // Each change of the position asks for the fills once (1.5.7: what filled is told), and its open time stays.
  expect(fillReads - reads).toBeLessThanOrEqual(2)
  expect(await dot()).toBe(true)
  // Closed, then opened again at another price: its own open is read.
  size = '0'
  await clock.advance(60_000)
  size = '0.1'
  entry -= 700
  openedAt = NOW + 2 * H
  await clock.advance(120_000)
  await clock.advance(1_000)
  expect(fillReads).toBeGreaterThan(reads)
  await pane.unmount()
})
