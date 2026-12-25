// 1.5.8: since a newer version of the app, an answer of a connected service can come without `structuredContent` (when
// another add-on listens to tool calls, as daviddtech-charts does): the same data is then JSON in the last text block.
// Found live on 25 Dec 2026: no TradingView link and no forecast range on a desk with every add-on installed.

import { expect, test } from 'claude-code/testing'

import { dataOf } from '../hooks/forecast'
import { BRIEF_FIXTURE, candlesFixture } from './fixtures'
import { started } from './fixtures-r1'
import { FEED, HOOK } from './fixtures-r2'

const asText = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }], isError: false })
const LINK = { action: 'link', webhook_url: HOOK, feed_url: FEED, message: '{"name":"My alert"}', strategy_message: '{"name":"My strategy"}' }

test('dataOf reads the structured part, else the JSON of the last text block, else nothing', () => {
  expect(dataOf({ content: [{ type: 'text', text: '{"a":1}' }], structuredContent: { a: 2 } })).toEqual({ a: 2 })
  expect(dataOf({ content: [{ type: 'text', text: 'In words.' }, { type: 'text', text: ' {"a":1}\n' }] })).toEqual({ a: 1 })
  expect(dataOf({ content: [{ type: 'text', text: '{"a":1}' }, { type: 'text', text: 'In words.' }] })).toEqual({ a: 1 })
  expect(dataOf({ content: [{ type: 'text', text: '{"a":1' }, { type: 'image' }, null] })).toBe(undefined)
  expect(dataOf({ content: [{ type: 'text', text: '# BTC/USD brief' }] })).toBe(undefined)
  expect(dataOf({ content: [] })).toBe(undefined)
  expect(dataOf({})).toBe(undefined)
})

test('the forecast range is drawn from an answer that carries its data as text', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {
    tools: ['Bash', 'mcp__daviddtechplus__analyze_asset'],
    candles: () => candlesFixture(60),
    mcp: () => asText(BRIEF_FIXTURE),
  })
  const open = r.run('lab-chart', 'BTC 1h')
  await r.clock.advance(2000)
  await open
  await r.beats(3)
  const said = await r.read()
  expect(said).not.toMatch(/cannot read|needs an update/)
  expect(said).toMatch(/DaviddTech\+ forecast range on the chart/)
})

test('/lab-tv on takes the link from an answer that carries its data as text', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {
    tools: ['Bash', 'mcp__daviddtechplus__analyze_asset'],
    mcpTool: (_, tool) => (tool === 'tv_alerts' ? asText(LINK) : null),
    mcp: () => asText(BRIEF_FIXTURE),
    feed: () => ({ status: 200, body: { ok: true, now: Date.now(), alerts: [] } }),
  })
  const said = r.run('lab-tv', 'on')
  await r.clock.advance(12_000)
  const text = String(await said)
  expect(text).toContain(HOOK)
  expect(text).toMatch(/alerts on/)
})

test('/lab-tv on with no DaviddTech+ in the session says that a new connection needs a new session', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, { tools: ['Bash'] })
  const said = r.run('lab-tv', 'on')
  await r.clock.advance(12_000)
  expect(String(await said)).toMatch(/Just connected it\? Open a new session/)
})
