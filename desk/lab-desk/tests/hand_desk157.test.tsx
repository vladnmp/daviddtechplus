// The chart moved by hand joined to the desk (1.5.7): where the hand leaves it is where chart_read, the saved picture and
// the member's AI find it, and the other way round; the desk's own life goes on under a pull (the refresh, an alert,
// another coin, a test's trades, practice, the forecast range); and where the module cannot run the chart bar is there.
import { expect, test } from 'claude-code/testing'

import { HINTS, OLDER_FAILED, PRACTICE_STILL } from '../hooks/hand'
import { whenWords } from '../hooks/reach'
import { NO_HAND, NO_ZOOM, TEST_TOOL_NAME } from '../hooks/register'
import { BRIEF_FIXTURE } from './fixtures'
import { H, NOW, seriesOf, typed } from './fixtures-c'
import { all, colsOf, deskD, mountAt, paneHeight, pxOf, svgOf } from './fixtures-d'
import type { Node } from './fixtures-d'
import { boxes, chartCall, click, client, feedIn, fitRegion, handDesk, handPane, keyOf, nap, point, pull, pullTo, readText, rowWords, run, wordsIn } from './fixtures-hand'
import type { HandPane } from './fixtures-hand'

const labels = async (ui: HandPane): Promise<string[]> => (await ui.findAll({ type: 'Button' })).map(b => String(b.props.label ?? ''))
/** The candles a plain picture draws are not in it by name: its dates are. */
const datesOf = (svg: string): string => svg.replace(/<title>[\s\S]*?<\/title>/g, '').replace(/<[^>]+>/g, '|')
/** One candle's open time as chart_read says it. */
const when = (t: number): string => whenWords(t, false, NOW)

test('a pull leaves the chart at one place for everyone: the pane, its line, chart_read, the readout and the saved picture', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  await readText($)
  const ui = await handPane($)
  expect(await rowWords(ui)).toBe(HINTS[0])
  expect(await readText($)).toMatch(/\nThe pane shows \d+ candles across, prices fitted to them\.\n/)
  await pullTo(w, ui, 30, 90)
  const f = await feedIn(ui)
  const end = f.at?.end ?? 0
  expect(end).toBeLessThan(f.newest ?? 0)
  expect(await rowWords(ui)).toBe(`Looking back: ${when(end)} UTC`)
  const read = await readText($)
  expect(read).toContain(`\nLooking back: candles up to ${when(end)} UTC, not live.\n`)
  expect(read).toContain(`\nThe pane shows ${Math.round(f.at?.bars ?? 0)} candles across, prices fitted to them.\n`)
  // The candles of the reply end at the last one in view.
  expect(read).toContain(`\n${new Date(end).toISOString().slice(0, 16)},`)
  expect(read).not.toContain(`\n${new Date(end + H).toISOString().slice(0, 16)},`)
  const said = await chartCall($, { save: true })
  const file = /lab-charts\/\S+\.svg/.exec(said)?.[0] ?? ''
  const saved = [...w.files].find(([k]) => k.endsWith(file.split('/').pop() ?? '?'))?.[1] ?? ''
  expect(saved).toContain('PAST')
  // The same dates along the bottom as on the pane.
  const [onPane, inFile] = [datesOf(await svgOf(ui)), datesOf(saved)]
  const days = [...onPane.matchAll(/\|(\d{1,2} \w{3}|\d\d:\d\d)\|/g)].map(m => m[1])
  expect(days.length).toBeGreaterThan(1)
  expect(days.filter(d => inFile.includes(`|${d}|`)).length).toBeGreaterThan(days.length / 2)
  // Now: live for everyone.
  await ui.press({ key: 'now' })
  expect((await feedIn(ui)).at?.isNow).toBe(true)
  expect(await readText($)).not.toContain('Looking back')
  expect(await rowWords(ui)).toBe(HINTS[1])
  await ui.unmount()
})

test('the member\'s AI moves the chart as the hand does: the same picture for −, Auto, a price scale, the dates and Now', { timeoutMs: 120_000 }, async ($, on) => {
  const w = await handDesk($, on)
  await readText($)
  const ui = await handPane($)
  const rows = Number((await client(ui))?.props.height)
  await chartCall($, { view: 'auto' })
  // −: once by the module's own plate, once in words.
  await ui.pointer(point('move', 40))
  await click(w, ui, '−')
  const out = { svg: await svgOf(ui), read: await readText($) }
  await chartCall($, { view: 'auto' })
  expect(await svgOf(ui)).not.toBe(out.svg)
  expect(await chartCall($, { view: 'zoom out' })).toMatch(/^Zoomed out: more candles, \d+ across\.\nChart: BTC 1h/)
  expect(await svgOf(ui)).toBe(out.svg)
  expect(await readText($)).toBe(out.read)
  // Two presses on the dates, and auto; 90 candles is the same.
  for (let k = 0; k < 2; k++) {
    await ui.pointer(point('down', 50, rows - 0.6, 'left'))
    await ui.pointer(point('up', 50, rows - 0.6, 'left'))
  }
  await run(w, ui, 700)
  const ninety = await svgOf(ui)
  expect(ninety).not.toBe(out.svg)
  await chartCall($, { view: '150 candles' })
  expect(Math.round((await feedIn(ui)).at?.bars ?? 0)).toBe(150)
  expect(await chartCall($, { view: 'auto' })).toMatch(/^90 candles across\.\n/)
  expect(await svgOf(ui)).toBe(ninety)
  await chartCall($, { view: '90 candles' })
  expect(await svgOf(ui)).toBe(ninety)
  // The prices pulled, then fitted again, then set in words to the very same.
  await pullTo(w, ui, 122, 122, 8, 14)
  const own = await feedIn(ui)
  expect(own.at?.free).toBe(true)
  const scaled = await svgOf(ui)
  expect(await readText($)).toMatch(/\nThe pane shows 90 candles across, prices [\d,]+ to [\d,]+, set by hand\.\n/)
  expect(await chartCall($, { view: 'fit' })).toMatch(/^The prices fit the candles in view again\.\n/)
  expect(await svgOf(ui)).toBe(ninety)
  expect(await chartCall($, { view: `prices ${own.geo?.lo} to ${own.geo?.hi}` })).toMatch(/^Prices [\d,]+ to [\d,]+, set by hand\.\n/)
  expect(await svgOf(ui)).toBe(scaled)
  expect(await chartCall($, { view: 'prices 10 to 20' })).toContain('No candle in view is at those prices: they are above them')
  // A place in time: the last candle in view is the one open then.
  const t = seriesOf('1h').at(-700)?.t ?? 0
  expect(await chartCall($, { view: new Date(t + 1200_000).toISOString() })).toMatch(new RegExp(`^Moved to ${when(t)} UTC\\.\n`))
  const f = await feedIn(ui)
  expect(f.at?.end).toBe(t)
  expect(f.at?.gap).toBe(0)
  expect(f.at?.free).toBe(undefined)
  expect(await rowWords(ui)).toBe(`Looking back: ${when(t)} UTC`)
  // A day alone is seen to its end.
  const day = new Date(t).toISOString().slice(0, 10)
  await chartCall($, { view: day })
  expect((await feedIn(ui)).at?.end).toBe(Date.parse(`${day}T23:00:00Z`))
  // Now, by the module's plate and in words: the same place.
  await ui.pointer(point('move', 40))
  await click(w, ui, 'Now')
  const now = await svgOf(ui)
  await chartCall($, { view: 'earlier' })
  expect((await feedIn(ui)).at?.isNow).toBe(false)
  expect(await chartCall($, { view: 'Now' })).toMatch(/^Back to the live chart\.\n/)
  expect(await svgOf(ui)).toBe(now)
  await ui.unmount()
})

test('a time past what there is, one before it, and words that are none say so in one line', { timeoutMs: 90_000 }, async ($, on) => {
  await handDesk($, on)
  const ui = await handPane($)
  const series = seriesOf('1h')
  // Before the first candle: the oldest one at the left edge, as far as a pull goes.
  const said = await chartCall($, { view: '2020-01-01' })
  expect(said).toMatch(/^Moved to .* UTC\. That is as far back as this chart goes: its oldest candle is .*\.\nChart: /)
  const f = await feedIn(ui)
  expect(f.at?.end).toBe(series[Math.ceil(f.at?.bars ?? 0) - 1]?.t)
  expect(f.older).toBe('end')
  // Ten hours after the newest candle: room for ten at the right.
  const newest = series.at(-1)?.t ?? 0
  expect(await chartCall($, { view: new Date(newest + 10 * H).toISOString() })).toMatch(/^The newest candle is in view, with room for 10 right of it\.\n/)
  expect((await feedIn(ui)).at?.gap).toBe(10)
  expect(await readText($)).toContain(', room for 10 right of the newest one, prices fitted to them.')
  // Today as a day: the live chart, no empty room.
  expect(await chartCall($, { view: new Date(newest).toISOString().slice(0, 10) })).toMatch(/^Back at the newest candle\.\n/)
  expect((await feedIn(ui)).at?.isNow).toBe(true)
  for (const word of ['sideways', 'prices 5 to 5', '0 candles', 'last monday', '2026-99-99']) expect(await chartCall($, { view: word })).toMatch(/^view: now, earlier, later, zoom in, zoom out, auto, "120 candles", a UTC time /)
  expect(await chartCall($, { view: '100000 candles' })).toMatch(/^\d+ candles across\. This chart takes \d+ to \d+\.\n/)
  await ui.unmount()
})

test('in a terminal a time moves the chart as its keys do; the candles across and the prices are the desktop\'s', { timeoutMs: 90_000 }, async ($, on) => {
  await deskD($, on, 'terminal', 'BTC 1h')
  await readText($)
  const term = await mountAt($, 'terminal', 120, 40)
  await term.press({ key: 'page-back' })
  const keyed = await readText($)
  const end = Date.parse(`${/(\d{4}-\d\d-\d\dT\d\d:\d\d),[^\n]*\n[^\n]*$/.exec(keyed.trimEnd())?.[1] ?? ''}:00Z`)
  await chartCall($, { view: 'now' })
  await term.find({ type: 'Text' })
  await chartCall($, { view: new Date(end).toISOString() })
  await term.find({ type: 'Text' })
  expect(await readText($)).toBe(keyed)
  for (const view of ['auto', '120 candles', 'prices 48000 to 49000', 'fit']) expect((await chartCall($, { view })).startsWith(NO_HAND)).toBe(true)
  expect((await chartCall($, { view: 'zoom out' })).startsWith(NO_ZOOM)).toBe(true)
  await term.unmount()
})

test('until the mouse is known to be fine the chart bar is there; found fine it is kept for the next session; a coarse one keeps the bar', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on, 'BTC 1h', false)
  const ui = await handPane($)
  const first = await client(ui)
  expect(first?.props.props).toMatchObject({ probe: true, f: 0 })
  expect(first?.props.props.cut).toBe(undefined)
  expect(await labels(ui)).toContain('◀ Earlier')
  expect((await boxes(ui)).length).toBe(1)
  await ui.pointer(point('move', 40))
  await nap(60)
  expect(await labels(ui)).not.toContain('◀ Earlier')
  expect(await labels(ui)).toContain('Now')
  expect((await feedIn(ui)).cut?.o?.length ?? 0).toBeGreaterThan(100)
  expect(typeof w.store.get('drag.fine')).toBe('string')
  await ui.pointer(point('move', 41))
  expect(await wordsIn(ui)).toContain('Close ')
  await ui.unmount()
  // The next session knows it at once.
  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const two = await handPane($)
  expect(await labels(two)).not.toContain('◀ Earlier')
  // Whole cells only: today's pane with its buttons, and they work.
  await two.post({ k: 'coarse' })
  expect(await client(two)).toBe(undefined)
  expect(await labels(two)).toContain('◀ Earlier')
  await two.press({ key: 'earlier' })
  expect(await readText($)).toContain('Looking back')
  await two.unmount()
})

test('a module that failed gives today\'s pane at once, with the chart where it was, and comes back under a new key', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  await pullTo(w, ui, 30, 90)
  const end = (await feedIn(ui)).at?.end ?? 0
  const key = await keyOf(ui)
  await pull(ui, 30, 50)
  await ui.post({ k: 'late' })
  expect(await client(ui)).toBe(undefined)
  expect(await labels(ui)).toContain('◀ Earlier')
  expect((await svgOf(ui)).length).toBeGreaterThan(5000)
  expect(await readText($)).toContain(`Looking back: candles up to ${when(end)} UTC`)
  await w.clock.advance(1500)
  expect(await client(ui)).toBe(undefined)
  await w.clock.advance(1000)
  await nap(40)
  expect(await keyOf(ui)).not.toBe(key)
  expect(await labels(ui)).not.toContain('◀ Earlier')
  // The new one has every candle it needs, not only the newest.
  expect((await feedIn(ui)).cut?.o?.length ?? 0).toBeGreaterThan(100)
  await fitRegion(ui)
  await ui.pointer(point('move', 41))
  expect(await wordsIn(ui)).toContain('Close ')
  await pullTo(w, ui, 30, 60)
  expect((await feedIn(ui)).at?.end).toBeLessThan(end)
  await ui.unmount()
})

test('practice: no module in the tree, no candle to come in the pane, the words say it stands still, and no word of the hand counts', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  await readText($)
  const ui = await handPane($)
  const newest = (await feedIn(ui)).newest ?? 0
  await pull(ui, 30, 60)
  await $.command.run(typed('lab-chart', 'practice 40'))
  expect(await client(ui)).toBe(undefined)
  const tree = JSON.stringify(await ui.drawn())
  expect(tree).toContain(PRACTICE_STILL)
  expect(tree).not.toContain('"cut"')
  expect(tree).not.toContain(String(newest))
  const read = await readText($)
  await chartCall($, { view: '2026-11-01' })
  expect((await chartCall($, { view: '120 candles' })).startsWith('Practice (Replay) is on')).toBe(true)
  expect(await readText($)).toBe(read)
  // The end of practice: the module is back, a new one, at Now.
  await $.command.run(typed('lab-chart', 'practice off'))
  await fitRegion(ui)
  expect((await feedIn(ui)).at?.isNow).toBe(true)
  await pullTo(w, ui, 30, 60)
  expect((await feedIn(ui)).at?.isNow).toBe(false)
  await ui.unmount()
})

test('under a pull the refresh waits for the hand, 5 s at most, and comes right after it; the candles stay where they are', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  const reads = (): number => w.reads.length
  // A refresh is due every 30 s: up to one second before it.
  await w.clock.advance(28_000)
  await pull(ui, 30, 60)
  const was = reads()
  const drawn = (await boxes(ui)).length
  await w.clock.advance(3000)
  await nap(40)
  expect(reads()).toBe(was)
  expect((await boxes(ui)).length).toBe(drawn)
  await nap(180)
  await ui.pointer(point('up', 60, 8, 'left'))
  await run(w, ui, 500)
  await nap(40)
  expect(reads()).toBe(was + 1)
  expect((await feedIn(ui)).at?.isNow).toBe(false)
  // Held for a minute: the refresh does not wait any longer, and the hand keeps its place.
  await pull(ui, 60, 80)
  await w.clock.advance(61_000)
  await nap(40)
  expect(reads()).toBeGreaterThan(was + 1)
  await ui.pointer(point('move', 81, 8, 'left'))
  expect((await boxes(ui)).length).toBeGreaterThan(200)
  await nap(180)
  await ui.pointer(point('up', 81, 8, 'left'))
  await run(w, ui, 500)
  expect((await boxes(ui)).length).toBeLessThan(16)
  await ui.unmount()
})

test('a new candle under a pull: it goes over by itself, the hand keeps its place, and at Now it is the last one', { timeoutMs: 90_000 }, async ($, on) => {
  let more = 0
  const whole = seriesOf('1h')
  const w = await handDesk($, on, 'BTC 1h', true, { series: i => (i === '1h' ? whole.slice(0, whole.length - 3 + more) : seriesOf(i)) })
  const ui = await handPane($)
  const newest = whole.at(-4)?.t ?? 0
  expect((await feedIn(ui)).newest).toBe(newest)
  await chartCall($, { refresh: true })
  await pull(ui, 30, 60)
  more = 1
  await chartCall($, { refresh: true })
  const f = await feedIn(ui)
  expect(f.newest).toBe(newest + H)
  expect(f.cut?.o.length).toBe(2)
  expect((await boxes(ui)).length).toBeGreaterThan(200)
  await nap(180)
  await ui.pointer(point('up', 60, 8, 'left'))
  await run(w, ui, 600)
  const end = (await feedIn(ui)).at?.end ?? 0
  expect(end).toBeLessThan(newest)
  more = 3
  await chartCall($, { refresh: true })
  const g = await feedIn(ui)
  expect(g.at?.end).toBe(end)
  expect(g.cut?.o.length).toBe(3)
  await ui.press({ key: 'now' })
  const right = ((g.geo?.right ?? 0) / (g.geo?.w ?? 1)) * 125
  await ui.pointer(point('move', right - 0.4))
  expect(await wordsIn(ui)).toContain(new Date(newest + 3 * H).toISOString().slice(11, 16))
  await ui.unmount()
})

test('under a pull another coin or timeframe wins: the place the hand told is the old chart\'s and is dropped', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  await chartCall($, { view: '120 candles' })
  await pull(ui, 30, 60)
  await $.command.run(typed('lab-chart', 'ETH 1h'))
  await ui.pointer(point('up', 60, 8, 'left'))
  await run(w, ui, 700)
  const eth = await feedIn(ui)
  expect(eth.id).toBe('ETH|1h')
  expect(eth.at?.isNow).toBe(true)
  // The member's width goes along to the next chart.
  expect(Math.round(eth.at?.bars ?? 0)).toBe(120)
  expect(await readText($)).not.toContain('Looking back')
  await pull(ui, 30, 60)
  await chartCall($, { interval: '4h' })
  await nap(180)
  await ui.pointer(point('up', 60, 8, 'left'))
  await run(w, ui, 700)
  expect((await feedIn(ui)).id).toBe('ETH|4h')
  expect((await boxes(ui)).length).toBeLessThan(16)
  await ui.unmount()
})

test('under a pull a test pins its trades: they are on the module\'s chart, a picked one is framed, and the hand\'s next place is the one that stays', { timeoutMs: 120_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  await pull(ui, 30, 60)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2, coin: 'BTC', interval: '1h' } as never)
  expect((await feedIn(ui)).trades?.length ?? 0).toBeGreaterThan(3)
  await nap(180)
  await ui.pointer(point('up', 60, 8, 'left'))
  await run(w, ui, 700)
  await chartCall($, { trade: 'newest' })
  await chartCall($, { trade: 'prev' })
  const picked = await feedIn(ui)
  expect((picked.trades ?? []).some(t => t.say !== undefined)).toBe(true)
  const menu = await ui.find({ type: 'Select', key: 'trades' })
  expect(String(menu?.props.value)).not.toBe('none')
  await pullTo(w, ui, 30, 60)
  const moved = await feedIn(ui)
  expect(moved.at?.end).toBeLessThan(picked.at?.end ?? 0)
  // Pulled away from it the trade stays picked, at the width it is shown at.
  expect(moved.at?.bars).toBe(picked.at?.bars)
  expect(String((await ui.find({ type: 'Select', key: 'trades' }))?.props.value)).toBe(String(menu?.props.value))
  // Now on the chart lets go of it, as the button in the row does.
  await ui.pointer(point('move', 40))
  await click(w, ui, 'Now')
  expect((await feedIn(ui)).at?.isNow).toBe(true)
  expect(String((await ui.find({ type: 'Select', key: 'trades' }))?.props.value)).toBe('none')
  await ui.unmount()
})

test('under a pull an alert still comes, once', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  await chartCall($, { alerts: [{ price: 98000, direction: 'above' }] })
  const before = w.toasts.length
  await pull(ui, 30, 60)
  w.setPrice('BTC', 98_500)
  await w.clock.advance(31_000)
  await nap(60)
  expect(w.toasts.slice(before).filter(t => /98,000/.test(t)).length).toBe(1)
  await nap(180)
  await ui.pointer(point('up', 60, 8, 'left'))
  await run(w, ui, 500)
  expect((await feedIn(ui)).at?.isNow).toBe(false)
  await ui.unmount()
})

test('the forecast range goes under the hand with the chart and is there again at Now, with its room', { timeoutMs: 90_000 }, async ($, on) => {
  const price = seriesOf('1h').at(-1)?.c ?? 0
  const w = await handDesk($, on, 'BTC 1h', true, {
    tools: ['mcp__daviddtechplus__analyze_asset'],
    mcp: () => ({ content: [{ type: 'text', text: '# brief' }], isError: false, structuredContent: { ...BRIEF_FIXTURE, data: { ...BRIEF_FIXTURE.data, reference_price: null }, at_your_price: { price_now: price, central_path_at_horizon: price, range_80_at_horizon: [price * 0.95, price * 1.05] } } }),
  })
  await nap(60)
  const ui = await handPane($)
  const f = await feedIn(ui)
  expect(f.band?.length).toBe(12)
  expect(f.geo?.now).toBeGreaterThan(40)
  expect(f.at?.gap).toBeGreaterThan(3)
  const live = await svgOf(ui)
  await pullTo(w, ui, 30, 90)
  expect((await feedIn(ui)).at?.isNow).toBe(false)
  expect(await svgOf(ui)).not.toBe(live)
  await ui.press({ key: 'now' })
  expect(await svgOf(ui)).toBe(live)
  await ui.unmount()
})

test('older candles that could not be read: the row says so, the chart stays, and the next pull reads again', { timeoutMs: 90_000 }, async ($, on) => {
  let isDown = true
  const w = await handDesk($, on, 'BTC 1h', true, { fail: (_i: string, asked: number) => isDown && asked > 1000 })
  const ui = await handPane($)
  await pullTo(w, ui, 5, 40)
  expect(await rowWords(ui)).toMatch(/^Looking back: [^.]+ UTC\. /)
  expect(await rowWords(ui)).toContain(OLDER_FAILED)
  expect((await svgOf(ui)).length).toBeGreaterThan(5000)
  isDown = false
  await w.clock.advance(60_000)
  await pullTo(w, ui, 5, 40)
  await run(w, ui, 200)
  expect(await rowWords(ui)).toContain('Looking back: ')
  expect((await feedIn(ui)).older).not.toBe('loading')
  await ui.unmount()
})

test('nothing in the pane moves under a pull: one row, one height, the same chart; and the pane keeps to its rows at every width', { timeoutMs: 120_000 }, async ($, on) => {
  const w = await handDesk($, on)
  for (const [px, rows] of [[430, 40], [700, 34], [1000, 40], [1400, 50]] as const) {
    const ui = await handPane($, px, rows)
    const look = async () => {
      const tree = (await ui.drawn()) as Node
      const bar = all(tree, n => n.type === 'Box' && n.props.key === 'hand-row')[0] as Node
      return { total: paneHeight(tree, pxOf(colsOf(px))), row: paneHeight(bar, pxOf(colsOf(px))), chart: Number((await ui.find({ type: 'Svg' }))?.props.height), hand: Number((await client(ui))?.props.height) }
    }
    const now = await look()
    expect(now.total).toBeLessThan(rows * 21 + 1)
    // The module covers the picture to its last row.
    expect(now.chart).toBe(now.hand * 20)
    await pullTo(w, ui, 10, 40)
    expect((await feedIn(ui)).at?.isNow).toBe(false)
    expect(await look()).toEqual(now)
    await ui.press({ key: 'now' })
    expect(await look()).toEqual(now)
    await ui.unmount()
  }
})

test('another coin over the chart, the member\'s AI\'s own line and a level move along with the candles', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const last = seriesOf('1h').at(-1)?.c ?? 0
  await chartCall($, { compare: 'ETH', layers: [{ name: 'my model', color: '#ff9800', values: seriesOf('1h').slice(-200).map(c => c.c + 50) }], marks: [{ price: Math.round(last), label: 'here' }] })
  const ui = await handPane($)
  const f = await feedIn(ui)
  const names = (f.lines ?? []).map(l => l.name).join(' | ')
  expect(names).toContain('ETH')
  expect(names).toContain('my model')
  expect((f.flat ?? []).some(p => p.p === Math.round(last))).toBe(true)
  await pull(ui, 30, 40)
  expect(await wordsIn(ui)).toContain('my model ')
  await nap(180)
  await ui.pointer(point('up', 40, 8, 'left'))
  await run(w, ui, 500)
  expect((await feedIn(ui)).at?.isNow).toBe(false)
  await ui.unmount()
})

test('the tour\'s card stays where it is under a pull, so the chart does not jump; a move of the desk\'s takes it away as before', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  await $.command.run(typed('lab', 'tour'))
  const ui = await handPane($)
  const height = async (): Promise<number> => Number((await ui.find({ type: 'Svg' }))?.props.height)
  const words = async (): Promise<string> => (await ui.findAll({ type: 'Text' })).map(t => String(t.text ?? '')).join(' | ')
  const was = await height()
  expect(await words()).toMatch(/1 of 3|Step 1/i)
  await pullTo(w, ui, 30, 60)
  expect((await feedIn(ui)).at?.isNow).toBe(false)
  expect(await words()).toMatch(/1 of 3|Step 1/i)
  expect(await height()).toBe(was)
  await chartCall($, { view: 'earlier' })
  expect(await words()).not.toMatch(/1 of 3|Step 1/i)
  await ui.unmount()
})

test('4,000 candles back and the question that goes with it; Now by the module\'s plate brings the newest candle, also under the cross', { timeoutMs: 120_000 }, async ($, on) => {
  const context: string[][] = []
  on('prompt.submit', (_, e) => (context.push([...(e.context ?? [])]), { text: e.text }))
  const w = await handDesk($, on, 'BTC 15m')
  const ui = await handPane($)
  const step = 900_000
  const newest = (await feedIn(ui)).newest ?? 0
  const t = newest - 4000 * step
  await chartCall($, { view: new Date(t).toISOString() })
  expect((await feedIn(ui)).at?.end).toBe(t)
  expect((await feedIn(ui)).cut?.o.length ?? 0).toBeGreaterThan(300)
  // Pulled on from there: the question says the hand's place.
  await pullTo(w, ui, 60, 40)
  const end = (await feedIn(ui)).at?.end ?? 0
  expect(end).toBeGreaterThan(t)
  await $.prompt.submit({ text: 'what is this?', origin: { kind: 'composer' }, wait: false } as never)
  expect(context.at(-1)?.join('\n')).toContain(`looking back to ${when(end)} UTC, not live`)
  await ui.pointer(point('move', 40))
  await click(w, ui, 'Now')
  await run(w, ui, 500)
  const f = await feedIn(ui)
  expect(f.at?.isNow).toBe(true)
  const right = ((f.geo?.right ?? 0) / (f.geo?.w ?? 1)) * 125
  await ui.pointer(point('move', right - 0.4))
  expect(await wordsIn(ui)).toContain(new Date(newest).toISOString().slice(11, 16))
  await $.prompt.submit({ text: 'and now?', origin: { kind: 'composer' }, wait: false } as never)
  expect(context.at(-1)?.join('\n')).not.toContain('looking back')
  await ui.unmount()
})

test('pulled up and let go, Auto pressed at once: the prices fit and stay so', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  const rows = Number((await client(ui))?.props.height)
  await pull(ui, 60, 60, 8, 8, 14)
  expect(await wordsIn(ui)).toContain('Auto')
  await ui.pointer(point('up', 60, 14, 'left'))
  await ui.pointer(point('down', 119, rows - 0.6, 'left'))
  await ui.pointer(point('up', 119, rows - 0.6, 'left'))
  await run(w, ui, 1200)
  expect((await feedIn(ui)).at?.free).toBe(undefined)
  expect(await readText($)).toContain('prices fitted to them.')
  await chartCall($, { refresh: true })
  await run(w, ui, 300)
  expect((await feedIn(ui)).at?.free).toBe(undefined)
  expect(await wordsIn(ui)).not.toContain('Auto')
  await ui.unmount()
})

test('a place told about another chart, or from before the desk moved it, is not taken; the same one said again changes nothing', { timeoutMs: 90_000 }, async ($, on) => {
  await handDesk($, on)
  const ui = await handPane($)
  const f = await feedIn(ui)
  const newest = f.newest ?? 0
  const told = { k: 'settle', id: 'BTC|1h', n: 5, seq: f.seq, end: newest - 50 * H, gap: 0, isNow: false, bars: 90, pitch: 10.322, lo: null, hi: null, by: 'drag', moved: 50 }
  await ui.post({ ...told, id: 'ETH|1h' })
  expect((await feedIn(ui)).at?.isNow).toBe(true)
  await ui.post(told)
  expect((await feedIn(ui)).at).toMatchObject({ end: newest - 50 * H, isNow: false })
  expect(Math.round((await feedIn(ui)).at?.bars ?? 0)).toBe(90)
  // The member's AI moves the chart; the hand's word from before it comes late.
  const t = newest - 300 * H
  await chartCall($, { view: new Date(t).toISOString() })
  const g = await feedIn(ui)
  expect(g.seq).toBeGreaterThan(f.seq)
  await ui.post({ ...told, n: 6, end: newest - 20 * H })
  expect((await feedIn(ui)).at?.end).toBe(t)
  expect((await feedIn(ui)).shown).toBe(6)
  await ui.post({ ...told, n: 7, seq: g.seq, end: newest - 20 * H })
  expect((await feedIn(ui)).at?.end).toBe(newest - 20 * H)
  await ui.post({ ...told, n: 6, seq: g.seq, end: newest - 40 * H })
  expect((await feedIn(ui)).at?.end).toBe(newest - 20 * H)
  await ui.unmount()
})

test('an automatic width stays automatic after a pull: a wider pane shows what it would have shown without it', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const bars = async (ui: HandPane): Promise<number> => (await feedIn(ui)).at?.bars ?? 0
  const wide = await handPane($, 1400, 40)
  const was = await bars(wide)
  await wide.unmount()
  const ui = await handPane($, 700, 40)
  await pullTo(w, ui, 20, 50)
  const slim = await bars(ui)
  expect(Math.abs(slim - was)).toBeGreaterThan(5)
  await ui.unmount()
  const again = await handPane($, 1400, 40)
  expect(await bars(again)).toBe(was)
  await again.unmount()
})

test('a price scale of the hand\'s own is in the saved picture too', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  const saved = async (): Promise<string> => {
    w.files.clear()
    await chartCall($, { save: true })
    return [...w.files].filter(([k]) => k.endsWith('.svg') && !k.includes('card')).map(([, v]) => datesOf(v)).join()
  }
  expect(await saved()).not.toContain('|55,000|')
  await chartCall($, { view: 'prices 40000 to 60000' })
  expect(datesOf(await svgOf(ui))).toContain('|55,000|')
  expect(await saved()).toContain('|55,000|')
  await ui.unmount()
})

test('the forecast range comes while the hand holds the chart: it is on the module\'s chart, nothing jumps, and the place told is the hand\'s', { timeoutMs: 90_000 }, async ($, on) => {
  const price = seriesOf('1h').at(-1)?.c ?? 0
  let isThere = false
  const w = await handDesk($, on, 'BTC 1h', true, {
    tools: ['mcp__daviddtechplus__analyze_asset'],
    mcp: () => {
      if (!isThere) throw new Error('not yet')
      return { content: [{ type: 'text', text: '# brief' }], isError: false, structuredContent: { ...BRIEF_FIXTURE, data: { ...BRIEF_FIXTURE.data, reference_price: null }, at_your_price: { price_now: price, central_path_at_horizon: price, range_80_at_horizon: [price * 0.95, price * 1.05] } } }
    },
  })
  await nap(60)
  const ui = await handPane($)
  expect((await feedIn(ui)).band ?? null).toBe(null)
  const key = await keyOf(ui)
  await pull(ui, 30, 50)
  const under = await wordsIn(ui)
  isThere = true
  await chartCall($, { show_range: true })
  await nap(60)
  const f = await feedIn(ui)
  expect(f.band?.length).toBe(12)
  expect(await keyOf(ui)).toBe(key)
  // The candle under the hand is the one it took hold of.
  const day = /\d{1,2} \w{3} \d\d:\d\d/
  expect(day.exec(under)).not.toBe(null)
  expect(day.exec(await wordsIn(ui))?.[0]).toBe(day.exec(under)?.[0])
  await nap(180)
  await ui.pointer(point('up', 50, 8, 'left'))
  await run(w, ui, 600)
  const g = await feedIn(ui)
  expect(g.at?.isNow).toBe(false)
  expect(g.at?.end).toBeLessThan(g.newest ?? 0)
  expect(await rowWords(ui)).toBe(`Looking back: ${when(g.at?.end ?? 0)} UTC`)
  await ui.unmount()
})

test('a chart without candles has no module over it but the desk\'s own words; with candles the module is back', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on, 'BTC 1h', true, { series: i => (i === '5m' ? [] : seriesOf(i)) })
  const ui = await handPane($)
  await pull(ui, 30, 60)
  await chartCall($, { interval: '5m' })
  await run(w, ui, 600)
  expect(await client(ui)).toBe(undefined)
  expect(JSON.stringify(await ui.drawn())).toMatch(/sent no candles for BTC|No candles for BTC/)
  await chartCall($, { interval: '1h' })
  await fitRegion(ui)
  expect((await feedIn(ui)).at?.isNow).toBe(true)
  await pullTo(w, ui, 30, 60)
  expect((await feedIn(ui)).at?.isNow).toBe(false)
  await ui.unmount()
})
