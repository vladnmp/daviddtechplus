// The menus over the chart keep their place at every width, whatever indicators are on: the Broker menu and the
// timeframe buttons neither come nor go with the length of the Show menu's words.

import { expect, test } from 'claude-code/testing'

import { typed } from './fixtures-c'
import { colsOf, deskD, mountAt } from './fixtures-d'

test('Broker and the timeframe buttons stay where they are with no indicator, one, two and five', { timeoutMs: 180_000 }, async ($, on) => {
  await deskD($, on, 'desktop', 'BTC 1h')
  const look = async (px: number) => {
    const m = await mountAt($, 'desktop', colsOf(px), 44)
    const got = { broker: !!(await m.find({ key: 'broker' })), buttons: !!(await m.find({ key: 'iv-1h' })), show: ((await m.find({ key: 'show' }))?.props.options as { value: string; label: string }[]).find(o => o.value === 'mine')?.label ?? '' }
    await m.unmount()
    return got
  }
  const WIDTHS = Array.from({ length: 24 }, (_, k) => 460 + k * 42)
  const plain = new Map<number, { broker: boolean; buttons: boolean }>()
  for (const px of WIDTHS) plain.set(px, await look(px))
  // Both are there on a wide pane.
  expect(plain.get(1426)).toMatchObject({ broker: true, buttons: true })
  for (const [k, more] of ['rsi', 'ema 20', 'ema 50, macd, bb'].entries()) {
    await $.command.run(typed('lab-ind', more))
    for (const px of WIDTHS) {
      const now = await look(px)
      expect([k, px, now.broker, now.buttons]).toEqual([k, px, plain.get(px)?.broker, plain.get(px)?.buttons])
      expect(now.show).toMatch(/^Your own/)
    }
  }
  // With room the menu still names them.
  expect((await look(1426)).show).toMatch(/^Your own: .*RSI/)
})
