// 1.5.6 B6: the TradingView feed cannot hang the desk, and an alert that came a while ago says when it came. A read
// that never answers is passed over by the next one; a late answer tells and keeps nothing twice; a typed list answers
// in 5 s and the tool in 8 s from the alerts kept. Also its half of B4 (three misses and the desk says so) and of B5
// (the minute's read starts again by itself). A hung answer here waits on a gate; every check on it comes before the
// kit's own 10 s real-time release.

import { expect, mock, test } from 'claude-code/testing'

import { FEED_MS, alertLine, cameWords, toastText, utcWords } from '../hooks/live'
import type { TvAlert } from '../hooks/live'
import { ALERTS_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { NOW, engine, everyFake, typed } from './fixtures'
import { UNKNOWN_LINK } from './fixtures-r1'
import { FEED, HOOK, START, WALLET, banned, gate, memStore, said } from './fixtures-r2'

const H = 3_600_000
const MIN = 60_000
/** The feed's own look. */
const TICK = FEED_MS

const row = (id: string, at: number, more: Record<string, unknown> = {}) => ({ id, at, name: 'Breakout', interval: '1h', side: 'short', coin: 'BTC', ticker: 'BTCUSDT.P', ...more })
const answer = (alerts: unknown[]) => ({ status: 200, body: { ok: true, alerts } })
const tvToasts = (toasts: readonly string[]) => toasts.filter(t => t.startsWith('TradingView:'))

test('pure: an alert older than 2 minutes says when it came and how long ago; a fresh one and one without a time do not', () => {
  const a = { id: '1', at: NOW, name: 'Breakout', interval: '1h', side: 'short', coin: 'BTC' } as TvAlert
  const plain = `TradingView: ${alertLine(a)}`
  expect(toastText(a)).toBe(plain)
  expect(toastText(a, NOW + 2 * MIN)).toBe(plain)
  // A PC clock behind the feed's: nothing odd is said.
  expect(toastText(a, NOW - 5 * MIN)).toBe(plain)
  expect(toastText(a, NOW + 2 * MIN + 1)).toBe(`${plain} · came 12:00 UTC, 2 min ago`)
  expect(toastText(a, NOW + 2 * H + MIN)).toBe(`${plain} · came 12:00 UTC, 2 h ago`)
  // The clock time alone would mislead a day later: its date too.
  expect(cameWords(NOW, NOW + 30 * H)).toBe('came 2026-11-16 12:00 UTC, 30 h ago')
  expect(cameWords(NOW, NOW + 3 * 24 * H)).toBe('came 2026-11-16 12:00 UTC, 3 days ago')
  expect(utcWords(NOW, NOW + 5 * H)).toBe('12:00 UTC')
})

test('B6-1: a read of the feed that never answers is passed over: a list typed 15 s later reads at once, and the next look reads too', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  let isHung = false
  const w = engine(on, { feed: () => answer([]), delay: body => (body === '' && isHung ? g.wait : undefined), now: () => clock.now() })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED })
  said(on)
  await $.session.start(START)
  const gets = () => w.tally.feed ?? []
  isHung = true
  await clock.advance(TICK)
  expect(gets()).toHaveLength(1)
  // Within the guard a list waits on the read that runs: no second one.
  await clock.advance(9_000)
  const early = $.command.run(typed('lab-tv', ''))
  await clock.advance(5_000)
  await early
  expect(gets()).toHaveLength(1)
  await clock.advance(1_100)
  isHung = false
  expect((await $.command.run(typed('lab-tv', ''))).text).toMatch(/^TradingView alerts: on/)
  expect(gets()).toEqual([NOW + TICK, NOW + TICK + 15_100])
  // The next tick reads as if nothing had hung.
  await clock.advance(2 * TICK - 15_100)
  expect(gets()).toHaveLength(3)
})

test('B6-1: with nothing typed, the look 20 s later passes the hung read over', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  let isHung = true
  const w = engine(on, { feed: () => answer([row('1', NOW + 90_000)]), delay: body => (body === '' && isHung ? g.wait : undefined) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED })
  const s = said(on)
  await $.session.start(START)
  await clock.advance(TICK)
  isHung = false
  await clock.advance(2 * TICK)
  // The bell is asked first whether another window said it (1.5.7).
  await clock.advance(2_000)
  expect(w.tally.feed).toHaveLength(2)
  expect(tvToasts(s.toasts)).toHaveLength(1)
})

test('B6-2: a hung read that answers after it was passed over tells and keeps nothing twice', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  let isHung = true
  engine(on, { feed: () => answer([row('1', NOW + 90_000)]), delay: body => (body === '' && isHung ? g.wait : undefined) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on, { tvFeed: FEED })
  const s = said(on)
  await $.session.start(START)
  await clock.advance(MIN)
  isHung = false
  await clock.advance(MIN)
  // The bell is asked first whether another window said it (1.5.7).
  await clock.advance(2_000)
  expect(tvToasts(s.toasts)).toHaveLength(1)
  g.open()
  await clock.advance(5_000)
  await clock.advance(MIN)
  expect(tvToasts(s.toasts)).toHaveLength(1)
  expect(s.notes).toHaveLength(1)
  expect(store.get('tvAlerts')).toHaveLength(1)
})

test('B6-2: a hung read of an old link that answers after a new link was set brings nothing in', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  const other = HOOK.replace('/tv/0123', '/tv/9999')
  engine(on, { feed: url => answer(url.includes('/tv/9999') ? [] : [row('1', NOW)]), delay: body => (body === '' && isHung ? g.wait : undefined) })
  let isHung = true
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on, { tvFeed: FEED })
  const s = said(on)
  await $.session.start(START)
  await clock.advance(MIN)
  isHung = false
  // The new link is read at once, though the old one's read still waits.
  expect((await $.command.run(typed('lab-tv', `link ${other}`))).text).toMatch(/^TradingView alerts on: [^\n]*\nOnce a few have fired, \/lab-tv score shows what came after each\.\nNext: \/lab-tv list$/)
  g.open()
  await clock.advance(5_000)
  expect(tvToasts(s.toasts)).toEqual([])
  expect(store.get('tvAlerts')).toEqual([])
})

test('B6-3: an alert that reached the feed 3 h ago, while Claude Code was closed, says so; toasts stay 15 s', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { feed: () => answer([row('1', NOW - 3 * H), row('2', NOW + MIN - 5_000)]) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED })
  const s = said(on)
  await $.session.start(START)
  await clock.advance(MIN)
  // The bell is asked first whether another window said it (1.5.7).
  await clock.advance(2_000)
  expect(tvToasts(s.toasts)).toEqual(['TradingView: Breakout · BTC 1h · short · came 09:00 UTC, 3 h ago', 'TradingView: Breakout · BTC 1h · short'])
  expect(s.notes).toEqual(tvToasts(s.toasts))
  expect(s.stays).toEqual([15_000, 15_000])
})

test('a typed list answers in 5 s from the alerts kept and says from when they are; alerts that come after it gave up are told', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  let isHung = false
  let list = [row('1', NOW - H)]
  engine(on, { feed: () => answer(list), delay: body => (body === '' && isHung ? g.wait : undefined) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const s = said(on)
  await $.session.start(START)
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  await clock.advance(10_000)
  isHung = true
  const p = $.command.run(typed('lab-tv', 'list'))
  await clock.advance(5_000)
  const text = (await p).text ?? ''
  expect(text).toMatch(/^TradingView alerts as of 12:00 UTC: the feed did not answer just now\.\nTradingView alerts: on/)
  expect(text).toMatch(/Breakout · BTC 1h · short/)
  expect(text.match(/^Next: .*$/gm)).toEqual(['Next: /lab-tv list'])
  expect(text).not.toMatch(banned)
  // The read answers 8 s in: the list did not have this one, so it is told.
  list = [row('1', NOW - H), row('2', NOW + 5_000)]
  await clock.advance(3_000)
  g.open()
  await clock.advance(1_000)
  // The bell is asked first whether another window said it (1.5.7).
  await clock.advance(2_000)
  expect(tvToasts(s.toasts)).toEqual(['TradingView: Breakout · BTC 1h · short'])
  // Read again, the list is as before: no "as of", its usual Next.
  isHung = false
  expect((await $.command.run(typed('lab-tv', 'list'))).text).toMatch(/^TradingView alerts: on[\s\S]*\nNext: \/lab-tv score$/)
})

test('the tool waits 8 s, then lists the alerts kept with from when they are and one Next', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  let isHung = false
  engine(on, { feed: () => answer([row('1', NOW - H)]), delay: body => (body === '' && isHung ? g.wait : undefined) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  said(on)
  await $.session.start(START)
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  isHung = true
  let text = ''
  const p = $.tool.call({ tool: ALERTS_TOOL_NAME, action: 'list' } as never).then(r => {
    text = String(r.result)
  })
  await clock.advance(7_000)
  expect(text).toBe('')
  await clock.advance(1_000)
  await p
  expect(text).toMatch(/^TradingView alerts as of 12:00 UTC: the feed did not answer just now\.\nTradingView alerts \(1 kept\):\n/)
  expect(text.match(/^Next: .*$/gm)).toEqual(['Next: /lab-tv list'])
})

test('the tool\'s list that joins the hung read of the timer answers in 8 s too, with no second read; what that read brings later is told', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  const w = engine(on, { feed: () => answer([row('1', NOW + TICK)]), delay: body => (body === '' ? g.wait : undefined) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED })
  const s = said(on)
  await $.session.start(START)
  await clock.advance(TICK)
  await clock.advance(2_000)
  let text = ''
  const p = $.tool.call({ tool: ALERTS_TOOL_NAME, action: 'list' } as never).then(r => {
    text = String(r.result)
  })
  await clock.advance(7_900)
  expect(text).toBe('')
  await clock.advance(100)
  await p
  expect(text).toMatch(/^TradingView alerts not read yet: the feed did not answer just now\.\n/)
  expect(text.match(/^Next: .*$/gm)).toEqual(['Next: /lab-tv list'])
  expect(w.tally.feed).toHaveLength(1)
  g.open()
  await clock.advance(1_000)
  // The bell is asked first whether another window said it (1.5.7).
  await clock.advance(2_000)
  expect(tvToasts(s.toasts)).toEqual(['TradingView: Breakout · BTC 1h · short'])
})

test('/lab-tv link with a feed that does not answer is on after 5 s and says so; its older alerts then come in without a word, a new one is told', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  let isHung = true
  let list = [row('1', NOW - 20 * 24 * H), row('2', NOW - H)]
  engine(on, { feed: () => answer(list), delay: body => (body === '' && isHung ? g.wait : undefined) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const s = said(on)
  await $.session.start(START)
  const p = $.command.run(typed('lab-tv', `link ${HOOK}`))
  await clock.advance(5_000)
  const text = (await p).text ?? ''
  expect(text).toMatch(/^TradingView alerts on: [^\n]*\nTradingView alerts not read yet: the feed did not answer just now\.\nNext: \/lab-tv list$/)
  isHung = false
  list = [...list, row('3', NOW + 30_000)]
  await clock.advance(55_000)
  // The bell is asked first whether another window said it (1.5.7).
  await clock.advance(2_000)
  expect(store.get('tvAlerts')).toHaveLength(3)
  expect(tvToasts(s.toasts)).toEqual(['TradingView: Breakout · BTC 1h · short'])
  // Read once, the feed's older alerts are told again as they come (they came while the desk was not reading).
  list = [...list, row('4', NOW - 2 * H)]
  await clock.advance(MIN)
  expect(tvToasts(s.toasts).at(-1)).toBe('TradingView: Breakout · BTC 1h · short · came 10:00 UTC, 2 h ago')
})

test('the same link typed again while the feed is down: what came in meanwhile is told once, the reply says from when its alerts are, and the status line stays until the first good read', { timeoutMs: 60_000 }, async ($, on) => {
  let isDown = false
  let list: unknown[] = [row('0', NOW - 20 * 24 * H)]
  const w = engine(on, { feed: () => (isDown ? { status: 503, body: 'down' } : answer(list)) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const s = said(on)
  await $.session.start(START)
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  await clock.advance(MIN)
  isDown = true
  await clock.advance(5 * MIN)
  const line = 'Lab desk READ-ONLY · TradingView alerts not read since 12:01 UTC'
  expect(w.statuses.at(-1)).toBe(line)
  // It reached the feed at 12:03; the link is typed again at 12:06, and given by the tool too.
  list = [...list, row('1', NOW + 3 * MIN)]
  const late = /^TradingView alerts on: [^\n]*\nTradingView alerts as of 12:01 UTC: the feed did not answer just now\.\nNext: \/lab-tv list$/
  expect((await $.command.run(typed('lab-tv', `link ${HOOK}`))).text).toMatch(late)
  expect(String((await $.tool.call({ tool: ALERTS_TOOL_NAME, action: 'on', link: HOOK } as never)).result)).toMatch(late)
  expect(w.statuses.at(-1)).toBe(line)
  expect(s.toasts).toEqual([])
  isDown = false
  await clock.advance(2 * MIN)
  expect(store.get('tvAlerts')).toHaveLength(2)
  expect(tvToasts(s.toasts)).toEqual(['TradingView: Breakout · BTC 1h · short · came 12:03 UTC, 3 min ago'])
  expect(s.notes).toEqual(tvToasts(s.toasts))
  expect(w.statuses.at(-1)).toBeUndefined()
})

test('the same link typed again while the timer\'s read is on its way waits on that read, and its alert is told as ever', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  let isHung = false
  let list: unknown[] = []
  const w = engine(on, { feed: () => answer(list), delay: body => (body === '' && isHung ? g.wait : undefined) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED })
  const s = said(on)
  await $.session.start(START)
  await clock.advance(TICK)
  isHung = true
  list = [row('1', NOW + 2 * TICK)]
  await clock.advance(TICK)
  const p = $.command.run(typed('lab-tv', `link ${HOOK}`))
  await clock.advance(3_000)
  g.open()
  await clock.advance(1_000)
  expect((await p).text).toMatch(/^TradingView alerts on: [^\n]* 1 alert from the last 30 days came in\.\n/)
  expect(w.tally.feed).toHaveLength(2)
  // The bell is asked first whether another window said it (1.5.7).
  await clock.advance(2_000)
  expect(tvToasts(s.toasts)).toEqual(['TradingView: Breakout · BTC 1h · short'])
  expect(s.notes).toHaveLength(1)
})

test('B4: three minutes without an answer and the desk says so, in the status line with no chart and in chart_read, never in the chart tool; gone at the first good read', { timeoutMs: 60_000 }, async ($, on) => {
  let isDown = false
  const w = engine(on, { feed: () => (isDown ? { status: 503, body: 'down' } : answer([])) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED })
  said(on)
  await $.session.start(START)
  await clock.advance(MIN)
  isDown = true
  await clock.advance(2 * MIN)
  expect(w.statuses.filter(t => t?.includes('not read'))).toEqual([])
  await clock.advance(MIN)
  expect(w.statuses.at(-1)).toBe('Lab desk READ-ONLY · TradingView alerts not read since 12:01 UTC')
  const line = 'TradingView alerts not read since 12:01 UTC: the feed did not answer.'
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result).split('\n')).toContain(line)
  const chart = String((await $.tool.call({ tool: 'mcp__lab-desk__chart', coin: 'BTC' } as never)).result)
  expect(chart).not.toContain('not read since')
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · TradingView alerts not read since 12:01 UTC · as of /)
  isDown = false
  await clock.advance(MIN)
  expect(w.statuses.at(-1)).not.toMatch(/not read since/)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)).not.toContain('not read since')
})

test('B4: a hung feed is said after three minutes too; /lab-tv off takes the line off; lists typed again and again count nothing', { timeoutMs: 60_000 }, async ($, on) => {
  let isDown = false
  let isHung = true
  const g = gate()
  const w = engine(on, { feed: () => (isDown ? { status: 503, body: 'down' } : answer([])), delay: body => (body === '' && isHung ? g.wait : undefined) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED })
  said(on)
  await $.session.start(START)
  // The first read at 10 s, then one every 20 s, each passing over the one before.
  await clock.advance(3 * MIN)
  expect(w.statuses.filter(t => t?.includes('not read'))).toEqual([])
  await clock.advance(MIN)
  expect(w.statuses.at(-1)).toBe('Lab desk READ-ONLY · TradingView alerts not read since 12:00 UTC')
  expect((await $.command.run(typed('lab-tv', 'off'))).text).toMatch(/^TradingView alerts off/)
  await clock.settle()
  expect(w.statuses.at(-1)).toBeUndefined()
  isHung = false
  isDown = true
  const before = w.statuses.length
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  for (let k = 0; k < 4; k++) await $.command.run(typed('lab-tv', 'list'))
  expect(w.statuses.slice(before).filter(t => t?.includes('not read'))).toEqual([])
})

test('a renewed link is no miss: said once, no "not read" line and no more reads', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { feed: () => UNKNOWN_LINK })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED })
  const s = said(on)
  await $.session.start(START)
  await clock.advance(6 * MIN)
  // A minute of reads that all said so, then none any more.
  expect(w.tally.feed).toHaveLength(7)
  expect(s.toasts.filter(t => t.startsWith('Your TradingView link was renewed'))).toHaveLength(1)
  expect(w.statuses.filter(t => t?.includes('not read'))).toEqual([])
  // A stopped read stays stopped, whatever is typed.
  await $.command.run(typed('lab-watch', 'list'))
  await clock.advance(6 * MIN)
  expect(w.tally.feed).toHaveLength(7)
})

test('B5: the feed\'s read the engine ended starts again with the next command, once', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { feed: () => answer([]), now: () => clock.now() })
  const ticks = everyFake(on, TICK, 1)
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED })
  said(on)
  await $.session.start(START)
  await clock.advance(5 * MIN)
  expect([ticks.asked(), ticks.refused(), (w.tally.feed ?? []).length]).toEqual([2, 1, 1])
  ticks.allow(100)
  await $.command.run(typed('lab-alert', ''))
  await $.command.run(typed('lab-alert', ''))
  expect(ticks.asked()).toBe(3)
  await clock.advance(TICK)
  expect(w.tally.feed).toEqual([NOW + TICK, NOW + 5 * MIN + TICK])
})

test('B5: after a reload with no session start, the first tool call brings the link, its alerts and the address back', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { feed: () => answer([]), now: () => clock.now() })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvFeed: FEED, tvWallet: WALLET, tvAlerts: [row('a', NOW - H)] })
  said(on)
  await $.tool.call({ tool: READ_TOOL_NAME } as never)
  expect(w.tally.feed).toBeUndefined()
  await clock.advance(TICK)
  expect(w.tally.feed).toHaveLength(1)
  // The cursor is the last alert kept, so nothing old is asked for again.
  expect(w.fetches.filter(f => f.includes('/tv/'))).toEqual([`GET ${FEED}?after=a`])
  await clock.advance(MIN - TICK)
  // The address is back too: the coins and the markets at each look. This test's answer cannot be read, so the second
  // try comes at the next look and the others 30 s apart.
  expect(w.tally.clearinghouseState).toEqual([10, 20, 50].flatMap(s => [NOW + s * 1_000, NOW + s * 1_000]))
})
