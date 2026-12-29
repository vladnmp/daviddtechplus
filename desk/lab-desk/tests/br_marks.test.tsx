// Drawings typed in everyday words: at the prices said, as the form meant, or refused; never on another coin's chart.
import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-br'

const no = /^(?:Give a price|Two prices in one)/
const SAY: [string, RegExp][] = [
  ['48000', /^Drew level 48,000 on /],
  ['$48,000', /^Drew level 48,000 on /],
  ['48.5k', /^Drew level 48,500 on /],
  ['support at 48000', /^Drew level 48,000 support on /],
  ['support 48000', /^Drew level 48,000 support on /],
  ['48000 support', /^Drew level 48,000 support on /],
  ['line at 48000', /^Drew level 48,000 on /],
  ['my target 52,500', /^Drew level 52,500 target on /],
  ['stop 48000', /^Drew level 48,000 stop on /],
  ['48000 target 2', /^Drew level 48,000 target 2 on /],
  ['48000 retest of 47500', /^Drew level 48,000 retest of 47500 on /],
  ['48000-49000', /^Drew zone 48,000–49,000 on /],
  ['48000 - 49000', /^Drew zone 48,000–49,000 on /],
  ['48000 to 49000 demand', /^Drew zone 48,000–49,000 demand on /],
  ['zone 48000 49000', /^Drew zone 48,000–49,000 on /],
  ['demand zone 48k-49k', /^Drew zone 48,000–49,000 demand on /],
  ['between 48000 and 49000', /^Drew zone 48,000–49,000 on /],
  ['48000 49000', /^Drew zone 48,000–49,000 on /],
  ['48000 2 touches', /^Drew level 48,000 2 touches on /],
  ['48000 2', /^A zone from 48000 to 2\?/],
  ['1.5 48000', /^A zone from 1\.5 to 48000\?/],
  ['40000 60000 range', /^Drew zone 40,000–60,000 range on /],
  ['48000 and 49000', no],
  ['support 48000 and resistance 52000', no],
  ['48000, 49000, 50000', no],
  ['foo 48000', no],
  ['-5', no],
  ['0', no],
  ['plan 50000 stop 48000 take 55000', /^Plan drawn on BTC\/USD Kraken: long from 50,000\. Stop 48,000.*Take profit 55,000/],
  ['long 50000 sl 48000 tp 55000', /^Plan drawn on BTC\/USD Kraken: long from 50,000\. Stop 48,000.*Take profit 55,000/],
  ['entry at 50000 stop 48000 target 55000', /^Plan drawn on BTC\/USD Kraken: long from 50,000\. Stop 48,000.*Take profit 55,000/],
  ['short 50k stop 52k take 45k', /^Plan drawn on BTC\/USD Kraken: short from 50,000\. Stop 52,000.*Take profit 45,000/],
  ['long 50000 stop 55000 take 48000', /^A long plan's stop sits under the entry/],
  ['fib 48000 52000', /^Drew fib 48,000 → 52,000/],
  ['fib 48k to 52k', /^Drew fib 48,000 → 52,000/],
  ['trend lows', /^Drew trend line /],
  ['btc 48000', /^Drew level 48,000 on BTC\/USD Kraken/],
  ['48000 on btc', /^Drew level 48,000 on BTC\/USD Kraken/],
  ['eth 3000', /^The chart shows BTC\/USD Kraken, so nothing was drawn for ETH\. Open it first\.\nNext: \/lab-chart ETH$/],
  ['3000 on eth', /^The chart shows BTC\/USD Kraken, so nothing was drawn for ETH/],
  ['solana 200', /^The chart shows BTC\/USD Kraken, so nothing was drawn for SOL/],
  ['support at 3000 on ethereum', /^The chart shows BTC\/USD Kraken, so nothing was drawn for ETH/],
]
test('drawings in everyday words land where they say', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  const wrong: string[] = []
  for (const [s, re] of SAY) {
    await d.cmd('lab-mark', 'clear')
    const said = await d.cmd('lab-mark', s)
    if (!re.test(said)) wrong.push(`${s} => ${said.replace(/\s+/g, ' ').slice(0, 200)}`)
    // Refused means nothing on the chart.
    if (!/^(?:Drew|Plan drawn)/.test(said) && !/^No marks/.test(await d.cmd('lab-mark', 'list'))) wrong.push(`${s} => refused and drawn`)
  }
  expect(wrong).toEqual([])
})

test("what Claude draws is what it was asked for, or said to be left out", LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  const wrong: string[] = []
  for (const [mark, drawn, said] of [
    [{ price: 48000, label: 'support' }, /level 48,000 support/, null],
    [{ price: '48,000', to: '49k' }, /zone 48,000–49,000/, null],
    [{ coin: 'BTC', price: 48000 }, /level 48,000/, null],
    [{ coin: 'btc kraken', price: 48000 }, /level 48,000/, null],
    [{ coin: 'BTC/USD Kraken', price: 48000 }, /level 48,000/, null],
    [{ coin: 'kraken:BTC/USD', price: 48000 }, /level 48,000/, null],
    [{ coin: 'kraken', price: 48000 }, /level 48,000/, null],
    [{ coin: 'eth kraken', price: 3000 }, null, /1 mark\(s\) skipped: it names eth kraken/],
    [{ coin: 'gold', price: 3000 }, null, /1 mark\(s\) skipped: it names gold/],
    [{ coin: 'ETH', price: 3000 }, null, /1 mark\(s\) skipped: it names ETH, and the chart shows BTC\/USD Kraken: open that coin first/],
    [{ kind: 'zone', price: 48000 }, null, /1 mark\(s\) skipped: a zone needs price and to\./],
    [{ kind: 'fib', price: 48000 }, null, /1 mark\(s\) skipped: a fib needs price and to, or neither for the recent swing\./],
    [{ kind: 'fib' }, /fib [\d,.]+ → [\d,.]+/, null],
    [{ kind: 'fib', price: 48000, to: 52000 }, /fib 48,000 → 52,000/, null],
    [{ kind: 'plan', price: 50000, stop: 48000, take: 55000 }, /plan/i, null],
    [{ kind: 'plan', price: 50000, stop: 55000, take: 58000 }, null, /1 mark\(s\) skipped: a plan needs/],
  ] as const) {
    await d.cmd('lab-mark', 'clear')
    const out = await d.tool('chart', { marks: [mark] })
    const list = (await d.cmd('lab-mark', 'list')).split('\n')[0] ?? ''
    if (drawn ? !drawn.test(list) : !/^No marks/.test(list)) wrong.push(`${JSON.stringify(mark)} => ${list}`)
    if (said ? !said.test(out) : /skipped/.test(out)) wrong.push(`${JSON.stringify(mark)} said ${out.slice(0, 200)}`)
  }
  expect(wrong).toEqual([])
})
