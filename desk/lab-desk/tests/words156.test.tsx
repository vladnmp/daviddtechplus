// 1.5.6, B2: honest words about what closes a trade. A plan and an alert close nothing; only orders resting on the
// member's exchange do, and the desk tells only while Claude Code is open. Each new reply has one bare Next (or none),
// and the plan reply's Next, run as typed, sets a price alert at the stop with no note.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { COMMANDS, commandHelp, helpAll, hintOf } from '../hooks/help'
import { planWords } from '../hooks/marks'
import { CHART_TOOL_NAME } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import type { Candle, Mark } from '../types'
import { NOW, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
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

// The banned-word check of tests/position.test.tsx.
const BANNED = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i
const TAIL = 'A drawing only. Only orders resting on your exchange close a trade.'
const TOLD = 'The desk tells you once when it gets there, while Claude Code is open. A price reached while it was closed is told at the next open.'
const PLAN_SAYS = 'The desk can tell you when price gets to your stop, while Claude Code is open.'
/** The whole text after the reply's last "Next: ". */
const nextTail = (t: string) => t.slice(t.lastIndexOf('Next: ') + 6)

test('the plan words end on what closes a trade, long or short, and never on the old line', () => {
  const flat: Candle[] = [{ t: NOW - 3_600_000, o: 47100, h: 47200, l: 47000, c: 47120, v: 1 }]
  const long: Mark = { coin: 'BTC', kind: 'plan', price: 47120, stop: 45235, take: 49005, t: flat[0]?.t, label: 'plan' }
  const short: Mark = { ...long, stop: 49005, take: 45235 }
  for (const m of [long, short]) {
    const said = planWords(m, 'BTC', flat)
    expect(said.endsWith(` ${TAIL}`)).toBe(true)
    expect(said).not.toMatch(/places no orders/)
    expect(said).not.toMatch(BANNED)
  }
})

test('the plan reply: two last lines, a bare Next that sets a price alert at the stop with an empty note when run as typed', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const r = (await $.command.run(typed('lab-mark', 'plan 47120 stop 45235 take 49005'))).text ?? ''
  const lines = r.split('\n')
  expect(lines).toHaveLength(3)
  expect(lines[0]?.endsWith(` ${TAIL}`)).toBe(true)
  expect(lines[1]).toBe(PLAN_SAYS)
  expect(lines[2]).toBe('Next: /lab-alert 45235')
  expect(r.split('Next: ')).toHaveLength(2)
  expect(nextSuggestion(r)).toBe('/lab-alert 45235')
  expect(nextSuggestion(r)).toBe(nextTail(r))
  expect(r).not.toMatch(BANNED)
  expect(r).not.toMatch(/tells you when price gets there|places no orders/)
  // Run back as typed: one price alert at the stop, no note.
  const cmd = /^\/(lab-alert) (.+)$/.exec(nextTail(r))
  expect(cmd?.[1]).toBe('lab-alert')
  const set = (await $.command.run(typed('lab-alert', cmd?.[2] ?? ''))).text ?? ''
  expect(set).toMatch(/^Alert set: BTC (above|below) 45,235\. /)
  const alerts = store.get('alerts') as { coin: string; price: number; note?: string }[]
  expect(alerts).toHaveLength(1)
  expect(alerts[0]).toMatchObject({ coin: 'BTC', price: 45235 })
  expect(alerts[0]?.note ?? '').toBe('')
  // A stop with decimals keeps them in the Next, and the 12-marks note stays before the new line.
  const dec = (await $.command.run(typed('lab-mark', 'plan 47120 stop 45235.5 take 49005'))).text ?? ''
  expect(dec.split('\n').slice(1)).toEqual([PLAN_SAYS, 'Next: /lab-alert 45235.5'])
})

test('a price alert set, typed or by the tool, says once, while Claude Code is open, and what happens while it was closed', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const p = Math.round(w.price('BTC'))
  const typedSet = (await $.command.run(typed('lab-alert', `BTC above ${p + 500}`))).text ?? ''
  expect(typedSet.endsWith(`. ${TOLD} /lab-alert lists them.`)).toBe(true)
  // By a price, and by "price above …" in a condition's place: the two tool notes.
  const byPrice = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', alerts: [{ price: p + 900 }] } as never)).result ?? '')
  expect(byPrice.split(TOLD)).toHaveLength(2)
  const byWhen = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', alerts: [{ when: `price above ${p + 1200}` }] } as never)).result ?? '')
  expect(byWhen.split(TOLD)).toHaveLength(2)
  // In practice the typed reply keeps its lead and the same two facts.
  await $.command.run(typed('lab-chart', 'practice 20'))
  const waits = (await $.command.run(typed('lab-alert', `BTC above ${p + 1500}`))).text ?? ''
  expect(waits).toContain('It waits while you practise; once the chart is live again, the desk tells you once when it gets there, while Claude Code is open. A price reached while it was closed is told at the next open.')
  for (const t of [typedSet, byPrice, byWhen, waits]) {
    expect(t).not.toMatch(/also if it got there|Told once/)
    expect(t).not.toMatch(BANNED)
  }
})

test('a forming alert is checked about once a minute, live and in practice; a price alert keeps every 30 s', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  let alertsWords = ''
  on('tool.register', (_, e) => {
    if (e.name === 'chart') alertsWords = String((e as unknown as { inputSchema: { properties: { alerts: { description: string } } } }).inputSchema.properties.alerts.description)
    return { value: { tool: `mcp__lab-desk__${e.name}` } }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'SOL 1h'))
  const live = (await $.command.run(typed('lab-alert', 'SOL close > 500000 forming'))).text ?? ''
  expect(live).toMatch(/^Alert set: SOL when close > 500000 on 1h · on the forming candle\. Now [\d,.]+ vs 500,000\. Checked about once a minute while Claude Code is open; the forming candle can change before its close\. The desk tells you once\./)
  await $.command.run(typed('lab-chart', 'practice 20'))
  const waits = (await $.command.run(typed('lab-alert', 'SOL close > 600000 forming'))).text ?? ''
  expect(waits).toContain('It waits while you practise and is checked about once a minute once the chart is live again; the desk tells you once.')
  for (const t of [live, waits]) {
    expect(t).not.toMatch(/every 30 s/)
    expect(t).not.toMatch(BANNED)
  }
  // The tool's alerts field: price alerts every 30 s (true), and the two halves of "while it was closed".
  expect(alertsWords).toContain('checked every 30 s, or condition alerts')
  expect(alertsWords).toContain('(a price reached while it was closed is told at the next open; a condition that came and went is not); up to 10.')
  expect(alertsWords).not.toMatch(BANNED)
})

test('help: /lab names tour next; /lab-test and /lab-trades name the 1.5.6 words, each with its unit', () => {
  expect(hintOf('lab')).toBe('[help | help all | tour | tour next | tour off | new]')
  const all = helpAll()
  expect(all).toContain('· /lab tour next: skip the tour step you are on')
  expect(all).toContain('· /lab-test ... fill live: also price the fills from the order book now')
  expect(all).toContain('· /lab-test ... fill live size 1000: the dollars a trade for live fills ($10,000 by default)')
  expect(all).toContain('· /lab-trades check: does your position match your plan: a fresh read of your position and resting orders')
  expect(all).toContain("· /lab-trades check size 0.25: with your plan's size in coins (0.25 BTC)")
  expect(all).toContain('· /lab-trades notice off: stop only the message that a position has no stop on Hyperliquid; notice on brings it back')
  expect(all).not.toMatch(BANNED)
  // Each command's own help keeps the Next it had.
  expect(commandHelp('lab-test')?.split('\n').at(-1)).toBe('Next: /lab-test rsi < 30 exit rsi > 50')
  expect(commandHelp('lab-trades')?.split('\n').at(-1)).toBe('Next: /lab-trades')
  for (const c of COMMANDS) expect(`${c.hint} ${c.what}`).not.toMatch(BANNED)
})
