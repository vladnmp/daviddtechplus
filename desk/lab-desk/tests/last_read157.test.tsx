// 1.5.7, the last read before release: what an answer that comes in a wrong way makes the desk say.
import { expect, test } from 'claude-code/testing'

import { INFO_URL } from '../hooks/data'
import { NOW } from './fixtures'
import { MIN, desk } from './fixtures-account'
import { started } from './fixtures-r1'
import { HOOK } from './fixtures-r2'

const DAY = { timeoutMs: 120_000, options: { forecast: 'off' } }

for (const status of [404, 400] as const)
  test(`the TradingView feed's server says ${status} for some minutes (it is being put up): the feed did not answer, never "the Lab needs an update"`, DAY, async ($, on) => {
    let isUp = true
    const r = await started($, on, { feed: () => (isUp ? { status: 200, body: { ok: true, alerts: [] } } : { status, body: 'modal-http: app for invoked web endpoint is stopped' }) })
    await r.run('lab-tv', `link ${HOOK}`)
    isUp = false
    await r.beats(8)
    expect(await r.read()).toMatch(/TradingView alerts not read since \d\d:\d\d UTC: the feed did not answer\./)
    const list = await r.tv({ action: 'list' })
    expect(list).toMatch(/^TradingView alerts as of \d\d:\d\d UTC: the feed did not answer just now\./)
    expect(list).not.toMatch(/needs an update|changed how/)
    // Back again: the line goes.
    isUp = true
    await r.beats(2)
    expect(await r.read()).not.toMatch(/TradingView alerts not read/)
  })

test('the PC sleeps for five minutes with reads on their way: their old answers never call its clock wrong', DAY, async ($, on) => {
  let now = () => NOW
  // Each answer carries the time it was made, as Hyperliquid's do.
  on('http.fetch', { url: INFO_URL }, async (_, e, next) => {
    const date = new Date(now()).toUTCString()
    const got = await next(e)
    return 'value' in got && got.value ? { value: { ...got.value, headers: { ...got.value.headers, date } } } : got
  })
  const held: (() => void)[] = []
  let isHeld = false
  const d = await desk($, on, {
    store: { alerts: [{ coin: 'BTC', price: 999_999, dir: 'above', note: '', at: NOW }] },
    delay: () => (isHeld ? new Promise<void>(go => held.push(go)) : undefined),
  })
  now = d.now
  await d.beats(6)
  isHeld = true
  await d.beats(1)
  expect(held.length).toBeGreaterThan(1)
  d.sleep(5 * MIN)
  isHeld = false
  held.splice(0).forEach(go => go())
  await d.beats(3)
  expect([...d.s.toasts, ...d.s.notes].filter(t => /clock/.test(t))).toEqual([])
  expect(await d.readTool()).not.toMatch(/clock is/)
})
