// Review 2b, finding 1: show_range says whether a request was spent by comparing the range's `at` with the clock AFTER
// the ask. `at` is taken before the MCP call, so on a real clock (which moves while DaviddTech+ answers) a fresh ask is
// reported as "no new request". The parity test passes only because its mock clock stands still.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME } from '../hooks/register'
import { BRIEF_FIXTURE, NOW, PANE, engine, typed } from './fixtures'

const TOOL = 'mcp__claude_ai_DaviddTech___analyze_asset'
const OK = { content: [{ type: 'text' as const, text: '# BTC/USD brief' }], isError: false, structuredContent: BRIEF_FIXTURE }
const GUEST = { account: 'guest@example.com', tier: 'guest', remaining_today: 2, daily_limit: 3 }
const chart = async ($: Engine, fields: Record<string, unknown>): Promise<string> => String((await $.tool.call({ tool: CHART_TOOL_NAME, ...fields } as never)).result ?? '')

test('show_range: a request that took 2 seconds is still said as spent (1 request)', { timeoutMs: 60_000 }, async ($, on) => {
  // DaviddTech+ takes 2 s to answer, as it does in real life: the clock moves while the ask is on its way.
  let t = NOW
  const w = engine(on, { tools: [TOOL], mcp: () => OK, usage: GUEST, mcpTool: (_s, tool) => (tool === 'analyze_asset' ? ((t += 2000), null) : null) })
  on('clock.now', () => ({ value: t }))
  on('clock.sleep', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }))
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(w.mcpCalls).toHaveLength(0)
  const said = await chart($, { show_range: true })
  // One request was spent...
  expect(w.mcpCalls).toHaveLength(1)
  // ...so the reply must say so, not "no new request".
  expect(said).not.toMatch(/no new request/)
  expect(said).toMatch(/^Asked DaviddTech\+ for the (forecast )?range \(1 request\)/)
  await ui.unmount()
})
