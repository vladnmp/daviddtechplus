// Saved pictures say in words what they show: the chart file and its card carry a <title> and a <desc> (the pane's own
// description, deskAlt) right inside the root tag (after the chart file's window rule), written safe for XML. The pane's picture is left as it was, and in
// bar replay the words end at the replay point, as the pane's do.

import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { titledSvg } from '../hooks/register'
import { PANE, NOW, candlesFixture, engine, typed } from './fixtures'

function memFiles(on: On): Map<string, string> {
  const files = new Map<string, string>()
  const store = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('fs.write', (_, e) => (files.set(e.path.replaceAll('\\', '/'), e.text), { value: undefined }))
  return files
}

/** The chart file and the card of the last save. */
function saved(files: Map<string, string>): { svg: string; card: string } {
  const all = [...files.entries()]
  return { svg: all.filter(([k]) => /\d{4}\.svg$/.test(k)).at(-1)?.[1] ?? '', card: all.filter(([k]) => k.endsWith('_card.svg')).at(-1)?.[1] ?? '' }
}

const unxml = (s: string) => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
/** The title and desc right after the root tag (and the chart file's window rule), as read back. */
const words = (svg: string) => {
  const m = /^<svg [^>]*>(?:<style>@media [^<]*<\/style>)?<title>([^<]*)<\/title><desc>([^<]*)<\/desc>/.exec(svg)
  return m ? { title: unxml(m[1] ?? ''), desc: unxml(m[2] ?? '') } : null
}

test('the helper: first inside the root tag, & < > made safe, nothing else touched', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" style="x"><style>a</style><svg x="1"></svg></svg>'
  const out = titledSvg(svg, 'S&P 500 1h candle chart', 'a < b > c & d')
  expect(out).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" style="x"><title>S&amp;P 500 1h candle chart</title><desc>a &lt; b &gt; c &amp; d</desc><style>a</style><svg x="1"></svg></svg>')
  expect(out.replace(/<title>.*?<\/desc>/, '')).toBe(svg)
})

test('a save: the chart file and the card say the pane\'s own words; the pane\'s picture has no title or desc of its own', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(300) })
  mock.clock(on, { now: NOW })
  const files = memFiles(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-ind', 'ema 20, rsi'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const shown = (await pane.findAll({ type: 'Svg' })).at(-1)?.props as { source?: string; alt?: string } | undefined
  await $.command.run(typed('lab-chart', 'save'))
  const { svg, card } = saved(files)
  const alt = shown?.alt ?? ''
  expect(alt).toMatch(/^BTC 1h candle chart, last [\d,.]+, [+-−]?[\d.]+% over 24 hours, with EMA 20, RSI 14$/)
  expect(words(svg)).toEqual({ title: 'BTC 1h candle chart', desc: alt })
  expect(words(card)).toEqual({ title: 'BTC 1h candle chart', desc: alt })
  // Once each, at the top: the chart inside the card has none, the window style still follows.
  expect(svg.split('<desc>').length - 1).toBe(1)
  expect(card.split('<desc>').length - 1).toBe(1)
  expect(card).toMatch(/<svg x="24" y="84" [^>]*>(?!<title>)/)
  expect(svg).toMatch(/^<svg [^>]*><style>@media \(min-width:\d+px\)[^<]*<\/style><title>/)
  expect(card).toMatch(/^<svg [^>]*style="max-width:100%;height:auto"><title>/)
  // The card never grows (the chart's own hover may still ease, behind its reduced-motion rule).
  expect(card).not.toContain('@media (min-width')
  // The pane: as before, no words of its own inside the picture (its alt says them).
  expect(shown?.source ?? '').not.toMatch(/<desc>|^<svg [^>]*><title>/)
  // Looking back (the chart bar's Earlier): the saved words end where the pane's view ends, as its alt does.
  await pane.press({ key: 'earlier' })
  const before = String((await pane.findAll({ type: 'Svg' })).at(-1)?.props?.alt ?? '')
  expect(before).not.toBe(alt)
  files.clear()
  await $.command.run(typed('lab-chart', 'save'))
  expect(words(saved(files).svg)).toEqual({ title: 'BTC 1h candle chart', desc: before })
  expect(words(saved(files).card)?.desc).toBe(before)
  expect(`${svg}${card}`).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
})

test('a market with & in its name is written safe in both files', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const files = memFiles(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect((await $.command.run(typed('lab-chart', 'sp500'))).text).toContain('S&P 500 1h chart open')
  await $.command.run(typed('lab-chart', 'save'))
  const { svg, card } = saved(files)
  for (const f of [svg, card]) {
    expect(f).toMatch(/^<svg [^>]*>(<style>@media [^<]*<\/style>)?<title>S&amp;P 500 1h candle chart<\/title><desc>S&amp;P 500 1h candle chart, last /)
    expect(f).not.toMatch(/<(title|desc)>[^<]*S&P/)
  }
})

test('in bar replay the words end at the replay point, as the pane\'s do: no later candle\'s price', { timeoutMs: 20000 }, async ($, on) => {
  // The last 10 candles priced 54,310 and up: hidden in a replay of 10.
  const rows = candlesFixture(300)
  rows.slice(-10).forEach((r, i) => {
    const p = (54_310 + i).toFixed(1)
    Object.assign(r, { o: p, h: p, l: p, c: p })
  })
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  const files = memFiles(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'save'))
  expect(words(saved(files).svg)?.desc).toMatch(/last 54,319\b/)
  expect((await $.command.run(typed('lab-chart', 'replay 10'))).text).toMatch(/10 later candles hidden/)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const alt = String((await pane.findAll({ type: 'Svg' })).at(-1)?.props?.alt ?? '')
  files.clear()
  await $.command.run(typed('lab-chart', 'save'))
  const { svg, card } = saved(files)
  expect(words(svg)).toEqual({ title: 'BTC 1h candle chart', desc: alt })
  expect(words(card)?.desc).toBe(alt)
  expect(alt).toMatch(/^BTC 1h candle chart, last /)
  expect(`${words(svg)?.desc} ${words(card)?.desc}`).not.toMatch(/54,?31\d/)
})
