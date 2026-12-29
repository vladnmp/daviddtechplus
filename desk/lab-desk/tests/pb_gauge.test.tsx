// A gauge or funding that could not be read: said as that, before anything is counted, judged or drawn. It never reads
// as "no trades" or "0 cases", which would say the thing never happened.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { D, H, LONG, desk, fred, hourly, noisy, rowsOf } from './fixtures-nums'
import type { Desk } from './fixtures-nums'
import { NOW } from './fixtures'

/** The kept tries of every coin and timeframe, and the pictures and lists written. */
const tries = (d: Desk) => JSON.stringify([d.store.get('tries') ?? {}, d.store.get('ledger') ?? {}])
const drawn = (d: Desk) => [...d.files.keys()].filter(k => /lab-charts/.test(k))
const nextOf = (text: string) => /\nNext: \/([a-z-]+) (.*)$/m.exec(text)

type State = { fred: boolean; deribit: number | 'body'; funding: boolean }
/** Deribit's daily bars, over 60 for three days of six. */
const dvolText = (url: string) => {
  const q = new URL(url).searchParams
  const data: number[][] = []
  for (let t = Math.ceil(Number(q.get('start_timestamp')) / D) * D; t <= Math.min(NOW, Number(q.get('end_timestamp'))); t += D) data.push([t, 50, 80, 40, (t / D) % 6 < 3 ? 66 : 52])
  return JSON.stringify({ result: { data: data.slice(-200), continuation: null } })
}
const start = ($: Engine, on: On, st: State) =>
  desk($, on, {
    candles: () => rowsOf(noisy(0.004), H),
    funding: (coin, from) => (st.funding ? hourly(h => (h % 40 < 20 ? 5e-5 : -1e-5))(coin, from) : null),
    get: url => (/fred/i.test(url) ? { status: st.fred ? 200 : 503, text: st.fred ? fred() : 'busy' } : /deribit/.test(url) ? (st.deribit === 200 ? { status: 200, text: dvolText(url) } : { status: st.deribit as number, text: 'busy' }) : undefined),
  })

test('/lab-test: nothing is judged, counted or drawn while the gauge of the rule is not there, and the same line runs once it is', LONG, async ($, on) => {
  const st: State = { fred: false, deribit: 503, funding: true }
  const d = await start($, on, st)
  await d.cmd('lab-chart', 'BTC 1h')
  const [before, had] = [tries(d), drawn(d).length]
  for (const rule of ['dvol > 60 hold 24', 'vix > 25 hold 24', 'rsi < 60 hold 24 exit vix > 25']) {
    const text = await d.cmd('lab-test', `btc 1h ${rule}`)
    expect(text).toMatch(/^Test: (?:DVOL|VIX) could not be read just now/)
    expect(text).not.toMatch(/no trades|luck check|try 1|1 try/i)
  }
  expect(tries(d)).toBe(before)
  expect(drawn(d)).toHaveLength(had)
  // The printed line is the same test: with the gauge back it runs and has trades.
  const again = nextOf(await d.cmd('lab-test', 'btc 1h dvol > 60 hold 24'))
  Object.assign(st, { fred: true, deribit: 200 })
  await d.wait(120_000)
  const ran = await d.cmd(again?.[1] ?? '', again?.[2] ?? '')
  expect(ran).toMatch(/^Test: BTC 1h/)
  expect(ran).toMatch(/enter when dvol > 60/)
  expect(ran).toMatch(/^Unseen .*: \d+ trades/m)
})

test('a gauge whose source refuses this place is no rule without trades either, and nobody is told to wait', LONG, async ($, on) => {
  const d = await start($, on, { fred: true, deribit: 451, funding: true })
  await d.cmd('lab-chart', 'BTC 1h')
  const before = tries(d)
  const text = await d.cmd('lab-test', 'btc 1h dvol > 60 hold 24')
  expect(text).toMatch(/^Test: Deribit refuses requests from here/)
  expect(text).not.toMatch(/no trades|in a minute|just now/i)
  expect(tries(d)).toBe(before)
})

test('/lab-after: a gauge or funding that was not read is no "0 cases"', LONG, async ($, on) => {
  const st: State = { fred: false, deribit: 503, funding: false }
  const d = await start($, on, st)
  await d.cmd('lab-chart', 'BTC 1h')
  for (const [rule, name] of [['dvol > 60', 'DVOL'], ['vix > 25', 'VIX'], ['funding < 0', 'funding']] as const) {
    const text = await d.cmd('lab-after', `BTC ${rule} on 1h ahead 5`)
    expect(text).toContain(name)
    expect(text).toMatch(/^History: .*could not be read just now/)
    expect(text).not.toMatch(/0 cases|looser/)
    const next = nextOf(text)
    expect(next?.[2]).toMatch(new RegExp(`^BTC ${rule} on 1h ahead 5$`))
  }
  Object.assign(st, { fred: true, deribit: 200, funding: true })
  await d.wait(120_000)
  expect(await d.cmd('lab-after', 'BTC vix > 25 on 1h ahead 5')).toMatch(/\d+ cases from/)
})

test('/lab-swarm: the rules on the missing gauge wait, named and uncounted, and the others run; with one rule left the whole swarm waits', LONG, async ($, on) => {
  const st: State = { fred: false, deribit: 503, funding: true }
  const d = await start($, on, st)
  await d.cmd('lab-chart', 'BTC 1h')
  const before = tries(d)
  const all = await d.cmd('lab-swarm', 'btc 1h: dvol > 60 hold 24; vix > 20 hold 24; rsi < 30 hold 10')
  expect(all).toMatch(/^Swarm: .*could not be read just now/)
  expect(tries(d)).toBe(before)
  const some = await d.cmd('lab-swarm', 'btc 1h: dvol > 60 hold 24; rsi < 30 hold 10; rsi < 40 hold 10; close > ema 50 hold 12')
  expect(some).not.toMatch(/\b0 trades/)
  expect(some).toMatch(/DVOL could not be read just now: dvol > 60 hold 24/)
  // Three rules ran and count, the one on DVOL does not.
  const kept = tries(d)
  expect(kept).toContain('rsi < 40')
  expect(kept).not.toContain('dvol')
})

test('the same test across coins: no row judged on a gauge that is on no candle', LONG, async ($, on) => {
  const st: State = { fred: false, deribit: 503, funding: true }
  const d = await start($, on, st)
  await d.cmd('lab-chart', 'BTC 1h')
  const before = tries(d)
  const text = await d.cmd('lab-test', 'vix > 25 hold 24 across BTC ETH on 1h')
  expect(text).not.toMatch(/no trades|\b0 trades|\b0 unseen/i)
  expect(text.match(/VIX could not be read just now/g)?.length ?? 0).toBeGreaterThan(1)
  expect(tries(d)).toBe(before)
  st.fred = true
  await d.wait(120_000)
  const next = nextOf(text)
  expect(next?.[2]).toContain('across BTC ETH')
  expect(await d.cmd(next?.[1] ?? '', next?.[2] ?? '')).toMatch(/BTC.*\d+ (?:unseen )?trades/s)
})
