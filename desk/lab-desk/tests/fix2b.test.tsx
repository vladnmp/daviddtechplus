// Fix 2b: the render audit's findings and the review's "by reading" ones, each as a test (the review's own proofs are
// the rv2b_* files beside this one).

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { commandHelp, shortHelp } from '../hooks/help'
import { sinceForms, sinceLine } from '../hooks/nav'
import { CHART_TOOL_NAME, READ_TOOL_NAME, RELEASES, TEST_TOOL_NAME, warmSettled } from '../hooks/register'
import { TOUR_DONE, TOUR_DONE_HINT, TRY_LINE, tourAiLine, tourTermForms, tourText } from '../hooks/tour'
import { BRIEF_FIXTURE, NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import { rangeDesk } from './fixtures-c'
import { colsOf, mountAt } from './fixtures-d'

const BANNED = /\b(buy|sell|signals?|targets?|edge)\b|expected move/i
function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}
const call = async ($: Engine, tool: string, fields: Record<string, unknown> = {}): Promise<string> => String((await $.tool.call({ tool, ...fields } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string): Promise<string> => String((await $.command.run(typed(command, args) as never)).text ?? '')
const DAY = 86_400_000

test('the reset list says what goes in plain words, never the store\'s own names, and keeps only what there is to keep', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const m = memStore(on, { guideDone: true, tourStep: 0, lastVisit: { at: NOW - 3_600_000, coin: 'BTC', tf: '1h' }, triesTotal: { 'BTC 1h': 3 }, alertsSaid: [], studies: ['rsi 14'], newSeen: '1.5.5', tips: {} })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ask = await run($, 'lab-chart', 'reset')
  expect(ask).toMatch(/^Reset clears nothing yet\. Reset everything:\n/)
  expect(ask).toContain('· wipes 8 saved items: the tour, where you left the desk, your test counts, the alerts already said, your indicators, the hints already shown')
  for (const key of m.keys()) expect(ask).not.toContain(key)
  // No rules and no bench: the desk keeps nothing, as the wipe then says ("The desk keeps nothing now."); the member's files stay.
  expect(ask).toContain('\nFiles saved in lab-charts/ stay.\n')
  expect(ask).not.toContain('It keeps')
  expect(ask).not.toMatch(/your rules/)
  expect(ask).not.toMatch(BANNED)
  expect(ask.split('\n').at(-1)).toBe('Next: /lab-chart reset everything')
  // The list wiped nothing.
  expect(m.size).toBe(8)
  // The member's AI shows the same list.
  expect(await call($, CHART_TOOL_NAME, { reset: 'ask' })).toContain('your test counts')
})

test('"Since yesterday" is for a gap of one to two days; a week is "Since last time"; the short forms keep the try count', () => {
  const visit = { at: 0, coin: 'BTC', tf: '1h', test: 'rsi < 35 hold 24 stop 2% take profit 3%', testOn: 'BTC 1h' }
  const p = { alertsSaid: 1, bench: 0, visit, tries: 3 }
  expect(sinceLine({ ...p, gapMs: DAY / 2 })).toMatch(/^Since last time: /)
  expect(sinceLine({ ...p, gapMs: DAY + 6 * 3_600_000 })).toMatch(/^Since yesterday: /)
  expect(sinceLine({ ...p, gapMs: 7 * DAY })).toMatch(/^Since last time: /)
  const line = sinceLine({ ...p, gapMs: DAY + 6 * 3_600_000 })
  expect(sinceForms(line)).toEqual([line, 'Since yesterday: 1 alert came true · 3 tries on BTC 1h.', 'Since yesterday: 1 alert · 3 tries on BTC 1h.'])
  // The form a 60-column terminal row takes still has the count.
  expect(sinceForms(line).find(f => f.length <= 60)).toBe('Since yesterday: 1 alert came true · 3 tries on BTC 1h.')
  // No try count kept: the test's place alone; a line with no test stays as it is.
  expect(sinceForms(sinceLine({ ...p, tries: null, gapMs: 0 }))[1]).toBe('Since last time: 1 alert came true · last test BTC 1h.')
  expect(sinceForms('Since last time: 2 ideas on the bench.')).toEqual(['Since last time: 2 ideas on the bench.', 'Since last time: 2 ideas.'])
  expect(sinceForms('')).toEqual([''])
})

test('a 60-column terminal shows the return line with its try count, not cut before it', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0, alertsSaid: [], lastVisit: { at: NOW - 3_600_000, coin: 'BTC', tf: '1h', test: 'rsi < 35 hold 24 stop 2% take profit 3%', testOn: 'BTC 1h' }, triesTotal: { 'BTC 1h': 3 } })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const wide = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: 40 } } })
  expect((await wide.find({ type: 'Text', text: /^Since last time: / }))?.text).toBe('Since last time: last test BTC 1h: rsi < 35 hold 24 stop 2% take profit 3% (3 tries there so far).')
  await wide.unmount()
  const narrow = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 60, scroll: { offset: 0, bodyRows: 40 } } })
  expect((await narrow.find({ type: 'Text', text: /^Since last time: / }))?.text).toBe('Since last time: 3 tries on BTC 1h.')
  await narrow.unmount()
})

test('/lab help reads at 60 columns: the group, its command, then the ask; /lab-tv help ends on a Next that changes nothing', () => {
  const rows = shortHelp().split('\n').filter(l => /\/lab-/.test(l) && !/^(More|Next): /.test(l))
  expect(rows.length).toBe(5)
  for (const r of rows) {
    // The command sits right after the group and runs as it stands, within the first 40 columns, so a narrow terminal wraps only the ask.
    expect(r).toMatch(/^[A-Z][a-z ]+ +\/lab-[a-z-]+ .+ +"[^"]+"$/)
    expect(r.indexOf('"')).toBe(40)
    expect(r.length).toBeLessThan(80)
    expect(r).not.toMatch(BANNED)
  }
  expect(rows[0]).toBe('See         /lab-chart ETH 4h           "show ETH 4h with RSI"')
  expect(commandHelp('lab-tv')?.split('\n').at(-1)).toBe('Next: /lab-tv')
})

test('tour step 3 says why tests are counted on every width, names BTC 1h, and tells the member\'s AI to say it first', () => {
  const forms = tourTermForms(3, { isPractice: false, isGuessed: false })
  // 60 columns leave 51 characters beside Skip; 80 leave 71.
  expect(forms.find(f => f.length <= 51)).toBe('Tour 3/3 · ask Claude; tests counted to judge luck')
  expect(forms.find(f => f.length <= 71)).toBe('Tour 3/3 · ask Claude for a test; each counts, to judge luck fairly.')
  for (const f of forms.slice(0, 4)) expect(f).toMatch(/luck/)
  for (const f of forms) expect(f).not.toMatch(BANNED)
  expect(tourText(3)).toMatch(/^Tour 3 of 3: your own test, on BTC 1h\. /)
  expect(tourText(3)).not.toMatch(/on the chart you see/)
  expect(tourAiLine(3)).toContain(`${TRY_LINE} Say that to them in one line before you run it. Their next step: ask Claude "`)
  expect(tourAiLine(2)).not.toMatch(/Say that to them/)
  // Step 2 in practice, once a guess is in: the pane still offers Higher and Lower, and the row says so.
  expect(tourTermForms(2, { isPractice: true, isGuessed: true })).toEqual(['Tour 2 of 3 · press x for Back to live, or guess again.', 'Tour 2 of 3 · press x for Back to live.', 'Tour 2/3 · x: Back to live'])
  // Step 1 no longer says the same ask twice in the desktop welcome.
  expect(tourText(1)).toBe('Tour 1 of 3: press Explain this chart, or ask for it here.\nNext: ask Claude "explain this chart"')
})

test('Tour done points at one next thing while the test\'s trades are on the chart; the test reply ends on Next and its data lines', { timeoutMs: 120_000 }, async ($, on) => {
  // A new member on the tour (the chat said it), and a rule that trades on this fixture.
  await rangeDesk($, on)
  expect(await run($, 'lab', '')).toMatch(/\nTour 1 of 3: /)
  await warmSettled()
  const ran = await call($, TEST_TOOL_NAME, { enter: 'close > open', hold: 2 })
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  // The chart-now and tour lines sit before the reply's own Next line; the data and source lines stay last.
  const lines = ran.trimEnd().split('\n')
  const next = lines.findLastIndex(l => /^Next: /.test(l))
  const tour = lines.findIndex(l => /^Tour: done/.test(l))
  const now = lines.findIndex(l => /^The chart now shows /.test(l))
  expect(tour).toBeGreaterThan(0)
  expect(now).toBeGreaterThan(0)
  expect(next).toBeGreaterThan(Math.max(tour, now))
  for (const l of lines.slice(next + 1)) expect(l).toMatch(/^(Market data|Source): /)
  expect(await pane.find({ type: 'Text', text: TOUR_DONE })).toBeTruthy()
  expect(await pane.find({ type: 'Text', text: TOUR_DONE_HINT })).toBeTruthy()
  expect(await pane.find({ type: 'Select', key: 'trades' })).toBeTruthy()
  expect(TOUR_DONE_HINT).not.toMatch(BANNED)
  await pane.unmount()
})

test('chart_read new is /lab new for the member\'s AI: the same words, nothing opened, nothing written', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const m = memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const before = JSON.stringify([...m.entries()])
  const said = await call($, READ_TOOL_NAME, { new: true })
  expect(said).toMatch(/^What's new on the Lab desk:\n· \d+\.\d+\.\d+: /)
  // The newest release in five lines at most, the two before it in one each, and one next step.
  const lines = said.split('\n')
  const newest = lines.slice(1, lines.findIndex(l => l.startsWith(`· ${RELEASES[1]!.v}: `)))
  expect(newest.length).toBeLessThanOrEqual(5)
  expect(newest.slice(1).every(l => l.startsWith('  · '))).toBe(true)
  expect(lines.slice(1 + newest.length).map(l => /^(· [\d.]+: |Next: \/la)/.exec(l)?.[0])).toEqual([`· ${RELEASES[1]!.v}: `, `· ${RELEASES[2]!.v}: `, 'Next: /la'])
  expect(said).not.toMatch(BANNED)
  // What the new try count means, with its cost and no rate.
  expect(said).toContain('the same rule tried on more timeframes now needs more to beat luck')
  expect(said).toContain('a rule that works on one timeframe is found less often after tries on others')
  expect(newest.join('\n')).not.toMatch(/\d%/)
  expect(JSON.stringify([...m.entries()])).toBe(before)
  expect(w.opens).toEqual([])
  expect(said).toBe(await run($, 'lab', 'new'))
})

test('the pane button says "forecast range", with the old words still in it', { timeoutMs: 60_000 }, async ($, on) => {
  const TOOL = 'mcp__claude_ai_DaviddTech___analyze_asset'
  const OK = { content: [{ type: 'text' as const, text: '# BTC/USD brief' }], isError: false, structuredContent: BRIEF_FIXTURE }
  engine(on, { tools: [TOOL], mcp: () => OK, usage: { account: 'guest@example.com', tier: 'guest', remaining_today: 2, daily_limit: 3 } })
  mock.clock(on, { now: NOW })
  mock.store(on)
  await run($, 'lab-chart', 'BTC')
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const label = String((await pane.find({ type: 'Button', key: 'range' }))?.props?.label ?? '')
  expect(label).toBe('Show forecast range (1 request)')
  await pane.unmount()
})
