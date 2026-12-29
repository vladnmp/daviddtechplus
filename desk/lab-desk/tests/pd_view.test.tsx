// A view asked for in the call that opens the chart: the pane opens with it, and the reply never says that the desktop
// chart cannot. And the candles across are one number: in the reply, in chart_read and on the screen.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, NO_HAND, NO_ZOOM, READ_TOOL_NAME } from '../hooks/register'
import { rangeDesk, typed } from './fixtures-c'
import { colsOf, deskD, mountAt, svgOf } from './fixtures-d'
import type { Mounted } from './fixtures-d'

const call = async ($: Engine, fields: Record<string, unknown>): Promise<string> => String((await $.tool.call({ tool: CHART_TOOL_NAME, ...fields } as never)).result ?? '')
const readText = async ($: Engine): Promise<string> => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
/** The picture once the pane stands still (a view that waited is taken after the first drawing). */
async function settled(pane: Mounted): Promise<string> {
  let was = ''
  for (let k = 0, same = 0; k < 40 && same < 4; k++) {
    const svg = await svgOf(pane)
    same = svg === was ? same + 1 : 0
    was = svg
  }
  return was
}
/** The candles across as the chart's own line says them. */
const across = (text: string): number => Number(/The pane shows (\d+) candles across/.exec(text)?.[1])

const VIEWS = ['168 candles', 'prices 46000 to 53000', 'zoom out', 'zoom in']
const want = new Map<string, string>()
for (const view of VIEWS) {
  test(`${view}, asked on a chart that is drawn`, { timeoutMs: 60_000 }, async ($, on) => {
    await deskD($, on, 'desktop', 'BTC 1h')
    const pane = await mountAt($, 'desktop', colsOf(900), 44)
    const plain = await settled(pane)
    await call($, { view })
    want.set(view, await settled(pane))
    expect(want.get(view)).not.toBe(plain)
    await pane.unmount()
  })
  test(`${view}, asked in the call that opens the chart: the same picture, and nothing untrue is said`, { timeoutMs: 60_000 }, async ($, on) => {
    await rangeDesk($, on, 'desktop')
    await $.command.run(typed('lab', 'tour off'))
    const said = await call($, { coin: 'BTC', interval: '1h', view })
    expect(said).not.toContain(NO_HAND)
    expect(said).not.toContain(NO_ZOOM)
    expect(said).toContain(view)
    const pane = await mountAt($, 'desktop', colsOf(900), 44)
    expect(await settled(pane)).toBe(want.get(view) as string)
    await pane.unmount()
  })
}

test('the view waits for its own chart alone: another chart opened meanwhile is drawn as ever', { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on, 'desktop')
  await call($, { coin: 'BTC', interval: '1h', view: '30 candles' })
  await call($, { coin: 'ETH', interval: '1h' })
  const pane = await mountAt($, 'desktop', colsOf(900), 44)
  await settled(pane)
  expect(await readText($)).not.toMatch(/The pane shows 3\d candles/)
  await call($, { coin: 'BTC', interval: '1h' })
  await settled(pane)
  expect(await readText($)).not.toMatch(/The pane shows 3\d candles/)
  await pane.unmount()
})

test('in a terminal the sentence stays: it is true there', { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on, 'terminal')
  expect(await call($, { coin: 'BTC', interval: '1h', view: '168 candles' })).toContain(NO_HAND)
  expect(await call($, { coin: 'ETH', interval: '1h', view: 'zoom in' })).toContain(NO_ZOOM)
})

test('more candles than fit: the reply, the same call\'s chart line and chart_read say the number on the screen', { timeoutMs: 60_000 }, async ($, on) => {
  await deskD($, on, 'desktop', 'BTC 1h')
  const pane = await mountAt($, 'desktop', colsOf(1400), 44)
  await settled(pane)
  const said = await call($, { view: '5000 candles' })
  await settled(pane)
  const drawn = across(await readText($))
  expect(drawn).toBeGreaterThan(50)
  expect([Number(/^(\d+) candles across/.exec(said)?.[1]), across(said)]).toEqual([drawn, drawn])
  await pane.unmount()
})

test('where zoom in ends, the reply names the count that goes closer, and it does', { timeoutMs: 60_000 }, async ($, on) => {
  await deskD($, on, 'desktop', 'BTC 1h')
  const pane = await mountAt($, 'desktop', colsOf(900), 44)
  let said = ''
  for (let k = 0; k < 8 && !said.startsWith('This is the closest'); k++) {
    said = await call($, { view: 'zoom in' })
    await settled(pane)
  }
  const closest = await settled(pane)
  const view = /"(\d+ candles)" goes closer/.exec(said)?.[1] ?? ''
  expect(view).toMatch(/^\d+ candles$/)
  await call($, { view })
  const bodies = (svg: string) => (svg.match(/<rect /g) ?? []).length
  expect(bodies(await settled(pane))).toBeLessThan(bodies(closest))
  await pane.unmount()
})
