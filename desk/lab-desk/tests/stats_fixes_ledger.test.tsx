// The try ledger as 1.4.6 saved it ({ w, u, s? } per try, no key): a swarm that lists those tries again still
// judges its unseen part with every earlier look at it.

import { expect, mock, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { NOW, engine, typed } from './fixtures'
import { seededRandom } from '../hooks/honest'

const H = 3_600_000

/** Noise where a candle that closed over 0.5% up is followed by a 0.4% rise on average (as in swarm.test.tsx). */
function planted(n: number, seed: number): Candle[] {
  const rand = seededRandom(seed)
  const out: Candle[] = []
  let p = 100
  let last = 0
  for (let i = 0; i < n; i++) {
    const o = p
    const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
    const r = 0.008 * z + (last > 0.005 ? 0.004 : 0)
    p *= 1 + r
    last = r
    out.push({ t: i * H, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 1 })
  }
  return out
}

const PLANT = 'ta.roc(close, 1) > 0.5 hold 1'
const NOISE = ['rsi < 30 hold 6', 'rsi < 40 hold 12', 'rsi > 70 hold 6 short', 'rsi > 60 hold 12 short', 'ema 20 crosses above ema 50 hold 24', 'close > ema 200 hold 6', 'close < ema 50 hold 6 short', 'rsi < 35 exit rsi > 55']

test('a 1.4.6 ledger: tries that saw the unseen part still count when a swarm lists them again', { timeoutMs: 60_000 }, async ($, on) => {
  const rows = planted(2500, 11).map(k => ({ t: k.t, T: k.t + H - 1, s: 'BTC', i: '1h', o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: '1', n: 1 }))
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  // As 1.4.6 saved it: the words with the fee, u 1 for a try that saw the unseen part, s where a swarm searched to.
  const kept = new Map<string, unknown>([['ledger', { 'BTC 1h': [...NOISE.map(w => ({ w: `${w} fee 0.045`, u: 1 })), { w: 'rsi < 20 hold 3 fee 0.045', u: 0, s: 1_000 * H }] }]])
  on('store.get', (_, e) => ({ value: kept.get(e.key) }))
  on('store.set', (_, e) => (kept.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (kept.delete(e.key), { value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run(typed('lab-swarm', `BTC 1h: ${[PLANT, ...NOISE].join('; ')}`))).text ?? ''
  expect(text).toMatch(/^Unseen part, opened for the 1 strongest that beat luck/m)
  // On the seen part the rules listed again count once (the 9 here and the 1 other earlier try).
  expect(text).toMatch(/^Luck check across all 9 and the 1 earlier try on BTC 1h \(/m)
  // On the unseen part every earlier look at it counts, the rules listed again included.
  expect(text).toMatch(/^Luck check on the unseen part, across those 1 and the 8 earlier tries that saw it:/m)
  // The ledger is still read and written in the same shape.
  const ledger = kept.get('ledger') as Record<string, { w: string; u: number; s?: number }[]>
  expect(ledger['BTC 1h']?.filter(r => r.u === 1).length).toBe(9)
  expect(ledger['BTC 1h']?.every(r => typeof r.w === 'string' && (r.u === 0 || r.u === 1) && Object.keys(r).every(k => ['w', 'u', 's'].includes(k)))).toBe(true)
})

test('a swarm where no rule could run points at shorter averages or more candles, not at looser entries', { timeoutMs: 60_000 }, async ($, on) => {
  const rows = planted(700, 5).map(k => ({ t: k.t, T: k.t + H - 1, s: 'BTC', i: '1h', o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: '1', n: 1 }))
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  const kept = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: kept.get(e.key) }))
  on('store.set', (_, e) => (kept.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (kept.delete(e.key), { value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run(typed('lab-swarm', 'BTC 1h: close > ema 200 hold 10; close > ema 300 hold 10'))).text ?? ''
  expect(text).toMatch(/: no rule could run, as each one's averages need more candles/)
  expect(text).toMatch(/\nEach rule's averages need more candles to settle than were read; "deep" reads years of them\.\nNext: ask Claude "the same swarm with shorter averages"\n/)
  expect(text).not.toMatch(/looser entries|30\+ trades/)
})

test('a short history names what this rule needs: more than 200 when its averages take longer to settle', { timeoutMs: 60_000 }, async ($, on) => {
  const rows = planted(150, 7).map(k => ({ t: k.t, T: k.t + H - 1, s: 'BTC', i: '1h', o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: '1', n: 1 }))
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const short = (await $.command.run(typed('lab-test', 'rsi < 30 hold 5'))).text ?? ''
  expect(short).toMatch(/has only 150 closed candles so far, too few for seen and unseen parts \(20\d needed\)/)
  const long = (await $.command.run(typed('lab-test', 'rsi 30 < 30 hold 5'))).text ?? ''
  const need = Number(/too few for seen and unseen parts \((\d+) needed\)/.exec(long)?.[1] ?? 0)
  expect(need).toBeGreaterThan(400)
})
