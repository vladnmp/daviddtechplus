// Alerts lived through (1.5.7, check of stream R1): a coin off Hyperliquid's list, a notification that never ends, a
// coin that is away and comes back, a clock set back, a day without prices. An alert a member relies on never goes in
// silence, is never said twice and never waits without a word.

import { expect, test } from 'claude-code/testing'

import { rig, started } from './fixtures-r1'
import { NOW } from './fixtures'
import { START, banned } from './fixtures-r2'

const H = 3_600_000
/** An alert as an earlier session kept it. */
const priceAlert = (coin: string, dir: 'above' | 'below', price: number, more: Record<string, unknown> = {}) => ({ coin, dir, price, note: '', at: NOW - H, ...more })
/** Kept alerts of a window that checked a moment ago: no gap to look back over. */
const waiting = (...alerts: unknown[]) => ({ alerts, alertsSeenAt: NOW })
const LONG = { timeoutMs: 90_000 }

test('/lab-alert remove takes an alert off by its coin, also one that is not on Hyperliquid\'s list, and before any price came', LONG, async ($, on) => {
  const r = await started($, on, {}, waiting(priceAlert('OLDIE', 'above', 5), priceAlert('BTC', 'above', 900_000), priceAlert('xyz:ABCD', 'above', 7), priceAlert('SOL', 'below', 1)), d => void (d.how = () => 'throw'))
  // Hyperliquid has not answered once: the names come from the list of alerts alone.
  expect(await r.run('lab-alert', 'remove btc')).toMatch(/^Removed 1 alert on BTC\.\nNext: \/lab-alert list$/)
  r.door.how = () => null
  await r.beats(1)
  expect(await r.run('lab-alert', 'remove OLDIE')).toMatch(/^Removed 1 alert on OLDIE\.\nNext: \/lab-alert list$/)
  expect(await r.run('lab-alert', 'remove abcd')).toMatch(/^Removed 1 alert on /)
  expect(r.store.get('alerts')).toEqual([priceAlert('SOL', 'below', 1)])
  // A name nobody knows takes nothing off.
  expect(await r.run('lab-alert', 'remove OLDIE')).toMatch(/^Say which: /)
  expect(r.store.get('alerts')).toHaveLength(1)
})

test('the step said with a coin that is gone still takes off that alert after the list has changed', LONG, async ($, on) => {
  const r = await started($, on, {}, waiting(priceAlert('ETH', 'below', 3000), priceAlert('OLDIE', 'above', 5), priceAlert('BTC', 'above', 900_000)))
  await r.beats(3)
  const told = r.heard.toasts.filter(t => /no longer trades OLDIE/.test(t))
  expect(told).toHaveLength(1)
  const step = /Next: \/lab-alert (.+)$/.exec(told[0] ?? '')?.[1] ?? ''
  // The alert before it on the list comes: every number after it moves.
  r.w.setPrice('ETH', 2900)
  await r.beats(1)
  expect(r.heard.toasts.filter(t => /^Alert: ETH/.test(t))).toHaveLength(1)
  await r.run('lab-alert', step)
  expect((r.store.get('alerts') as { coin: string }[]).map(a => a.coin)).toEqual(['BTC'])
  for (const t of told) expect(t).not.toMatch(banned)
})

const whenAlert = (coin: string, when: string, more: Record<string, unknown> = {}) => ({ coin, dir: 'above', price: 0, note: '', at: NOW - 60_000, when, interval: '1h', ...more })
const notChecked = (t: string) => t.split('\n').filter(l => /not checked/.test(l))

test('the same words on 1h and on 4h, set at one moment, are two alerts: the one that comes never takes the other with it', LONG, async ($, on) => {
  const r = await started($, on, {}, waiting(whenAlert('ETH', 'close > 1'), whenAlert('ETH', 'close > 1', { interval: '4h' })), d => void (d.how = a => (a.type === 'candleSnapshot' && a.interval === '4h' ? { status: 500, text: 'null' } : null)))
  // The 1h close comes; the 4h candles cannot be read.
  await r.clock.advance(H)
  expect(r.heard.toasts.filter(t => /^Alert: ETH.* on 1h /.test(t))).toHaveLength(1)
  expect(r.store.get('alerts')).toEqual([whenAlert('ETH', 'close > 1', { interval: '4h' })])
  // And it is that one the desk says it cannot check.
  expect(notChecked(await r.read())).toHaveLength(1)
})

test('two alerts reached at one check: a notification that never ends keeps the second from nobody, and both are in the notes', LONG, async ($, on) => {
  const stuck: (() => void)[] = []
  on('ui.notify', { title: 'Lab desk alert' }, () => new Promise<never>((_, fail) => void stuck.push(() => fail(new Error('closed')))))
  const r = await started($, on, {}, waiting(priceAlert('ETH', 'below', 3000), priceAlert('SOL', 'below', 1), priceAlert('BTC', 'above', 900_000)))
  await r.beats(1)
  r.w.setPrice('ETH', 2900)
  r.w.setPrice('SOL', 0.5)
  await r.beats(1)
  const told = () => r.heard.toasts.filter(t => /^Alert: /.test(t))
  expect(told()).toHaveLength(2)
  // Closed now, the next session still knows that both were said.
  expect((r.store.get('alertsSaid') as { text: string }[] | undefined)?.map(x => x.text.slice(0, 3))).toEqual(['ETH', 'SOL'])
  expect((r.store.get('alerts') as { coin: string }[]).map(a => a.coin)).toEqual(['BTC'])
  await r.beats(4)
  // Nobody heard that they went out: the member's AI is told so.
  expect(await r.read()).toMatch(/Said on this PC only, not sent as a notification: Alert ETH .* · Alert SOL /)
  expect(told()).toHaveLength(2)
  stuck.forEach(end => end())
  await r.clock.advance(1000)
})

test('two old alerts nobody can read, the notification stuck: both are said', LONG, async ($, on) => {
  const stuck: (() => void)[] = []
  on('ui.notify', { title: 'Lab desk alert' }, () => new Promise<never>((_, fail) => void stuck.push(() => fail(new Error('closed')))))
  const r = await started($, on, {}, waiting(whenAlert('BTC', 'zzz 14 > 3'), whenAlert('SOL', 'yyy > 3'), priceAlert('ETH', 'below', 3000)))
  await r.beats(2)
  expect(r.heard.toasts.filter(t => /can never come: the desk cannot read its words/.test(t))).toHaveLength(2)
  r.w.setPrice('ETH', 2900)
  await r.beats(2)
  expect(r.heard.toasts.filter(t => /^Alert: ETH/.test(t))).toHaveLength(1)
  stuck.forEach(end => end())
  await r.clock.advance(1000)
})

/** The list of coins without ZED while `away`: whole (over 100 rows), or cut short. */
const listWithout = (isWhole: boolean) => {
  const names = ['BTC', 'ETH', 'SOL', ...(isWhole ? Array.from({ length: 120 }, (_, i) => `F${i}`) : [])]
  return { status: 200, text: JSON.stringify([{ universe: names.map(name => ({ name })) }, names.map(() => ({ markPx: '5000' }))]) }
}
for (const isWhole of [true, false])
  test(`a coin off ${isWhole ? 'the list' : 'a list cut short'} and back: a level reached in between is told, once, with when`, LONG, async ($, on) => {
    let isAway = false
    const flat = (t: number, h = '10') => ({ t, o: '10', c: '10', h, l: '10', v: '1' })
    const r = await started($, on, { mainExtra: [{ name: 'ZED', markPx: '10', prevDayPx: '10' }] }, waiting(priceAlert('ZED', 'above', 12), priceAlert('ZED', 'above', 40), priceAlert('BTC', 'above', 900_000)), d => void (d.how = a => (isAway && a.type === 'metaAndAssetCtxs' && a.dex === null ? listWithout(isWhole) : null)))
    await r.beats(2)
    const from = r.clock.now()
    isAway = true
    await r.beats(20)
    // Ten minutes away; in the fifth its price went to 13 and back.
    r.o.candles = () => Array.from({ length: 30 }, (_, i) => flat(from - 10 * 60_000 + i * 60_000, i === 15 ? '13' : '10'))
    isAway = false
    await r.beats(3)
    const told = r.heard.toasts.filter(t => /^Alert: ZED/.test(t))
    expect(told).toHaveLength(1)
    expect(told[0]).toMatch(/^Alert: ZED got to 12 while the desk was not checking \(16 Nov, about 12:06 UTC\)\. Now 10\.$/)
    // The other alert on it goes on. The member was told it could never come, so now that it can.
    const again = r.heard.toasts.filter(t => /trades ZED again/.test(t))
    expect(again).toEqual(isWhole ? ['Hyperliquid trades ZED again, so your alert on it is checked again.'] : [])
    expect((r.store.get('alerts') as { coin: string }[]).map(a => a.coin)).toEqual(expect.arrayContaining(['ZED', 'BTC']))
    expect(await r.read()).not.toMatch(/can never come/)
    const n = r.heard.toasts.length
    await r.beats(4)
    expect(r.heard.toasts).toHaveLength(n)
  })

test('closed for an hour, and at the next start the coin is missing for a while: what it reached while closed is told once it is there', LONG, async ($, on) => {
  let isAway = true
  const r = await started($, on, { mainExtra: [{ name: 'ZED', markPx: '10', prevDayPx: '10' }], candles: () => Array.from({ length: 120 }, (_, i) => ({ t: NOW - (100 - i) * 60_000, o: '10', c: '10', h: i === 70 ? '13' : '10', l: '10', v: '1' })) }, { alerts: [priceAlert('ZED', 'above', 12, { at: NOW - 400 * H }), priceAlert('BTC', 'above', 900_000)], alertsSeenAt: NOW - H }, d => void (d.how = a => (isAway && a.type === 'metaAndAssetCtxs' && a.dex === null ? listWithout(false) : null)))
  await r.beats(8)
  isAway = false
  const from = r.w.requests.length
  await r.beats(3)
  const told = r.heard.toasts.filter(t => /^Alert: ZED/.test(t))
  expect(told).toEqual(['Alert: ZED got to 12 while the desk was not checking (16 Nov, about 11:30 UTC). Now 10.'])
  // One read of its candles, by the minute.
  expect(r.w.requests.slice(from).filter(b => /candleSnapshot/.test(b) && /ZED/.test(b)).map(b => /"interval":"(\w+)"/.exec(b)?.[1])).toEqual(['1m'])
})

test('a coin back on the list in a later session: the level reached while it was away is told', LONG, async ($, on) => {
  const r = await started($, on, { mainExtra: [{ name: 'ZED', markPx: '10', prevDayPx: '10' }], candles: () => Array.from({ length: 120 }, (_, i) => ({ t: NOW - (120 - i) * 60_000, o: '10', c: '10', h: i === 60 ? '13' : '10', l: '10', v: '1' })) }, waiting(priceAlert('ZED', 'above', 12, { at: NOW - 5 * H, deadAt: NOW - 2 * H }), priceAlert('BTC', 'above', 900_000)))
  await r.beats(2)
  expect(r.heard.toasts.filter(t => /^Alert: ZED got to 12 while the desk was not checking/.test(t))).toHaveLength(1)
  expect(r.heard.toasts.filter(t => /trades ZED again/.test(t))).toEqual([])
})

test('prices that cannot be read for more than a day: the line says from which day', LONG, async ($, on) => {
  const r = await started($, on, {}, waiting(priceAlert('BTC', 'above', 900_000)))
  await r.beats(2)
  r.door.how = a => (a.type === 'metaAndAssetCtxs' ? { status: 200, text: '{"coins":[]}' } : null)
  await r.beats(4)
  expect(notChecked(await r.read())).toEqual(['Alerts not checked since 12:01 UTC: Hyperliquid changed how it sends prices.'])
  for (let k = 0; k < 50; k++) await r.clock.advance(H / 2)
  expect(notChecked(await r.read())).toEqual(['Alerts not checked since 2026-11-16 12:01 UTC: Hyperliquid changed how it sends prices.'])
  expect(r.w.statuses.at(-1)).toMatch(/Alerts not checked since 2026-11-16 12:01 UTC$/)
})

test('Hyperliquid down, only condition alerts wait: the list of coins is not asked for at every check', LONG, async ($, on) => {
  const lists: number[] = []
  const r = await started($, on, {}, waiting(whenAlert('SOL', 'rsi < 1'), whenAlert('ETH', 'rsi < 1')), d => {
    d.how = a => {
      if (a.type === 'metaAndAssetCtxs' && a.dex === null) lists.push(1)
      return { status: 500, text: 'null' }
    }
  })
  await r.beats(20)
  expect(notChecked(await r.read())).toHaveLength(1)
  // Ten minutes: at once, then further and further apart (chart_read itself asks for none here).
  expect(lists.length).toBeLessThanOrEqual(8)
})

test('the PC\'s clock is set back two hours while the desk runs: "not checked" is still said, and an alert set by the old clock still comes', LONG, async ($, on) => {
  const r = await started($, on, {}, waiting(priceAlert('BTC', 'above', 900_000)), d => void (d.how = () => null))
  r.pc.offMs = 2 * H
  await r.run('lab-alert', 'ETH close > 1000000 on 1h')
  await r.beats(2)
  r.pc.offMs = 0
  await r.beats(1)
  r.door.how = a => (a.type === 'metaAndAssetCtxs' ? { status: 500, text: 'null' } : null)
  await r.beats(4)
  expect(notChecked(await r.read())).toHaveLength(1)
  // The next closes of ETH are over a million: the first one after the clock was right again counts.
  r.door.how = () => null
  r.o.candles = () => Array.from({ length: 60 }, (_, i) => ({ t: Math.floor(r.clock.now() / H) * H - (59 - i) * H, o: '2000000', c: '2000000', h: '2000000', l: '2000000', v: '1' }))
  await r.clock.advance(H)
  await r.beats(2)
  expect(r.heard.toasts.filter(t => /^Alert: ETH/.test(t))).toHaveLength(1)
})

for (const [offMs, words] of [[2 * H, '2 h ahead of'], [-5 * 60_000, '5 min behind'], [20_000, null]] as const)
  test(`this PC's clock is ${words ?? 'a few seconds off'} from the start: ${words ? 'said once, with what to do, and in the lines until it is right' : 'no word'}`, LONG, async ($, on) => {
    const r = rig($, on, {}, waiting(priceAlert('BTC', 'above', 900_000)))
    r.pc.offMs = offMs
    await $.session.start(START)
    await r.beats(4)
    const told = r.heard.toasts.filter(t => /clock/.test(t))
    const line = (t: string) => t.split('\n').filter(l => /PC's clock/.test(l))
    if (words === null) {
      expect([told, line(await r.read())]).toEqual([[], []])
      return
    }
    expect(told).toEqual([`This PC's clock is ${words} Hyperliquid's, so your alerts can come at the wrong time or not at all. Your PC. (clock) Next: ask Claude "set this PC's clock right"`])
    for (const t of told) expect(t).not.toMatch(banned)
    expect(line(await r.read())).toEqual([`This PC's clock is ${words} Hyperliquid's: alerts can come at the wrong time or not at all. Ask Claude "set this PC's clock right".`])
    expect(r.w.statuses.at(-1)).toMatch(new RegExp(`PC's clock is ${words} Hyperliquid's`))
    // Set right: the lines go, and nothing more is said.
    r.pc.offMs = 0
    await r.beats(4)
    expect(line(await r.read())).toEqual([])
    expect(r.w.statuses.at(-1) ?? '').not.toMatch(/clock/)
    expect(r.heard.toasts.filter(t => /clock/.test(t))).toHaveLength(1)
  })
