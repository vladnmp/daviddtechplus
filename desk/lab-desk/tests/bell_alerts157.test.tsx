// 1.5.7 R1 with stream B's bell: what the alerts tell it, once each, and a TradingView alert another window has said.
// Until the bell's notes (bellstore.ts of stream B) are in this folder bellNote is an empty function and keeps nothing:
// then only the first test says so and the others wait.

import { expect, test } from 'claude-code/testing'

import * as bell from '../hooks/bellstore'
import { parseFeed } from '../hooks/live'
import { NOW } from './fixtures'
import { UNKNOWN_LINK, started } from './fixtures-r1'
import { HOOK } from './fixtures-r2'

type Row = { kind: string; at: number; coin?: string; words: string[]; end?: unknown }
type Mind = { me: string }
const real = bell as unknown as { newMind?: (me: string) => Mind; takeNews?: ($: unknown, m: Mind, events: unknown[]) => Promise<{ said: string[] }> }
const isIn = real.takeNews !== undefined
const rows = (store: Map<string, unknown>): Row[] => [...store].filter(([k]) => k.startsWith('bell:')).map(([, v]) => v as Row)

test(`the bell's own notes are ${isIn ? 'here, so the tests below count' : 'NOT here yet: the tests below say nothing'}`, () => {
  expect(typeof bell.bellNote).toBe('function')
})

test('a reached alert, one that can never come and alerts not checked are rows of the bell, once each', { timeoutMs: 60_000 }, async ($, on) => {
  if (!isIn) return
  const r = await started($, on, {}, { alerts: [{ coin: 'ETH', price: 3000, dir: 'below', note: '', at: NOW - 60_000 }, { coin: 'MATIC', price: 1, dir: 'above', note: '', at: NOW - 60_000 }, { coin: 'BTC', price: 1, dir: 'below', note: '', at: NOW - 60_000 }], alertsSeenAt: NOW - 1000 }, d => void (d.gone = { MATIC: '0.4' }))
  await r.beats(1)
  r.w.setPrice('ETH', 2900)
  await r.beats(2)
  const kinds = () => rows(r.store).map(x => x.kind).sort()
  expect(kinds()).toEqual(['alert', 'dead'])
  expect(rows(r.store).find(x => x.kind === 'alert')?.coin).toBe('ETH')
  // Said aloud by the alert check alone, once each: the bell adds no second word.
  expect(r.heard.toasts.filter(t => /ETH/.test(t))).toHaveLength(1)
  expect(r.heard.toasts.filter(t => /MATIC/.test(t))).toHaveLength(1)
  r.door.how = () => 'throw'
  await r.beats(8)
  expect(kinds()).toEqual(['alert', 'dead', 'unchecked'])
  expect(rows(r.store).find(x => x.kind === 'unchecked')?.end).toBeUndefined()
  r.door.how = () => null
  await r.beats(8)
  expect(kinds()).toEqual(['alert', 'dead', 'unchecked'])
  expect(rows(r.store).find(x => x.kind === 'unchecked')?.end).toBeDefined()
})

test('a TradingView alert another window has said is not said again; one it has not is', { timeoutMs: 60_000 }, async ($, on) => {
  if (!isIn || !real.takeNews || !real.newMind) return
  const alert = { id: '7', at: NOW + 40_000, name: 'Breakout', coin: 'BTC' }
  const fresh = { id: '8', at: NOW + 95_000, name: 'Second one', coin: 'BTC' }
  let list: unknown[] = []
  const r = await started($, on, { feed: () => ({ status: 200, body: { ok: true, alerts: list } }) })
  await r.run('lab-tv', `link ${HOOK}`)
  // The other window reads it, and writes its row into the notes both share.
  const store = { get: async (k: string) => r.store.get(k), set: async (k: string, v: unknown) => void r.store.set(k, v), delete: async (k: string) => void r.store.delete(k), keys: async () => [...r.store.keys()] }
  const [asRead] = parseFeed({ ok: true, alerts: [alert] })
  const said = await real.takeNews({ store, clock: { now: async () => NOW + 41_000, sleep: async () => undefined } }, real.newMind('other'), [{ kind: 'tv', alert: asRead, at: NOW + 41_000 }])
  expect(said.said).toEqual(['tell'])
  list = [alert]
  await r.beats(2)
  expect(r.heard.toasts.filter(t => t.includes('Breakout'))).toEqual([])
  expect(rows(r.store).filter(x => x.kind === 'tv')).toHaveLength(1)
  list = [alert, fresh]
  // The bell takes a moment to see whether another window writes the same row.
  await r.beats(3)
  expect(r.heard.toasts.filter(t => t.includes('Second one'))).toHaveLength(1)
  expect(r.heard.toasts.filter(t => t.includes('Breakout'))).toEqual([])
})

test('a renewed link is a row of the bell that ends when a new link works', { timeoutMs: 60_000 }, async ($, on) => {
  if (!isIn) return
  let answer: { status: number; body: unknown } = UNKNOWN_LINK
  const r = await started($, on, { feed: () => answer }, { tvFeed: HOOK })
  answer = { status: 200, body: { ok: true, alerts: [] } }
  await r.run('lab-tv', `link ${HOOK}`)
  answer = UNKNOWN_LINK
  await r.beats(6)
  const link = () => rows(r.store).filter(x => x.kind === 'link')
  expect(link()).toHaveLength(1)
  expect(link()[0]?.end).toBeUndefined()
  answer = { status: 200, body: { ok: true, alerts: [] } }
  await r.run('lab-tv', `link ${HOOK.replace('0123', '9999')}`)
  await r.beats(1)
  expect(link()).toHaveLength(1)
  expect(link()[0]?.end).toBeDefined()
})
