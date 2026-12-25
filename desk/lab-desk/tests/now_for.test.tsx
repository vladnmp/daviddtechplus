// An answer about now (moments like now, a plan from now, the tour) shows on the live chart, also when the chart was looking back.
import { expect, test } from 'claude-code/testing'

import { chartCall, feedIn, handDesk, handPane, readText } from './fixtures-hand'
import { HISTORY_TOOL_NAME } from '../hooks/register'
import { typed } from './fixtures-c'

const DAY = 24 * 3_600_000
const BACK = 'Looking back: candles up to'
const back = async ($: Parameters<typeof chartCall>[0]) => {
  await readText($)
  const ui = await handPane($)
  const newest = (await feedIn(ui)).newest ?? 0
  await ui.unmount()
  await chartCall($, { view: new Date(newest - 8 * DAY).toISOString().slice(0, 16) })
  expect(await readText($)).toContain(BACK)
  return newest
}

test('moments like now: the paths ahead are drawn, so the chart goes to now and says so', { timeoutMs: 60_000 }, async ($, on) => {
  await handDesk($, on)
  await back($)
  const said = String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'like' } as never)).result ?? '')
  expect(said).toContain('The chart was looking back; it is at now again')
  expect(await readText($)).not.toContain(BACK)
})

test('like now without marks leaves the chart where it is', { timeoutMs: 60_000 }, async ($, on) => {
  await handDesk($, on)
  await back($)
  const said = String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'like', mark: false } as never)).result ?? '')
  expect(said).not.toContain('it is at now again')
  expect(await readText($)).toContain(BACK)
})

test('a plan from now goes to now; a level and a plan with a past start do not', { timeoutMs: 60_000 }, async ($, on) => {
  await handDesk($, on)
  const newest = await back($)
  await chartCall($, { marks: [{ price: 47000, label: 'level' }] })
  expect(await readText($)).toContain(BACK)
  await chartCall($, { marks: [{ kind: 'plan', price: 47000, stop: 46000, take: 49000, time: new Date(newest - 9 * DAY).toISOString() }] })
  expect(await readText($)).toContain(BACK)
  expect(await chartCall($, { marks: [{ kind: 'plan', price: 47500, stop: 46500, take: 49500 }] })).toContain('it is at now again')
  expect(await readText($)).not.toContain(BACK)
})

test('the tour, by the tool and typed, starts on the live chart', { timeoutMs: 60_000 }, async ($, on) => {
  await handDesk($, on)
  await back($)
  await chartCall($, { tour: 'start' })
  expect(await readText($)).not.toContain(BACK)
  await back($)
  await $.command.run(typed('lab', 'tour'))
  expect(await readText($)).not.toContain(BACK)
})
