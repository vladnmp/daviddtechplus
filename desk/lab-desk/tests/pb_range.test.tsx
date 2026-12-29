// The member counts their forecast requests: a request that went out in a call is said by that call, whoever in it asked.

import { expect, mock, test } from 'claude-code/testing'

import { CHART_TOOL_NAME } from '../hooks/register'
import { BRIEF_FIXTURE, NOW, engine } from './fixtures'

const TOOL = 'mcp__claude_ai_DaviddTech___analyze_asset'
const OK = { content: [{ type: 'text' as const, text: '# BTC/USD brief' }], isError: false, structuredContent: BRIEF_FIXTURE }

test('show_range in the call that opens the chart, or changes its coin: each request that went out is counted, and none that did not', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { tools: [TOOL], mcp: () => OK })
  mock.clock(on, { now: NOW })
  mock.store(on)
  const spent = () => w.mcpCalls.filter(c => JSON.stringify(c).includes('analyze_asset')).length
  const call = async (fields: Record<string, unknown>): Promise<[number, boolean]> => {
    const was = spent()
    const said = String((await $.tool.call({ tool: CHART_TOOL_NAME, ...fields } as never)).result ?? '')
    expect(said).toMatch(/forecast range/)
    return [spent() - was, /\(1 request\)/.test(said) && !/no new request/.test(said)]
  }
  expect(await call({ coin: 'BTC', interval: '1d', show_range: true })).toEqual([1, true])
  expect(await call({ coin: 'ETH', show_range: true })).toEqual([1, true])
  // Kept from a moment ago: nothing went out, and nothing is counted.
  expect(await call({ coin: 'BTC', show_range: true })).toEqual([0, false])
  expect(await call({ show_range: true })).toEqual([0, false])
})
