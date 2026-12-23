// A fee a test can't take (1% a side or more, under 0, no number) is said back (1.5.6): nothing runs, no try is
// counted, practice stays on. Before, the desk's usual fee was paid in its place without a word.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { READ_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { BANNED, rangeDesk, typed } from './fixtures-c'
import type { RangeWorld } from './fixtures-c'

const ask = async ($: Engine, tool: string, args: Record<string, unknown>) => String((await $.tool.call({ tool, ...args } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string) => String((await $.command.run(typed(command, args))).text ?? '')
const NO = (fee: string) => `Test: a fee a side is between 0 and 1%, so ${fee} can't be right. Nothing ran, so no try is counted. With no fee given, a test pays the usual one.\nNext: ask Claude "the same test with fee 0.05"`
/** What a run leaves behind: the tries counted, the ledger, the lists and the files written. */
const left = (w: RangeWorld) => JSON.stringify([w.store.get('tries'), w.store.get('triesTotal'), w.store.get('ledger'), w.store.get('testlist'), [...w.files.keys()]])

test('a test: a fee of 1% or more is refused, typed, in its field or inside the rule; nothing runs', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  const before = left(w)
  const base = { coin: 'BTC', interval: '1h', enter: 'close > open', hold: 3 }
  const reads = w.reads.length
  expect(await run($, 'lab-test', 'close > open hold 3 fee 1.5')).toBe(NO('1.5%'))
  expect(await run($, 'lab-test', 'close > open hold 3 fee 1%')).toBe(NO('1%'))
  expect(await ask($, TEST_TOOL_NAME, { ...base, fee: 1.5 })).toBe(NO('1.5%'))
  expect(await ask($, TEST_TOOL_NAME, { ...base, fee: '4.5%' })).toBe(NO('4.5%'))
  expect(await ask($, TEST_TOOL_NAME, { ...base, fee: -0.01 })).toBe(NO('-0.01%'))
  expect(await ask($, TEST_TOOL_NAME, { ...base, fee: 'low' })).toBe(NO('"low"'))
  // To 4 decimals this one is 1%: refused too, never taken and then dropped for the usual fee.
  expect(await ask($, TEST_TOOL_NAME, { ...base, fee: 0.99996 })).toBe(NO('0.99996%'))
  // Across coins, and on years of candles.
  expect(await run($, 'lab-test', 'close > open hold 3 fee 2 across BTC ETH')).toBe(NO('2%'))
  expect(await ask($, TEST_TOOL_NAME, { ...base, deep: true, fee: 2 })).toBe(NO('2%'))
  expect([left(w), w.reads.length]).toEqual([before, reads])
  expect(NO('1.5%')).not.toMatch(BANNED)
})

test('a fee a test takes still runs and is said, and none given pays the usual one', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on)
  const base = { coin: 'BTC', interval: '1h', enter: 'close > open', hold: 3, mark: false }
  expect(await ask($, TEST_TOOL_NAME, { ...base, fee: 0.99 })).toMatch(/ Fee 0\.99% a side \(as asked\)/)
  expect(await ask($, TEST_TOOL_NAME, { ...base, fee: 0 })).toMatch(/ Fee 0% a side \(as asked\)/)
  for (const fee of [undefined, null, '', '%']) expect(await ask($, TEST_TOOL_NAME, { ...base, ...(fee === undefined ? {} : { fee }) })).toMatch(/ Fee 0\.045% a side/)
  expect(w.store.get('triesTotal')).toEqual({ 'BTC 1h': 1 })
})

test('practice stays on when the fee is refused', { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-chart', 'practice 100')
  expect(await run($, 'lab-test', 'close > open hold 3 fee 1.5')).toBe(NO('1.5%'))
  expect(await ask($, READ_TOOL_NAME, { candles: 1 })).toContain('Bar replay is on')
})

test('a Swarm: a refused fee, its own or one rule of it, runs none of the rules', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on)
  await run($, 'lab-chart', 'BTC 1h')
  const before = left(w)
  const no = (fee: string) => `Swarm: a fee a side is between 0 and 1%, so ${fee} can't be right. Nothing ran, so no try is counted. With no fee given, a rule pays the usual one.\nNext: ask Claude "the same rules with fee 0.05"`
  const rules = ['close > open hold 3 short', 'close > open hold 5 short']
  expect(await ask($, SWARM_TOOL_NAME, { coin: 'BTC', interval: '1h', rules, fee: 1.5 })).toBe(no('1.5%'))
  expect(await ask($, SWARM_TOOL_NAME, { coin: 'BTC', interval: '1h', rules: [...rules, 'close > open hold 9 short fee 2'] })).toBe(no('2% (close > open hold 9 short fee 2)'))
  expect(await run($, 'lab-swarm', 'BTC 1h: close > open hold 3 short; close > open hold 9 short fee 2%')).toBe(no('2% (close > open hold 9 short fee 2%)'))
  expect(left(w)).toBe(before)
  // With a fee a test takes, all of them run.
  expect(await ask($, SWARM_TOOL_NAME, { coin: 'BTC', interval: '1h', rules, fee: 0.5 })).toMatch(/^Swarm: 2 rules on BTC 1h/)
  expect(left(w)).not.toBe(before)
})
