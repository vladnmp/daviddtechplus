// A plan on the chart: TradingView's position tool as just a drawing. Typed or sent by Claude, it says which price
// was reached first by the test's own in-candle rule, draws in the open position's look and counts as a mark.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, Mark } from '../types'
import { deskCells } from '../hooks/cells'
import { pineScript } from '../hooks/export'
import { MAX_MARKS, PLAN_FORM, addMarks, markFrom, markText, parseMark, planOutcome, planOutcomeText, planWords } from '../hooks/marks'
import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { deskSvg } from '../hooks/svg'
import { NOW, engine, typed, rowsIn } from './fixtures'

const HOUR = 3_600_000
const BANNED = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i
const T0 = Date.UTC(2026, 11, 13, 18)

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

/** Candles from 13 Dec 18:00 UTC, one an hour: [o, h, l, c] each. */
const series = (rows: [number, number, number, number][]): Candle[] => rows.map(([o, h, l, c], i) => ({ t: T0 + i * HOUR, o, h, l, c, v: 1 }))
const start: [number, number, number, number][] = [
  [100.5, 101, 99.5, 100],
  [100, 102, 99, 101],
  [101, 103, 100, 102],
]
const plan = (price: number, stop: number, take: number, t = T0): Mark => ({ coin: 'BTC', kind: 'plan', price, stop, take, t, label: 'plan' })
const said = (m: Mark, c: readonly Candle[]) => planOutcomeText(planOutcome(m, c), c)

test('a plan typed long or short, read from where the stop sits; a stop on the take profit\'s side is refused with the form', () => {
  const c = series(start)
  expect(parseMark('BTC', 'plan 47120 stop 45235 take 49005', c)).toEqual({ coin: 'BTC', kind: 'plan', price: 47120, stop: 45235, take: 49005, t: c[2]?.t, label: 'plan' })
  expect(parseMark('BTC', 'plan 47120 stop 49005 take 45235', c)).toMatchObject({ kind: 'plan', price: 47120, stop: 49005, take: 45235 })
  // The words people type: a side, "from", sl and tp, take profit, commas.
  expect(parseMark('BTC', 'plan long from 47,120, sl 45,235, tp 49,005', c)).toMatchObject({ price: 47120, stop: 45235, take: 49005 })
  expect(parseMark('BTC', 'plan stop 45235 take profit 49005 from 47120', c)).toMatchObject({ price: 47120, stop: 45235, take: 49005 })
  for (const bad of ['plan 47120 stop 45235 take 46000', 'plan 47120 stop 49005 take 48000', 'plan short 47120 stop 45235 take 49005', 'plan 47120 stop 45235', 'plan 47120 stop 47120 take 49005']) {
    const r = parseMark('BTC', bad, c)
    expect('error' in r ? r.error : '').toContain(PLAN_FORM)
  }
  // Claude's tool: the same three prices; a stop and take profit on one side make no plan.
  expect(markFrom('BTC', { kind: 'plan', price: 100, stop: 96, take: 104 }, c)).toEqual(plan(100, 96, 104, c[2]?.t))
  expect(markFrom('BTC', { kind: 'plan', price: 100, stop: 96, take: 104, time: '2026-12-13T18:30' }, c)).toEqual({ ...plan(100, 96, 104, T0), given: T0 + HOUR / 2 })
  expect(markFrom('BTC', { kind: 'plan', price: 100, stop: 96, take: 104, time: '2026-12-13T18:00' }, c)).toEqual(plan(100, 96, 104, T0))
  expect(markFrom('BTC', { kind: 'plan', price: 100, stop: 96, take: 98 }, c)).toBeNull()
  expect(markFrom('BTC', { kind: 'plan', price: 100, stop: 96, take: 104, time: '2001-01-01T00:00' }, c)).toBeNull()
})

test('the five outcome lines, by the test\'s in-candle rule, from the candle after the entry was reached', () => {
  const take = series([...start, [102, 104.5, 101, 104]])
  const stop = series([...start, [101, 101.5, 95.5, 96]])
  expect(said(plan(100, 96, 104), take)).toBe('Price reached the take profit first (13 Dec 21:00)')
  expect(said(plan(100, 96, 104), stop)).toBe('Price reached the stop first (13 Dec 21:00)')
  expect(said(plan(100, 90, 110), take)).toBe('Neither reached yet')
  expect(said(plan(90, 85, 120), take)).toBe('Entry not reached yet')
  // One candle through both: the side nearer its open counts, as the test fills it.
  const wide = series([...start, [100, 105, 95, 99]])
  expect(said(plan(100, 96, 104), wide)).toBe("Both inside one candle (13 Dec 21:00): counted as the stop, the side nearer that candle's open")
  const nearTake = series([...start, [103, 105, 95, 99]])
  expect(said(plan(100, 96, 104), nearTake)).toBe("Both inside one candle (13 Dec 21:00): counted as the take profit, the side nearer that candle's open")
  // A short: the take profit under the entry.
  expect(said(plan(100, 104, 96), stop)).toBe('Price reached the take profit first (13 Dec 21:00)')
  // A candle that opens through the stop fills there.
  expect(said(plan(100, 96, 104), series([...start, [95, 96, 94, 95]]))).toBe('Price reached the stop first (13 Dec 21:00)')
  // The candle that reached the entry opened over it and fell through the stop: the entry came first, then the stop.
  expect(said(plan(100, 99.6, 104), series([[100.5, 101, 99.5, 100]]))).toBe('Price reached the stop first (13 Dec 18:00)')
  // Bar replay: only the candles shown are read, so nothing after the replay point leaks.
  expect(said(plan(100, 96, 104), take.slice(0, 3))).toBe('Neither reached yet')
})

test('a plan counts toward the 12 marks a coin keeps; the very same plan drawn again replaces it, another stop or take profit is a plan of its own', () => {
  let list: Mark[] = []
  for (let k = 0; k < MAX_MARKS; k++) list = addMarks(list, [{ coin: 'BTC', kind: 'level', price: 100 + k, label: '' }])
  list = addMarks(list, [plan(100, 96, 104)])
  expect(list).toHaveLength(MAX_MARKS)
  expect(list.some(m => m.kind === 'plan')).toBe(true)
  expect(list.some(m => m.price === 100 && m.kind === 'level')).toBe(false)
  // The same plan drawn again (a later moment drawn too): still one.
  list = addMarks(list, [{ ...plan(100, 96, 104), at: T0 + HOUR }])
  expect(list.filter(m => m.kind === 'plan')).toEqual([{ ...plan(100, 96, 104), at: T0 + HOUR }])
  // Another stop, or another take profit, from the same entry and candle: a second plan, and both count.
  list = addMarks(list, [plan(100, 97, 104), plan(100, 96, 106)])
  expect(list.filter(m => m.kind === 'plan').map(m => [m.stop, m.take])).toEqual([
    [96, 104],
    [97, 104],
    [96, 106],
  ])
  expect(list.filter(m => m.coin === 'BTC')).toHaveLength(MAX_MARKS)
})

test('the reply says plan, the sides and the ratio in words, just a drawing; the chart and the export never show the ratio', () => {
  const c = series(start)
  const m = plan(47120, 45235, 49005, c[2]?.t)
  const flat = series([[47100, 47200, 47000, 47120]])
  expect(planWords({ ...m, t: flat[0]?.t }, 'BTC', flat)).toBe(
    'Plan drawn on BTC: long from 47,120. Stop 45,235, 4.0% below. Take profit 49,005, 4.0% above: 1.0 times as far as the stop. Just a drawing: a trade closes with an order resting on your exchange.',
  )
  // A plan whose entry is not reached yet says so.
  expect(planWords(m, 'BTC', c)).toContain('Entry not reached yet.')
  expect(planWords(plan(100, 104, 94), 'ETH', c)).toMatch(/^Plan drawn on ETH: short from 100\. Stop 104, 4\.0% above\. Take profit 94, 6\.0% below: 1\.5 times as far as the stop\./)
  const big = series(Array.from({ length: 40 }, (_, i) => [47100 + i, 47200 + i, 47000 + i, 47120 + i] as [number, number, number, number]))
  const drawn = plan(47120, 45235, 49005, big[10]?.t)
  for (const theme of ['dark', 'light'] as const) {
    const svg = deskSvg({ candles: big, cursor: 0, fan: null, marks: [drawn], theme }, '1h', 'BTC', null)
    expect(svg).toContain('>Take profit 49,005 · +4.0%<')
    expect(svg).toContain('>Entry 47,120<')
    expect(svg).toContain('>Stop 45,235 · −4.0%<')
    expect(svg).toContain('Plan, just a drawing · Neither reached yet')
    expect(svg).not.toMatch(/times as far|Your stop|Liquidation/)
    expect(svg).not.toMatch(BANNED)
  }
  const cols = 100
  const cells = deskCells({ candles: big, cursor: 0, fan: null, marks: [drawn] }, cols, 24)
  const rows = Array.from({ length: 24 }, (_, y) => cells.slice(y * cols, (y + 1) * cols).map(x => String.fromCodePoint(x[0])).join(''))
  // Three labelled rows: the entry on the price rows, the far stop and take profit at the edges with their arrows.
  expect(rows.some(r => r.includes('Entry 47,120'))).toBe(true)
  expect(rows.some(r => r.includes('Stop 45,235 · −4.0%'))).toBe(true)
  expect(rows.some(r => r.includes('Take profit 49,005 · +4.0%'))).toBe(true)
  const pine = pineScript([], 'BTC', '1h', [drawn])
  expect(pine).toContain('Plan (just a drawing)')
  expect(pine).toMatch(/var line plan_0_stop = line\.new\(/)
  expect(pine).not.toMatch(/times as far/)
  expect(markText(drawn, undefined, big)).toBe('plan (just a drawing) long from 47,120, stop 45,235, take profit 49,005, from 2026-12-14 04:00: Neither reached yet')
})

/** 60 candles: flat round 47,120, a climb through 49,005 from candle 24, then flat at 49,000. */
const climb = series(
  Array.from({ length: 60 }, (_, i) => {
    const c = i < 20 ? 47120 : i < 28 ? 47120 + (i - 19) * 260 : 49200
    return [c - 20, c + 80, c - 120, c] as [number, number, number, number]
  }),
)
const tagRects = (svg: string) =>
  [...svg.matchAll(/<rect (?:class="ko?" )?x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="16" rx="3"/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]), w: Number(m[3]) }))

test('a plan that reached a side ends there, as a test\'s trade: the dot and dashed line, its lines and zones stop at that candle', () => {
  // The stop just under the flat lows (never reached), so all three lines are on the scale.
  const m = plan(47120, 46990, 49005, climb[10]?.t)
  expect(planOutcome(m, climb)).toMatchObject({ kind: 'take' })
  for (const theme of ['dark', 'light'] as const) {
    const svg = deskSvg({ candles: climb, cursor: 0, fan: null, marks: [m], theme }, '1h', 'BTC', null)
    const exit = /<circle cx="([\d.]+)" cy="([\d.]+)" r="2\.6" fill="(#[0-9a-f]{6})"\/>/.exec(svg)
    expect(exit).not.toBeNull()
    // The dashed line from the start's hollow dot to it, in the take profit's colour; the three lines end on its candle.
    expect(svg).toContain(`stroke="${exit?.[3]}" stroke-width="1.2" stroke-dasharray="3 2"/>`)
    expect([...svg.matchAll(new RegExp(`<line x1="[\\d.]+" x2="${exit?.[1]}" y1=`, 'g'))]).toHaveLength(3)
    expect(svg).toContain('Plan, just a drawing · Price reached the take profit first')
  }
  // Ended before the first candle shown (the chart holds more than it shows): off the chart, the legend still says how
  // it went.
  const held = series([...climb, ...series(Array.from({ length: 240 }, () => [49180, 49280, 49080, 49200] as [number, number, number, number]))].map(c => [c.o, c.h, c.l, c.c] as [number, number, number, number]))
  const old = { ...m, t: held[10]?.t }
  const gone = deskSvg({ candles: held, cursor: 0, fan: null, marks: [old] }, '1h', 'BTC', null)
  expect(gone).toContain('Plan, just a drawing · Price reached the take profit first')
  expect(gone).not.toContain('>Entry 47,120<')
  const cols = 100
  const cells = deskCells({ candles: held, cursor: 0, fan: null, marks: [old] }, cols, 24)
  const rows = Array.from({ length: 24 }, (_, y) => cells.slice(y * cols, (y + 1) * cols).map(x => String.fromCodePoint(x[0])).join(''))
  expect(rows.some(r => r.includes('Entry 47,120'))).toBe(false)
})

test('the exit of a plan that ended stays in view: no tag covers its dot, wide or narrow, its tags left of the start or right of the end', () => {
  for (const at of [2, 6, 10, 16, 20])
    for (const [stop, take] of [
      [46990, 49005],
      [46990, 47900],
    ] as const)
      for (const width of [720, 480, 400])
        for (const theme of ['dark', 'light'] as const) {
          const m = plan(47120, stop, take, climb[at]?.t)
          if (planOutcome(m, climb).kind !== 'take') continue
          const svg = deskSvg({ candles: climb, cursor: 0, fan: null, marks: [m], theme, width }, '1h', 'BTC', null)
          const dot = /<circle cx="([\d.]+)" cy="([\d.]+)" r="2\.6"/.exec(svg)
          if (!dot) continue
          const [cx, cy] = [Number(dot[1]), Number(dot[2])]
          for (const b of tagRects(svg)) expect(cx >= b.x - 3 && cx <= b.x + b.w + 3 && cy >= b.y - 3 && cy <= b.y + 16 + 3).toBe(false)
        }
  // Where the whole words do not fit left of the start but the prices alone do, the prices alone, left of the start.
  let shortLeft = 0
  for (const at of Array.from({ length: 21 }, (_, k) => k))
    for (const width of [400, 480, 560, 640, 720]) {
      const svg = deskSvg({ candles: climb, cursor: 0, fan: null, marks: [plan(47120, 46990, 49005, climb[at]?.t)], width }, '1h', 'BTC', null)
      const start = /<circle cx="([\d.]+)" cy="[\d.]+" r="3" fill=/.exec(svg)
      const tag = /<rect class="k" x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="16" rx="3"\/><text x="[\d.]+" y="[\d.]+" font-size="12" fill="#[0-9a-f]{6}">Take profit 49,005</.exec(svg)
      if (start && tag) {
        expect(Number(tag[1]) + Number(tag[2])).toBeLessThan(Number(start[1]))
        shortLeft++
      }
    }
  expect(shortLeft).toBeGreaterThan(0)
})

test('a plan just drawn (too near the right for its zones) runs its lines across the chart, its tags at the left edge', () => {
  const m = plan(47120, 45235, 49005, climb.at(-1)?.t)
  const svg = deskSvg({ candles: climb, cursor: 0, fan: null, marks: [m] }, '1h', 'BTC', null)
  expect(svg).toMatch(/<line x1="0" x2="[\d.]+" y1="([\d.]+)" y2="\1" stroke="#[0-9a-f]{6}" stroke-width="1"\/>/)
  expect(svg).toMatch(/<rect x="4" y="[\d.]+" width="[\d.]+" height="16" rx="3" fill="#[0-9a-f]{6}"\/><text x="10" y="[\d.]+" font-size="12" fill="#[0-9a-f]{6}" font-weight="600">Entry 47,120</)
  // Its hollow dot still marks the candle it starts on; nothing fills a zone.
  expect(svg).toMatch(/r="3" fill="#[0-9a-f]{6}" stroke="#[0-9a-f]{6}" stroke-width="1\.3"\/>/)
  expect(svg).not.toMatch(/fill-opacity="\.1[26]"\/>/)
})

test('a plan beside the open position at near the same prices: "Plan entry", and no tag covers another, wide or narrow', () => {
  const m = plan(47120, 45235, 49005, climb[30]?.t)
  const position = { side: 'long' as const, entry: 47180, stops: [45300], takes: [49060], liquidation: 41200, from: climb[35]?.t ?? null }
  for (const width of [720, 480, 400])
    for (const theme of ['dark', 'light'] as const) {
      const svg = deskSvg({ candles: climb, cursor: 0, fan: null, marks: [m], position, theme, width, live: true }, '1h', 'BTC', null)
      expect(svg).toContain('>Entry 47,180<')
      if (width < 480) {
        // Under 480 px (1.5.5) the position's entry is the one label in the plot; every other price is on the price scale.
        for (const p of ['47,120', '45,300', '49,060', '45,235', '49,005']) expect(svg).toContain(`>${p}<`)
        expect(svg).not.toMatch(/>(Plan entry|Your stop|Stop|Take profit|Your take profit) /)
      } else {
        expect(svg).toContain('>Plan entry 47,120<')
        expect(svg).toContain('>Your stop 45,300<')
        expect(svg).toMatch(/>Stop 45,235( · −4\.0%)?</)
      }
      const boxes = tagRects(svg)
      expect(boxes.length).toBeGreaterThanOrEqual(7)
      for (const [i, a] of boxes.entries())
        for (const b of boxes.slice(i + 1)) {
          expect(a.x < b.x + b.w && b.x < a.x + a.w && Math.abs(a.y - b.y) < 16).toBe(false)
        }
    }
  const cols = 100
  const term = (marks: Mark[]) => {
    const cells = deskCells({ candles: climb, cursor: 0, fan: null, marks, position }, cols, 24)
    return Array.from({ length: 24 }, (_, y) => cells.slice(y * cols, (y + 1) * cols).map(x => String.fromCodePoint(x[0])).join('')).join('\n')
  }
  // The open position keeps every word it has alone; the plan's take the room left.
  const alone = term([])
  const both = term([m])
  for (const w of ['Entry 47,180', 'Your take profit 49,060', 'Your stop 45,300', 'Liquidation 41,200']) if (alone.includes(w)) expect(both).toContain(w)
  for (const w of ['Entry 47,180', 'Your take profit 49,060', 'Plan entry 47,120', 'Take profit 49,005', 'Stop 45,235']) expect(both).toContain(w)
  // On one row with the open position's words: a dim dot between, all the plan's rows in the same short or whole words.
  const near = deskCells({ candles: climb, cursor: 0, fan: null, marks: [m], position: { ...position, entry: 47125, takes: [49010] } }, cols, 24)
  const nearRows = Array.from({ length: 24 }, (_, y) => near.slice(y * cols, (y + 1) * cols).map(x => String.fromCodePoint(x[0])).join(''))
  expect(nearRows.some(r => /Take profit 49,005( · \+4\.0%)? · Your take profit 49,010/.test(r))).toBe(true)
  const isShort = nearRows.some(r => /Take profit 49,005(?! ·)/.test(r))
  expect(nearRows.some(r => (isShort ? /Stop 45,235(?! · −)/ : /Stop 45,235 · −4\.0%/).test(r))).toBe(true)
})

/** BTC 1h candles around 47,120 for the engine, as the API sends them. */
function nearPlan(count = 60, end = NOW): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, k) => {
    const t = end - (count - k) * HOUR
    return { t, T: t + HOUR - 1, s: 'BTC', i: '1h', o: '47100.0', c: '47120.0', h: '47200.0', l: '47000.0', v: '1.0', n: 10 }
  })
}

test('/lab-mark plan draws it, says it in the spec\'s words with the Next line, lists it and keeps it', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => nearPlan() })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const r = (await $.command.run(typed('lab-mark', 'plan 47120 stop 45235 take 49005'))).text ?? ''
  expect(r).toBe(
    'Plan drawn on BTC: long from 47,120. Stop 45,235, 4.0% below. Take profit 49,005, 4.0% above: 1.0 times as far as the stop. Just a drawing: a trade closes with an order resting on your exchange.\nThe desk can tell you when price gets to your stop, while Claude Code is open.\nNext: /lab-alert 45235',
  )
  expect((await $.command.run(typed('lab-mark', 'plan 47120 stop 45235 take 46000'))).text).toContain(PLAN_FORM)
  // Drawn at 12:00: nothing counts until a candle opens from then on.
  expect((await $.command.run(typed('lab-mark', ''))).text).toMatch(/BTC marks: plan \(just a drawing\) long from 47,120, stop 45,235, take profit 49,005, from 2026-11-16 12:00: Counts from the next candle\./)
  // The form's example stands at the price of the coin on the chart (47,120 here).
  expect((await $.command.run(typed('lab-mark', 'help'))).text).toContain('Plan, just a drawing: /lab-mark plan 47100 stop 45700 take 49900 (long: the stop under the entry; short: over it).')
  // Drawn from the last candle shown, and the moment it was drawn kept with it.
  expect(rowsIn(store.get('marks'))).toEqual([{ coin: 'BTC', kind: 'plan', price: 47120, stop: 45235, take: 49005, t: NOW - HOUR, label: 'plan', at: NOW }])
  expect(r).not.toMatch(BANNED)
})

test('Claude\'s chart tool draws a plan, passes on its words, names a bad one, and chart_read says how it went', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => nearPlan() })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  // A saved plan comes back next session.
  store.set('marks', [{ coin: 'ETH', kind: 'plan', price: 3000, stop: 2900, take: 3300, t: NOW - 2 * HOUR, label: 'plan' }])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'btc', marks: [{ kind: 'plan', price: 47120, stop: 49005, take: 45235 }, { kind: 'plan', price: 47120, stop: 45235, take: 46000 }] })
  const text = String(r.result ?? r.deny)
  expect(text).toContain('Plan drawn on BTC: short from 47,120. Stop 49,005, 4.0% above. Take profit 45,235, 4.0% below: 1.0 times as far as the stop. Just a drawing: a trade closes with an order resting on your exchange.')
  expect(text).toMatch(/1 mark\(s\) skipped: a plan needs price \(the entry\), stop and take on either side of it/)
  expect(text).toMatch(/Marks: plan \(just a drawing\) short from 47,120, stop 49,005, take profit 45,235, from 2026-11-16 12:00: Counts from the next candle\./)
  expect(text).not.toMatch(BANNED)
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })).result ?? '')
  expect(read).toMatch(/plan \(just a drawing\) short from 47,120/)
  expect((store.get('marks') as Mark[]).filter(m => m.kind === 'plan')).toHaveLength(2)
})
