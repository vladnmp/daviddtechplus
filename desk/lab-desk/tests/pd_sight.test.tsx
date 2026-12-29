// What a run pinned and the pane does not show at this moment: the legend and the answer say so, with the button that
// brings it in, for past cases and Claude's own layers as for a test's trades; a saved picture names no button.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { mountAt, svgOf, wordsOf } from './fixtures-d'
import type { Mounted } from './fixtures-d'
import { D, H, LONG, desk, rowsOf } from './fixtures-nums'

const NOW0 = Date.UTC(2026, 10, 16, 12)
/** 1,000 quiet candles near 100, with a close at 130 at each of `backs` candles before the newest. */
const spiked = (step: number, backs: readonly number[]): Candle[] =>
  Array.from({ length: 1000 }, (_, i) => {
    const c = backs.includes(999 - i) ? 130 : 100 + Math.sin(i / 7)
    const o = 100 + Math.sin((i - 1) / 7)
    return { t: Math.floor(NOW0 / step) * step - (1000 - i) * step, o, h: Math.max(o, c) + 0.5, l: Math.min(o, c) - 0.5, c, v: 10 }
  })
/** The legend's words: what the picture says before the hover readouts. */
const legend = async (m: Mounted) => wordsOf((await svgOf(m)).split('class="def"')[0] ?? '')

test('past cases left of the picture: the legend and both answers say so, and Earlier brings them in', LONG, async ($, on) => {
  on('session.surfaces', () => ({ value: ['desktop'] }))
  const d = await desk($, on, { candles: () => rowsOf(spiked(D, [180, 200]), D) })
  await d.cmd('lab-chart', 'btc 1d')
  const m = await mountAt($, 'desktop', 94, 40)
  await m.drawn()
  const reply = await d.tool('chart_history', { mode: 'after', when: 'close > 120 on 1d', coin: 'BTC' })
  expect(reply).toMatch(/2 cases pinned on the chart/)
  expect(await legend(m)).toMatch(/Past cases.*none in view, press Earlier/)
  expect(reply).toMatch(/none in view now, press Earlier/)
  expect(await d.cmd('lab-after', 'close > 120 on 1d')).toMatch(/none in view now, press Earlier/)
  for (let k = 0; k < 3 && /none in view/.test(await legend(m)); k++) await m.press({ key: 'earlier' })
  expect(await legend(m)).toContain('Past cases')
  expect(await legend(m)).not.toContain('none in view')
  await m.unmount()
})

test('a test\'s answer counts what the pane shows, as its legend does', LONG, async ($, on) => {
  on('session.surfaces', () => ({ value: ['desktop'] }))
  const d = await desk($, on, { candles: () => rowsOf(spiked(H, [250, 200, 150, 20]), H) })
  await d.cmd('lab-chart', 'btc 1h')
  const m = await mountAt($, 'desktop', 94, 40)
  await m.drawn()
  const reply = await d.cmd('lab-test', 'btc 1h close > 120 hold 3')
  expect(reply).toMatch(/4 unseen trades are on the chart/)
  expect(await legend(m)).toContain('1 of 4 in view')
  expect(reply).toContain('1 in view now, press Earlier for the others')
  await m.unmount()
})

test('a layer of Claude\'s own out of view says so too; one in view says its name alone', LONG, async ($, on) => {
  const cs = spiked(H, [])
  on('session.surfaces', () => ({ value: ['desktop'] }))
  const d = await desk($, on, { candles: () => rowsOf(cs, H) })
  await d.cmd('lab-chart', 'btc 1h')
  const m = await mountAt($, 'desktop', 94, 40)
  await m.drawn()
  const at = (back: number) => new Date((cs[999 - back] as Candle).t).toISOString()
  await d.tool('chart', { layers: [{ name: 'News hours', pins: [{ time: at(220), dir: 'up' }] }, { name: 'Big candles', pins: [{ time: at(10), dir: 'up' }], color: 'pink' }] })
  expect(await legend(m)).toMatch(/News hours.*press Earlier/)
  expect(await legend(m)).toContain('Big candles')
  expect(await legend(m)).not.toMatch(/Big candles · none/)
  await m.unmount()
})

test('the saved picture and the card to post name no button, on the chart\'s timeframe and on a shorter one', LONG, async ($, on) => {
  const body = { interval: '1h' }
  on('session.surfaces', () => ({ value: ['desktop'] }))
  const d = await desk($, on, {
    delay: b => void (body.interval = (JSON.parse(b) as { req?: { interval?: string } }).req?.interval ?? body.interval),
    candles: () => (body.interval === '5m' ? rowsOf(spiked(H / 12, []), H / 12) : rowsOf(spiked(H, [200, 150]), H)),
  })
  await d.cmd('lab-chart', 'btc 1h')
  const m = await mountAt($, 'desktop', 94, 40)
  await d.cmd('lab-test', 'btc 1h close > 120 hold 3')
  await d.cmd('lab-after', 'close > 120 on 1h')
  for (const [line, pane] of [['', /press Earlier/], ['btc 5m', /older than these candles, pick one in Trades/]] as const) {
    if (line) await d.cmd('lab-chart', line)
    // The pane has the buttons and says which.
    expect(await legend(m)).toMatch(pane)
    const had = new Set(d.files.keys())
    expect(await d.cmd('lab-chart', 'save')).toMatch(/^Saved/)
    const made = [...d.files].filter(([k]) => !had.has(k) && k.endsWith('.svg'))
    expect(made.length).toBe(2)
    for (const [, svg] of made) {
      expect(wordsOf(svg)).toMatch(/Past test trades/)
      expect(wordsOf(svg)).not.toMatch(/press |pick |see Trades/)
    }
  }
  await m.unmount()
})

test('look-alikes left of the picture: the answer no longer says they are on the candles shown', LONG, async ($, on) => {
  const cs = Array.from({ length: 700 }, (_, i): Candle => {
    const at = (k: number) => 100 + 10 * Math.sin(k / 9) + (k % 5) * 0.2
    return { t: NOW0 - (700 - i) * H, o: at(i - 1), h: Math.max(at(i), at(i - 1)) + 0.3, l: Math.min(at(i), at(i - 1)) - 0.3, c: at(i), v: 10 }
  })
  on('session.surfaces', () => ({ value: ['desktop'] }))
  const d = await desk($, on, { candles: () => rowsOf(cs, H) })
  await d.cmd('lab-chart', 'btc 1h')
  const m = await mountAt($, 'desktop', 60, 40)
  await m.drawn()
  const reply = await d.cmd('lab-like', 'btc 1h')
  const hold = Number(/(\d+) (?:of the look-alikes also|of them) pinned/.exec(reply)?.[1] ?? 0)
  expect(hold).toBeGreaterThan(1)
  expect(reply).toMatch(/pinned[^.]*in view now, press Earlier/)
  await m.unmount()
})
