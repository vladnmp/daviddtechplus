// Two Claude Code windows on one alert list (wider audit, 22 Dec 2026). Each window keeps its own copy and the store is
// theirs in common, so the other window is played here by what it does to the store: it sets, tells or removes an alert.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { PriceAlert } from '../types'
import { CHART_TOOL_NAME } from '../hooks/register'
import { NOW, engine, typed } from './fixtures'
import type { WorldOptions } from './fixtures'

const alert = (coin: string, dir: 'above' | 'below', price: number, at = NOW - 3_600_000): PriceAlert => ({ coin, dir, price, note: '', at })

async function desk($: Engine, on: On, start: PriceAlert[] = [], opts: WorldOptions = {}) {
  const w = engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  // As the engine keeps it: each read gives a copy.
  const store = new Map<string, string>([['alerts', JSON.stringify(start)], ['alertsSeenAt', String(NOW)]])
  const net = { isStoreDown: false, saveMs: 0 }
  on('store.get', (_, e) => {
    const got = store.get(e.key)
    return { value: got === undefined ? undefined : (JSON.parse(got) as unknown) }
  })
  on('store.set', async (_, e) => {
    if (net.isStoreDown) throw new Error('store busy')
    if (net.saveMs > 0 && e.key === 'alerts') await clock.sleep(net.saveMs)
    store.set(e.key, JSON.stringify(e.value))
    return { value: undefined }
  })
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(e.text), { value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const kept = () => (JSON.parse(store.get('alerts') ?? '[]') as PriceAlert[]).map(a => `${a.coin} ${a.dir} ${a.price}`)
  return {
    w,
    net,
    store,
    kept,
    pass: async (ms: number) => void (await clock.advance(ms)),
    told: () => toasts.filter(t => t.startsWith('Alert:')),
    say: async (args: string) => String((await $.command.run(typed('lab-alert', args))).text ?? ''),
    /** What the other window does to the common list. */
    other: (fn: (all: PriceAlert[]) => PriceAlert[]) => void store.set('alerts', JSON.stringify(fn(JSON.parse(store.get('alerts') ?? '[]') as PriceAlert[]))),
  }
}

test('an alert set in the other window stays when this one sets, removes or is told its own', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on)
  expect(await d.say('BTC above 99000')).toMatch(/^Alert set: /)
  d.other(all => [...all, alert('ETH', 'above', 4000)])
  await d.say('SOL below 150')
  expect(d.kept()).toEqual(['BTC above 99000', 'ETH above 4000', 'SOL below 150'])
  // Listed here at once, and taken off by its number.
  expect(await d.say('')).toMatch(/1\. BTC above 99,000\n2\. ETH above 4,000\n3\. SOL below 150\n/)
  d.other(all => [...all, alert('HYPE', 'above', 90)])
  expect(await d.say('remove 3')).toBe('Removed SOL below 150.\nNext: /lab-alert list')
  expect(d.kept()).toEqual(['BTC above 99000', 'ETH above 4000', 'HYPE above 90'])
  d.other(all => [...all, alert('SOL', 'above', 300)])
  d.w.setPrice('BTC', 99_500)
  await d.pass(31_000)
  expect(d.told()).toEqual(['Alert: BTC is above 99,000: now 99,500.'])
  expect(d.kept()).toEqual(['ETH above 4000', 'HYPE above 90', 'SOL above 300'])
})

test('this window checks an alert the other one set, and tells it if that one is gone', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on, [alert('BTC', 'above', 200_000)])
  await d.pass(31_000)
  d.other(all => [...all, alert('ETH', 'above', 4000)])
  await d.pass(31_000)
  d.w.setPrice('ETH', 4100)
  await d.pass(31_000)
  expect(d.told()).toEqual(['Alert: ETH is above 4,000: now 4,100.'])
  expect(d.kept()).toEqual(['BTC above 200000'])
})

test('an alert both windows loaded: told by the other one first, it is not told again here', { timeoutMs: 60_000 }, async ($, on) => {
  let isAsked = false
  // The other window tells it while this one's prices are on their way.
  const d = await desk($, on, [alert('BTC', 'above', 98_000), alert('ETH', 'above', 9000)], {
    delay: body => {
      if (body.includes('metaAndAssetCtxs') && isAsked) d.other(all => all.filter(a => a.coin !== 'BTC'))
      return undefined
    },
  })
  d.w.setPrice('BTC', 98_500)
  isAsked = true
  await d.pass(31_000)
  expect(d.told()).toEqual([])
  expect(d.kept()).toEqual(['ETH above 9000'])
  // One it told or removed is gone from this window's list too, and does not come back with the next change.
  isAsked = false
  await d.say('SOL below 150')
  expect(d.kept()).toEqual(['ETH above 9000', 'SOL below 150'])
  expect(await d.say('')).not.toContain('BTC above 98,000')
})

test('clear takes off the other window\'s as well, and undo brings all of them back', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on)
  await d.say('BTC above 99000')
  d.other(all => [...all, alert('ETH', 'above', 4000)])
  expect(await d.say('clear')).toMatch(/^2 alerts cleared\./)
  expect(d.kept()).toEqual([])
  await d.say('undo')
  expect(d.kept()).toEqual(['BTC above 99000', 'ETH above 4000'])
  // The same for Claude.
  d.other(all => [...all, alert('SOL', 'above', 300)])
  const text = String((await $.tool.call({ tool: CHART_TOOL_NAME, remove_alerts: ['SOL'], alerts: [{ coin: 'BTC', price: 90_000 }] } as never)).result ?? '')
  expect(text).toContain('Removed SOL above 300.')
  expect(d.kept()).toEqual(['BTC above 99000', 'ETH above 4000', 'BTC below 90000'])
})

test('a list that could not be saved is not lost: this window keeps it, and saves it with the next change', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on)
  d.net.isStoreDown = true
  await d.say('BTC above 99000')
  expect(d.kept()).toEqual([])
  expect(await d.say('')).toContain('1. BTC above 99,000')
  await d.pass(31_000)
  d.net.isStoreDown = false
  await d.say('SOL below 150')
  expect(d.kept()).toEqual(['BTC above 99000', 'SOL below 150'])
  d.w.setPrice('BTC', 99_500)
  await d.pass(31_000)
  expect(d.told()).toHaveLength(1)
})

test('an alert set a moment before a check that tells another one: still waiting, though the store saves slowly', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on, [alert('BTC', 'above', 98_000)])
  // A check comes every 30 s from the start; the alert is typed 10 ms before one, and its save takes 40 ms.
  await d.pass(29_990)
  d.net.saveMs = 40
  d.w.setPrice('BTC', 98_500)
  const said = d.say('SOL below 150')
  await d.pass(100)
  expect(await said).toMatch(/^Alert set: SOL below 150\./)
  expect(d.told()).toEqual(['Alert: BTC is above 98,000: now 98,500.'])
  expect(d.kept()).toEqual(['SOL below 150'])
  expect(await d.say('')).toContain('1. SOL below 150')
})
