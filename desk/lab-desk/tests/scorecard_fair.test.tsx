// The alert scorecard compares like with like: closes are not entries, a group of longs and shorts is held against any
// candle with the same share of both, an alert older than the candles held is not graded, and the words say what was
// left out. Known candles, no engine but for the funding read.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine, MockClock } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, Market } from '../types'
import { moveAfter } from '../hooks/fills'
import { MIN_CASES } from '../hooks/history'
import { parseTest, runTest } from '../hooks/honest'
import type { TestSpec } from '../hooks/honest'
import { backtestOf, groupAlerts, scoreGroup, scoreRow, scoreText, scoreVerdict } from '../hooks/live'
import type { Group, TvAlert } from '../hooks/live'
import { NOW, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const T0 = Date.UTC(2026, 9, 1)
const banned = /\b(buy|buying|sell|selling|signals?|targets?|edge|expected move)\b/i
const ctx = (coin: string) => ({ coin, price: 1, prevDay: 1, funding: null, openInterest: null, dayVolume: null })
const market: Market = { at: 0, coins: { BTC: ctx('BTC') } }

/** `n` 1h candles from T0, each closing `move(i)` away from its open and opening at the last close. */
function path(n: number, move: (i: number) => number, from = T0): Candle[] {
  const out: Candle[] = []
  let p = 100
  for (let i = 0; i < n; i++) {
    const c = p * (1 + move(i))
    out.push({ t: from + i * H, o: p, h: Math.max(p, c), l: Math.min(p, c), c, v: 1 })
    p = c
  }
  return out
}

let id = 0
/** An alert a minute before candle `i` opens, so it is graded from that candle. */
const alert = (i: number, side: TvAlert['side'] | null, extra: Partial<TvAlert> = {}): TvAlert => ({ id: (++id).toString(16), at: T0 + i * H - 60_000, name: 'My strategy', ticker: 'BTCUSDT.P', interval: '1h', coin: 'BTC', ...(side ? { side } : {}), ...extra })
const groupOf = (alerts: TvAlert[]): Group => {
  const g = groupAlerts(alerts, market)
  expect(g).toHaveLength(1)
  return g[0] as Group
}

test('a strategy\'s closes are not graded: the entries alone, the same numbers as without them, and how many were left out', () => {
  // 25 hours up 0.4%, then 35 hours down to where it began; an entry at each bottom, a close at each top.
  const c = path(60 * 14, i => (i % 60 < 25 ? 0.004 : 1.004 ** (-25 / 35) - 1))
  const entries = Array.from({ length: 12 }, (_, n) => alert(60 * (n + 1), 'long'))
  const closes = Array.from({ length: 12 }, (_, n) => alert(60 * (n + 1) + 25, 'close'))
  const alone = scoreGroup(groupOf(entries), c, [])
  const both = scoreGroup(groupOf([...entries, ...closes]), c, [])
  for (const [k, s] of both.steps.entries()) {
    expect(s.cases).toEqual(alone.steps[k]?.cases as number[])
    expect(s.base).toEqual(alone.steps[k]?.base as never)
    expect(s.open).toBe(alone.steps[k]?.open as number)
  }
  expect(both.graded).toBe(12)
  const text = scoreText(both)
  expect(text).toMatch(/^My strategy · BTC 1h · long: 12 alerts from 2026-10-03 11:59 to 2026-10-30 23:59 UTC \(12 closes left out\), 12 graded /)
  expect(text).toMatch(/^ {2}20 on: median \+8\.3%.*up 100%/m)
  expect(text).toContain('Clearly better than any candle at 20 on, live.')
  expect(scoreRow(both)).toMatch(/^My strategy · BTC 1h: 12 fired \(12 closes left out\), 20 on: median \+8\.3%, up 100% vs any candle \d+%$/)
  // Without closes the words are as before.
  expect(scoreText(alone)).toMatch(/^My strategy · BTC 1h · long: 12 alerts from 2026-10-03 11:59 to 2026-10-30 23:59 UTC, 12 graded \(at each step, /)
  expect(scoreRow(alone)).toMatch(/^My strategy · BTC 1h: 12 fired, 20 on: /)
  expect(`${text}${scoreRow(both)}`).not.toMatch(banned)
})

test('a close long before the first entry does not stretch the yardstick; a close still waiting is not counted as open', () => {
  // A month of falling, then a flat coin: the entries only ever saw the second part.
  const c = path(60 * 24, i => (i < 30 * 24 ? -0.002 : i % 2 ? 0.001 : -0.001))
  const entries = Array.from({ length: 12 }, (_, n) => alert(38 * 24 + n * 25, 'long'))
  const alone = scoreGroup(groupOf(entries), c, [])
  const both = scoreGroup(groupOf([alert(24, 'close'), ...entries, alert(60 * 24 - 2, 'close')]), c, [])
  expect(both.steps.map(s => s.base)).toEqual(alone.steps.map(s => s.base) as never)
  expect(both.steps.map(s => s.open)).toEqual([0, 0, 0])
  expect([both.from, both.to]).toEqual([alone.from, alone.to])
})

test('a name with closes only has nothing to grade, and says so', () => {
  const sc = scoreGroup(groupOf([alert(30, 'close'), alert(60, 'close')]), path(200, () => 0.001), [])
  expect(scoreText(sc)).toBe('My strategy · BTC 1h: nothing to grade (2 closes left out).')
  expect(scoreRow(sc)).toBe('My strategy · BTC 1h: nothing to grade (2 closes left out)')
})

test('the rule of a close is the way out, never the rule that is tested', () => {
  const g = groupOf([alert(10, 'close', { rule: 'rsi > 60' }), alert(40, 'long', { rule: 'rsi < 30' }), alert(80, 'long', { rule: 'rsi < 30' })])
  expect(g.rule).toBe('rsi < 30')
  expect(groupOf([alert(10, 'close', { rule: 'rsi > 60' })]).rule).toBeNull()
})

test('longs and shorts under one name are never called one side, whatever the last alert was', () => {
  const side = (...s: NonNullable<TvAlert['side']>[]) => groupOf(s.map((x, i) => alert(i, x))).side
  expect(side('long', 'short')).toBeNull()
  expect(side('long', 'short', 'long')).toBeNull()
  expect(side('short', 'long', 'short', 'short', 'long')).toBeNull()
  expect(side('long', 'close', 'long')).toBe('long')
  expect(side('close', 'short', 'close')).toBe('short')
  const c = path(1500, () => -0.0005)
  for (const n of [20, 21, 22]) {
    const text = scoreText(scoreGroup(groupOf(Array.from({ length: n }, (_, i) => alert(200 + i * 55, i % 2 ? 'short' : 'long'))), c, []))
    expect(text).toMatch(/^My strategy · BTC 1h · long and short: /)
    // One way's words would be wrong for half of them.
    expect(text).not.toMatch(/\b(up|down) \d+%/)
  }
})

test('coin-flip longs and shorts in a falling market are not "clearly better" or "clearly worse": any candle has the same share of both', () => {
  // Down 0.1% every hour: every short wins and every long loses, so a share is the share of shorts and nothing else.
  const c = path(1500, () => -0.001)
  for (const first of ['long', 'short'] as const) {
    const other = first === 'long' ? 'short' : 'long'
    // 21 alerts, 11 one way and 10 the other, 55 candles apart, so all of them are graded at each step.
    const sc = scoreGroup(groupOf(Array.from({ length: 21 }, (_, i) => alert(200 + i * 55, i % 2 ? other : first))), c, [])
    const shorts = first === 'short' ? 11 : 10
    for (const s of sc.steps) {
      expect(s.cases).toHaveLength(21)
      expect(Math.abs((s.stats?.up ?? NaN) - shorts / 21) < 1e-9).toBe(true)
      expect(Math.abs(s.base.up - shorts / 21) < 1e-9).toBe(true)
    }
    // The middle of any candle's moves sits with the bigger half: the shorts' gain or the longs' loss.
    const down = 0.999 ** 20 - 1
    expect(Math.abs((sc.steps[1]?.base.median ?? NaN) - (shorts === 11 ? -down : down)) < 1e-9).toBe(true)
    expect(scoreVerdict(sc)).toBe('At 20 on it is not yet apart from any candle: could be chance so far.')
    const text = scoreText(sc)
    // Said once, in the head: the verdict does not say it again.
    expect(text.split('the same share of longs and shorts')).toHaveLength(2)
    expect(text.split('\n')[0]).toContain('any candle here has the same share of longs and shorts')
    expect(text).toMatch(/^ {2}20 on: median .*, their way \d+% \[\d+%–\d+%\] · any candle [+-]\d+\.\d%, their way \d+%$/m)
    expect(scoreRow(sc)).toMatch(/, their way \d+% vs any candle with the same share of longs and shorts \d+%$/)
    expect(`${text}${scoreRow(sc)}`).not.toMatch(banned)
  }
  // The share is the graded cases' own: shorts that come right after a long are not graded, and do not count.
  const close = scoreGroup(groupOf(Array.from({ length: 12 }, (_, i) => [alert(200 + i * 55, 'long'), alert(202 + i * 55, 'short')]).flat()), c, [])
  expect(close.steps[1]?.cases).toHaveLength(12)
  expect(close.steps[1]?.base.up).toBe(0)
})

test('as many longs as shorts on a steady trend: any candle\'s middle move is the middle of both ways, as the alerts\' own is', () => {
  for (const drift of [0.001, -0.001]) {
    // Every candle is like every other, so the alerts are any candles themselves and both middles agree.
    const sc = scoreGroup(groupOf(Array.from({ length: 24 }, (_, i) => alert(170 + i * 50, i % 2 ? 'short' : 'long'))), path(1400, () => drift), [])
    for (const s of sc.steps) {
      expect(s.cases).toHaveLength(24)
      expect(Math.abs(s.stats?.median ?? NaN) < 1e-9).toBe(true)
      expect(Math.abs(s.base.median) < 1e-9).toBe(true)
      expect(Math.abs(s.base.up - 0.5) < 1e-9).toBe(true)
    }
    expect(scoreText(sc)).toMatch(/^ {2}50 on: median [+-]0\.0% .* · any candle [+-]0\.0%, their way 50%$/m)
  }
})

test('under 10 cases of a mix: no numbers, so nothing about any candle in the head', () => {
  const text = scoreText(scoreGroup(groupOf(Array.from({ length: 6 }, (_, i) => alert(200 + i * 55, i % 2 ? 'short' : 'long'))), path(900, () => 0.0005), []))
  expect(text).toMatch(/^My strategy · BTC 1h · long and short: 6 alerts .*, 6 graded \(at each step, alerts closer together than that count once; funding counted, no fees\)\.$/m)
  expect(text).not.toContain('any candle')
})

test('a group that is good at both sides still reads as better than its own mix', () => {
  // 30 hours up, 30 hours down, over and over: longs at the bottoms, shorts at the tops.
  const c = path(60 * 16, i => (i % 60 < 30 ? 0.003 : 1 / 1.003 - 1))
  const sc = scoreGroup(groupOf(Array.from({ length: 24 }, (_, i) => alert(180 + i * 30, i % 2 ? 'short' : 'long'))), c, [])
  expect(sc.steps[1]?.stats?.up).toBe(1)
  expect(scoreVerdict(sc)).toBe('Clearly better than any candle at 20 on, live.')
})

test('shorts with alerts that give no side (read as up) are a mix too, not "short"', () => {
  const c = path(1500, () => -0.001)
  const sc = scoreGroup(groupOf(Array.from({ length: 21 }, (_, i) => alert(200 + i * 55, i % 2 ? null : 'short'))), c, [])
  expect(Math.abs((sc.steps[1]?.base.up ?? NaN) - 11 / 21) < 1e-9).toBe(true)
  expect(scoreText(sc)).toMatch(/^My strategy · BTC 1h · short, some with no side: 21 alerts/)
  // Alerts with no side at all are read as up, as before.
  const none = scoreGroup(groupOf(Array.from({ length: 12 }, (_, i) => alert(200 + i * 55, null))), c, [])
  expect(scoreText(none)).toMatch(/^My strategy · BTC 1h: 12 alerts from .*\n.*up 0%/)
})

test('any candle is taken over the alerts\' own stretch, not on to today', () => {
  // Alerts in a rising month (every candle up), then two months of falling with no alert.
  const c = path(90 * 24, i => (i < 40 * 24 ? 0.001 : -0.001))
  const sc = scoreGroup(groupOf(Array.from({ length: 24 }, (_, i) => alert(8 * 24 + i * 25, 'long'))), c, [])
  expect(sc.steps[1]?.stats?.up).toBe(1)
  // Every candle of that stretch did as well: nothing to tell them apart.
  expect(sc.steps[1]?.base.up).toBe(1)
  expect(scoreVerdict(sc)).toMatch(/not yet apart from any candle/)
})

test('an alert from before the candles held is not graded on the first one left, and is said', () => {
  const c = path(1000, () => 0.001)
  // 5 alerts from two months to a day before the first candle, 12 inside.
  const old = [-1400, -900, -300, -48, -24].map(i => alert(i, 'short'))
  const now = Array.from({ length: 12 }, (_, i) => alert(200 + i * 55, 'long'))
  const sc = scoreGroup(groupOf([...old, ...now]), c, [])
  expect(sc.steps.map(s => s.cases.length)).toEqual([12, 12, 12])
  expect(sc.steps.map(s => s.stats?.up)).toEqual([1, 1, 1])
  expect(scoreText(sc)).toMatch(/: 12 alerts from \d{4}-\d\d-\d\d \d\d:\d\d to .* UTC \(5 from before the candles at hand left out\), 12 graded /)
  // One that came inside the candle just before the first one held is graded from that first candle.
  expect(scoreGroup(groupOf([alert(0, 'long')]), c, []).steps[0]?.cases).toHaveLength(1)
  // One at exactly the open of the candle before the first one held would be graded from that one, which is not held.
  const edge = scoreGroup(groupOf([{ ...alert(0, 'long'), at: T0 - H }]), c, [])
  expect(edge.steps[0]?.cases).toHaveLength(0)
  expect(scoreText(edge)).toBe('My strategy · BTC 1h: nothing to grade (1 from before the candles at hand left out).')
  // With closes too.
  expect(scoreText(scoreGroup(groupOf([...old, ...now, alert(300, 'close')]), c, []))).toContain('(1 close and 5 from before the candles at hand left out)')
  // The trades page's own quick read of an alert (taken or skipped) holds to the same.
  expect(moveAfter(old[0] as TvAlert, c)).toBeNull()
  expect(Math.abs((moveAfter(alert(0, 'long'), c) ?? NaN) - (1.001 ** 20 - 1)) < 1e-9).toBe(true)
})

test('DaviddTech+ the same way or against: alerts closer together than the step count once there too', () => {
  const d = (lean: string) => ({ symbol: 'BTC/USD', days: 5, as_of: '2026-11-20', lean, chance_up: 0.5, range80: [-5, 5] as [number, number] })
  const c = path(400, i => (i % 2 ? 0.001 : 0.002))
  // 60 alerts 3 hours apart: at 50 candles on they are 4 separate cases, not 60.
  const sc = scoreGroup(groupOf(Array.from({ length: 60 }, (_, i) => alert(1 + i * 3, 'long', { dplus: d(i % 2 ? 'upward' : 'downward') }))), c, [])
  expect(sc.dplus?.k).toBe(50)
  expect(sc.steps[2]?.cases).toHaveLength(4)
  expect((sc.dplus?.agree.length ?? 0) + (sc.dplus?.against.length ?? 0)).toBe(4)
  expect(scoreText(sc)).toMatch(/DaviddTech\+ leaned the same way \d times? and against \d(: | times?: )under 10 each, too few to compare yet\./)
  // One side with enough and one without: "under 10 each" would be wrong.
  const wide = path(1500, () => 0.001)
  const one = scoreGroup(groupOf(Array.from({ length: 15 }, (_, i) => alert(200 + i * 55, 'long', { dplus: d(i < 12 ? 'upward' : 'downward') }))), wide, [])
  expect([one.dplus?.agree.length, one.dplus?.against.length]).toEqual([12, 3])
  expect(scoreText(one)).toContain('DaviddTech+ leaned the same way 12 times and against 3: one side under 10, too few to compare yet.')
})

test('the summary row counts the cases of its own step', () => {
  // 12 alerts 10 hours apart: 12 cases 5 on, 6 cases 20 on.
  const sc = scoreGroup(groupOf(Array.from({ length: 12 }, (_, i) => alert(200 + i * 10, 'long'))), path(600, () => 0.001), [])
  expect(sc.steps.map(s => s.cases.length)).toEqual([12, 6, 3])
  expect(scoreRow(sc)).toBe(`My strategy · BTC 1h: 12 fired, 6 cases 20 on: no numbers under ${MIN_CASES}`)
})

test('the backtest of a rule in a mixed group is read the way of the alert that carries it, not against both ways live', () => {
  const c = path(600, i => (i % 40 < 20 ? 0.004 : 1 / 1.004 - 1))
  const alerts = Array.from({ length: 24 }, (_, i) => (i % 2 ? alert(200 + i * 15, 'long') : alert(200 + i * 15, 'short', { rule: 'close > ema 5' })))
  const g = groupOf(alerts)
  expect(g.rule).toBe('close > ema 5')
  expect(g.ruleSide).toBe('short')
  const sc = scoreGroup(g, c, [])
  sc.backtest = backtestOf(g.rule as string, c, 20, g.ruleSide)
  expect(sc.backtest).toEqual(backtestOf('close > ema 5', c, 20, 'short'))
  expect(scoreText(sc)).toMatch(/Backtest of the rule "close > ema 5" \(short\) on the same history, 20 on: median [+-]\d+\.\d%, their way \d+% over \d+ cases\.$/m)
  // One side alone: next to the live numbers, as before.
  const one = scoreGroup(groupOf(Array.from({ length: 12 }, (_, i) => alert(60 + i * 40, 'long', { rule: 'close > ema 5' }))), c, [])
  one.backtest = backtestOf('close > ema 5', c, 20, one.group.ruleSide)
  expect(scoreText(one)).toMatch(/Backtest of the rule "close > ema 5" on the same history, 20 on: median .*, up \d+% over \d+ cases · live: median .*, up \d+%\.$/m)
})

test('funding goes to a short and is paid by a long, as in the honest test, for the alerts and for any candle', () => {
  const c = path(700, () => 0)
  const funding = c.map(k => ({ t: k.t, rate: 0.0001 }))
  const cases = (side: 'long' | 'short') => scoreGroup(groupOf(Array.from({ length: 10 }, (_, i) => alert(200 + i * 40, side))), c, funding).steps[1]
  // Flat prices: 20 candles from the open settle 20 hours of 0.01%.
  expect(Math.abs((cases('long')?.stats?.median ?? NaN) + 0.002) < 1e-12).toBe(true)
  expect(Math.abs((cases('short')?.stats?.median ?? NaN) - 0.002) < 1e-12).toBe(true)
  expect(Math.abs((cases('short')?.base.median ?? NaN) - 0.002) < 1e-12).toBe(true)
  // The honest test's own trade over the same 20 hours: the same funding, the same sign.
  for (const side of ['long', 'short'] as const) {
    const spec = parseTest({ enter: 'close > 0', hold: 20, side, fee: 0 })
    if ('error' in spec) throw new Error(spec.error)
    const t = runTest(spec as TestSpec, c, funding)[3]
    expect(Math.abs((t?.ret ?? NaN) - (cases(side)?.stats?.median ?? NaN)) < 1e-12).toBe(true)
  }
})

const HOOK = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/0123456789abcdef0123${'AbCdEfGhIjKlMnOpQrStUv_-'}`
function desk(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  return m
}
const fed = (more: (i: number) => Record<string, unknown>, n = 12) =>
  Array.from({ length: n }, (_, i) => ({ id: (i + 1).toString(16), at: NOW - 380 * H + i * 25 * H + 30 * 60_000, name: 'My strategy', ticker: 'BTCUSDT.P', interval: '1h', side: 'long', coin: 'BTC', ...more(i) }))

test('/lab-tv score says closes left out and both sides, in full and in the row of a list', { timeoutMs: 20000 }, async ($, on) => {
  const alerts = [...fed(i => ({ side: i % 2 ? 'close' : i % 4 ? 'short' : 'long' })), ...fed(i => ({ id: (i + 100).toString(16), name: 'Other' }))]
  engine(on, { feed: () => ({ status: 200, body: { ok: true, alerts } }), candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  desk(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  const all = (await $.command.run(typed('lab-tv', 'score'))).text ?? ''
  expect(all).toMatch(/^- My strategy · BTC 1h: 6 fired \(6 closes left out\), 6 cases 20 on: no numbers under 10$/m)
  const one = (await $.command.run(typed('lab-tv', 'score my strategy'))).text ?? ''
  expect(one).toMatch(/^My strategy · BTC 1h · long and short: 6 alerts from .* UTC \(6 closes left out\), 6 graded /)
  expect(`${all}${one}`).not.toMatch(banned)
})

test('a rule whose alerts are all from before the candles: no backtest is shown, so no try is counted', { timeoutMs: 30_000 }, async ($, on) => {
  let isOld = true
  engine(on, { feed: () => ({ status: 200, body: { ok: true, alerts: fed(i => ({ name: 'RSI dip', rule: 'rsi < 45', ...(isOld ? { at: NOW - 900 * H + i * 25 * H } : { id: (i + 100).toString(16) }) })) } }), candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = desk(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  const old = (await $.command.run(typed('lab-tv', 'score rsi'))).text ?? ''
  expect(old).toMatch(/^RSI dip · BTC 1h: nothing to grade \(12 from before the candles at hand left out\)\.$/m)
  expect(old).not.toContain('Backtest')
  expect([store.get('tries'), store.get('triesTotal')]).toEqual([undefined, undefined])
  // With alerts to grade the backtest is shown, and that is a try, as before.
  isOld = false
  await $.command.run(typed('lab-tv', 'clear'))
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  expect((await $.command.run(typed('lab-tv', 'score rsi'))).text ?? '').toMatch(/^ {2}Backtest of the rule "rsi < 45": 0 cases in this history, /m)
  expect(store.get('triesTotal')).toEqual({ 'BTC 1h': 1 })
})

test('/lab-tv score reads the rule of a mixed group the way of its own alert', { timeoutMs: 20000 }, async ($, on) => {
  // Up half a dollar an hour: a short from any candle loses, so "down" is never its share.
  const rising = () =>
    candlesFixture(400).map((k, i) => {
      const at = (n: number) => 100 + n * 0.5 + (n % 9)
      return { ...k, o: String(at(i)), c: String(at(i + 1)), h: String(Math.max(at(i), at(i + 1))), l: String(Math.min(at(i), at(i + 1))) }
    })
  engine(on, { feed: () => ({ status: 200, body: { ok: true, alerts: fed(i => (i % 2 ? {} : { side: 'short', rule: 'close > ema 5' })) } }), candles: rising })
  mock.clock(on, { now: NOW })
  desk(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  const one = (await $.command.run(typed('lab-tv', 'score'))).text ?? ''
  expect(one).toMatch(/^My strategy · BTC 1h · long and short: 12 alerts/)
  expect(one).toMatch(/^ {2}Backtest of the rule "close > ema 5" \(short\) on the same history, 20 on: median -\d+\.\d%, their way 0% over \d\d cases\.$/m)
})

/** A command, moving the mocked clock while it runs (a failed funding page waits before it is asked again). */
async function ticking($: Engine, clock: MockClock, name: string, args: string): Promise<string> {
  let done = false
  const pending = $.command.run(typed(name, args)).then(r => ((done = true), r.text ?? ''))
  for (let k = 0; k < 300 && !done; k++) await clock.advance(100)
  return pending
}

test('funding that could not all be read is said, never "funding counted"', { timeoutMs: 60_000 }, async ($, on) => {
  let isBusy = true
  engine(on, { feed: () => ({ status: 200, body: { ok: true, alerts: fed(() => ({})) } }), candles: () => candlesFixture(400), funding: () => (isBusy ? null : []) })
  const clock = mock.clock(on, { now: NOW })
  desk(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  const busy = await ticking($, clock, 'lab-tv', 'score')
  expect(busy).toMatch(/^My strategy · BTC 1h · long: 12 alerts/)
  expect(busy).not.toContain('funding counted')
  expect(busy).toContain('Hyperliquid was busy, so not all funding is counted')
  isBusy = false
  expect(await ticking($, clock, 'lab-tv', 'score')).toContain('funding counted, no fees')
})

test('the head of a list of alerts says it too when not all funding could be read', { timeoutMs: 60_000 }, async ($, on) => {
  let isBusy = true
  const alerts = [...fed(() => ({})), ...fed(i => ({ id: (i + 100).toString(16), name: 'Other' }))]
  engine(on, { feed: () => ({ status: 200, body: { ok: true, alerts } }), candles: () => candlesFixture(400), funding: () => (isBusy ? null : []) })
  const clock = mock.clock(on, { now: NOW })
  desk(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  const head = (fund: string) => `Your TradingView alerts, live (20 candles on, in each alert's direction, ${fund}, no fees):\n- `
  expect(await ticking($, clock, 'lab-tv', 'score')).toStartWith(head('Hyperliquid was busy, so not all funding is counted'))
  isBusy = false
  expect(await ticking($, clock, 'lab-tv', 'score')).toStartWith(head('funding counted'))
})
