// "BTC above 105,000 or below 90,000" (wider audit, 22 Dec 2026): both prices are set, or neither with what to type. A
// second price is never kept as a note that reads as if it were set.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Market, PriceAlert } from '../types'
import * as alertsMod from '../hooks/alerts'
import { CHART_TOOL_NAME } from '../hooks/register'
import { NOW, engine, typed } from './fixtures'
import type { World } from './fixtures'

const banned = /\b(buy|buying|sell|selling|signals?|targets?|edge|expected move)\b/i

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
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
  return m
}

type Desk = { w: World; store: Map<string, unknown>; toasts: string[]; say: (args: string) => Promise<string>; kept: () => string[]; pass: (ms: number) => Promise<void> }

/** BTC at 97,123, ETH at 3,456.7 and SOL at 182.35, an ETH chart open; `kept` is each alert waiting, in short. */
async function desk($: Engine, on: On, start: Record<string, unknown> = {}): Promise<Desk> {
  const w = engine(on)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on, start)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'ETH 1h'))
  return {
    w,
    store,
    toasts,
    say: async args => String((await $.command.run(typed('lab-alert', args))).text ?? ''),
    kept: () => ((store.get('alerts') as PriceAlert[] | undefined) ?? []).map(a => `${a.coin} ${a.dir} ${a.price}${a.note ? ` (${a.note})` : ''}`),
    pass: async ms => void (await clock.advance(ms)),
  }
}

test('above one price or below another: both are set, and the lower one is told when it is reached', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on)
  const said = await d.say('BTC above 105,000 or below 90,000')
  expect(d.kept()).toEqual(['BTC above 105000', 'BTC below 90000'])
  expect(said).toBe('Alerts set: BTC above 105,000 · BTC below 90,000. The desk tells you once for each when it gets there, while Claude Code is open. A price reached while it was closed is told at the next open.\nNext: /lab-alert list')
  expect(await d.say('')).toMatch(/1\. BTC above 105,000\n2\. BTC below 90,000\n/)
  d.w.setPrice('BTC', 89_000)
  await d.pass(31_000)
  expect(d.toasts.filter(t => t.startsWith('Alert:'))).toEqual(['Alert: BTC is below 90,000: now 89,000.'])
  expect(d.kept()).toEqual(['BTC above 105000'])
  expect(said).not.toMatch(banned)
})

test('the same said in other ways: a comma, nothing between, plain words, no sides, another coin, a note', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on)
  const cases: [string, string[]][] = [
    ['BTC above 105000, below 90000', ['BTC above 105000', 'BTC below 90000']],
    ['BTC above 105000 below 90000', ['BTC above 105000', 'BTC below 90000']],
    ['BTC > 105k or < 90k', ['BTC above 105000', 'BTC below 90000']],
    ['BTC above 105,000 or if it drops below 90,000', ['BTC above 105000', 'BTC below 90000']],
    ['BTC above 105,000 or BTC below 90,000', ['BTC above 105000', 'BTC below 90000']],
    ['BTC above 105,000 or SOL below 150', ['BTC above 105000', 'SOL below 150']],
    ['BTC 105000 or 90000', ['BTC above 105000', 'BTC below 90000']],
    ['BTC 105000, 90000', ['BTC above 105000', 'BTC below 90000']],
    ['BTC below 90,000 or above 105,000', ['BTC below 90000', 'BTC above 105000']],
    ['above 4000 or below 3000', ['ETH above 4000', 'ETH below 3000']],
    ['BTC above 105,000 or below 90,000 range break', ['BTC above 105000 (range break)', 'BTC below 90000 (range break)']],
    ['BTC above 105,000 breakout or below 90,000 breakdown', ['BTC above 105000 (breakout)', 'BTC below 90000 (breakdown)']],
    ['BTC above 105,000 or below 90,000 or below 85,000', ['BTC above 105000', 'BTC below 90000', 'BTC below 85000']],
    // Its own coin makes a price of any size clear; a comma after the first note joins; two bare prices, and a dash.
    ['BTC above 105,000 or ETH 4000', ['BTC above 105000', 'ETH above 4000']],
    ['BTC above 105,000 breakout, below 90,000 breakdown', ['BTC above 105000 (breakout)', 'BTC below 90000 (breakdown)']],
    ['BTC above 105,000 or, below 90,000', ['BTC above 105000', 'BTC below 90000']],
    ['BTC 90,000 105,000', ['BTC below 90000', 'BTC above 105000']],
    ['BTC 90,000 - 105,000', ['BTC below 90000', 'BTC above 105000']],
  ]
  for (const [words, want] of cases) {
    await d.say('clear')
    expect({ words, said: (await d.say(words)).split(':')[0], kept: d.kept() }).toEqual({ words, said: 'Alerts set', kept: want })
  }
})

test('a price in a note stays a note: one alert, as before', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on)
  const cases: [string, string[]][] = [
    ['BTC above 105000 invalid below 100000', ['BTC above 105000 (invalid below 100000)']],
    ['SOL 150 retest of 140', ['SOL below 150 (retest of 140)']],
    ['BTC above 105000 or so', ['BTC above 105000 (or so)']],
    ['BTC above 105000 and holds above it', ['BTC above 105000 (and holds above it)']],
    ['BTC above 105000, stop below 100000', ['BTC above 105000 (stop below 100000)']],
    ['BTC above 105,000 range top', ['BTC above 105000 (range top)']],
    ['ETH above 4000, 2026 high', ['ETH above 4000 (2026 high)']],
    ['ETH above 4000, 3 touches', ['ETH above 4000 (3 touches)']],
    ['ETH above 4000 or 2 days before the weekend', ['ETH above 4000 (or 2 days before the weekend)']],
    ['ETH above 4000 over 2 days', ['ETH above 4000 (over 2 days)']],
    ['ETH above 4000 strong move, above 200 day average', ['ETH above 4000 (strong move, above 200 day average)']],
    ['ETH above 4000 - 2nd try', ['ETH above 4000 (- 2nd try)']],
    ['ETH above 4000 uptrend', ['ETH above 4000 (uptrend)']],
  ]
  for (const [words, want] of cases) {
    await d.say('clear')
    expect({ words, said: (await d.say(words)).split(':')[0], kept: d.kept() }).toEqual({ words, said: 'Alert set', kept: want })
  }
})

test('one of the two can not be set: neither is, and the reply says what to type', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on)
  const cases: [string, string][] = [
    ['BTC above 105,000 or below 99,000', 'BTC is already below 99,000 (now 97,123), so neither is set.\nNext: /lab-alert BTC above 105,000'],
    ['BTC above 95,000 or below 90,000', 'BTC is already above 95,000 (now 97,123), so neither is set.\nNext: /lab-alert BTC below 90,000'],
    ['BTC above 105,000 or below that low', 'The second price can\'t be read, so nothing is set.\nNext: /lab-alert BTC above 105,000'],
    ['BTC above 105,000 or stop below 90,000', 'One price per alert: /lab-alert BTC above 105,000, then /lab-alert BTC below 90,000.\nNext: /lab-alert BTC above 105,000'],
    ['BTC above 105,000 or rsi < 30', 'One alert at a time: /lab-alert BTC above 105,000, then /lab-alert BTC rsi < 30.\nNext: /lab-alert BTC above 105,000'],
    ['BTC above 105,000, rsi below 30', 'One alert at a time: /lab-alert BTC above 105,000, then /lab-alert BTC rsi below 30.\nNext: /lab-alert BTC above 105,000'],
    ['BTC above 105,000 or less than 90,000', 'The second price can\'t be read, so nothing is set.\nNext: /lab-alert BTC above 105,000'],
    // A coin it does not know: the price is never given to the first one.
    ['BTC above 105,000 or XYZQ above 5', 'The second price can\'t be read, so nothing is set.\nNext: /lab-alert BTC above 105,000'],
    // As before: "and" is one condition of two, which a price alert is not.
    ['BTC above 105,000 and below 90,000', 'One price per alert: /lab-alert BTC above 105,000, then /lab-alert BTC below 90,000.\nNext: /lab-alert BTC above 105,000'],
  ]
  for (const [words, want] of cases) {
    expect({ words, said: await d.say(words) }).toEqual({ words, said: want })
    expect(d.kept()).toEqual([])
    expect(want).not.toMatch(banned)
  }
  // What it says to type works as typed.
  for (const [, want] of cases) for (const m of want.matchAll(/\/lab-alert (.*?)(?=, then|\.$|$)/g)) expect((await d.say(m[1] ?? '')).startsWith('Alert set: ')).toBe(true)
})

test('while the markets read is down, the line to type again has both prices', () => {
  const down: Market = { at: 0, coins: { BTC: { coin: 'BTC', price: 97_123, prevDay: 95_930, funding: null, openInterest: null, dayVolume: null } } }
  const said = alertsMod.parseAlerts('gold above 5000 or below 3000', down, null, 1)
  expect('error' in said ? said.error : '').toMatch(/Try again in a minute\.\nNext: \/lab-alert gold above 5000 or below 3000$/)
  // Gold second: its price is not given to BTC, and the reply says that BTC is not set either.
  const second = alertsMod.parseAlerts('BTC above 105,000 or gold above 4500', down, null, 1)
  expect('error' in second ? second.error : '').toBe('The markets read could not be had just now, so nothing is set. Try again in a minute.\nNext: /lab-alert BTC above 105,000 or gold above 4500')
})

test('in practice no price is known: a second one with no side is asked for with both in the line to type', () => {
  const m: Market = { at: 0, coins: { BTC: { coin: 'BTC', price: 97_123, prevDay: 95_930, funding: null, openInterest: null, dayVolume: null } } }
  const said = alertsMod.parseAlerts('BTC above 105,000 or 90,000', m, null, 1, true)
  expect('error' in said ? said.error : '').toBe('Say above or below for both: /lab-alert BTC above 105,000 or below 90,000')
  const eth = { ...m, coins: { ...m.coins, ETH: { coin: 'ETH', price: 3500, prevDay: 3500, funding: null, openInterest: null, dayVolume: null } } }
  const other = alertsMod.parseAlerts('BTC above 105,000 or ETH 4000', eth, null, 1, true)
  expect('error' in other ? other.error : '').toBe('Say above or below for both: /lab-alert BTC above 105,000 or ETH above 4000')
})

test('room for one alert only: neither of two is set, and the reply says how to make room', { timeoutMs: 60_000 }, async ($, on) => {
  const nine = Array.from({ length: 9 }, (_, i): PriceAlert => ({ coin: 'SOL', dir: 'above', price: 200 + i, note: '', at: NOW }))
  const d = await desk($, on, { alerts: nine })
  expect(await d.say('BTC above 105,000 or below 90,000')).toBe('10 alerts at most and 9 wait, so none of the 2 is set. Take 1 off first: /lab-alert remove 1.\nNext: /lab-alert list')
  const tool = String((await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ coin: 'BTC', when: 'above 105,000 or below 90,000' }] } as never)).result ?? '')
  expect(tool).toContain('10 alerts at most and 9 wait, so none of the 2 is set. Take 1 off first: /lab-alert remove 1.')
  expect(d.kept()).toHaveLength(9)
  expect(await d.say('BTC above 105,000')).toMatch(/^Alert set: BTC above 105,000\./)
})

test('Claude, through the chart tool: the same words set both; a note field stays a note', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on)
  const ask = async (alerts: unknown[]) => String((await $.tool.call({ tool: CHART_TOOL_NAME, clear_alerts: true, alerts } as never)).result ?? '')
  const said = await ask([{ coin: 'BTC', when: 'above 105,000 or below 90,000' }])
  expect(d.kept()).toEqual(['BTC above 105000', 'BTC below 90000'])
  expect(said).toMatch(/Alerts set: BTC above 105,000 · BTC below 90,000\. The desk tells you once for each when it gets there/)
  await ask([{ coin: 'BTC', price: 105000, direction: 'above', note: 'or below 90,000' }])
  expect(d.kept()).toEqual(['BTC above 105000', 'BTC below 90000'])
  await ask([{ coin: 'BTC', price: 105000, direction: 'above', note: 'and below 90,000' }])
  expect(d.kept()).toEqual(['BTC above 105000', 'BTC below 90000'])
  await ask([{ coin: 'BTC', price: 105000, direction: 'above', note: 'and holds above it' }])
  expect(d.kept()).toEqual(['BTC above 105000 (and holds above it)'])
  await ask([{ coin: 'BTC', price: 105000, direction: 'above', note: 'and 100000 is the stop' }])
  expect(d.kept()).toEqual(['BTC above 105000 (and 100000 is the stop)'])
  await ask([{ coin: 'BTC', price: 105000, direction: 'above', note: 'below 100000 the idea is off' }])
  expect(d.kept()).toEqual(['BTC above 105000 (below 100000 the idea is off)'])
  expect(await ask([{ coin: 'BTC', when: 'above 105,000 or below 99,000' }])).toMatch(/BTC is already below 99,000 \(now 97,123\), so neither is set\./)
  expect(d.kept()).toEqual([])
})
