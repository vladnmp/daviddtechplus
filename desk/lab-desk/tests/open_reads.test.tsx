// The one reader of the member's open trades (1.5.7, stream R2): what a member sees when an answer of Hyperliquid is
// odd, late or missing; the pane, the notice and the tool from the same reads. Nothing here asks the net.
import { expect, test } from 'claude-code/testing'

import { typed } from './fixtures'
import { LONG, desk, itsStop, short } from './fixtures-account'

const noStop = (t: string) => /has no (resting )?stop/.test(t)

// ---- an answer with a field gone -----------------------------------------------------------------------------------

for (const [what, orders] of [
  ['which order it is (orderType)', [itsStop({ orderType: undefined })]],
  ['whether it waits for a price (isTrigger)', [itsStop({ isTrigger: undefined })]],
  ['its price (triggerPx)', [itsStop({ triggerPx: 'n/a' })]],
  ['its side', [itsStop({ side: undefined })]],
  ['its coin', [itsStop({ coin: undefined })]],
] as const) {
  test(`a stop whose row came without ${what} is "could not be read", never "no stop"`, LONG, async ($, on) => {
    const d = await desk($, on, { orders: [...orders] })
    await d.beats(30)
    expect(d.s.toasts.filter(noStop)).toEqual([])
    expect(await d.readTool()).not.toMatch(/Your BTC short has no/)
    expect(d.row('BTC')).toMatchObject({ state: 'open', stop: { is: 'unread' } })
    // The row comes whole again: its stop is there, and nothing was ever said.
    d.b.orders = [itsStop()]
    await d.beats(4)
    expect(d.row('BTC')?.stop).toEqual({ is: 'stop', px: 99_000, count: 1 })
    expect(d.s.toasts).toEqual([])
  })
}

test('a trade missing in one read is not closed: its no-stop notice is not said a second time', LONG, async ($, on) => {
  const d = await desk($, on, { orders: [] })
  await d.beats(18)
  expect(d.s.toasts.filter(noStop)).toHaveLength(1)
  d.b.pos = []
  await d.beats(3)
  const meanwhile = d.row('BTC')?.state
  d.b.pos = [short()]
  await d.beats(30)
  expect(d.s.toasts.filter(noStop)).toHaveLength(1)
  expect(meanwhile).toBe('checking')
  expect(d.row('BTC')).toMatchObject({ state: 'open', stop: { is: 'none' } })
})

test('the no-stop notice off, the pane open: the open trades still come', { ...LONG, options: { forecast: 'off' } }, async ($, on) => {
  const d = await desk($, on, { orders: [], store: { stopNotice: false } })
  await $.command.run(typed('lab-chart', 'ETH 1h'))
  await d.beats(12)
  expect(d.row('BTC')).toMatchObject({ side: 'short', size: 0.02, entry: 97_480, state: 'open', stop: { is: 'none' } })
  expect(d.s.toasts.filter(noStop)).toEqual([])
})

// ---- the position asked for ----------------------------------------------------------------------------------------

test('the position asked for: its resting orders stand before the Next line', { ...LONG, options: { forecast: 'off' } }, async ($, on) => {
  const d = await desk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await d.beats(1)
  const lines = (await d.position()).split('\n')
  const rests = lines.findIndex(l => l.startsWith('Resting orders: stop 99,000'))
  const next = lines.findIndex(l => l.startsWith('Next: '))
  expect(rests).toBeGreaterThan(-1)
  expect(next).toBeGreaterThan(rests)
  expect(lines.filter(l => l.startsWith('Next: '))).toHaveLength(1)
})

test('an answer that cannot be read keeps the last good one for 2 minutes, with its time; then "could not be read"', { ...LONG, options: { forecast: 'off' } }, async ($, on) => {
  const d = await desk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await d.beats(3)
  d.b.pos = null
  await d.beats(4)
  const held = await d.position()
  expect(held).toContain('Your BTC short: 0.02 BTC from 97,480')
  expect(held).toMatch(/Hyperliquid could not be read just now: this is from 12:00:\d\d UTC\./)
  await d.beats(12)
  const gone = await d.position()
  expect(gone).toMatch(/could not be read|Could not read/)
  expect(gone).not.toContain('Your BTC short')
})
