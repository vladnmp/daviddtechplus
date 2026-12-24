// The moving chart as it is drawn (hooks/dragclient.tsx), in the desk's own pane: the real module of the engine's test
// kit under a mouse. What the hand does, what it says to the hooks, and what a drawing costs.
import { expect, test } from 'claude-code/testing'

import { BOX_CHARS, CELL_CHARS, MAX_CHARS, STRIP_CHARS, TAG_CHARS, WORD_CHARS } from '../hooks/dragview'
import { TEST_TOOL_NAME } from '../hooks/register'
import { seriesOf } from './fixtures-c'
import { boxes, chartCall, click, client, feedIn, fitRegion, handDesk, handPane, keyOf, nap, plate, point, pull, pullTo, run, wordsIn } from './fixtures-hand'
import type { Drawn, HandPane } from './fixtures-hand'

const bare = (b: Drawn): string => JSON.stringify({ ...b, ref: 0, children: 0 })
/** Boxes that are others after one more move of the mouse. */
const changed = async (ui: HandPane, move: () => Promise<void>): Promise<number> => {
  const was = new Set((await boxes(ui)).map(bare))
  await move()
  return (await boxes(ui)).filter(b => !was.has(bare(b))).length
}
declare const console: { log: (...a: unknown[]) => void }
const size = async (ui: HandPane): Promise<number> => JSON.stringify(await ui.drawn({ in: await keyOf(ui) })).length

test('at rest it draws nothing over the picture; with the mouse on it the cross, its words and − +; gone when the mouse leaves', { timeoutMs: 60_000 }, async ($, on) => {
  await handDesk($, on)
  await chartCall($, { add: ['sma 20'] })
  const ui = await handPane($)
  expect((await boxes(ui)).length).toBe(1)
  await ui.pointer(point('enter', 40))
  await ui.pointer(point('move', 40))
  const said = await wordsIn(ui)
  expect(said).toContain('Close ')
  expect(said).toContain('(SMA 20) ')
  expect(said).toContain('−')
  expect((await boxes(ui)).length).toBeLessThan(16)
  await ui.pointer(point('leave', 40))
  expect((await boxes(ui)).length).toBe(1)
  await ui.unmount()
})

test('a pull draws candles, then moves one box; it ends in one place told, and the sharp picture stands alone again', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  const was = await feedIn(ui)
  await pull(ui, 30, 80)
  expect((await boxes(ui)).length).toBeGreaterThan(200)
  // Small moves one after the other: the box that holds the candles, the cross and its words, nothing else.
  let least = 9999
  for (let k = 1; k <= 6; k++) least = Math.min(least, await changed(ui, () => ui.pointer(point('move', 80 + k * 0.1, 8, 'left'))))
  expect(least).toBeLessThan(12)
  await nap(180)
  await ui.pointer(point('up', 80.6, 8, 'left'))
  await run(w, ui, 600)
  const now = await feedIn(ui)
  expect(now.shown).toBeGreaterThan(was.shown)
  expect(now.seq).toBe(was.seq)
  expect(now.at?.isNow).toBe(false)
  expect(now.at?.free).toBe(undefined)
  // As far as the mouse went: 50.6 cells of a chart `right` px wide.
  const cells = ((now.geo?.right ?? 0) / (now.geo?.w ?? 1)) * 125
  const moved = ((was.newest ?? 0) - (now.at?.end ?? 0)) / 3_600_000
  expect(Math.abs(moved - (50.6 / cells) * (now.at?.bars ?? 0))).toBeLessThan(1.6)
  // The mouse is still on the chart: only the cross and its words are left.
  expect((await boxes(ui)).length).toBeLessThan(16)
  await ui.unmount()
})

test('far back in a few pulls: older candles are asked for and are there', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on, 'BTC 15m')
  const ui = await handPane($)
  for (let k = 0; k < 6; k++) await pullTo(w, ui, 5, 105)
  const f = await feedIn(ui)
  const back = ((f.newest ?? 0) - (f.at?.end ?? 0)) / 900_000
  expect(back).toBeGreaterThan(380)
  expect(f.older).toBe('more')
  expect(await wordsIn(ui)).not.toContain('Loading')
  // The picture under it is the one of that place.
  expect(String((await ui.find({ type: 'Svg' }))?.props.source)).toContain('PAST')
  await ui.unmount()
})

test('zoomed out as far as it goes with six indicators, two panes under it, volume and a test\'s trades: what goes over and what is drawn stay under the limit at every width', { timeoutMs: 170_000 }, async ($, on) => {
  let [box, word, tag, cell, strip, soft] = [0, 0, 0, 0, 0, 0]
  // What the engine counts: the drawing written out, one comma each.
  const look = (node: any): void => {
    const long = JSON.stringify(node).length + 1
    const kids = node.children ?? []
    if (node.props?.blur !== undefined) soft++
    if (node.type === 'Box' && kids.length === 0) {
      if (node.props.position === 'absolute') box = Math.max(box, long)
      else cell = Math.max(cell, long)
    } else if (node.type === 'Box' && kids[0]?.type === 'Box' && kids[0].props.position !== 'absolute') {
      for (const k of kids) look(k)
      strip = Math.max(strip, long - kids.reduce((sum: number, k: any) => sum + JSON.stringify(k).length + 1, 0))
    } else if (node.type === 'Box' && kids.length === 1 && kids[0].type === 'Text' && node.props.left !== undefined && node.props.columnGap === undefined) {
      const own = long - JSON.stringify(kids[0].children[0] ?? '').length + 2
      if (node.props.backgroundColor) tag = Math.max(tag, own)
      else word = Math.max(word, own)
    } else for (const k of kids) if (typeof k === 'object') look(k)
  }
  const w = await handDesk($, on)
  await chartCall($, { add: ['ema 20', 'ema 50', 'bb 20 2', 'supertrend 10 3', 'rsi', 'macd'] })
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > ema 20', hold: 3, coin: 'BTC', interval: '1h' } as never)
  const seen: string[] = []
  for (const [px, rows] of [[430, 40], [1000, 44], [1400, 50]] as const) {
    const ui = await handPane($, px, rows)
    for (const across of [90, 180, 400]) {
      await chartCall($, { view: 'now' })
      const said = await chartCall($, { view: `${across} candles` })
      await fitRegion(ui, px)
      // A line taken off and put back: the module gets every candle again, the longest there is to send.
      await chartCall($, { remove: ['ema 50'] })
      await client(ui)
      await chartCall($, { add: ['ema 50'] })
      const c = await client(ui)
      const props = JSON.stringify(c?.props.props).length
      const f = c?.props.props
      await pull(ui, 10, 14)
      const tree = await ui.drawn({ in: await keyOf(ui) })
      const long = JSON.stringify(tree).length
      soft = 0
      look(tree)
      // The engine takes a drawing with more than four soft boxes off the screen.
      expect(soft).toBeLessThan(3)
      seen.push(`${px} px ${across} (${Math.round(f.at.bars)}): ${props} over, ${long} drawn, ${f.lines.length} lines, ${f.trades.length} trades, ${f.cut.o?.length ?? 0} candles`)
      expect(said).toMatch(/candles across/)
      expect(props).toBeLessThan(100_000)
      expect(long).toBeLessThan(MAX_CHARS)
      expect(long).toBeGreaterThan(15_000)
      expect(f.lines.map((l: { name: string }) => l.name).join()).toMatch(/Supertrend.*RSI.*MACD/)
      expect(f.trades.length).toBeGreaterThan(5)
      expect(f.cut.o.length).toBeGreaterThan(f.at.bars)
      await nap(180)
      await ui.pointer(point('up', 14, 8, 'left'))
      await run(w, ui, 400)
    }
    await ui.unmount()
  }
  console.log(seen.join('\n'))
  console.log('longest box', box, 'of', BOX_CHARS, '| word', word, 'of', WORD_CHARS, '| tag', tag, 'of', TAG_CHARS, '| cell', cell, 'of', CELL_CHARS, '| strip', strip, 'of', STRIP_CHARS)
  expect(cell).toBeLessThan(CELL_CHARS + 1)
  expect(strip).toBeLessThan(STRIP_CHARS + 1)
  expect(box).toBeLessThan(BOX_CHARS + 1)
  expect(word).toBeLessThan(WORD_CHARS + 1)
  expect(tag).toBeLessThan(TAG_CHARS + 1)
})

test('the dates, − and + pressed and held, two presses for 90 candles, and Now all end in one place told each', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  const rows = Number((await client(ui))?.props.height)
  const across = async (): Promise<number> => (await feedIn(ui)).at?.bars ?? 0
  const first = await across()
  const dates = rows - 0.6
  await pullTo(w, ui, 60, 40, dates)
  const wide = await across()
  expect(Math.abs(wide / first - 1)).toBeGreaterThan(0.1)
  // At Now it stays at Now.
  expect((await feedIn(ui)).at?.isNow).toBe(true)
  await ui.pointer(point('move', 40))
  const shown = (await feedIn(ui)).shown
  await click(w, ui, '−')
  const once = await across()
  expect(Math.abs(once / wide - 1.25)).toBeLessThan(0.01)
  expect((await feedIn(ui)).shown).toBeGreaterThan(shown)
  // Held: it goes on.
  await ui.pointer(point('move', 40))
  const out = await plate(ui, '−')
  await ui.pointer(point('down', out.left + 1, out.top + 0.5, 'left'))
  await run(w, ui, 900)
  await ui.pointer(point('up', out.left + 1, out.top + 0.5, 'left'))
  await run(w, ui, 700)
  expect((await across()) / once).toBeGreaterThan(1.3)
  // Two presses on the dates.
  for (let k = 0; k < 2; k++) {
    await ui.pointer(point('down', 50, dates, 'left'))
    await ui.pointer(point('up', 50, dates, 'left'))
  }
  await run(w, ui, 700)
  expect(Math.round(await across())).toBe(90)
  await pullTo(w, ui, 20, 90)
  expect((await feedIn(ui)).at?.isNow).toBe(false)
  await ui.pointer(point('move', 40))
  await click(w, ui, 'Now')
  await run(w, ui, 400)
  expect((await feedIn(ui)).at?.isNow).toBe(true)
  expect(Math.round(await across())).toBe(90)
  await ui.unmount()
})

test('up and down: a clear pull frees the prices, then one box moves; Auto stands in the corner until it is pressed; the prices themselves stretch', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  await chartCall($, { add: ['ema 20', 'bb 20 2'] })
  const ui = await handPane($)
  const rows = Number((await client(ui))?.props.height)
  await pull(ui, 30, 60)
  expect(await wordsIn(ui)).not.toContain('Auto')
  for (const y of [9, 11, 13]) await ui.pointer(point('move', 60, y, 'left'))
  expect(await wordsIn(ui)).toContain('Auto')
  let [least, most] = [9999, 0]
  for (let k = 1; k <= 8; k++) {
    least = Math.min(least, await changed(ui, () => ui.pointer(point('move', 60, 13 + k * 0.4, 'left'))))
    most = Math.max(most, await size(ui))
  }
  // The box of the candles, the levels and the numbers beside them, the cross: nothing of the candles.
  expect(least).toBeLessThan(40)
  await nap(180)
  await ui.pointer(point('up', 60, 16.2, 'left'))
  await run(w, ui, 600)
  const free = await feedIn(ui)
  expect(free.at?.free).toBe(true)
  // The sharp picture shows, and Auto lies over it.
  expect((await boxes(ui)).length).toBeLessThan(60)
  await click(w, ui, 'Auto')
  expect((await feedIn(ui)).at?.free).toBe(undefined)
  expect(await wordsIn(ui)).not.toContain('Auto')
  // The prices pulled: the scale is wider or narrower, the candles stay where they are.
  const fit = await feedIn(ui)
  for (const to of [rows - 8, 2]) {
    await pullTo(w, ui, 122, 122, 8, to)
    most = Math.max(most, await size(ui))
  }
  const own = await feedIn(ui)
  expect(own.at?.free).toBe(true)
  expect(own.at?.end).toBe(fit.at?.end)
  expect(Math.abs(((own.geo?.hi ?? 0) - (own.geo?.lo ?? 0)) / ((fit.geo?.hi ?? 0) - (fit.geo?.lo ?? 0)) - 1)).toBeGreaterThan(0.05)
  expect(most).toBeLessThan(MAX_CHARS)
  await ui.unmount()
})

test('a hand that rests with the button down gets the sharp picture; the next move goes on, and redraws bring only the newest candles', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  await pull(ui, 30, 60)
  expect((await boxes(ui)).length).toBeGreaterThan(200)
  await run(w, ui, 900)
  expect((await boxes(ui)).length).toBeLessThan(30)
  const rest = await feedIn(ui)
  expect(rest.at?.isNow).toBe(false)
  expect(rest.cut?.o?.length ?? 0).toBeLessThan(4)
  await ui.pointer(point('move', 61, 8, 'left'))
  expect((await boxes(ui)).length).toBeGreaterThan(200)
  await nap(180)
  await ui.pointer(point('up', 61, 8, 'left'))
  await run(w, ui, 600)
  expect((await feedIn(ui)).shown).toBeGreaterThan(rest.shown)
  await ui.unmount()
})

test('let go in motion the chart slides on a little; let go at rest it stays; less motion goes straight there; the window losing the focus ends a pull', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($)
  const end = async (): Promise<number> => ((await feedIn(ui)).at?.end ?? 0) / 3_600_000
  const start = await end()
  await pull(ui, 30, 70)
  await ui.pointer(point('up', 75, 8, 'left'))
  await run(w, ui, 100)
  expect(await end()).toBe(start)
  expect((await boxes(ui)).length).toBeGreaterThan(200)
  await run(w, ui, 1800)
  const slid = start - (await end())
  const across = (await feedIn(ui)).at?.bars ?? 0
  expect(slid).toBeGreaterThan((45 / 116) * across + 1)
  await pullTo(w, ui, 90, 60)
  expect(Math.abs((await end()) - (start - slid) - (30 / 116) * across)).toBeLessThan(2)
  await ui.setMotionReduced(true)
  const was = await feedIn(ui)
  await pull(ui, 30, 60)
  await ui.setWindowFocused(false)
  await run(w, ui, 300)
  expect((await feedIn(ui)).shown).toBeGreaterThan(was.shown)
  await ui.unmount()
})

test('a random life in the desk\'s pane: pulls, presses, new candles, the member\'s AI, a lower pane, practice in the middle of a pull; no fault, no loop, never over the limit', { timeoutMs: 170_000 }, async ($, on) => {
  const w = await handDesk($, on)
  await chartCall($, { add: ['ema 20', 'supertrend 10 3'] })
  const ui = await handPane($)
  let a = 20261224
  const dice = (): number => {
    a = (a * 48271) % 2147483647
    return a / 2147483647
  }
  let [x, y, isDown, most, gone, drawn] = [40, 8, false, 0, 0, 0]
  await ui.pointer(point('move', x, y))
  for (let k = 0; k < 240; k++) {
    const r = dice()
    if (r < 0.62) {
      x = Math.max(-20, Math.min(140, x + (dice() - 0.5) * 24))
      y = Math.max(-4, Math.min(30, y + (dice() - 0.5) * (dice() < 0.2 ? 12 : 1)))
      await ui.pointer(point('move', x, y, isDown ? 'left' : undefined))
    } else if (r < 0.78) {
      isDown = !isDown
      await ui.pointer(point(isDown ? 'down' : 'up', x, y, 'left'))
    } else if (r < 0.82) await chartCall($, { refresh: true })
    else if (r < 0.85) await chartCall($, { view: new Date(seriesOf('1h').at(-1 - Math.floor(100 + dice() * 1500))?.t ?? 0).toISOString() })
    else if (r < 0.87) await chartCall($, dice() < 0.5 ? { add: ['rsi'] } : { remove: ['rsi'] })
    else if (r < 0.89) {
      // Practice: no module in the tree, with the button still down, and no candle to come in the pane.
      await chartCall($, { replay: '100' })
      expect(await client(ui)).toBe(undefined)
      expect(JSON.stringify(await ui.drawn())).not.toContain('"cut"')
      gone++
      isDown = false
      await chartCall($, { replay: 'off' })
      await fitRegion(ui)
      await ui.pointer(point('move', x, y))
    } else await run(w, ui, 32 + dice() * 260)
    if (k % 6 === 0) {
      const long = await size(ui)
      most = Math.max(most, long)
      if (long > 20_000) drawn++
      expect(JSON.stringify((await client(ui))?.props.props).length).toBeLessThan(100_000)
    }
  }
  if (isDown) await ui.pointer(point('up', x, y, 'left'))
  await run(w, ui, 2500)
  console.log(`random life: largest drawing ${most} characters, ${drawn} looks at a moving chart, practice ${gone} times, module ${await keyOf(ui)}`)
  expect(gone).toBeGreaterThan(0)
  expect(drawn).toBeGreaterThan(5)
  expect(most).toBeLessThan(MAX_CHARS)
  // One module more for each time in practice: none of them failed.
  expect(await keyOf(ui)).toBe(`hand-${gone + 1}`)
  // At rest again: the hooks' picture, and over it at most the cross and its words.
  expect((await boxes(ui)).length).toBeLessThan(40)
  await ui.unmount()
})
