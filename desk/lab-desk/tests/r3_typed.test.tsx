// Review round 3, typed commands: Next lines that run as they are, the alert that makes room named, long layout names
// found again, "/lab-alert remove all" and "remove BTC", a compare in replay says its real start, "/lab-rules remove"
// points at the file, "/lab-workshop go" alone fills nothing, a coin first in /lab-after, "ahead" anywhere, a set
// explained, multi-value readings with their names, and the help line for /lab-after.

import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { nextSuggestion } from '../hooks/tour'
import { NOW, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On): Map<string, unknown> {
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
  return m
}

test('Next lines that stop at a verb, a placeholder or a colon', () => {
  expect(nextSuggestion('Next: /lab-workshop check again in a week, or /lab-workshop forget <name> to take one off.')).toBe('/lab-workshop check')
  expect(nextSuggestion('Next: /lab-workshop check scores what is left.')).toBe('/lab-workshop check')
  expect(nextSuggestion('Next: /lab-trades 0x… with the address that trades.')).toBeNull()
  expect(nextSuggestion('Next: /lab-workshop SOL 4h: after a sharp drop under the 200 EMA it tends to bounce')).toBeNull()
  expect(nextSuggestion('Next: /lab-workshop SOL tends to bounce after a sharp drop')).toBe('/lab-workshop SOL tends to bounce after a sharp drop')
})

test('alerts: the one that makes room is named; remove all and remove BTC', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run(typed('lab-alert', args))).text ?? ''
  expect(await run('remove all')).not.toMatch(/Give a price/)
  await run('ETH 4000')
  await run('SOL rsi < 25')
  await run('HYPE rsi > 80')
  await run('BTC rsi > 90')
  expect(await run('ETH rsi < 10')).toMatch(/remove 2 [(]SOL when/)
  await run('BTC above 150000')
  expect(await run('remove BTC')).toMatch(/^Removed/)
  expect(await run('remove')).toMatch(/^Say which: /)
})

test('long layout names are found again, old ones too', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  await $.command.run(typed('lab-ind', 'ema 20'))
  await $.command.run(typed('lab-ind', 'save a very long layout name that goes on'))
  expect((await $.command.run(typed('lab-ind', 'load a very long layout name'))).text).toMatch(/^Loaded/)
  store.set('layouts', { 'an older saved name with ': ['ema 50'] })
  expect((await $.command.run(typed('lab-ind', 'load an older saved name with'))).text).toMatch(/^Loaded/)
})

test('a compare in bar replay never says "100 candles back" next to fewer candles', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 99999'))
  expect((await $.command.run(typed('lab-chart', 'compare SOL'))).text).not.toMatch(/100 candles back/)
  await $.command.run(typed('lab-chart', 'replay off'))
})

test('/lab-rules remove points at the file; /lab-workshop forget or go alone fill nothing', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-rules', 'remove 1'))).text).not.toMatch(/Started with 4 examples/)
  const n = w.fills.length
  await $.command.run(typed('lab-workshop', 'forget'))
  await $.command.run(typed('lab-workshop', 'go'))
  expect(w.fills.length).toBe(n)
  await $.command.run(typed('lab-workshop', 'go long when rsi is under 30'))
  expect(w.fills.length).toBe(n + 1)
})

test('/lab-after: a coin first, "ahead" anywhere; /lab-ind what explains a set and names each value; help', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect((await $.command.run(typed('lab-after', 'ETH rsi < 30'))).text).toMatch(/^History: ETH/)
  expect((await $.command.run(typed('lab-after', 'rsi < 30 ahead 5 on 4h'))).text).not.toMatch(/out of place/)
  expect((await $.command.run(typed('lab-ind', 'what trend'))).text).toMatch(/^trend is a set: ema 20, ema 50, ema 200/)
  expect((await $.command.run(typed('lab-ind', 'what macd'))).text).not.toMatch(/avg 9 [0-9]/)
  expect((await $.command.run(typed('lab', 'help'))).text).not.toMatch(/over years of candles/)
})
