// Review 2 (scratch), batch D: runs on 1.5.4 and 1.5.5 alike (no new module imported).
import { expect, test } from 'claude-code/testing'

import { READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { quietEnd, rangeDesk, typed } from './fixtures-c'

const call = async ($: { tool: { call: (i: never) => Promise<{ result?: unknown }> } }, input: Record<string, unknown>) => String((await $.tool.call(input as never)).result ?? '')

test('RV-D1 on a surface with no pane that can look back, a test does not leave chart_read on old candles', { timeoutMs: 180_000 }, async ($, on) => {
  await rangeDesk($, on, 'web' as never, { series: quietEnd })
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const text = await call($, { tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  const line = text.split('\n').find(l => /unseen trades/.test(l)) ?? ''
  // Coming back to the same chart does not bring it back to now either.
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const read = await call($, { tool: READ_TOOL_NAME, candles: 1 })
  expect({ line, looking: read.split('\n').filter(l => /^Looking back/.test(l)) }).toEqual({ line: line.replace(/ The chart now shows that one\./, ''), looking: [] })
})
