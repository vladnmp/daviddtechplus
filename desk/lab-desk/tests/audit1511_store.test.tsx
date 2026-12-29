// What the desk keeps, with two Claude Code windows open and with a store or file that cannot be read or written for a
// moment (audit of 1.5.10): nothing another window drew is wiped, nothing cleared comes back, a list that could not be
// read is never written over, and "done" is only said when it was done. The other window is played by what it does to
// the store.

import { expect, test } from 'claude-code/testing'

import type { Layer, Mark } from '../types'
import { seededRandom } from '../hooks/honest'
import { TRADES_TOOL_NAME } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import { NOW, PANE } from './fixtures'
import { LONG, alert, desk, level, pins } from './fixtures-keep'
import { started } from './fixtures-r1'
import { FEED } from './fixtures-r2'
import { BANNED } from './fixtures-t'

// ---- LD-01: marks, plans and layers in two windows ------------------------------------------------------------------

test('a mark drawn here keeps what the other window drew meanwhile, on every coin', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('ETH', 3000)] })
  await d.say('lab-chart', 'SOL 1h')
  d.other<Mark>('marks', all => [...all, level('BTC', 90_000), { coin: 'BTC', kind: 'plan', price: 95_000, stop: 90_000, take: 99_000, label: '', t: NOW - 3_600_000 }])
  await d.say('lab-mark', '200')
  expect(d.marks()).toEqual(['ETH 3000', 'BTC 90000', 'BTC 95000', 'SOL 200'])
  // And they are on this window's chart from then on, for Claude as well.
  await d.say('lab-chart', 'BTC 1h')
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: 1\. level 90,000 · 2\. plan /)
})

test('marks cleared in the other window do not come back with a mark drawn here', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('BTC', 90_000), level('BTC', 91_000), level('ETH', 3000)] })
  await d.say('lab-chart', 'SOL 1h')
  d.other<Mark>('marks', all => all.filter(m => m.coin !== 'BTC'))
  await d.say('lab-mark', '200')
  expect(d.marks()).toEqual(['ETH 3000', 'SOL 200'])
  await d.say('lab-chart', 'BTC 1h')
  expect(await d.say('lab-mark', 'list')).toMatch(/^No marks on BTC yet\./)
  // The very level that was cleared there, drawn again here, is a new one and stays.
  await d.say('lab-mark', '90000')
  expect(d.marks()).toEqual(['ETH 3000', 'SOL 200', 'BTC 90000'])
})

test('a level cleared in the other window and drawn here at that moment stays', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('BTC', 90_000)] })
  await d.say('lab-chart', 'BTC 1h')
  d.other<Mark>('marks', () => [])
  await d.say('lab-mark', '90000')
  expect(d.marks()).toEqual(['BTC 90000'])
})

test('the marks of this coin the other window drew are in the clear here, and undo brings all of them back', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('ETH', 3000)] })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '90000')
  d.other<Mark>('marks', all => [...all, level('BTC', 91_000), level('ETH', 3100)])
  await d.say('lab-mark', 'clear')
  expect(d.marks()).toEqual(['ETH 3000', 'ETH 3100'])
  expect(await d.say('lab-mark', 'undo')).toMatch(/^2 marks back on BTC: level 90,000 · level 91,000\./)
  expect([...d.marks()].sort()).toEqual(['BTC 90000', 'BTC 91000', 'ETH 3000', 'ETH 3100'])
})

test('twelve marks a coin, counted over both windows: the oldest comes off and that is said', LONG, async ($, on) => {
  const d = await desk($, on, { marks: Array.from({ length: 10 }, (_, i) => level('BTC', 90_000 + i)) })
  await d.say('lab-chart', 'BTC 1h')
  d.other<Mark>('marks', all => [...all, level('BTC', 80_000), level('BTC', 80_001)])
  expect(await d.say('lab-mark', '70000')).toMatch(/keeps 12 marks, so the oldest came off/)
  expect(d.marks()).toHaveLength(12)
  expect(d.marks()).not.toContain('BTC 90000')
  expect(d.marks()).toEqual(expect.arrayContaining(['BTC 80000', 'BTC 80001', 'BTC 70000']))
})

test('a layer painted or taken off here keeps the other window\'s, and one cleared there stays gone', LONG, async ($, on) => {
  const d = await desk($, on, { layers: [pins('ETH', 'mine'), pins('SOL', 'old')] })
  await d.chart({ coin: 'SOL', interval: '1h' })
  d.other<Layer>('layers', all => [...all.filter(l => l.name !== 'old'), pins('BTC', 'theirs')])
  await d.chart({ layers: [{ name: 'news', pins: [{ time: NOW - 7_200_000 }] }] })
  expect(d.layers()).toEqual(['ETH mine', 'BTC theirs', 'SOL news'])
  d.other<Layer>('layers', all => [...all, pins('BTC', 'more')])
  await d.chart({ remove_layers: ['news'] })
  expect(d.layers()).toEqual(['ETH mine', 'BTC theirs', 'BTC more'])
  // Cleared here: the other window's on this coin as well, nothing on the other coins.
  d.other<Layer>('layers', all => [...all, pins('SOL', 'late')])
  expect(await d.chart({ clear_layers: true })).toMatch(/Layers cleared on SOL\./)
  expect(d.layers()).toEqual(['ETH mine', 'BTC theirs', 'BTC more'])
})

test('a layer of one name painted in both windows is one layer', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.chart({ coin: 'BTC', interval: '1h', layers: [{ name: 'news', pins: [{ time: NOW - 7_200_000 }] }] })
  d.other<Layer>('layers', all => [...all.filter(l => l.name !== 'news'), pins('BTC', 'news', NOW + 1)])
  await d.chart({ layers: [{ name: 'other', pins: [{ time: NOW - 7_200_000 }] }] })
  expect(d.layers().filter(x => x === 'BTC news')).toHaveLength(1)
  await d.chart({ remove_layers: ['news'] })
  expect(d.layers()).toEqual(['BTC other'])
})

test('a level the other window drew is in the list here', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  d.other<Mark>('marks', all => [...all, level('BTC', 91_000)])
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: level 91,000\./)
})

test('marks and layers that could not be read are not written over, and it is said until they are saved', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('ETH', 3000)], layers: [pins('ETH', 'mine')], alerts: [alert('ETH', 9000)] }, down => {
    // The store is busy from the start of the session on.
    for (const k of ['marks', 'layers', 'alerts']) down.reads.add(k)
  })
  await d.say('lab-chart', 'BTC 1h')
  const said = await d.say('lab-mark', '90000')
  expect(d.marks()).toEqual(['ETH 3000'])
  expect(said).toContain('Your marks could not be saved just now.')
  await d.chart({ layers: [{ name: 'news', pins: [{ time: NOW - 7_200_000 }] }] })
  expect(d.layers()).toEqual(['ETH mine'])
  expect(await d.say('lab-alert', 'BTC above 999999')).toContain('Your marks, your layers and your alerts could not be saved just now.')
  expect(d.alerts()).toEqual(['ETH 9000'])
  // Back: the next thing said to the desk saves them with what was there.
  d.down.reads.clear()
  expect(await d.say('lab-mark', 'list')).not.toContain('could not be saved')
  expect([...d.marks()].sort()).toEqual(['BTC 90000', 'ETH 3000'])
  expect([...d.layers()].sort()).toEqual(['BTC news', 'ETH mine'])
  expect([...d.alerts()].sort()).toEqual(['BTC 999999', 'ETH 9000'])
})

test('a mark that could not be saved is said, and saved with the next thing said to the desk', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('ETH', 3000)] })
  await d.say('lab-chart', 'BTC 1h')
  d.down.writes.add('marks')
  expect(await d.say('lab-mark', '90000')).toContain('Your marks could not be saved just now. They work in this window until you close it, and the desk tries again by itself.')
  expect(await d.read()).toContain('Your marks could not be saved just now.')
  expect(d.marks()).toEqual(['ETH 3000'])
  d.down.writes.clear()
  d.other<Mark>('marks', all => [...all, level('SOL', 200)])
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: level 90,000\./)
  expect([...d.marks()].sort()).toEqual(['BTC 90000', 'ETH 3000', 'SOL 200'])
})

// ---- LD-02: what could not be read is never written over -------------------------------------------------------------

const H = 3_600_000
/** Candles without a pattern, the same for a coin every time. */
const noise = (n: number) => (coin: string) => {
  const rand = seededRandom([...coin].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 1000)
  let p = 100
  return Array.from({ length: n }, (_, i) => {
    const o = p
    p *= 1 + 0.02 * (rand() - 0.5)
    const t = NOW - (n - i) * H
    return { t, T: t + H - 1, s: coin, i: '1h', o: String(o), c: String(p), h: String(Math.max(o, p)), l: String(Math.min(o, p)), v: '1', n: 1 }
  })
}
const BENCH = '/data/lab-desk/workshop/bench.json'
const CARDS = '/data/lab-desk/workshop/cards.json'
const LASTING = '/data/lab-desk/workshop/ledger.json'
const nine = JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ name: `idea-${i + 1}`, words: `rsi < ${20 + i} hold 12`, coin: 'BTC', interval: '1h', deep: false, since: NOW - (i + 1) * 86_400_000 })))
const idea = (name: string) => ({ action: 'card', name, rule: 'rsi < 30 exit rsi > 50', coin: 'ETH', interval: '1h', deep: false })

test('a bench that could not be read is left as it is, and the run says so', { timeoutMs: 120_000 }, async ($, on) => {
  const d = await desk($, on, {}, undefined, { candles: noise(900), files: { [BENCH]: nine } })
  await d.workshop(idea('dip'))
  d.locked.add(BENCH)
  const text = await d.workshop({ action: 'run', name: 'dip' })
  expect(d.files.get(BENCH)).toBe(nine)
  expect(text).toContain('the bench could not be read just now')
  expect(text).not.toContain('On the bench from')
  expect(text.match(/^Next: /gm)?.length).toBe(1)
  // Asked for the bench: never "empty".
  expect(await d.workshop({ action: 'check' })).toMatch(/^Workshop: the bench could not be read just now, so nothing was scored\. Try again in a minute\.\nNext: \/lab-workshop check$/)
  expect(await d.workshop({ action: 'forget', name: 'idea-1' })).toMatch(/^Workshop: the bench could not be read just now, so nothing was changed\./)
  expect(d.files.get(BENCH)).toBe(nine)
  // Read again: the run puts it there, beside the nine.
  d.locked.clear()
  expect(await d.workshop({ action: 'run', name: 'dip' })).toContain('On the bench from')
  expect((JSON.parse(d.files.get(BENCH) as string) as unknown[]).length).toBe(10)
})

test('idea cards that could not be read are not written over; a broken file is named', { timeoutMs: 120_000 }, async ($, on) => {
  const cards = JSON.stringify({ old: { rule: 'rsi < 20 hold 6', idea: 'mine', source: '', left: '', coin: 'BTC', interval: '1h', deep: false, at: NOW - 86_400_000 } })
  const d = await desk($, on, {}, undefined, { candles: noise(900), files: { [CARDS]: cards } })
  d.locked.add(CARDS)
  expect(await d.workshop(idea('dip'))).toMatch(/^Workshop: the idea cards could not be read just now, so no card was made\./)
  expect(await d.workshop({ action: 'run', name: 'old' })).toMatch(/^Workshop: the idea cards could not be read just now, so nothing ran\./)
  expect(d.files.get(CARDS)).toBe(cards)
  d.locked.clear()
  // Half written by another window, or by a PC that went off.
  d.files.set(CARDS, cards.slice(0, 40))
  const broken = await d.workshop(idea('dip'))
  expect(broken).toMatch(/^Workshop: the idea cards could not be read just now, so no card was made\. .*\/data\/lab-desk\/workshop\/cards\.json/)
  expect(broken).toMatch(/\nNext: ask Claude "[^"]+"$/)
  expect(d.files.get(CARDS)).toBe(cards.slice(0, 40))
  // Really not there: the start of a book, as ever.
  d.files.delete(CARDS)
  expect(await d.workshop(idea('dip'))).toMatch(/^Workshop idea card: dip\./)
})

test('the tries kept for good stay when their file or the desk\'s own counts could not be read', { timeoutMs: 120_000 }, async ($, on) => {
  const lasting = JSON.stringify({ resets: 0, coins: { ETH: { seen: 50, total: 400 } } })
  const d = await desk($, on, { wsMark: 1, tries: { 'ETH 1h': [] }, triesTotal: { 'ETH 1h': 50 } }, undefined, { candles: noise(900), files: { [LASTING]: lasting } })
  await d.workshop(idea('dip'))
  d.locked.add(LASTING)
  const text = await d.workshop({ action: 'run', name: 'dip' })
  expect(d.files.get(LASTING)).toBe(lasting)
  expect(text).toContain('Tries on ETH, all intervals: could not be read just now')
  d.locked.clear()
  // The desk's own counts unread for a moment are not a reset: nothing is counted twice later.
  for (const k of ['wsMark', 'triesTotal']) {
    d.down.reads.add(k)
    await d.workshop({ action: 'run', name: 'dip' })
    d.down.reads.clear()
  }
  expect(await d.workshop({ action: 'run', name: 'dip' })).toMatch(/Tries on ETH, all intervals: \d+ \(kept for good\)/)
  const now = JSON.parse(d.files.get(LASTING) as string) as { resets: number; coins: Record<string, { seen: number; total: number }> }
  const eth = now.coins.ETH as { seen: number; total: number }
  expect(now.resets).toBe(0)
  expect(eth.total - eth.seen).toBe(350)
})

test('earlier tries that could not be read are kept, and the reply says the luck check left them out', LONG, async ($, on) => {
  const d = await desk($, on, {}, undefined, { candles: noise(900) })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-test', 'rsi < 45 exit rsi > 55')
  await d.say('lab-test', 'rsi < 40 exit rsi > 55')
  const words = () => (d.kept<Record<string, { w: string }[]>>('ledger')?.['BTC 1h'] ?? []).map(r => r.w)
  expect(words()).toHaveLength(2)
  for (const k of ['ledger', 'ledgerMeta', 'tries', 'triesTotal']) d.down.reads.add(k)
  const text = await d.say('lab-test', 'rsi < 35 exit rsi > 55')
  expect(words()).toHaveLength(2)
  expect(d.kept<Record<string, number>>('triesTotal')?.['BTC 1h']).toBe(2)
  expect(d.kept<Record<string, string[]>>('tries')?.['BTC 1h']).toHaveLength(2)
  expect(text).toContain('The desk\'s saved notes could not be read just now')
  expect(text).not.toContain('are full')
  expect(text).not.toMatch(/\b0 tries on|the first try on/)
  // The Swarm as well.
  const swarm = await d.say('lab-swarm', 'BTC 1h: rsi < 30 hold 6; rsi < 25 hold 6')
  expect(swarm).toContain('The desk\'s saved notes could not be read just now')
  expect(words()).toHaveLength(2)
  d.down.reads.clear()
  await d.say('lab-test', 'rsi < 35 exit rsi > 55')
  expect(words()).toHaveLength(3)
  expect(d.kept<Record<string, number>>('triesTotal')?.['BTC 1h']).toBe(3)
})

test('fees and layouts that could not be read are not written over', LONG, async ($, on) => {
  const fees = { tier: 0.02, coins: { ETH: 0.01, kraken: 0.2 } }
  const layouts = { swing: ['ema:50'], scalp: ['rsi:14'] }
  const d = await desk($, on, { fees, layouts, studies: ['ema:20'] }, undefined, { candles: noise(900) })
  await d.say('lab-chart', 'BTC 1h')
  d.down.reads.add('fees')
  for (const [typedWords, again] of [['0.035', '0.035'], ['btc 0.03', 'btc 0.03'], ['kraken 0.25', 'kraken 0.25'], ['', '']] as const) {
    const text = await d.say('lab-fee', typedWords)
    expect(text).toMatch(/^Your fees could not be read just now, so nothing was changed\. Try again in a minute\.\nNext: \/lab-fee/)
    expect(text).toContain(`/lab-fee ${again}`.trim())
  }
  expect(d.kept('fees')).toEqual(fees)
  // A test meanwhile pays the usual fee, and says that yours could not be read.
  expect(await d.say('lab-test', 'rsi < 45 exit rsi > 55')).toContain("(Hyperliquid's fee for BTC; your own fees could not be read just now)")
  d.down.reads.add('layouts')
  expect(await d.say('lab-ind', 'save mine')).toMatch(/^Your layouts could not be read just now, so nothing was changed\./)
  expect(await d.say('lab-ind', 'forget swing')).toMatch(/^Your layouts could not be read just now, so nothing was changed\./)
  expect(await d.say('lab-ind', 'load swing')).toMatch(/^Your layouts could not be read just now/)
  expect(await d.say('lab-ind', 'layouts')).toMatch(/^Your layouts could not be read just now/)
  expect(await d.chart({ layout: 'list' })).toContain('Your layouts could not be read just now')
  expect(d.kept('layouts')).toEqual(layouts)
})

test('a test keeps the saved trade lists of the other coins, and a practice best stays the best, when they could not be read', LONG, async ($, on) => {
  const list = { coin: 'ETH', layer: 'test', interval: '1h', path: '/work/lab-charts/eth.csv', n: 40, won: 20, at: NOW - 86_400_000 }
  const d = await desk($, on, { testlist: [list], bestRun: 12, tips: { 'a tip': 3 } }, undefined, { candles: noise(900), files: {} })
  await d.say('lab-chart', 'BTC 1h')
  for (const k of ['testlist', 'bestRun', 'tips']) d.down.reads.add(k)
  await d.say('lab-test', 'rsi < 45 exit rsi > 55')
  expect(d.kept<{ coin: string }[]>('testlist')?.map(e => e.coin)).toEqual(['ETH'])
  // The tips were read again before this one was shown, so only that count moved.
  expect(d.kept<Record<string, number>>('tips')?.['a tip']).toBe(3)
  await d.say('lab-chart', 'replay 40')
  for (let i = 0; i < 12; i++) await d.chart({ guess: 'higher' })
  for (let i = 0; i < 12; i++) await d.chart({ guess: 'lower' })
  expect(d.kept('bestRun')).toBe(12)
})

// ---- LD-06: TradingView alerts dropped in one window stay dropped ----------------------------------------------------

const tvAlert = (id: string, at: number, name: string) => ({ id, at, name, coin: 'BTC', interval: '1h' })
const feedOf = (alerts: unknown[]) => ({ status: 200, body: { ok: true, alerts } })

test('alerts dropped with /lab-tv clear in the other window do not come back with the next new one', LONG, async ($, on) => {
  let list: unknown[] = []
  const old = [tvAlert('1', NOW - 2 * H, 'OLD1'), tvAlert('2', NOW - H, 'OLD2')]
  const r = await started($, on, { feed: () => feedOf(list) }, { tvFeed: FEED, tvAlerts: old })
  await r.beats(4)
  expect(await r.run('lab-tv', 'list')).toContain('OLD2')
  // What the clear does in the other window: the link stays as it is.
  r.store.set('tvSince', NOW - H)
  r.store.set('tvAlerts', [])
  list = [tvAlert('3', r.clock.now() + 5_000, 'NEW')]
  await r.beats(4)
  expect((r.store.get('tvAlerts') as { name: string }[]).map(a => a.name)).toEqual(['NEW'])
  const said = await r.run('lab-tv', 'list')
  expect(said).toContain('NEW')
  expect(said).not.toMatch(/OLD[12]/)
})

test('alerts cleared in the other window while a read is on its way: none from before that clear comes back, a newer one does', LONG, async ($, on) => {
  let list: unknown[] = []
  let atRead: (() => void) | undefined
  const r = await started($, on, { feed: () => { atRead?.(); return feedOf(list) } }, { tvFeed: FEED, tvAlerts: [tvAlert('1', NOW - 2 * H, 'OLD1')] })
  await r.beats(4)
  expect(await r.run('lab-tv', 'list')).toContain('OLD1')
  const clearedAt = r.clock.now() + 2_000
  list = [tvAlert('2', clearedAt - 1_000, 'BEFORE'), tvAlert('3', clearedAt + 1_000, 'AFTER')]
  // The other window clears after this window asked, before the answer is here.
  atRead = () => {
    r.store.set('tvSince', clearedAt)
    r.store.set('tvAlerts', [])
    atRead = undefined
  }
  await r.beats(4)
  expect(atRead).toBeUndefined()
  expect((r.store.get('tvAlerts') as { name: string }[]).map(a => a.name)).toEqual(['AFTER'])
  const said = await r.run('lab-tv', 'list')
  expect(said).toContain('AFTER')
  expect(said).not.toMatch(/OLD1|BEFORE/)
})

test('alerts an older window saved again after a clear are not taken over at the next start', LONG, async ($, on) => {
  const r = await started($, on, { feed: () => feedOf([]) }, { tvFeed: FEED, tvSince: NOW - H, tvAlerts: [tvAlert('1', NOW - 2 * H, 'OLD1'), tvAlert('2', NOW - H, 'OLD2'), tvAlert('3', NOW - 60_000, 'NEW')] })
  const said = await r.run('lab-tv', 'list')
  expect(said).toContain('NEW')
  expect(said).not.toMatch(/OLD[12]/)
})

test('/lab-tv clear counts what the other window kept, and says so when nothing could be dropped', LONG, async ($, on) => {
  let isDown = false
  on('store.set', { key: 'tvSince' }, (_, e, next) => (isDown ? ({ deny: 'store busy' } as never) : next(e)))
  const r = await started($, on, { feed: () => feedOf([]) }, { tvFeed: FEED, tvAlerts: [tvAlert('1', NOW - 2 * H, 'A')] })
  r.store.set('tvAlerts', [tvAlert('1', NOW - 2 * H, 'A'), tvAlert('2', NOW - H, 'B')])
  isDown = true
  const no = await r.run('lab-tv', 'clear')
  expect(no).toBe('The kept TradingView alerts could not be dropped just now, so they all stay. Try again in a minute.\nNext: /lab-tv clear')
  expect(no).not.toMatch(BANNED)
  expect((r.store.get('tvAlerts') as unknown[]).length).toBe(2)
  isDown = false
  expect(await r.run('lab-tv', 'clear')).toMatch(/^2 kept alerts dropped from this PC, and their pins\./)
  expect(r.store.get('tvAlerts')).toEqual([])
  expect(r.store.get('tvSince')).toBe(NOW - H)
})

test('kept alerts that could not be read at the start are not written over by the next new one', LONG, async ($, on) => {
  let isDown = true
  on('store.get', { key: 'tvAlerts' }, (_, e, next) => (isDown ? ({ deny: 'store busy' } as never) : next(e)))
  let list: unknown[] = []
  const r = await started($, on, { feed: () => feedOf(list) }, { tvFeed: FEED, tvAlerts: [tvAlert('1', NOW - 2 * H, 'OLD1'), tvAlert('2', NOW - H, 'OLD2')] })
  await r.beats(4)
  list = [tvAlert('3', r.clock.now() + 5_000, 'NEW')]
  await r.beats(4)
  expect((r.store.get('tvAlerts') as { name: string }[]).map(a => a.name)).toEqual(['OLD1', 'OLD2'])
  isDown = false
  list = [...list, tvAlert('4', r.clock.now() + 5_000, 'NEWER')]
  await r.beats(4)
  expect((r.store.get('tvAlerts') as { name: string }[]).map(a => a.name)).toEqual(['OLD1', 'OLD2', 'NEW', 'NEWER'])
})

// ---- LD-07: undo loses nothing without a word ------------------------------------------------------------------------

test('undo of twelve marks keeps the three drawn since, and names the old ones that did not fit', LONG, async ($, on) => {
  const d = await desk($, on, { marks: Array.from({ length: 12 }, (_, i) => level('BTC', 90_001 + i)) })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', 'clear')
  for (const p of ['70001', '70002', '70003']) await d.say('lab-mark', p)
  const text = await d.say('lab-mark', 'undo')
  expect(d.marks()).toHaveLength(12)
  expect(d.marks()).toEqual(expect.arrayContaining(['BTC 70001', 'BTC 70002', 'BTC 70003', 'BTC 90004', 'BTC 90012']))
  expect(text).toMatch(/^9 marks back on BTC: level 90,004 · .*level 90,012\. BTC keeps 12 marks, so 3 did not fit: level 90,001 · level 90,002 · level 90,003\.\nNext: \/lab-mark$/)
  // A mark drawn after it takes the oldest off, not one of the new ones.
  await d.say('lab-mark', '70004')
  expect(d.marks()).toEqual(expect.arrayContaining(['BTC 70001', 'BTC 70002', 'BTC 70003', 'BTC 70004']))
})

test('undo of ten alerts names the three that have no room, and a later undo still has them', LONG, async ($, on) => {
  const d = await desk($, on, { alerts: Array.from({ length: 10 }, (_, i) => alert('BTC', 900_001 + i)) })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-alert', 'clear')
  for (const p of ['800001', '800002', '800003']) await d.say('lab-alert', `BTC above ${p}`)
  const text = await d.say('lab-alert', 'undo')
  expect(d.alerts()).toHaveLength(10)
  expect(text).toMatch(/^7 alerts waiting again: /)
  expect(text).toMatch(/ 10 alerts at most, so 3 have no room yet: BTC above 900,008.* · BTC above 900,009.* · BTC above 900,010.*\. Take some off, then \/lab-alert undo brings them\.\nNext: \/lab-alert$/)
  // Asked again at once: none goes, all three are still named.
  expect(await d.say('lab-alert', 'undo')).toMatch(/^No alerts waiting again\. 10 alerts at most, so 3 have no room yet: /)
  await d.say('lab-alert', 'remove 1')
  await d.say('lab-alert', 'remove 1')
  expect(await d.say('lab-alert', 'undo')).toMatch(/^2 alerts waiting again: .* so 1 has no room yet: BTC above 900,010/)
  expect(d.alerts()).toHaveLength(10)
})

test('a set picked in Show, a layout and the pane\'s Clear can be undone', LONG, async ($, on) => {
  const d = await desk($, on, { layouts: { swing: ['rsi 14', 'macd 12 26 9'] } })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-ind', 'ema 21')
  await d.say('lab-ind', 'ema 55')
  await d.say('lab-ind', 'rsi 14')
  const mine = d.kept<string[]>('studies')
  expect(mine).toHaveLength(3)
  await d.say('lab-ind', 'load swing')
  expect(d.kept<string[]>('studies')).toHaveLength(2)
  const text = await d.say('lab-ind', 'undo')
  expect([...(d.kept<string[]>('studies') ?? [])].sort()).toEqual([...(mine ?? [])].sort())
  expect(text).toContain('EMA 21')
  expect(await d.say('lab-ind', 'undo')).toMatch(/^Nothing to bring back/)
  // The pane's own Show menu.
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' as const })
  if (await pane.find({ key: 'guide-skip' })) await pane.press({ key: 'guide-skip' })
  for (const value of ['momentum', 'none']) {
    await pane.select({ key: 'show', value })
    await d.clock.advance(100)
    expect(d.kept<string[]>('studies')).not.toEqual(expect.arrayContaining(['ema 21']))
    expect(await d.say('lab-ind', 'undo')).toContain('EMA 21')
    expect([...(d.kept<string[]>('studies') ?? [])].sort()).toEqual([...(mine ?? [])].sort())
  }
  // Six at most: what has no room is named, and the next undo still has it.
  await d.say('lab-ind', 'clear')
  for (const x of ['sma 10', 'sma 20', 'sma 30', 'sma 40', 'sma 50']) await d.say('lab-ind', x)
  expect(await d.say('lab-ind', 'undo')).toMatch(/The chart holds 6 indicators at most, so .* were not added/)
  await d.say('lab-ind', 'remove sma 10')
  await d.say('lab-ind', 'undo')
  expect(d.kept<string[]>('studies')).toHaveLength(6)
})

// ---- LD-13: reset everything says what it did ------------------------------------------------------------------------

test('reset everything turns the chart line with each question on again', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-chart', 'context off')
  expect(await d.say('lab-chart', 'context')).toMatch(/^Context is off/)
  expect(await d.say('lab-chart', 'reset everything')).toContain('The desk keeps nothing now.')
  expect(await d.say('lab-chart', 'context')).toMatch(/^Context is on/)
})

test('a reset whose saved notes cannot be read clears nothing and says so', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('BTC', 90_000)] })
  await d.say('lab-chart', 'BTC 1h')
  d.down.keys = true
  const text = await d.say('lab-chart', 'reset everything')
  expect(text).toBe("The desk's saved notes could not be read just now, so nothing was cleared. Try again in a minute.\nNext: /lab-chart reset everything")
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: level 90,000/)
  expect(await d.say('lab-chart', 'reset')).toMatch(/^The desk's saved notes could not be read just now, so nothing was cleared\./)
  expect(await d.chart({ reset: 'ask' })).toMatch(/^The desk's saved notes could not be read just now, so nothing was cleared\./)
  d.down.keys = false
  expect(await d.say('lab-chart', 'reset everything')).toContain('The desk keeps nothing now.')
  expect(d.store.has('marks')).toBe(false)
})

test('what a reset could not wipe is named, and the next one wipes it', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('BTC', 90_000)], fees: { tier: 0.02, coins: {} } })
  await d.say('lab-chart', 'BTC 1h')
  d.down.writes.add('marks')
  const text = await d.say('lab-chart', 'reset everything')
  expect(text).toContain('Could not be wiped just now, so it stays: your marks. Try again in a minute.')
  expect(text).not.toContain('keeps nothing')
  expect(text).toMatch(/\nNext: \/lab-chart reset everything$/)
  expect(d.marks()).toEqual(['BTC 90000'])
  d.down.writes.clear()
  expect(await d.say('lab-chart', 'reset everything')).toContain('The desk keeps nothing now.')
  expect(d.store.has('marks')).toBe(false)
})

test('alerts wiped by a reset in the other window are not told or saved again here', LONG, async ($, on) => {
  const d = await desk($, on, { alerts: [alert('BTC', 900_001), alert('BTC', 900_002)], marks: [level('BTC', 90_000)] })
  await d.say('lab-chart', 'BTC 1h')
  expect(await d.say('lab-alert', 'list')).toContain('900,001')
  // What the reset does in the other window.
  d.store.clear()
  await d.clock.advance(65_000)
  expect(await d.say('lab-alert', 'list')).not.toContain('900,001')
  await d.say('lab-alert', 'BTC above 800001')
  expect(d.alerts()).toEqual(['BTC 800001'])
  await d.say('lab-mark', '91000')
  expect(d.marks()).toEqual(['BTC 91000'])
})

// ---- Also seen: "done" is only said when it was done -----------------------------------------------------------------

const WALLET = `0x${'ab'.repeat(20)}`

test('a layout that could not be taken out stays, and the reply says so', LONG, async ($, on) => {
  const d = await desk($, on, { layouts: { swing: ['ema 50'] } })
  await d.say('lab-chart', 'BTC 1h')
  d.down.writes.add('layouts')
  expect(await d.say('lab-ind', 'forget swing')).toBe('The layout "swing" could not be taken out just now, so it stays. Try again in a minute: /lab-ind forget swing\nNext: /lab-ind forget swing')
  expect(await d.chart({ forget_layout: 'swing' })).toContain('The layout "swing" could not be taken out just now')
  d.down.writes.clear()
  expect(await d.say('lab-ind', 'forget swing')).toBe('Forgot layout "swing".\nNext: /lab-ind list')
  expect(d.kept('layouts')).toEqual({})
})

test('a wallet that could not be forgotten is still there, and the reply says so', LONG, async ($, on) => {
  const d = await desk($, on, { tvWallet: WALLET })
  await d.say('lab-chart', 'BTC 1h')
  d.down.writes.add('tvWallet')
  expect(await d.say('lab-trades', 'off')).toBe('The wallet could not be forgotten just now, so nothing was changed. Try again in a minute.\nNext: /lab-trades off')
  expect(d.kept('tvWallet')).toBe(WALLET)
  d.down.writes.clear()
  expect(await d.say('lab-trades', 'off')).toMatch(/^Wallet forgotten/)
  expect(d.kept('tvWallet')).toBe('')
})

test('context and the alerts link switched off without being saved say that they hold in this window', LONG, async ($, on) => {
  const d = await desk($, on, { tvFeed: FEED })
  await d.say('lab-chart', 'BTC 1h')
  for (const k of ['context', 'tvFeed']) d.down.writes.add(k)
  expect(await d.say('lab-chart', 'context off')).toContain('it holds in this window until you close it')
  expect(await d.say('lab-tv', 'off')).toContain('it holds in this window until you close it')
  d.down.writes.clear()
  expect(await d.say('lab-chart', 'context off')).not.toContain('it holds in this window until you close it')
  expect(await d.say('lab-tv', 'off')).not.toContain('it holds in this window until you close it')
})

test('no marks to clear: said, never "Marks cleared"', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('ETH', 3000)] })
  await d.chart({ coin: 'BTC', interval: '1h' })
  const text = await d.chart({ clear_marks: true })
  expect(text).toContain('No marks were on BTC.')
  expect(text).not.toContain('Marks cleared')
  expect(await d.say('lab-mark', 'clear')).toBe('No marks were on BTC.\nNext: /lab-mark list')
  await d.say('lab-mark', '90000')
  expect(await d.chart({ clear_marks: true })).toContain('Marks cleared on BTC.')
  expect(d.marks()).toEqual(['ETH 3000'])
})

test('a wallet that could not be saved is not called kept, typed or by the AI', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  d.down.writes.add('tvWallet')
  const ai = String((await $.tool.call({ tool: TRADES_TOOL_NAME, wallet: WALLET, keep: true } as never)).result ?? '')
  expect(ai).toMatch(/^0xabab…abab is read in this window; it could not be saved just now, so give it again next session\./)
  expect(ai).not.toContain('Kept 0x')
  const other = `0x${'cd'.repeat(20)}`
  expect(await d.say('lab-trades', other)).toMatch(/^0xcdcd…cdcd is read in this window; it could not be saved just now/)
  d.down.writes.clear()
  expect(String((await $.tool.call({ tool: TRADES_TOOL_NAME, wallet: WALLET, keep: true } as never)).result ?? '')).toMatch(/^Kept 0xabab…abab on this PC/)
  expect(d.kept('tvWallet')).toBe(WALLET)
})

test('a reset that cannot read the bench or the rules says that they stay, never "nothing"', LONG, async ($, on) => {
  const d = await desk($, on, {}, undefined, { files: { [BENCH]: '[]', '/data/lab-desk/my-trading-rules.md': 'One trade a day.' } })
  await d.say('lab-chart', 'BTC 1h')
  for (const f of [BENCH, '/data/lab-desk/my-trading-rules.md']) d.locked.add(f)
  expect(await d.say('lab-chart', 'reset')).toMatch(/It keeps: your rules \(.*my-trading-rules\.md\), the Workshop bench\./)
  const text = await d.say('lab-chart', 'reset everything')
  expect(text).toMatch(/All the desk keeps now is your rules file \(.*my-trading-rules\.md\), and the Workshop bench and its try count, as they are yours\./)
  expect(text).not.toContain('keeps nothing')
})

test('a wipe is never the dim next step of the prompt box', () => {
  for (const cmd of ['lab-chart reset everything', 'lab-trades off', 'lab-tv clear']) expect(nextSuggestion(`Try again in a minute.\nNext: /${cmd}`)).toBeNull()
})
