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
import { pythonScript } from '../hooks/export'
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

test('five tools load by name and four stay in front, with every field they had', { timeoutMs: 20000 }, async ($, on) => {
  const specs = await registered($, on)
  expect(specs.filter(s => s.isDeferred === true).map(s => s.name).sort()).toEqual(['chart_alerts', 'chart_second_look', 'chart_swarm', 'chart_trades', 'chart_workshop'])
  // The four in front say so in their spec, not by the engine's default.
  expect(specs.filter(s => s.isDeferred === false).map(s => s.name).sort()).toEqual(['chart', 'chart_history', 'chart_read', 'chart_test'])
  const keys = Object.fromEntries(specs.map(s => [s.name, Object.keys(s.inputSchema.properties).join(',')]))
  expect(keys).toEqual({
    // 1.5.5: tour, view and undo on the chart tool, trades and watchlist on chart_read (what /lab tour, the chart bar's Now,
    // undo, the Test trades picker and /lab-scan now do, for the member's AI). Stream P: every other pane button, picker,
    // key, command and setting as a field (trade, guess, readout, show_range, refresh, watchlist, fees, rules, settings,
    // close, reset, forget_layout; learn on chart_read; on, off, clear and link on chart_alerts; keep on chart_trades).
    chart: 'coin,interval,add,remove,clear,marks,clear_marks,remove_alerts,clear_alerts,layout,forget_layout,save_layout,compare,replay,save,layers,remove_layers,clear_layers,tour,view,trade,guess,undo,readout,show_range,refresh,watchlist,fees,rules,settings,close,reset,alerts',
    chart_read: 'candles,scan,export,trades,watchlist,learn,new',
    chart_history: 'mode,when,coin,interval,ahead,window,file,mark,deep',
    chart_test: 'enter,exit,hold,side,fee,stop,take,coin,coins,interval,mark,deep,file,fill,size',
    chart_swarm: 'rules,coin,interval,deep,fee,mark,file',
    chart_second_look: 'idea,coin,side',
    chart_alerts: 'action,link,name,count',
    chart_trades: 'wallet,position,days,keep,review,check,size,notice,live',
    chart_workshop: 'action,name,rule,idea,source,left_out,coin,interval,deep',
  })
  // The chart tool names the five, so an AI on an engine without listing lines still finds them.
  const chart = specs.find(s => s.name === 'chart')
  // 1.5.5: each with a few words on what it does, and chart_alerts set apart from this tool's own alerts field.
  const pointer = /More desk tools load by name: .+$/.exec(chart?.description ?? '')?.[0] ?? ''
  expect(pointer).toMatch(/^More desk tools load by name: chart_swarm \(.+\), chart_workshop \(.+\), chart_second_look \(.+\), chart_alerts \(.+\), chart_trades \(.+\)\.$/)
  expect(pointer).toMatch(/chart_alerts \(their TradingView alerts[^)]*price and condition alerts are the alerts field here\)/)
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

test('the always-loaded tool words stay under 20.5 KB, the listing lines counted', { timeoutMs: 20000 }, async ($, on) => {
  const specs = await registered($, on)
  const when = new Map<string, string>(DEFERRED.map(t => [t.name, t.whenToUse]))
  let total = 0
  for (const s of specs) {
    total += s.isDeferred === true ? bytes(`mcp__lab-desk__${s.name}: ${when.get(s.name) ?? ''}\n`) : bytes(JSON.stringify({ name: s.name, description: s.description, input_schema: s.inputSchema }))
  }
  // 1.5.5 raised it from 17 KB: the tour, view, undo, trades and watchlist fields and the pointer line's few words a
  // tool, about 1 KB in all (17,787 bytes measured; 1.5.4's 16,812 had 188 to spare). Titles are not counted here.
  // Stream P raised it to 20 KB: every pane button, picker, key, command and setting as a field (trade, guess, readout,
  // show_range, refresh, watchlist, fees, rules, settings, close, reset, forget_layout and learn on the two tools in
  // front) and the chart tool's one sentence that says so: about 2 KB (19,877 bytes measured), each field one short line.
  // 1.5.6 raises it to 20,500: rc155 measures 19,956 (44 to spare), and 1.5.6 adds about 230 (the test tool's fill and
  // size, the alerts clause, the tour's next).
  expect(total).toBeLessThan(20_500)
})

test('a hint for the AI only: the test\'s trades file can become a full QuantStats report or meet plain statsforecast baselines', { timeoutMs: 20000 }, async ($, on) => {
  const specs = await registered($, on)
  const words = specs.find(s => s.name === 'chart_test')?.description ?? ''
  const tool = 'Its trades go to lab-charts/<coin>_<tf>_test_<time>_trades.csv, ready for a full QuantStats report or a check against plain statsforecast baselines.'
  const py = "# A Lab test's trades are in lab-charts/<coin>_<tf>_test_<time>_trades.csv: QuantStats makes a full report of them, statsforecast plain baselines to compare."
  expect(words).toContain(tool)
  // In the Python export's header, a comment line after the first, the file's own name still filled in.
  const script = pythonScript(['ema20'], 'BTC', '1h')
  expect(script.split('\n')[0]).toBe('# Lab desk indicators: the same math as the chart (TradingView ta.* conventions).')
  expect(script.split('\n')).toContain(py)
  expect(script).toContain('Run: python lab_btc_1h.py')
  // A hint, never steps: one library named for the report, nothing to install or run, no member words.
  for (const hint of [tool, py]) {
    expect(hint).not.toMatch(BANNED)
    expect(hint).not.toMatch(/pip install|import |step|first,|then /i)
    expect(hint.match(/QuantStats/g)).toHaveLength(1)
  }
})

test('the slash commands that hand over to a tool that loads by name say its name', { timeoutMs: 20000 }, async ($, on) => {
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
