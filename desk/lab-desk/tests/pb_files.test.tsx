// The member's own candle file: a volume as spreadsheets and brokers write it is read whole, and a volume that is not
// there or does not read is said before a rule on it runs, never taken as 0.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { parseCandleFile } from '../hooks/files'
import { D, LONG, desk, wave } from './fixtures-nums'
import { NOW } from './fixtures'

const DAYS = wave(700, D).map((c, i) => ({ ...c, v: 40_000_000 + 1_000 * ((i * 7919) % 30_000) }))
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
const grouped = (n: number) => n.toLocaleString('en-US')
type Look = { head?: string; vol?: (v: number) => string; price?: (p: number) => string; sep?: string; rest?: string }
const csv = (o: Look = {}) => [o.head ?? 'time,open,high,low,close,volume', ...DAYS.map(c => [iso(c.t), ...[c.o, c.h, c.l, c.c].map(o.price ?? (p => p.toFixed(4))), ...(o.vol ? [o.vol(c.v)] : [])].join(o.sep ?? ',') + (o.rest ?? ''))].join('\n')
const parsed = (text: string) => {
  const got = parseCandleFile(text, NOW)
  if ('error' in got) throw new Error(got.error)
  return got
}
const plain = csv({ vol: String })
/** Every way the same volumes are written. */
const SAME: [string, string][] = [
  ['in quotes with thousands commas, as Excel writes them', csv({ vol: v => `"${grouped(v)}"` })],
  ['the same without quotes, the last column', csv({ vol: grouped })],
  ['prices with thousands commas too', csv({ vol: v => `"${grouped(v)}"`, price: p => `"${p.toFixed(4)}"` })],
  ['columns that part at a semicolon', csv({ head: 'time;open;high;low;close;volume', sep: ';', vol: grouped })],
  ['a header that says Vol.', csv({ head: '"Date","Open","High","Low","Close","Vol."', vol: v => `"${grouped(v)}"` })],
  ['more columns after it', csv({ head: 'time,open,high,low,close,volume,RSI', vol: v => `"${grouped(v)}"`, rest: ',55.5' })],
]

test('the same candles and volumes, however the file writes them', () => {
  const want = parsed(plain).candles
  expect(want[5]?.v).toBe(DAYS[5]?.v)
  for (const [how, text] of SAME) expect([how, parsed(text).candles]).toEqual([how, want])
  const short = parsed(csv({ vol: v => `${(v / 1e6).toFixed(2)}M` })).candles
  short.forEach((c, i) => expect(Math.abs(c.v - (want[i]?.v ?? 0))).toBeLessThan(5_001))
  // A decimal comma is no thousands: such a price stays unread, as before, and is never a thousand times too big.
  const comma = parseCandleFile(csv({ head: 'time;open;high;low;close', sep: ';', price: p => p.toFixed(3).replace('.', ',') }), NOW)
  expect('error' in comma).toBe(true)
})

const start = async ($: Engine, on: On) => {
  const d = await desk($, on, {}, { '/lab-charts/PLAIN.csv': plain })
  return { ...d, run: (file: string, text: string, enter: string) => (d.files.set(`/lab-charts/${file}.csv`, text), d.tool('chart_test', { enter, hold: 5, file: `/lab-charts/${file}.csv`, coin: file, fee: 0.01 })) }
}
const unseen = (text: string) => /^Unseen .*?: (\d+) trades/m.exec(text)?.[1]

test('a rule on volume has the same trades whatever the file looks like', LONG, async ($, on) => {
  const d = await start($, on)
  const want = unseen(await d.run('PLAIN', plain, 'volume > 60000000'))
  expect(Number(want)).toBeGreaterThan(10)
  let k = 0
  for (const [, text] of SAME.slice(0, 5)) expect(unseen(await d.run(`V${k++}`, text, 'volume > 60000000'))).toBe(want)
})

test('no volume that reads: the rule is refused with why, in a test, in what came after and in a Swarm, and no try is counted', LONG, async ($, on) => {
  const d = await start($, on)
  const bad: [string, string][] = [
    ['NONE', csv({ head: 'time,open,high,low,close' })],
    ['TEXT', csv({ vol: () => 'n/a' })],
    ['ZERO', csv({ vol: () => '0' })],
    ['PART', csv({ vol: v => (v % 3 === 0 ? '-' : String(v)) })],
    ['MIDDLE', csv({ head: 'time,open,high,low,close,volume,RSI', vol: grouped, rest: ',55.5' })],
  ]
  for (const [name, text] of bad) {
    for (const rule of ['volume > 50', 'volume > ta.sma(volume, 20)']) {
      const said = await d.run(name, text, rule)
      expect(said).toMatch(/^Candle file .* volume/)
      expect(said).not.toMatch(/no trades|Luck check/)
    }
    const after = await d.tool('chart_history', { mode: 'after', when: 'volume > 50', file: `/lab-charts/${name}.csv`, coin: name })
    expect(after).toMatch(/^Candle file .* volume/)
    // Rules on price run on the same file.
    expect(Number(unseen(await d.run(name, text, 'rsi < 60')))).toBeGreaterThan(3)
  }
  const swarm = await d.tool('chart_swarm', { rules: ['volume > 50 hold 5', 'rsi < 60 hold 5', 'rsi < 50 hold 5'], file: '/lab-charts/NONE.csv', coin: 'NONE' })
  expect(swarm).toMatch(/Left out on NONE\.csv .*no volume column.*volume > 50/)
  expect(swarm).not.toMatch(/\b0 trades/)
  const kept = JSON.stringify([d.store.get('ledger'), d.store.get('tries')])
  expect(kept).toContain('rsi < 60')
  expect(kept).not.toMatch(/volume/)
})
