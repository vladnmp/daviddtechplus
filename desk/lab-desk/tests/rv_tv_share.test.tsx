import { expect, test } from 'claude-code/testing'
import type { Candle } from '../types'
import { alertInterval, groupAlerts, scoreGroup, scoreText } from '../hooks/live'
import type { TvAlert } from '../hooks/live'
import { DAY, HOUR, LONG, desk } from './fixtures-rev'

const T0 = Date.UTC(2026, 0, 1)
/** Flat candles; the one after each signal candle makes +10%, the next takes it back slowly. */
function jumps(step: number, n: number, at: (i: number) => boolean): Candle[] {
  let p = 100
  return Array.from({ length: n }, (_, i) => {
    const o = p
    if (at(i)) p *= 1.1
    else if (at(i - 30)) p /= 1.1
    return { t: T0 + i * step, o, c: p, h: Math.max(o, p), l: Math.min(o, p), v: 1 }
  })
}

test('TV 1: a daily alert that arrives 2 s after the close is graded from the day it opens, not a day later', () => {
  // The signal candle i closes at t(i)+1d; TradingView fires then, the webhook arrives 2 s later. The +10% day is i+1.
  const c = jumps(DAY, 900, i => i % 60 === 1)
  const alerts = c.filter((_, i) => i % 60 === 0 && i < 840).map((k, n): TvAlert => ({ id: (n + 1).toString(16), at: k.t + DAY + 2_000, name: 'Dip', coin: 'BTC', interval: '1d', side: 'long', price: k.c }))
  const g = groupAlerts(alerts, null)[0]
  const sc = scoreGroup(g as never, c, [])
  const m = sc.steps[0]?.stats?.median ?? NaN
  expect(`${sc.steps[0]?.cases.length} cases, 5 candles on: median ${(m * 100).toFixed(1)}%`).toBe('14 cases, 5 candles on: median 10.0%')
})

test('TV 1b: an alert sent by a jump inside a candle never gets the jump that sent it', () => {
  // Every 60th candle makes its +10% in the first 20 s; the alert is sent by it at 25 s and says the new price, or none.
  for (const [iv, step] of [['1h', HOUR], ['1d', DAY]] as const)
    for (const price of [110, undefined]) {
      const c = jumps(step, 900, i => i % 60 === 1)
      const alerts = c.filter((_, i) => i % 60 === 1 && i < 840).map((k, n): TvAlert => ({ id: (n + 1).toString(16), at: k.t + 25_000, name: 'Cross', coin: 'BTC', interval: iv, side: 'long', ...(price === undefined ? {} : { price }) }))
      expect(Math.abs(scoreGroup(groupAlerts(alerts, null)[0] as never, c, []).steps[0]?.stats?.median ?? NaN) < 1e-9).toBe(true)
    }
})

test('TV 2: an alert on a 45 minute or 3 hour chart is not graded as a 1h one without a word', () => {
  const mk = (interval: string): TvAlert[] => Array.from({ length: 12 }, (_, n) => ({ id: (n + 1).toString(16), at: T0 + n * 40 * HOUR, name: 'Dip', coin: 'BTC', interval, side: 'long' }))
  const c = jumps(HOUR, 700, i => i % 40 === 1)
  const g = groupAlerts(mk('3h'), null)[0]
  expect(scoreText(scoreGroup(g as never, c, [])).split('\n')[0]?.slice(0, 200)).toMatch(/3h/)
})

// Made up, and in two parts: the release's scan for real links stops at anything of this shape.
const TOKEN = ['0123456789abcdef0123', 'ABCDEFGHIJKLMNOPQRSTUVwx'].join('')
const HOOK = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/${TOKEN}`
test('TV 3: two in one second, odd text, an unknown coin: all listed, none lost', LONG, async ($, on) => {
  let rows: unknown[] = []
  const d = await desk($, on, { step: HOUR, count: 400, more: { feed: (url: string) => ({ status: 200, body: { ok: true, alerts: rows.filter(r => Number.parseInt((r as { id: string }).id, 16) > Number.parseInt(/after=([0-9a-f]+)/.exec(url)?.[1] ?? '0', 16)) } }) } })
  await d.cmd('lab-chart', 'BTC 1h')
  await d.cmd('lab-tv', `link ${HOOK}`)
  const at = d.now()
  rows = [
    { id: '1', at, name: 'One', ticker: 'BTCUSDT', interval: '1h', side: 'long', price: 100, coin: 'BTC' },
    { id: '2', at, name: 'Two', ticker: 'BTCUSDT', interval: '1h', side: 'short', price: 100, coin: 'BTC' },
    { id: '3', at, name: '\u{1F680}'.repeat(30) + '`x` | [a](b) <b>', ticker: 'BTCUSDT', interval: '1h', coin: 'BTC' },
    { id: '4', at, name: 'Four', ticker: 'FOOUSDT', interval: '1h', side: 'long', price: 1, coin: 'FOO' },
    { id: '5', at, note: 'price crossed\nthe line' },
  ]
  await d.wait(12_000)
  const said = (await d.cmd('lab-tv', 'list')).replace(/\n/g, ' // ')
  expect(['One', 'Two', 'Four', 'FOO'].filter(x => !said.includes(x)).join(',') + (/5 kept/.test(said) ? '' : ` | ${said.slice(0, 250)}`)).toBe('')
  const score = (await d.cmd('lab-tv', 'score')).replace(/\n/g, ' // ')
  expect(score).toMatch(/not graded here, not a crypto coin on Hyperliquid: Four \(FOOUSDT\)/)
})

test('an alert from a chart the Lab has no candles for: graded on the nearest ones, each chart its own card, and said', () => {
  const of = (interval: string | undefined): TvAlert => ({ id: '1', at: T0, name: 'Dip', coin: 'BTC', side: 'long', ...(interval === undefined ? {} : { interval }) })
  expect(['45m', '3h', '6h', '10m', '2d', '1M', '4h', undefined, 'odd'].map(x => alertInterval(of(x)))).toEqual(['1h', '4h', '8h', '15m', '3d', '1M', '4h', '1h', '1h'])
  expect(groupAlerts([of('3h'), of('4h')], null).map(g => [g.interval, g.chart])).toEqual([['4h', '3h'], ['4h', undefined]])
})
