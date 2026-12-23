// 1.5.6 B5: the desk's own timers start again by themselves. The engine can end an interval with the plugin's handle
// still set (index.d.ts, clock.every: "a refused period ends the interval"); everyFake (fixtures.tsx) does that. Then
// ensureTimers, called from a chart tick, a band tick, every command, tool call and question, and session start,
// starts each wanted timer again once its last call is more than 3 periods old, or at once when it has no handle.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { isBeatStale } from '../hooks/budget'
import { READ_TOOL_NAME } from '../hooks/register'
import { NOW, engine, everyFake, typed } from './fixtures'

/** $.store beneath the plugin, readable by the test. */
function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map(Object.entries(start))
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

/** Toasts kept for the test; every notification goes out. */
function quiet(on: On): string[] {
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  return toasts
}

const told = (toasts: readonly string[]) => toasts.filter(t => t.startsWith('Alert: BTC'))
const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const

test('pure: a beat is stale only when its last call is more than 3 periods old', () => {
  expect([isBeatStale(NOW, NOW + 90_000, 30_000), isBeatStale(NOW, NOW + 90_001, 30_000)]).toEqual([false, true])
  expect([isBeatStale(NOW, NOW + 45_000, 15_000), isBeatStale(NOW, NOW + 45_001, 15_000)]).toEqual([false, true])
  expect(isBeatStale(NOW, NOW - 1_000, 30_000)).toBe(false)
})

test('B5-1: an alert check the engine ended is started again by a 1m chart tick, and the crossing is told', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const checks = everyFake(on, 30_000, 1)
  everyFake(on, 15_000, 100_000)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const toasts = quiet(on)
  await $.session.start(START)
  await $.command.run(typed('lab-chart', 'BTC 1m'))
  const p = w.price('BTC')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 100)}`))
  // One check at +30 s, then the engine refuses the next period: the check has stopped, its handle still set.
  await clock.advance(60_000)
  expect([checks.asked(), checks.refused()]).toEqual([2, 1])
  w.setPrice('BTC', p + 250)
  await clock.advance(30_000)
  expect(told(toasts)).toEqual([])
  checks.allow(100)
  // The chart ticks every 15 s; the first past +120 s (3 periods after the last check) starts the check again.
  await clock.advance(30_000)
  expect(checks.asked()).toBe(2)
  await clock.advance(15_000)
  expect(checks.asked()).toBe(3)
  await clock.advance(30_000)
  expect(told(toasts)).toHaveLength(1)
})

test('B5-2: a new session starts a stopped alert check again', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const checks = everyFake(on, 30_000, 1)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const toasts = quiet(on)
  await $.session.start(START)
  const p = w.price('BTC')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 100)}`))
  await clock.advance(3 * 60_000)
  expect([checks.asked(), checks.refused()]).toEqual([2, 1])
  w.setPrice('BTC', p + 250)
  checks.allow(100)
  await clock.advance(60_000)
  expect(told(toasts)).toEqual([])
  await $.session.start(START)
  expect(checks.asked()).toBe(3)
  await clock.advance(30_000)
  expect(told(toasts)).toHaveLength(1)
})

test('B5-2: an alert command starts a stopped alert check again; both alerts are judged', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const checks = everyFake(on, 30_000, 1)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts = quiet(on)
  await $.session.start(START)
  const p = w.price('BTC')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 100)}`))
  await clock.advance(3 * 60_000)
  checks.allow(100)
  w.setPrice('BTC', p + 250)
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 5000)}`))
  expect(checks.asked()).toBe(3)
  await clock.advance(30_000)
  expect(told(toasts)).toHaveLength(1)
  expect(store.get('alerts')).toHaveLength(1)
})

test('B5-3: calls close together start one check only, and each 30 s brings one price read as before', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const checks = everyFake(on, 30_000, 2)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  quiet(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  const p = w.price('BTC')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 5000)}`))
  const reads = () => (w.tally.metaAndAssetCtxs ?? []).length
  const set = reads()
  await clock.advance(60_000)
  // Two checks, the normal pace.
  const normal = reads() - set
  expect(normal).toBeGreaterThan(0)
  await clock.advance(3 * 60_000)
  expect([checks.asked(), checks.refused()]).toEqual([3, 1])
  checks.allow(100)
  // A new session, a command and a tool call, all in the same second: one new timer.
  await $.session.start(START)
  await $.command.run(typed('lab-alert', ''))
  await $.tool.call({ tool: READ_TOOL_NAME } as never)
  expect(checks.asked()).toBe(4)
  const from = reads()
  await clock.advance(60_000)
  expect(reads() - from).toBe(normal)
  // The engine asks for each period as the last one fires: one timer asks twice a minute (two would ask four times).
  expect(checks.asked()).toBe(6)
})

test('B5-4: with no alert left, no check is started, whatever is called', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const checks = everyFake(on, 30_000, 100)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  quiet(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 5000)}`))
  await clock.advance(30_000)
  expect((await $.command.run(typed('lab-alert', 'remove 1'))).text).toMatch(/BTC above/)
  const asked = checks.asked()
  const requests = w.requests.length
  await clock.advance(5 * 60_000)
  await $.session.start(START)
  await $.command.run(typed('lab-alert', ''))
  await $.tool.call({ tool: READ_TOOL_NAME } as never)
  await clock.advance(2 * 60_000)
  expect(checks.asked()).toBe(asked)
  expect((w.tally.metaAndAssetCtxs ?? []).filter(t => t > NOW + 30_000)).toEqual([])
  expect(w.requests.length).toBe(requests)
})

test('B5-6: after a reload with alerts kept and no session start, the first tool call starts the check and the alert is told', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const clock = mock.clock(on, { now: NOW })
  const p = w.price('BTC')
  memStore(on, { alerts: [{ coin: 'BTC', dir: 'above', price: Math.round(p + 100), note: '', at: NOW - 60_000 }] })
  const toasts = quiet(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  // The module was loaded again (lab-preview reloads at every turn end): nothing runs on its own yet.
  w.setPrice('BTC', p + 250)
  await clock.advance(95_000)
  expect(told(toasts)).toEqual([])
  expect(w.tally.metaAndAssetCtxs ?? []).toEqual([])
  await $.tool.call({ tool: READ_TOOL_NAME } as never)
  await clock.advance(30_000)
  expect(told(toasts)).toHaveLength(1)
})

test('B5-6: the same with a typed command as the first hook', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const clock = mock.clock(on, { now: NOW })
  const p = w.price('BTC')
  const store = memStore(on, { alerts: [{ coin: 'BTC', dir: 'above', price: Math.round(p + 100), note: '', at: NOW - 60_000 }] })
  const toasts = quiet(on)
  w.setPrice('BTC', p + 250)
  await clock.advance(95_000)
  await $.command.run(typed('lab-fee', 'show'))
  await clock.advance(30_000)
  expect(told(toasts)).toHaveLength(1)
  expect(store.get('alerts')).toEqual([])
})

test('a timer that fired twice and went quiet with its handle set starts again only past 3 periods, as one timer', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const checks = everyFake(on, 30_000, 2)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  quiet(on)
  await $.session.start(START)
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 5000)}`))
  const reads = () => (w.tally.metaAndAssetCtxs ?? []).length
  const set = reads()
  // Checks at +30 s and +60 s; the +90 s period is refused.
  await clock.advance(90_000)
  const normal = reads() - set
  expect([checks.asked(), checks.refused()]).toEqual([3, 1])
  checks.allow(100)
  // At +150 s the last check is exactly 3 periods old: not yet.
  await clock.advance(60_000)
  await $.command.run(typed('lab-alert', ''))
  expect(checks.asked()).toBe(3)
  // One millisecond later it is: started again (the old handle cancelled first), one timer.
  await clock.advance(1)
  await $.command.run(typed('lab-alert', ''))
  expect(checks.asked()).toBe(4)
  const from = reads()
  await clock.advance(60_000)
  expect(reads() - from).toBe(normal)
})

/** A question as the composer sends it. */
const ask = (text: string) => ({ text, origin: { kind: 'composer' }, wait: false }) as never

for (const [how, call] of [
  ['a tool call', async $ => void (await $.tool.call({ tool: READ_TOOL_NAME } as never))],
  ['a question', async $ => void (await $.prompt.submit(ask('what is going on here?')))],
  ['a command', async $ => void (await $.command.run(typed('lab-fee', 'show')))],
] as [string, ($: Engine) => Promise<void>][]) {
  test(`${how} starts a stopped chart refresh, a stopped band and a stopped alert check again, and the chart reads on`, { options: { forecast: 'off' }, timeoutMs: 60_000 }, async ($, on) => {
    const w = engine(on, { now: () => clock.now() })
    const chartBeat = everyFake(on, 15_000, 1)
    const slowBeats = everyFake(on, 30_000, 2)
    const clock = mock.clock(on, { now: NOW })
    memStore(on)
    quiet(on)
    on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
    on('prompt.submit', (_, e) => ({ text: e.text }))
    await $.session.start(START)
    await $.command.run(typed('lab-chart', 'BTC 1m'))
    await $.command.run(typed('lab-watch', 'BTC ETH'))
    await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 5000)}`))
    // Each one runs once, then the engine ends it; nothing is left to start another.
    await clock.advance(10 * 60_000)
    expect([chartBeat.refused(), slowBeats.refused()]).toEqual([1, 2])
    chartBeat.allow(1_000)
    slowBeats.allow(1_000)
    const asked = [chartBeat.asked(), slowBeats.asked()]
    const reads = (w.tally.candleSnapshot ?? []).length
    await call($)
    // The chart's timer, and two of 30 s: the band's and the alert check's.
    expect([chartBeat.asked(), slowBeats.asked()]).toEqual([(asked[0] as number) + 1, (asked[1] as number) + 2])
    await clock.advance(60_000)
    expect((w.tally.candleSnapshot ?? []).length - reads).toBeGreaterThanOrEqual(3)
  })
}

test('the band starts a stopped chart refresh again, with nothing typed or asked', { options: { forecast: 'off' }, timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const chartBeat = everyFake(on, 15_000, 1)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  quiet(on)
  await $.session.start(START)
  await $.command.run(typed('lab-watch', 'BTC ETH'))
  await $.command.run(typed('lab-chart', 'BTC 1m'))
  // One refresh at +15 s, then the engine ends it.
  await clock.advance(30_000)
  expect([chartBeat.asked(), chartBeat.refused()]).toEqual([2, 1])
  chartBeat.allow(1_000)
  const reads = (w.tally.candleSnapshot ?? []).length
  // The band's beat at +60 s is not past 3 of the chart's periods (15 s) from +15 s; the one at +90 s is.
  await clock.advance(30_000)
  expect(chartBeat.asked()).toBe(2)
  await clock.advance(30_000)
  expect(chartBeat.asked()).toBeGreaterThan(2)
  await clock.advance(60_000)
  expect((w.tally.candleSnapshot ?? []).length - reads).toBeGreaterThanOrEqual(3)
})

test('a timer the engine refuses at once starts again 3 periods after it was started, not after the next look', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const checks = everyFake(on, 30_000, 0)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const toasts = quiet(on)
  await $.session.start(START)
  const p = w.price('BTC')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 100)}`))
  expect([checks.asked(), checks.refused()]).toEqual([1, 1])
  checks.allow(100)
  w.setPrice('BTC', p + 250)
  // The first look after the start comes a minute later: too early, and it does not start the count over.
  await clock.advance(60_000)
  await $.command.run(typed('lab-alert', ''))
  expect(checks.asked()).toBe(1)
  await clock.advance(31_000)
  await $.command.run(typed('lab-alert', ''))
  expect(checks.asked()).toBe(2)
  await clock.advance(30_000)
  expect(told(toasts)).toHaveLength(1)
})
