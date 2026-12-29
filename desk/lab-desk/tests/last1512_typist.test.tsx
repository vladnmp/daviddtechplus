import { expect, test } from 'claude-code/testing'
import type { Windows } from './fixtures-typist'
import { typeMarks, typeRules, typeWatch } from './fixtures-typist'
import { LONG, desk } from './fixtures-pa'

/** A quick part of the random member (tests/fixtures-typist.tsx): one window, and now and then another one that saves its own change. */
const MORE = { xyz: { COIN: 210, TSLA: 260, NOW: 890 } }
const at = (d: Awaited<ReturnType<typeof desk>>): Windows => ({
  type: (_, line) => {
    const [, name = '', rest = ''] = /^\/(\S+)\s*([\s\S]*)$/.exec(line) ?? []
    return d.cmd(name, rest)
  },
  get: k => d.store.get(k),
  put: (k, v) => void d.store.set(k, v),
})

test('a random member at the watchlist: each line does what it says or nothing, and what is left out is said', LONG, async ($, on) => {
  const run = await typeWatch(at(await desk($, on, MORE)), 7, 130)
  expect(run.wrong).toEqual([])
  expect(run.lines > 130).toBe(true)
})

test('a random member at the drawings: a removal takes off what was named or nothing, and a note stays whole', LONG, async ($, on) => {
  const run = await typeMarks(at(await desk($, on, MORE)), 11, 130, { name: 'XRP', price: 2.1 })
  expect(run.wrong).toEqual([])
  expect(run.lines > 130).toBe(true)
})

test('a random member at the rules: every rule is said back whole and saved letter for letter', LONG, async ($, on) => {
  const run = await typeRules(at(await desk($, on, MORE)), 3, 130)
  expect(run.wrong).toEqual([])
  expect(run.lines > 130).toBe(true)
})
