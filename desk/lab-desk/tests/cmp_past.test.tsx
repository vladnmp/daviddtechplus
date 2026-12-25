// Compare while looking back: the line, its legend and the words stay together wherever the chart stands.
import { expect, test } from 'claude-code/testing'

import { COMPARE_INK } from '../hooks/indicators'
import { chartCall, client, feedIn, handDesk, handPane, nap, pullTo, readText } from './fixtures-hand'
import { mountAt, rasterOf, svgOf } from './fixtures-d'
import type { HandPane } from './fixtures-hand'

const H = 3_600_000
const iso = (t: number) => new Date(t).toISOString().slice(0, 16)
/** The words' start ("since 2026-11-12 07:00 UTC"), as ms. */
const sinceOf = (words: string) => Date.parse(`${/since (\d{4}-\d\d-\d\d \d\d:\d\d)/.exec(words)?.[1]?.replace(' ', 'T') ?? ''}:00Z`)
const lineOf = (words: string) => /Compare: [^\n]*/.exec(words)?.[0] ?? ''

test('compare on, then looked back far: the line is on the picture and the words start inside it', { timeoutMs: 60_000 }, async ($, on) => {
  await handDesk($, on)
  await readText($)
  const ui = await handPane($)
  const newest = (await feedIn(ui)).newest ?? 0
  await chartCall($, { compare: 'ETH' })
  expect(await svgOf(ui)).toContain(COMPARE_INK)
  const liveSince = sinceOf(lineOf(await readText($)))
  for (const days of [3, 10, 60]) {
    const end = newest - days * 24 * H
    await chartCall($, { view: iso(end) })
    await nap(60)
    const words = lineOf(await readText($))
    expect(await svgOf(ui)).toContain(COMPARE_INK)
    expect(words).toContain('ETH')
    expect(sinceOf(words)).toBeLessThan(end)
  }
  // Back at now it starts where it was asked for again.
  await chartCall($, { view: 'now' })
  expect(await svgOf(ui)).toContain(COMPARE_INK)
  expect(sinceOf(lineOf(await readText($)))).toBe(liveSince)
  await ui.unmount()
})

test('compare turned on while looking back is drawn at once', { timeoutMs: 60_000 }, async ($, on) => {
  await handDesk($, on)
  await readText($)
  const ui = await handPane($)
  const newest = (await feedIn(ui)).newest ?? 0
  await chartCall($, { view: iso(newest - 20 * 24 * H) })
  expect(await svgOf(ui)).not.toContain(COMPARE_INK)
  await chartCall($, { compare: 'ETH' })
  await nap(60)
  expect(await svgOf(ui)).toContain(COMPARE_INK)
  await ui.unmount()
})

test('dragged back by hand: the moved chart gets the compare line for the place it stands on', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await handDesk($, on)
  await readText($)
  const ui = (await handPane($)) as HandPane
  await chartCall($, { compare: 'ETH' })
  for (let i = 0; i < 4; i++) await pullTo(w, ui, 20, 110)
  const f = await feedIn(ui)
  expect(await client(ui)).toBeDefined()
  expect(await readText($)).toContain('Looking back: candles up to')
  expect(await svgOf(ui)).toContain(COMPARE_INK)
  expect(JSON.stringify(f)).toContain(COMPARE_INK)
  await ui.unmount()
})

test('zoomed out past 100 candles: the line starts at the left edge or before it', { timeoutMs: 60_000 }, async ($, on) => {
  await handDesk($, on)
  await readText($)
  const ui = await handPane($)
  const newest = (await feedIn(ui)).newest ?? 0
  await chartCall($, { compare: 'ETH' })
  await chartCall($, { view: '300 candles' })
  await nap(60)
  expect(sinceOf(lineOf(await readText($)))).toBeLessThanOrEqual(newest - 295 * H)
  expect(await svgOf(ui)).toContain(COMPARE_INK)
  await ui.unmount()
})

test('the terminal keeps the compare line while looking back', { timeoutMs: 60_000 }, async ($, on) => {
  await handDesk($, on)
  await readText($)
  await chartCall($, { compare: 'ETH' })
  const t = await mountAt($, 'terminal', 110, 40)
  expect((await rasterOf(t)).join(' ')).toContain('ETH')
  for (let i = 0; i < 4; i++) await chartCall($, { view: 'earlier' })
  expect(await readText($)).toContain('Looking back: candles up to')
  expect((await rasterOf(t)).join(' ')).toContain('ETH')
  await t.unmount()
})
