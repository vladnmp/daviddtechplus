import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-pa'

/** Alerts in percent and at the price of now (finds 32, 21, 126, the rise that became a fall, $ prices). BTC stands at 97,123, SOL at 182.35. */
type Alert = { coin: string; dir: string; price: number; note: string }
const SAY: [string, string, 'above' | 'below', number][] = [
  ['btc drops 2 percent', 'BTC', 'below', 0.98],
  ['btc drops 2%', 'BTC', 'below', 0.98],
  ['btc up 5 percent', 'BTC', 'above', 1.05],
  ['btc rises by 5 pct', 'BTC', 'above', 1.05],
  ['btc -3%', 'BTC', 'below', 0.97],
  ['btc +3%', 'BTC', 'above', 1.03],
  ['tell me when solana falls 10% from here', 'SOL', 'below', 0.9],
  ['alert me if eth goes up 1.5 percent', 'ETH', 'above', 1.015],
  ['drops 2 percent', 'BTC', 'below', 0.98],
  ['s&p 500 drops 2%', 'xyz:SP500', 'below', 0.98],
  ['btc 5% below', 'BTC', 'below', 0.95],
  ['btc $120,000', 'BTC', 'above', 0],
  ['btc above $120,000', 'BTC', 'above', 0],
  ['btc above 120000 breakout 5%', 'BTC', 'above', 0],
]
test('a move in percent is worked out from the price now, on the side it was said', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  const set = () => ((d.store.get('alerts') as Alert[] | undefined) ?? []).filter(a => typeof a.price === 'number')
  for (const [words, coin, dir, times] of SAY) {
    await d.cmd('lab-alert', 'clear')
    const said = await d.cmd('lab-alert', words)
    const [a, more] = set()
    const want = times === 0 ? 120_000 : d.price(coin) * times
    if (!a || more || a.coin !== coin || a.dir !== dir || Math.abs(a.price / want - 1) > 1e-4) wrong.push(`${words} => ${said.slice(0, 160)} ${JSON.stringify(set())}`)
  }
  // Claude's own way in: the same number, a percent in the note or in the price.
  for (const alert of [{ price: 2, note: 'percent down' }, { price: '2%', direction: 'below' }, { coin: 'BTC', price: 2, direction: 'below', note: '%' }]) {
    await d.cmd('lab-alert', 'clear')
    const said = await d.tool('chart', { alerts: [alert] })
    const [a] = set()
    if (!a || a.dir !== 'below' || Math.abs(a.price / (d.price('BTC') * 0.98) - 1) > 1e-4) wrong.push(`${JSON.stringify(alert)} => ${said.slice(0, 160)} ${JSON.stringify(set())}`)
  }
  expect(wrong).toEqual([])
})

test('a percent with no side, in practice or of everything sets nothing and says what to type', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  for (const words of ['btc 5 pct', 'btc 2%', 'btc drops 100%']) {
    await d.cmd('lab-alert', 'clear')
    const said = await d.cmd('lab-alert', words)
    expect(said).not.toMatch(/Alert set/)
    const next = /\nNext: (\/lab-alert .+)$/.exec(said)?.[1] ?? ''
    // A percent of one's own stands in the line below; a fall by all of it is no line to type, and no other number is put there.
    expect(await d.type(next)).toMatch(words.includes('100') ? /^No alerts set\./ : /^Alert set: BTC below /)
  }
  await d.cmd('lab-alert', 'clear')
  await d.cmd('lab-chart', 'practice 50')
  const said = await d.cmd('lab-alert', 'btc drops 2 percent')
  expect(said).not.toMatch(/Alert set|97,?1|95,?1/)
  expect(said).toMatch(/\nNext: \/lab-chart practice off$/)
})

test('an alert at the very price of now says so, with one a little away; a price far off is said', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  for (const [words, side] of [['btc 97123', 'above'], ['btc above 97123', 'above'], ['btc below 97123', 'below']] as const) {
    const said = await d.cmd('lab-alert', words)
    expect(said).toMatch(/^BTC is at 97,123 right now/)
    // The one a little away is a way to say it: the line below sets no price nobody said.
    expect(said).toMatch(/\nNext: \/lab-alert list$/)
    expect(await d.type(/like (\/lab-alert \S+ \S+ [\d.]*\d)/.exec(said)?.[1] ?? '')).toMatch(new RegExp(`^Alert set: BTC ${side} `))
  }
  expect(await d.tool('chart', { alerts: [{ price: 97123 }] })).toMatch(/BTC is at 97,123 right now/)
  expect(await d.cmd('lab-alert', 'btc above 9712300')).toMatch(/^Alert set: BTC above 9,712,300\. 9,712,300 is far from the price now \(97,123\)\./)
  // In practice the live price is not said.
  await d.cmd('lab-chart', 'practice 50')
  expect(await d.cmd('lab-alert', 'btc above 9712400')).not.toMatch(/97,123/)
})
