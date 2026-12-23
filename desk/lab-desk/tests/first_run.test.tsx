// The first minutes on the desk: what a beginner sees before and around the first chart. A busy or silent Hyperliquid
// says when the chart tries again and offers Try again, the wait keeps the chart's own height so nothing jumps, and
// with no wallet set one muted line says where their own position would show.

import { expect, mock, test } from 'claude-code/testing'

import { WALLET_LINE, chartTrouble } from '../hooks/register'
import { NOW, PANE, engine, typed } from './fixtures'

const BANNED = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i
const WALLET = '0x12ab000000000000000000000000000000009f3c'

test('the words for a chart with no candles: busy, not answering, unreachable, or a coin with none', () => {
  const said = [
    chartTrouble('Hyperliquid answered 429', 30_000, false),
    chartTrouble('Hyperliquid answered 429', 60_000, true),
    chartTrouble('Hyperliquid answered 503', 30_000, false),
    chartTrouble('fetch failed', 15_000, true),
    chartTrouble('Hyperliquid sent no candles for FOO. Pick another coin from the Coin menu.', 30_000, false),
    chartTrouble('Hyperliquid sent no candles for FOO. Pick another coin from the Coin menu.', 30_000, true),
  ]
  expect(said).toEqual([
    'Hyperliquid is busy. The chart tries again in 30 s.',
    'Hyperliquid is busy. The chart tries again in 60 s.',
    'Hyperliquid did not answer (error 503). The chart tries again in 30 s.',
    'Could not reach Hyperliquid (fetch failed). Check the internet connection. The chart tries again in 15 s.',
    'Hyperliquid sent no candles for FOO. Pick another coin from the Coin menu.',
    // The terminal pane has no Coin menu: it names the command instead.
    'Hyperliquid sent no candles for FOO. Pick another coin with /lab-chart BTC.',
  ])
  expect(WALLET_LINE).toBe('See your own position here: /lab-trades 0x…')
  for (const s of [...said, WALLET_LINE]) expect(s).not.toMatch(BANNED)
})

test('terminal: the wait holds the chart\'s rows; a busy Hyperliquid says so in plain words with Try again, which loads it', { timeoutMs: 20000 }, async ($, on) => {
  let status: number | undefined
  let isSlow = true
  const clock = mock.clock(on, { now: NOW })
  const w = engine(on, { candleStatus: (_, iv) => (iv === '4h' ? status : undefined), delay: body => (body.includes('"interval":"4h"') && isSlow ? clock.sleep(5_000) : undefined) })
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const rows = Number((await ui.find({ type: 'Raster' }))?.props?.rows)
  expect(rows).toBeGreaterThan(10)
  // Loading: the words where the chart goes, as tall as the chart and its time axis, no button.
  await ui.press({ key: 'iv-4h' })
  await ui.unmount()
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^Loading candles/ }))?.text).toBe('Loading candles…')
  expect((await ui.find({ key: 'chart-wait' }))?.props?.height).toBe(rows + 1)
  expect(await ui.find({ key: 'retry' })).toBeUndefined()
  await ui.unmount()
  await clock.advance(5_000)
  isSlow = false
  // Busy (429): never "Could not load candles", the raw status or a stuck screen.
  status = 429
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'iv-1h' })
  await ui.press({ key: 'iv-4h' })
  await clock.settle()
  await ui.unmount()
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Hyperliquid/ }))?.text).toBe('Hyperliquid is busy. The chart tries again in 60 s.')
  expect(await ui.find({ type: 'Text', text: /Could not load candles|answered 429/ })).toBeUndefined()
  expect((await ui.find({ key: 'chart-wait' }))?.props?.height).toBe(rows + 1)
  // Try again asks once more, and the candles come.
  status = undefined
  const before = w.requests.filter(b => b.includes('"interval":"4h"')).length
  await ui.press({ key: 'retry' })
  await clock.settle()
  expect(w.requests.filter(b => b.includes('"interval":"4h"')).length).toBe(before + 1)
  await ui.unmount()
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(Number((await ui.find({ type: 'Raster' }))?.props?.rows)).toBe(rows)
  expect(await ui.find({ key: 'chart-wait' })).toBeUndefined()
  await ui.unmount()
})

test('desktop: the wait is the chart\'s own skeleton filling its room, its words centred in it, and Try again over it', { timeoutMs: 20000 }, async ($, on) => {
  let status: number | undefined
  engine(on, { candleStatus: (_, iv) => (iv === '4h' ? status : undefined) })
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 4h'))
  let ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const height = Number((await ui.find({ type: 'Svg' }))?.props?.height)
  expect(height).toBeGreaterThan(200)
  const chartW = /viewBox="0 0 ([\d.]+) /.exec(String((await ui.find({ type: 'Svg' }))?.props?.source))?.[1]
  await ui.unmount()
  status = 429
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await term.press({ key: 'iv-1h' })
  await clock.settle()
  await term.press({ key: 'iv-4h' })
  await clock.settle()
  await term.unmount()
  ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // The frame takes the room the chart takes, and the room of the readings and bar that come with the candles, so the
  // footer stays where it is.
  const wait = await ui.find({ type: 'Svg' })
  const waitH = Number(wait?.props?.height)
  expect(waitH).toBeGreaterThanOrEqual(height)
  // 1.5.5: the picture's skeleton (skeletonSvg): the chart's frame and grid, as wide and tall, with the words drawn in
  // it, said once (no line of words laid over it).
  const source = String(wait?.props?.source)
  expect(source).toStartWith(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${chartW} ${waitH}" width="100%" height="100%"`)
  expect(source).toContain('<path d="M0 ')
  expect(source.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).toBe('Hyperliquid is busy. The chart tries again in 60 s.')
  expect(wait?.props?.alt).toBe('Hyperliquid is busy. The chart tries again in 60 s.')
  expect(await ui.find({ type: 'Text', text: /Hyperliquid is busy/ })).toBeUndefined()
  expect(await ui.find({ key: 'retry' })).toBeDefined()
  status = undefined
  await ui.press({ key: 'retry' })
  await clock.settle()
  await ui.unmount()
  ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(String((await ui.find({ type: 'Svg' }))?.props?.source)).toContain('<path')
  expect(await ui.find({ key: 'retry' })).toBeUndefined()
  await ui.unmount()
})

test('no wallet set: one muted line says where the position would show; a set wallet, practice or a cramped terminal leave it out', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const line = await ui.find({ type: 'Text', text: /^See your own position/ })
    expect(line?.text).toBe(WALLET_LINE)
    expect(line?.props?.dimColor).toBe(true)
    expect(await ui.findAll({ type: 'Text', text: /See your own position/ })).toHaveLength(1)
    await ui.unmount()
  }
  // A cramped terminal keeps the chart's rows: the line steps aside with the set chips.
  const cramped = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, scroll: { offset: 0, bodyRows: 20 } } })
  expect(await cramped.find({ type: 'Text', text: /^See your own position/ })).toBeUndefined()
  await cramped.unmount()
  // Practice: about the past, so no line about the position now.
  await $.command.run(typed('lab-chart', 'replay 100'))
  const practice = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await practice.find({ type: 'Text', text: /^See your own position/ })).toBeUndefined()
  await practice.unmount()
  await $.command.run(typed('lab-chart', 'replay off'))
  await $.command.run(typed('lab-trades', WALLET))
  await clock.advance(31_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /^See your own position/ })).toBeUndefined()
    await ui.unmount()
  }
})
