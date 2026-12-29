// After "reset everything": the reply says when the tour comes back, the line it names starts it now, and what it says
// about the files in lab-charts/ is so.

import { expect, test } from 'claude-code/testing'

import { mountAt, textsOf } from './fixtures-d'
import { rangeDesk, typed } from './fixtures-c'

const CARD = /Tour · 1 of 3/

test('reset everything: the tour line it names works at once, the files stay, and the first question says both', { timeoutMs: 120_000 }, async ($, on) => {
  const w = await rangeDesk($, on, 'desktop')
  const say = async (line: string) => {
    const [name = '', ...rest] = line.replace(/^\//, '').split(' ')
    return String(((await $.command.run(typed(name, rest.join(' ')))) as { text?: string }).text ?? '')
  }
  const card = async () => {
    const m = await mountAt($, 'desktop', 110, 40)
    const has = (await textsOf(m)).some(t => CARD.test(t))
    await m.unmount()
    return has
  }
  await say('/lab-chart BTC 1h')
  await say('/lab tour off')
  expect(await say('/lab-chart save')).toMatch(/^Saved/)
  const files = [...w.files.keys()].filter(f => f.includes('lab-charts/'))
  expect(files.length).toBeGreaterThan(2)
  const ask = await say('/lab-chart reset')
  expect(ask).toMatch(/lab-charts\/ stay/)
  const reply = await say('/lab-chart reset everything')
  // Said, and so.
  expect(reply).toMatch(/lab-charts\/ stay/)
  for (const f of files) expect((w.files.get(f) ?? '').length).toBeGreaterThan(0)
  expect(reply).toMatch(/tour starts again in your next session/)
  await say('/lab-chart BTC 1h')
  expect(await card()).toBe(false)
  const line = /(\/lab tour) starts it now/.exec(reply)?.[1]
  expect(line).toBe('/lab tour')
  await say(line as string)
  expect(await card()).toBe(true)
})

test('reset everything: the next session is told of in the reply, and the saved note it reads has the tour at its first step', { timeoutMs: 120_000 }, async ($, on) => {
  const w = await rangeDesk($, on, 'desktop')
  const say = async (name: string, args: string) => String(((await $.command.run(typed(name, args))) as { text?: string }).text ?? '')
  await say('lab-chart', 'BTC 1h')
  await say('lab', 'tour off')
  expect(await say('lab-chart', 'reset everything')).toMatch(/next session/)
  // Used again before the window closes, as members do.
  await say('lab-chart', 'ETH 4h')
  // What the next session reads: the tour at its first step.
  expect(w.store.get('tourStep')).toBe(1)
})
