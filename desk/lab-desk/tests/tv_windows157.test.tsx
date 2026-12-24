// The TradingView link in two windows (1.5.7, check of stream R1): one switches it off, resets it or sets another one
// while the other is anywhere in its minute. What was typed last holds in both, and no alert is lost on the way.

import { expect, test } from 'claude-code/testing'

import { NOW } from './fixtures'
import { UNKNOWN_LINK, started } from './fixtures-r1'
import { FEED, HOOK, banned } from './fixtures-r2'

const H = 3_600_000
const LONG = { timeoutMs: 90_000 }
const OTHER = FEED.replace('0123', '9999')
const tvAlert = (id: string, at: number, name: string) => ({ id, at, name, coin: 'BTC' })
const said = (toasts: readonly string[]) => toasts.filter(t => t.startsWith('TradingView: '))
const ok = (alerts: unknown[] = []) => ({ status: 200, body: { ok: true, alerts } })

test('switched off in the other window before this one has read once: it never reads', LONG, async ($, on) => {
  const r = await started($, on, { feed: () => ok() }, { tvFeed: FEED, tvAlerts: [tvAlert('1', NOW - H, 'OLD')] })
  await r.clock.advance(10_000)
  r.store.set('tvFeed', '')
  await r.beats(8)
  expect(r.w.tally.feed ?? []).toEqual([])
  expect(await r.run('lab-tv', '')).toMatch(/^TradingView alerts: off\./)
})

test('renewed and set again in the other window before this one has read once: it goes over to the new link without a word', LONG, async ($, on) => {
  const r = await started($, on, { feed: url => (url.includes('/tv/9999') ? ok([tvAlert('5', NOW + 5 * 60_000, 'NEW')]) : UNKNOWN_LINK) }, { tvFeed: FEED, tvAlerts: [tvAlert('1', NOW - H, 'OLD')] })
  await r.clock.advance(10_000)
  r.store.set('tvFeed', OTHER)
  await r.beats(8)
  await r.clock.advance(2_000)
  expect(r.heard.toasts.filter(t => /was renewed/.test(t))).toEqual([])
  expect(said(r.heard.toasts)).toHaveLength(1)
})

test('off typed while this window is looking at the saved link: off it stays', LONG, async ($, on) => {
  let isSlow = false
  const held: (() => void)[] = []
  on('store.get', { key: 'tvFeed' }, async (_, e, next) => {
    const was = await next(e)
    if (isSlow) await new Promise<void>(go => void held.push(go))
    return was
  })
  const r = await started($, on, { feed: () => ok() })
  await r.run('lab-tv', `link ${HOOK}`)
  await r.beats(2)
  isSlow = true
  await r.beats(2)
  isSlow = false
  expect(await r.run('lab-tv', 'off')).toMatch(/^TradingView alerts off/)
  expect(held.length).toBeGreaterThan(0)
  held.forEach(go => go())
  await r.clock.advance(1000)
  const n = r.w.tally.feed?.length ?? 0
  expect(await r.run('lab-tv', '')).toMatch(/^TradingView alerts: off\./)
  await r.beats(4)
  expect(r.w.tally.feed?.length ?? 0).toBe(n)
})

for (const how of ['switched off', 'reset'] as const)
  test(`${how} in the other window, then on again there: this window reads again by itself, and brings back nothing that was wiped`, LONG, async ($, on) => {
    let list: unknown[] = []
    const old = [tvAlert('1', NOW - H, 'OLD1'), tvAlert('2', NOW - H + 1, 'OLD2')]
    const r = await started($, on, { feed: () => ok(list) }, { tvFeed: FEED, tvAlerts: old })
    await r.beats(4)
    if (how === 'reset') {
      r.store.delete('tvFeed')
      r.store.delete('tvAlerts')
    } else r.store.set('tvFeed', '')
    await r.beats(6)
    const n = r.w.tally.feed?.length ?? 0
    await r.beats(4)
    expect(r.w.tally.feed?.length ?? 0).toBe(n)
    // On again in the other window, which is then closed: nobody types a word here.
    r.store.set('tvFeed', OTHER)
    await r.beats(4)
    list = [tvAlert('3', r.clock.now() + 10_000, 'NEW')]
    await r.beats(4)
    await r.clock.advance(2_000)
    expect(said(r.heard.toasts)).toHaveLength(1)
    expect((r.store.get('tvAlerts') as { name: string }[]).map(a => a.name)).toEqual(how === 'reset' ? ['NEW'] : ['OLD1', 'OLD2', 'NEW'])
  })

test('three alerts at once and a notification that never ends: all three are on the screen', LONG, async ($, on) => {
  const stuck: (() => void)[] = []
  on('ui.notify', { title: 'TradingView alert' }, () => new Promise<never>((_, fail) => void stuck.push(() => fail(new Error('closed')))))
  let list: unknown[] = []
  const r = await started($, on, { feed: () => ok(list) })
  await r.run('lab-tv', `link ${HOOK}`)
  list = [1, 2, 3].map(k => tvAlert(String(k), NOW + 30_000 + k, `A${k}`))
  await r.beats(2)
  await r.clock.advance(2_000)
  expect(said(r.heard.toasts)).toHaveLength(3)
  stuck.forEach(end => end())
  await r.clock.advance(1000)
})

test('an alert in a form this desk cannot read, among good ones: said once, with where to see it', LONG, async ($, on) => {
  let list: unknown[] = []
  const r = await started($, on, { feed: () => ok(list) })
  await r.run('lab-tv', `link ${HOOK}`)
  list = [{ id: '1', when: 'today', title: 'ODD' }, tvAlert('2', NOW + 30_001, 'GOOD'), { id: '3', when: 'today', title: 'ODD2' }]
  await r.beats(8)
  expect(said(r.heard.toasts)).toHaveLength(1)
  const odd = r.heard.toasts.filter(t => /cannot read/.test(t))
  expect(odd).toEqual(['2 TradingView alerts came in a form this desk cannot read. Not your side: the Lab needs an update. Next: ask Claude "show my latest TradingView alerts from DaviddTech+"'])
  for (const t of odd) expect(t).not.toMatch(banned)
})

test('an inbox whose rows cannot be read did answer: the line does not say it did not', LONG, async ($, on) => {
  let body: unknown = { ok: true, alerts: [] }
  const r = await started($, on, { feed: () => ({ status: 200, body }) })
  await r.run('lab-tv', `link ${HOOK}`)
  await r.beats(2)
  body = { ok: true, items: [] }
  await r.beats(8)
  expect(await r.read()).toMatch(/^TradingView alerts not read since 12:01 UTC: the feed changed how it sends them\. Not your side: the Lab needs an update\.$/m)
})

test('a desk without a link looks for one at most once a minute, however often it is used', LONG, async ($, on) => {
  let n = 0
  on('store.get', { key: 'tvFeed' }, async (_, e, next) => {
    n++
    return next(e)
  })
  const r = await started($, on)
  const from = n
  for (let k = 0; k < 10; k++) await r.read()
  expect(n - from).toBeLessThanOrEqual(1)
})
