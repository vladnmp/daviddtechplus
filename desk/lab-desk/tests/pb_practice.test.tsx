// Practice says so when it cannot start where it was asked to, and does not start from a day that has not come.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { H, LONG, desk, rowsOf, wave } from './fixtures-pb'
import type { Desk } from './fixtures-pb'

const stamp = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ')
const from = (text: string) => /Practice \(Replay\) from the (\d{4}-\d\d-\d\d \d\d:\d\d) candle/.exec(text)?.[1]
const isOn = async (d: Desk) => /later candles? hidden|Practice \(Replay\)[^\n]*on|guess/i.test((await d.tool('chart_read', { candles: 1 })).split('\n').slice(0, 4).join('\n'))

test('practice from a place the chart holds starts there without a word more; from one it does not hold it says where and why, typed and by the tool', LONG, async ($, on) => {
  const cs: Candle[] = wave(300, H)
  // 300 candles of every timeframe, as a chart holds.
  let isWide = false
  const d = await desk($, on, { candles: () => (isWide ? rowsOf(wave(300, 4 * H), 4 * H) : rowsOf(cs, H)) })
  await d.cmd('lab-chart', 'btc 1h')
  const oldest = stamp((cs[20] as Candle).t)
  const asks: [string, (w: string) => Promise<string>][] = [
    ['typed', w => d.cmd('lab-chart', `practice ${w}`)],
    ['tool', w => d.tool('chart', { replay: w })],
  ]
  for (const [who, ask] of asks) {
    // Held: exactly there, and the first words are the practice's own.
    const there = cs[150] as Candle
    const ok = await ask(stamp(there.t + 600_000))
    expect([who, from(ok)]).toEqual([who, stamp(there.t)])
    expect(ok).not.toMatch(/oldest place/)
    expect(from(await ask('50'))).toBe(stamp((cs[249] as Candle).t))
    await d.cmd('lab-chart', 'practice off')
    // Before the candles held, by date and by count: the oldest place, and that this is not what was asked.
    const old = await ask('2026-10-20 08:00')
    expect([who, from(old)]).toEqual([who, oldest])
    expect(old).toMatch(/20 Oct 08:00 is before the 1h candles this chart holds/)
    // The timeframe it names reaches that day (300 candles of it, and room before the start).
    const iv = /(\d+[mhdw]) candles go back that far: \/lab-chart \1/.exec(old)?.[1]
    expect(iv).toBe('4h')
    // The command it gives, then the same practice again: there it is.
    isWide = true
    await d.cmd('lab-chart', String(iv))
    expect(from(await ask('2026-10-20 08:00'))).toBe('2026-10-20 08:00')
    await d.cmd('lab-chart', 'practice off')
    isWide = false
    await d.cmd('lab-chart', '1h')
    const many = await ask('500')
    expect(from(many)).toBe(oldest)
    expect(many).toMatch(/500 candles back is further than this 1h chart goes[^\n]* 279 back/)
    await d.cmd('lab-chart', 'practice off')
    // A day to come and no candles at all: nothing starts, and the Next line does.
    for (const w of ['2027-01-20', '0']) {
      const no = await ask(w)
      expect([who, w, from(no)]).toEqual([who, w, undefined])
      expect(await isOn(d)).toBe(false)
      const next = /^Next: \/lab-chart (practice \d+)$/m.exec(no)?.[1]
      expect(from(await d.cmd('lab-chart', String(next)))).toBeDefined()
      await d.cmd('lab-chart', 'practice off')
    }
  }
})
