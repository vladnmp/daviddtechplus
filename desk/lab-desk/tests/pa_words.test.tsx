import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-pa'
import type { Pa } from './fixtures-pa'

/** Words of tests, look backs, scans, names, rules and ideas as a member says them (finds 57, M4, 56, M14, 60, 66, 29, 91, 0, 49, 63, 67). */
const first = (s: string) => s.split('\n')[0] ?? ''
const next = (s: string) => s.split('\n').findLast(l => l.startsWith('Next: '))?.slice(6) ?? ''
/** What came of each line, against what it must begin with. */
async function lines(d: Pa, want: readonly (readonly [string, RegExp])[]): Promise<string[]> {
  const wrong: string[] = []
  for (const [line, re] of want) {
    const said = await d.type(line)
    if (!re.test(said)) wrong.push(`${line} => ${first(said).slice(0, 170)} | ${next(said)}`)
  }
  return wrong
}

test('the timeframe may stand before the rule and be said in words, in a test, a look back and a scan', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  expect(await lines(d, [
    ['/lab-after eth 4h rsi < 45', /^History: ETH 4h, rsi < 45,/],
    ['/lab-after 4h rsi < 45', /^History: BTC 4h, rsi < 45,/],
    ['/lab-after eth rsi < 45 on the daily', /^History: ETH 1d, rsi < 45,/],
    ['/lab-after eth rsi under 45 on 4h 20 candles', /^History: ETH 4h, rsi under 45, then 20 candles on/],
    ['/lab-scan 4h rsi < 60', /^Scan: .+ on 4h, latest candle .+ 4 coins\./],
    ['/lab-scan rsi < 60 on 15 min', /^Scan: .+ on 15m, latest candle/],
    ['/lab-scan sol rsi < 60', /^Scan: .+ on 1h, latest candle .+ 1 coin\./],
    ['/lab-test 4h rsi < 45 hold 5', /^Test: BTC 4h on Hyperliquid, long, enter when rsi < 45, exit after 5 candles/],
    ['/lab-test eth daily rsi < 45 hold 5', /^Test: ETH 1d on Hyperliquid/],
    ['/lab-test eth rsi < 45 hold 10 on 4 hours', /^Test: ETH 4h on Hyperliquid.+exit after 10 candles/],
    ['/lab-test eth rsi < 45 hold 12 hours', /^Test: ETH 1h on Hyperliquid.+exit after 12 candles/],
    ['/lab-test eth rsi < 45 hold 12 hours on 4h', /^Test: ETH 4h on Hyperliquid.+exit after 3 candles/],
    ['/lab-test btc eth sol rsi < 45 hold 10', /^Test across 3 coins on 1h/],
  ])).toEqual([])
  expect(await d.tool('chart_history', { mode: 'after', coin: 'ETH', when: '4h rsi < 45' })).toMatch(/^History: ETH 4h, rsi < 45,/)
  expect(await d.tool('chart_read', { scan: '4h rsi < 60' })).toMatch(/Scan: .+ on 4h/)
})

test('a refused test names the word that is wrong, and its next line is the same test that runs', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const got: Record<string, string> = {}
  const wrong: string[] = []
  for (const [line, about] of [
    ['/lab-test btc 30m rsi < 45 hold 5', /no 30m candles/],
    ['/lab-after eth 2h rsi < 45', /no 2h candles/],
    ['/lab-scan 30m rsi < 45', /no 30m candles/],
    ['/lab-test rsi < 45 trailing stop 3%', /no trailing one/],
    ['/lab-test rsi < 45 hold 10 stop 2 atr', /in % from the entry/],
    ['/lab-test long and short rsi < 45 hold 10', /long or short/],
  ] as const) {
    const said = await d.type(line)
    if (!about.test(first(said))) wrong.push(`${line} => ${first(said)}`)
    got[line] = next(said)
    if (!/^(?:Test: BTC 1|Test: BTC 1h|History: ETH 1h|Scan: .+ on 15m)/.test(await d.type(got[line] as string))) wrong.push(`${line} => ${got[line]}`)
  }
  expect(wrong).toEqual([])
  // Words nobody can repair go to Claude as they were said.
  expect(next(await d.cmd('lab-test', 'RSI under 30 and get out over 50'))).toBe('ask Claude "test this: RSI under 30 and get out over 50"')
  expect(next(await d.cmd('lab-after', 'what came after RSI went under 30?'))).toBe('ask Claude "what came after RSI went under 30?"')
})

test('deep is offered where Binance has the coin; a rule no candle met gets a looser entry, not the same rule again', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'bch 1h')
  // Binance has no BCH in this world.
  const wrong: string[] = []
  if (/\bdeep\b/i.test(await d.cmd('lab-after', 'bch rsi < 45'))) wrong.push('bch after')
  const young = await d.cmd('lab-test', 'rsi < 45 hold 10')
  if (/Years of Binance|deep$/.test(young) || !/^ask Claude "loosen/.test(next(young))) wrong.push(`bch test: ${next(young)}`)
  await d.cmd('lab-chart', 'btc 1h')
  if (!/With deep at its end/.test(await d.cmd('lab-after', 'rsi < 45'))) wrong.push('btc after')
  if (!/hold 10 deep$/.test(next(await d.cmd('lab-test', 'close < ema 5 hold 10')))) wrong.push('btc test')
  const never = await d.cmd('lab-test', 'rsi < 0 hold 10')
  if (!/No candle met this rule/.test(never) || !/^ask Claude "loosen/.test(next(never))) wrong.push(`never: ${next(never)}`)
  if (!/^Moments like now: ETH 1h/.test(await d.cmd('lab-like', 'eth 1h deep'))) wrong.push('like deep')
  expect(wrong).toEqual([])
})

test('usual spellings open the coin, and a near miss names the nearest one in the same line', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  expect(await lines(d, [
    ['/lab-chart pepe', /^kPEPE 1h chart open/],
    ['/lab-chart BTC-PERP', /^BTC 1h chart open/],
    ['/lab-chart btc 15', /^BTC 15m chart open/],
    ['/lab-chart eth 240', /^ETH 4h chart open/],
    ['/lab-chart btc day', /^BTC 1d chart open/],
    ['/lab-like pepe 1h', /^Moments like now: kPEPE 1h/],
    ['/lab-fee pepe', /^Tests on kPEPE pay/],
  ])).toEqual([])
  const near: Record<string, string> = {}
  for (const line of ['/lab-chart etherum 4h', '/lab-alert slo above 300', '/lab-like etherum 1h', '/lab-chart compare dgoe', '/lab-fee etherum 0.05']) near[line] = next(await d.type(line))
  expect(near).toEqual({ '/lab-chart etherum 4h': '/lab-chart ETH 4h', '/lab-alert slo above 300': '/lab-alert SOL above 300', '/lab-like etherum 1h': '/lab-like ETH 1h', '/lab-chart compare dgoe': '/lab-chart compare DOGE', '/lab-fee etherum 0.05': '/lab-fee ETH 0.05' })
  expect(await d.tool('chart_history', { mode: 'like', coin: 'etherum' })).toMatch(/\nNearest name here: ETH\./)
  // The price of one PEPE where kPEPE is a thousand: asked back, never set a thousand times too low.
  const one = await d.cmd('lab-alert', 'pepe above 0.00002')
  expect(one).not.toMatch(/Alert set/)
  expect(next(one)).toBe('/lab-alert kPEPE above 0.02')
  expect(await d.type(next(one))).toMatch(/^Alert set: kPEPE above 0\.02/)
})

test('a second look is about the coin the idea names, and says so when it names none', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const [idea, about] of [['sol long 60 stop 58', '(SOL, long)'], ['shorting gold now', '(Gold, short)'], ['gold short here', '(Gold, short)'], ['longing eth from here', '(ETH, long)'], ['eth looks good, long', '(ETH, long)'], ['solana looks weak', '(SOL'], ['long ethereum here', '(ETH, long)']] as const) {
    const said = first(await d.tool('chart_second_look', { idea }))
    if (!said.includes(about)) wrong.push(`${idea} => ${said}`)
  }
  expect(wrong).toEqual([])
  expect(await d.tool('chart_second_look', { idea: 'too much hype, long here' })).toMatch(/\(BTC, long\)[^]*No coin in the idea, so this brief is on BTC, the chart's/)
})

test('a rule typed without "add" is said back with it; the Workshop knows an empty bench and undo', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-rules', 'add no trades at night')
  const said = await d.cmd('lab-rules', 'never trade after 2 losses in a row')
  expect(said).toMatch(/^Not added yet: "never trade after 2 losses in a row"/)
  expect(next(said)).toBe('/lab-rules add never trade after 2 losses in a row')
  expect(await d.type(next(said))).toMatch(/^Rule added: never trade after 2 losses in a row\. 2 rules now/)
  expect(await d.cmd('lab-rules', '')).toMatch(/1\. no trades at night\n2\. never trade after 2 losses in a row/)
  expect(await d.cmd('lab-workshop', 'undo')).not.toMatch(/prompt box/)
  expect(next(await d.cmd('lab-workshop', 'forget dip'))).toBe('/lab-workshop dip under the 200 ema')
})
