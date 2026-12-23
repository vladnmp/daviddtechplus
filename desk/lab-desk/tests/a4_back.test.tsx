// 1.5.6 A4: the desktop return line takes one row (the right short form for the pane's width, cut at its end only if a
// font runs wide) and the pane keeps exactly one line of room for it: 30 px with the line, 0 without. The terminal is
// as it was. And the footer: while alerts wait and the desk is not checking them, it says since when.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { fitLine } from '../hooks/draw'
import { sinceForms } from '../hooks/nav'
import { CHART_TOOL_NAME } from '../hooks/register'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import type { WorldOptions } from './fixtures'

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map(Object.entries(start))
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

const H = 3_600_000
const DESKTOP = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const BANNED = /\b(buy|sell|signals?|targets?|edge)\b|expected move/i
/** The pane's columns for a width in px (the pane draws at max(300, round(columns * 7.7)) px). */
const colsOf = (px: number) => Math.round(px / 7.7)
const pxOf = (columns: number) => Math.max(300, Math.round(columns * 7.7))

/** The longest return line the desk says without the Workshop: alerts that came true and a test with its try count. */
const FULL = 'Since last time: 2 alerts came true · last test BTC 1h: rsi < 35 hold 24 stop 2% take profit 3% (3 tries there so far).'
const SHORT = 'Since last time: 2 alerts came true · 3 tries on BTC 1h.'
const SHORTER = 'Since last time: 2 alerts · 3 tries on BTC 1h.'
const TRIES = 'Since last time: 3 tries on BTC 1h.'
const VISIT = {
  tourStep: 0,
  lastVisit: { at: NOW - 2 * H, coin: 'BTC', tf: '1h', test: 'rsi < 35 hold 24 stop 2% take profit 3%', testOn: 'BTC 1h' },
  triesTotal: { 'BTC 1h': 3 },
  alertsSaid: [
    { text: 'BTC is above 61,000: now 61,002.', t: NOW - H },
    { text: 'SOL is below 170: now 169.', t: NOW - H / 2 },
  ],
}

type Found = { text?: string; props?: Record<string, unknown> }
type Pane = { find: (q: Record<string, unknown>) => Promise<Found | undefined>; unmount: () => Promise<void> }
const mountAt = async ($: Engine, surface: 'desktop' | 'terminal', columns: number, rows: number): Promise<Pane> =>
  (await $.ui.mount({ ...PANE, surface, props: { ...PANE.props, bodyColumns: columns, scroll: { offset: 0, bodyRows: rows } } })) as unknown as Pane
const backOf = (pane: Pane) => pane.find({ type: 'Text', text: /^Since last time: / })
const svgOf = async (pane: Pane) => (await pane.find({ type: 'Svg' }))?.props ?? {}
const footOf = async (pane: Pane) => (await pane.find({ type: 'Text', text: /^READ-ONLY/ }))?.text
/** The footer of a pane opened now, on a surface. */
async function footAt($: Engine, surface: 'desktop' | 'terminal' = 'desktop'): Promise<string> {
  const pane = await mountAt($, surface, surface === 'desktop' ? 100 : 120, 40)
  const text = (await footOf(pane)) ?? ''
  await pane.unmount()
  return text
}

async function back($: Engine, on: On, start: Record<string, unknown> = VISIT, surface: 'desktop' | 'terminal' = 'desktop') {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, start)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ ...DESKTOP, surface })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  return store
}

test('desktop: the return line is one row at 320, 400, 720 and 1400 px, in the longest form that fits, always with the try count', { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
  await back($, on)
  const want: [number, string][] = [
    [320, TRIES],
    [400, SHORTER],
    [720, SHORT],
    [1400, FULL],
  ]
  for (const [px, line] of want) {
    const pane = await mountAt($, 'desktop', colsOf(px), 60)
    const text = await backOf(pane)
    expect(text?.text).toBe(line)
    // One row: the words fit the row at the desk's own 7.2 px a character, and a wider font cuts the end, never wraps.
    expect(text?.props?.wrap).toBe('truncate-end')
    expect(text?.props?.dimColor).toBe(true)
    expect((text?.text ?? '').length * 7.2).toBeLessThanOrEqual(pxOf(colsOf(px)))
    expect(text?.text).toMatch(/\b3 tries\b/)
    expect(text?.text).not.toMatch(BANNED)
    // The picture stays under the size gate.
    expect(String((await svgOf(pane)).source ?? '').length).toBeLessThanOrEqual(110_000)
    await pane.unmount()
  }
})

test('desktop: the pane keeps 30 px for the return line at every width, and nothing once the line is gone', { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
  await back($, on)
  const widths = [320, 400, 720, 1400]
  const heightAt = async (px: number) => {
    const pane = await mountAt($, 'desktop', colsOf(px), 60)
    const h = { height: Number((await svgOf(pane)).height), hasLine: !!(await backOf(pane)) }
    await pane.unmount()
    return h
  }
  const withLine: number[] = []
  for (const px of widths) {
    const h = await heightAt(px)
    expect(h.hasLine).toBe(true)
    // Well above the chart's least height, so a row given back shows as px.
    expect(h.height).toBeGreaterThan(400)
    withLine.push(h.height)
  }
  // The member's AI takes the line off (the card's Close does the same): the chart gets the row back.
  const r = String((await $.tool.call({ tool: CHART_TOOL_NAME, tour: 'off' } as never)).result ?? '')
  expect(r).toContain('The pane\'s "Since last time" line is closed')
  for (const [i, px] of widths.entries()) {
    const h = await heightAt(px)
    expect(h.hasLine).toBe(false)
    // One line of 20 px and one gap of 10 px, whatever the width and however long the words.
    expect(h.height - (withLine[i] ?? 0)).toBe(30)
  }
})

test('desktop: a line with nothing to shorten is shown whole; a line with no test keeps its own short forms', { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
  await back($, on, { ...VISIT, lastVisit: { at: NOW - 2 * H, coin: 'BTC', tf: '1h' }, triesTotal: {} })
  for (const [px, line] of [
    [320, 'Since last time: 2 alerts came true.'],
    [1400, 'Since last time: 2 alerts came true.'],
  ] as const) {
    const pane = await mountAt($, 'desktop', colsOf(px), 60)
    expect((await backOf(pane))?.text).toBe(line)
    await pane.unmount()
  }
})

test('terminal: the return line at 60, 80 and 120 columns is as it was', { timeoutMs: 120_000 }, async ($, on) => {
  await back($, on, VISIT, 'terminal')
  for (const [cols, line] of [
    [60, SHORT],
    [80, SHORT],
    [120, FULL],
  ] as const) {
    const pane = await mountAt($, 'terminal', cols, 40)
    const text = await backOf(pane)
    expect(text?.text).toBe(line)
    expect(text?.text).toBe(fitLine(cols, sinceForms(FULL)))
    expect(text?.props?.wrap).toBe('truncate-end')
    await pane.unmount()
  }
})

test('desktop footer: alerts that wait and are not checked say since when; the first good check takes the words away', { options: { forecast: 'off' }, timeoutMs: 120_000 }, async ($, on) => {
  const o: WorldOptions = { now: () => clock.now() }
  const w = engine(on, o)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(DESKTOP)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const p = Math.round(w.price('BTC'))
  await $.command.run(typed('lab-alert', `BTC above ${p + 5000}`))
  for (let k = 0; k < 4; k++) await clock.advance(30_000)
  expect(await footAt($)).toMatch(/^READ-ONLY\. Prices from Hyperliquid, updated 12:0\d UTC\. 1 alert waiting\.$/)
  // One or two missed checks say nothing yet; the third does, with the time of the last good check.
  o.isFetchDown = true
  await clock.advance(30_000)
  await clock.advance(30_000)
  expect(await footAt($)).toMatch(/ 1 alert waiting\.$/)
  await clock.advance(30_000)
  const foot = await footAt($)
  expect(foot).toMatch(/^READ-ONLY\. Prices from Hyperliquid, updated 12:0\d UTC\. 1 alert waiting, not checked since 12:02 UTC\.$/)
  expect(foot).not.toMatch(BANNED)
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · Alerts not checked since 12:02 UTC/)
  // The terminal's foot line is as it was: the status line under the prompt carries the words there.
  expect(await footAt($, 'terminal')).not.toMatch(/not checked|waiting/)
  // The first good check takes the words away.
  o.isFetchDown = false
  await clock.advance(30_000)
  expect(await footAt($)).toMatch(/^READ-ONLY\. Prices from Hyperliquid, updated 12:0\d UTC\. 1 alert waiting\.$/)
  await $.command.run(typed('lab-alert', `BTC below ${p - 5000}`))
  expect(await footAt($)).toMatch(/ 2 alerts waiting\.$/)
  // Not checked again, then no alert left: no words about alerts at all.
  o.isFetchDown = true
  for (let k = 0; k < 3; k++) await clock.advance(30_000)
  expect(await footAt($)).toMatch(/ 2 alerts waiting, not checked since 12:0\d UTC\.$/)
  await $.command.run(typed('lab-alert', 'clear'))
  expect(await footAt($)).not.toMatch(/not checked|waiting/)
})
