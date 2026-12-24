// Claude sees the whole screen: chart_read (and the chart tool) say the DaviddTech+ range in the words under the
// chart, or why none is drawn, and the readings come with their numbers.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { fmtPrice } from '../hooks/data'
import { MISSING_LINES, SOURCE_LINE } from '../hooks/forecast'
import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { BRIEF_FIXTURE, NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import type { WorldOptions } from './fixtures'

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

const BANNED = /\b(buy|sell|signals?|targets?|edge)\b|expected move/i
const TOOL = 'mcp__claude_ai_DaviddTech___analyze_asset'
const OK = { content: [{ type: 'text' as const, text: '# BTC/USD brief' }], isError: false, structuredContent: BRIEF_FIXTURE }

function setup(on: On, opts: WorldOptions = {}) {
  const w = engine(on, { candles: () => candlesFixture(120), ...opts })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  return w
}

/** The report's DaviddTech+ range lines (there is one at most). */
const rangeOf = (text: string) => text.split('\n').filter(l => l.startsWith('DaviddTech+ forecast range'))
const readText = async ($: Engine, candles = 1) => String((await $.tool.call({ tool: READ_TOOL_NAME, candles } as never)).result ?? '')

test('chart_read says the DaviddTech+ range in the very words under the chart, and ends with its source', { timeoutMs: 20000 }, async ($, on) => {
  const w = setup(on, { tools: ['Bash', TOOL], mcp: server => (server === 'claude_ai_DaviddTech_' ? OK : null) })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const asked = w.mcpCalls.length
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const shownA = (await term.find({ type: 'Text', text: /^80% range/ }))?.text ?? ''
  const shownB = (await term.find({ type: 'Text', text: /^Darker shade/ }))?.text ?? ''
  await term.unmount()
  expect(shownA).toMatch(/^80% range [\d,]+ to [\d,]+ \(5 days\)$/)
  expect(shownB).toMatch(/^Darker shade: 50% range /)
  const lines = rangeOf(await readText($))
  expect(lines).toHaveLength(1)
  const line = lines[0] ?? ''
  expect(line.startsWith('DaviddTech+ forecast range on the chart (the shaded band right of the last candle, asked 2026-11-16 12:00 UTC): ')).toBe(true)
  expect(line).toContain(` ${shownA} `)
  expect(line).toContain(` ${shownB}. These are the words under the chart: use them when you explain the band, and end with: `)
  expect(line.endsWith(SOURCE_LINE)).toBe(true)
  expect(line).not.toMatch(BANNED)
  // Reading the range never asks DaviddTech+ again (a guest's requests are few).
  expect(w.mcpCalls.length).toBe(asked)
  // The chart tool shares the report: the same line.
  const viaChart = String((await $.tool.call({ tool: CHART_TOOL_NAME, add: ['ema 50'] })).result ?? '')
  expect(rangeOf(viaChart)).toEqual(lines)
  expect(w.mcpCalls.length).toBe(asked)
})

test('a brief with no reference price starts the band at the last close, as the pane does: the same numbers', { timeoutMs: 20000 }, async ($, on) => {
  // With no reference price the band's prices hang on the last price the pane passes (the last close, not the
  // market price), so chart_read must use that same price to say the same numbers.
  const noRef = { ...OK, structuredContent: { ...BRIEF_FIXTURE, data: { ...BRIEF_FIXTURE.data, reference_price: null } } }
  setup(on, { tools: [TOOL], mcp: () => noRef })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const shownA = (await term.find({ type: 'Text', text: /^80% range/ }))?.text ?? ''
  const shownB = (await term.find({ type: 'Text', text: /^Darker shade/ }))?.text ?? ''
  await term.unmount()
  expect(shownA).toMatch(/^80% range [\d,]+ to [\d,]+ \(5 days\)$/)
  expect(shownB).toMatch(/from the latest price$/)
  const line = rangeOf(await readText($))[0] ?? ''
  expect(line).toContain(` ${shownA} ${shownB}. These are the words under the chart`)
})

test('a terminal-only session still hears the range (the terminal pane draws it), with no readings line', { timeoutMs: 20000 }, async ($, on) => {
  setup(on, { tools: [TOOL], mcp: () => OK })
  on('session.surfaces', () => ({ value: ['terminal'] }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = await readText($)
  expect(text).not.toMatch(/Readings over the chart/)
  expect(rangeOf(text)).toHaveLength(1)
  expect(rangeOf(text)[0]).toMatch(/^DaviddTech\+ forecast range on the chart .+: 80% range /)
})

test('a guest range waiting for its press: the pane\'s own note, and no range numbers', { timeoutMs: 20000 }, async ($, on) => {
  setup(on, { tools: [TOOL], mcp: () => OK, usage: { tier: 'guest', remaining_today: 3, daily_limit: 5 } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const note = (await term.find({ type: 'Text', text: /^Guest account/ }))?.text ?? ''
  await term.unmount()
  expect(note).toBe('Guest account: the DaviddTech+ forecast range uses 1 daily request (3 of 5 left today).')
  const text = await readText($)
  expect(rangeOf(text)).toEqual([`DaviddTech+ forecast range: not drawn. The pane says: ${note}`])
  expect(text).not.toMatch(/80% range|Darker shade|50% range/)
  expect(text).not.toContain(SOURCE_LINE)
})

test('a DaviddTech+ error: the pane\'s own note, and no range numbers', { timeoutMs: 20000 }, async ($, on) => {
  setup(on, { tools: [TOOL], mcp: () => ({ content: [{ type: 'text', text: 'Unknown symbol BTC/USD.\nTry later.' }], isError: true }) })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const note = (await term.find({ type: 'Text', text: /^DaviddTech\+ has no forecast range/ }))?.text ?? ''
  await term.unmount()
  expect(note).toBe('DaviddTech+ has no forecast range for BTC/USD right now: Unknown symbol BTC/USD.')
  const text = await readText($)
  expect(rangeOf(text)).toEqual([`DaviddTech+ forecast range: not drawn. The pane says: ${note}`])
  expect(text).not.toMatch(/80% range|Darker shade|50% range/)
})

test('no DaviddTech+ connector: chart_read says none is drawn and how to add it', { timeoutMs: 20000 }, async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = await readText($)
  expect(rangeOf(text)).toEqual([`DaviddTech+ forecast range: not connected, so none is drawn. ${MISSING_LINES.join(' ')}`])
  expect(text).not.toMatch(/80% range/)
})

test('forecast off: no range line at all', { timeoutMs: 20000, options: { forecast: 'off' } }, async ($, on) => {
  setup(on, { tools: [TOOL], mcp: () => OK })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(rangeOf(await readText($))).toEqual([])
})

test('in bar replay the range (made at today\'s price) is not said, as the pane leaves it off; live again, it is back', { timeoutMs: 20000 }, async ($, on) => {
  setup(on, { tools: [TOOL], mcp: () => OK })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(rangeOf(await readText($))).toHaveLength(1)
  await $.command.run(typed('lab-chart', 'replay 40'))
  const text = await readText($)
  expect(text).toMatch(/Bar replay is on/)
  expect(text).not.toMatch(/DaviddTech\+ (?:forecast )?range|80% range/)
  const step = String((await $.tool.call({ tool: CHART_TOOL_NAME, replay: 'next' })).result ?? '')
  expect(step).not.toMatch(/DaviddTech\+ (?:forecast )?range|80% range/)
  await $.command.run(typed('lab-chart', 'replay off'))
  expect(rangeOf(await readText($))).toHaveLength(1)
})

test('after a switch of coin, the old coin\'s range is never said for the new one', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  // ETH's analyze_asset answers after 25 s, so BTC's range is still held while the chart shows ETH.
  const slowOn = ((name: string, ...rest: unknown[]) => {
    if (name !== 'mcp.call') return (on as (...a: unknown[]) => unknown)(name, ...rest)
    const h = rest[rest.length - 1] as (...a: unknown[]) => unknown
    return (on as (...a: unknown[]) => unknown)(name, ...rest.slice(0, -1), async ($$: unknown, e: { tool: string; args?: Record<string, unknown> }, next: unknown) => {
      if (e.tool === 'analyze_asset' && e.args?.symbol === 'ETH/USD') await clock.sleep(25_000)
      return h($$, e, next)
    })
  }) as unknown as On
  engine(slowOn, { candles: () => candlesFixture(120), tools: [TOOL], mcp: () => OK })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(rangeOf(await readText($))).toHaveLength(1)
  const p = $.command.run(typed('lab-chart', 'ETH 1h'))
  await clock.settle()
  await clock.advance(3_000)
  await p
  const text = await readText($)
  expect(text).toMatch(/^Chart: ETH 1h/m)
  expect(rangeOf(text)).toEqual([])
  // Once ETH's own range arrives, it is said.
  await clock.advance(30_000)
  await clock.settle()
  expect(rangeOf(await readText($))).toHaveLength(1)
})

test('the readings line gives its numbers: the average now and 10 candles ago, the low and high of the last 50 candles', { timeoutMs: 20000 }, async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-ind', 'ema 50'))
  const text = await readText($, 50)
  const line = text.split('\n').find(l => l.startsWith('Readings over the chart in the desktop pane')) ?? ''
  const head = text.split('\n').find(l => l.startsWith('time_utc,'))
  expect(head).toBe('time_utc,open,high,low,close,volume,EMA 50')
  const rows = text
    .split('\n')
    .filter(l => /^\d{4}-\d\d-\d\dT/.test(l))
    .map(l => l.split(',').map(Number))
  expect(rows).toHaveLength(50)
  const lo = Math.min(...rows.map(r => r[3] ?? NaN))
  const hi = Math.max(...rows.map(r => r[2] ?? NaN))
  expect(line).toContain(`of the last 50 candles (last 50 candles: low ${fmtPrice(lo)}, high ${fmtPrice(hi)})`)
  // The average is the chart's own EMA 50: its value at the last candle and 10 candles before.
  const emaNow = rows.at(-1)?.[6] ?? NaN
  const emaThen = rows.at(-11)?.[6] ?? NaN
  expect(line).toContain(` (average ${fmtPrice(emaNow)} now, ${fmtPrice(emaThen)} ten candles ago) · Mood `)
  // Mood keeps its words alone.
  const mood = line.split(' · ').find(s => s.startsWith('Mood ')) ?? ''
  expect(mood).toMatch(/^Mood [A-Za-z ]+ \(RSI \d+\), because RSI [^()]+$/)
  expect(line).toMatch(/When you explain the chart, use these same words\.$/)
  expect(line).not.toMatch(BANNED)
})
