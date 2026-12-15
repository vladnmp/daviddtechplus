// Fewer always-loaded tool words: five desk tools wait behind ToolSearch, each listed by name with one line on
// when to load it; the four in front keep their schemas. No capability goes: every field stays.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import {
  ALERTS_TOOL,
  CHART_TOOL_NAME,
  LOOK_COMMAND,
  LOOK_TOOL,
  SWARM_TOOL,
  TRADES_TOOL,
  WORKSHOP_COMMAND,
  WORKSHOP_TOOL,
} from '../hooks/register'
import { TOUR_QUIZ } from '../hooks/tour'
import { NOW, engine, typed } from './fixtures'

const bytes = (s: string) => new TextEncoder().encode(s).length
const DEFERRED = [SWARM_TOOL, WORKSHOP_TOOL, LOOK_TOOL, ALERTS_TOOL, TRADES_TOOL]
const BANNED = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i

type Spec = { name: string; description: string; inputSchema: { properties: Record<string, unknown> }; isDeferred?: boolean }

async function registered($: Engine, on: On): Promise<Spec[]> {
  engine(on)
  mock.clock(on, { now: NOW })
  const specs: Spec[] = []
  on('tool.register', (_, e) => {
    specs.push(e as unknown as Spec)
    return { value: { tool: `mcp__lab-desk__${e.name}` } }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  return specs
}

test('five tools load by name and four stay in front, with every field they had', async ($, on) => {
  const specs = await registered($, on)
  expect(specs.filter(s => s.isDeferred === true).map(s => s.name).sort()).toEqual(['chart_alerts', 'chart_second_look', 'chart_swarm', 'chart_trades', 'chart_workshop'])
  // The four in front say so in their spec, not by the engine's default.
  expect(specs.filter(s => s.isDeferred === false).map(s => s.name).sort()).toEqual(['chart', 'chart_history', 'chart_read', 'chart_test'])
  const keys = Object.fromEntries(specs.map(s => [s.name, Object.keys(s.inputSchema.properties).join(',')]))
  expect(keys).toEqual({
    chart: 'coin,interval,add,remove,clear,marks,clear_marks,remove_alerts,clear_alerts,layout,save_layout,compare,replay,save,layers,remove_layers,clear_layers,alerts',
    chart_read: 'candles,scan,export',
    chart_history: 'mode,when,coin,interval,ahead,window,file,mark,deep',
    chart_test: 'enter,exit,hold,side,fee,stop,take,coin,coins,interval,mark,deep,file',
    chart_swarm: 'rules,coin,interval,deep,fee,mark,file',
    chart_second_look: 'idea,coin,side',
    chart_alerts: 'action,name,count',
    chart_trades: 'wallet,position,days,review',
    chart_workshop: 'action,name,rule,idea,source,left_out,coin,interval,deep',
  })
  // The chart tool names the five, so an AI on an engine without listing lines still finds them.
  const chart = specs.find(s => s.name === 'chart')
  expect(chart?.description).toContain('More desk tools load by name: chart_swarm, chart_workshop, chart_second_look, chart_alerts, chart_trades.')
})

test('each tool that loads by name has one plain line on when, and a search hint, within the limits', () => {
  for (const t of DEFERRED) {
    expect(t.isDeferred).toBe(true)
    expect(t.whenToUse.length).toBeLessThanOrEqual(400)
    expect(t.searchHint.length).toBeLessThanOrEqual(256)
    expect(t.whenToUse).not.toMatch(/\n/)
    expect(t.searchHint).not.toMatch(/\n/)
    expect(t.whenToUse).toMatch(/^When the person /)
    expect(`${t.whenToUse} ${t.searchHint}`).not.toMatch(BANNED)
  }
  // The words the desk's own "Next:" lines tell the member to say reach the right tool.
  expect(SWARM_TOOL.whenToUse).toMatch(/find me something different/)
  expect(SWARM_TOOL.whenToUse).toMatch(/swarm/)
  expect(WORKSHOP_TOOL.whenToUse).toMatch(/through the Workshop/)
  expect(TRADES_TOOL.whenToUse).toMatch(/open position/)
})

test('the always-loaded tool words stay under 17 KB, the listing lines counted', async ($, on) => {
  const specs = await registered($, on)
  const when = new Map<string, string>(DEFERRED.map(t => [t.name, t.whenToUse]))
  let total = 0
  for (const s of specs) {
    total += s.isDeferred === true ? bytes(`mcp__lab-desk__${s.name}: ${when.get(s.name) ?? ''}\n`) : bytes(JSON.stringify({ name: s.name, description: s.description, input_schema: s.inputSchema }))
  }
  expect(total).toBeLessThan(17_000)
})

test('the slash commands that hand over to a tool that loads by name say its name', async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed(LOOK_COMMAND, 'long SOL here, it bounced off 180'))
  await $.command.run(typed(WORKSHOP_COMMAND, 'dip under the 200 ema'))
  expect(w.fills[0]).toMatch(/Use chart_second_look/)
  expect(w.fills[1]).toMatch(/Use chart_workshop/)
  // The tour's last fill asks only for tools that stay in front.
  expect(TOUR_QUIZ).toMatch(/chart_read/)
  expect(TOUR_QUIZ).not.toMatch(/chart_(swarm|workshop|second_look|alerts|trades)/)
  expect(CHART_TOOL_NAME).toBe('mcp__lab-desk__chart')
})
