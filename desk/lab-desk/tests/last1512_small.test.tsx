import { expect, test } from 'claude-code/testing'
import { NOW } from './fixtures'
import { LONG, desk } from './fixtures-pa'
import { parseCandleFile } from '../hooks/files'

/** The small readers of the last round before 1.5.12. */
const next = (said: string) => /\nNext: (.*)$/.exec(said)?.[1] ?? ''

test('atr right behind a stop is refused, atr in the rule after it is a rule', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const refused = /a stop and a take profit are in % from the entry/
  for (const line of ['rsi < 45 stop 4% exit atr > 900', 'rsi < 45 stop 4 exit atr > 900', 'rsi < 45 take 3% exit atr > 900', 'rsi < 45 exit atr > 900 stop 4']) expect([line, await d.cmd('lab-test', line)]).not.toEqual([line, expect.stringMatching(refused)])
  for (const line of ['rsi < 45 stop 2 atr hold 5', 'rsi < 45 stop 2x atr hold 5', 'rsi < 45 stop atr 2 hold 5', 'rsi < 45 take profit 3 atr hold 5', 'rsi < 45 stop loss 1.5 atr exit rsi > 50']) expect([line, await d.cmd('lab-test', line)]).toEqual([line, expect.stringMatching(refused)])
})

test('a candle file whose prices all read like 149,123 is asked about, never read a thousand times too high', () => {
  const file = (price: (i: number) => string) => ['time,open,high,low,close', ...Array.from({ length: 40 }, (_, i) => `${new Date(NOW - (50 - i) * 86_400_000).toISOString().slice(0, 10)},${Array.from({ length: 4 }, () => `"${price(i)}"`).join(',')}`)].join('\n')
  for (const p of [(i: number) => `149,1${20 + i}`, (i: number) => `1,0${20 + i}`]) expect(parseCandleFile(file(p), NOW)).toEqual({ error: expect.stringMatching(/^Every price in the file has one comma, like (?:149,120|1,020): that is (?:149\.120|1\.020) or (?:149120|1020)\. /) })
  // Read as they are: thousands beside a price without them, with a dot, or with two commas.
  for (const p of [(i: number) => (i < 20 ? `99${i}` : `1,0${i}`), (i: number) => `48,1${20 + i}.5`, (i: number) => `1,048,1${20 + i}`]) expect(parseCandleFile(file(p), NOW)).toEqual(expect.objectContaining({ interval: '1d' }))
})

test('a past trade in the idea does not hide the side it takes now', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  for (const [idea, side] of [['i shorted it last week and lost, now long SOL', 'long'], ['longed eth twice, going short now', 'short'], ['i longed sol at 90', 'long'], ['shorting gold', 'short'], ['long or short here?', null], ['short-term it looks weak, long btc', 'long']] as const) {
    const said = await d.tool('chart_second_look', { idea })
    expect([idea, /^Second look at: .* \(\w+, (long|short)\)\./m.exec(said)?.[1]?.toLowerCase() ?? null, said]).toEqual([idea, side, said])
  }
})

test('a maker fee sets nothing, for a test fills at once; the line below shows the fee that is paid', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  for (const [line, step] of [['maker 0.01', '/lab-fee'], ['0.01 maker', '/lab-fee'], ['btc maker 0.01', '/lab-fee btc'], ['binance maker 0.02', '/lab-fee binance'], ['btc kraken maker 0.1%', '/lab-fee btc kraken'], ['gold maker 0.001', '/lab-fee gold'], ['foozle maker 0.01', '/lab-fee'], ['my maker fee is 0.01', '/lab-fee'], ['maker = 0.01', '/lab-fee']] as const) {
    const said = await d.cmd('lab-fee', line)
    expect([line, said, next(said)]).toEqual([line, expect.stringMatching(/taker fee, so a maker fee sets nothing/), step])
    expect([line, d.store.get('fees')]).toEqual([line, undefined])
  }
  for (const [line, fees] of [['maker 0.01 taker 0.04', { tier: 0.04, coins: {} }], ['0.03 taker 0.01 maker', { tier: 0.03, coins: {} }], ['taker 0.045', { tier: 0.045, coins: {} }], ['btc maker 0.01 taker 0.02', { coins: { BTC: 0.02 } }], ['maker/taker 0.02 0.05', { tier: 0.05, coins: {} }], ['btc maker/taker 0.02/0.05', { coins: { BTC: 0.05 } }]] as const) {
    await d.cmd('lab-fee', 'reset')
    await d.cmd('lab-fee', line)
    expect([line, d.store.get('fees')]).toEqual([line, expect.objectContaining(fees)])
  }
  await d.cmd('lab-fee', 'reset')
  await d.tool('chart', { fees: 'maker 0.01' })
  expect(d.store.get('fees')).toBeUndefined()
})

test('a fee of the member\'s own stays when a maker fee is said, also after the line below: for all coins, a coin, a broker, and from the chart tool', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  for (const line of ['0.02', 'btc 0.01', 'kraken 0.26', 'eth kraken 0.2']) await d.cmd('lab-fee', line)
  const own = { tier: 0.02, coins: { BTC: 0.01, kraken: 0.26, 'kraken:ETH/USD': 0.2 } }
  expect(d.store.get('fees')).toEqual(own)
  for (const [line, step] of [['maker 0.015', ''], ['btc maker 0.005', ' btc'], ['kraken maker 0.16', ' kraken'], ['eth kraken 0.1 maker', ' eth kraken'], ['doge maker 0.01', ' doge'], ['coinbase maker 0.4', ' coinbase'], ['0.02 0.05', ''], ['spot 0.1 perp 0.05', '']] as const) {
    for (const say of [() => d.cmd('lab-fee', line), () => d.tool('chart', { fees: line })]) {
      const said = await say()
      expect([line, /^Next: (.*)$/m.exec(said)?.[1]]).toEqual([line, `/lab-fee${step}`])
      const shown = await d.type(`/lab-fee${step}`)
      expect([line, shown, d.store.get('fees')]).toEqual([line, expect.stringMatching(step === '' ? /^Fees the tests use/ : /^Tests on /), own])
    }
  }
})

test('everyday words around a fee are read, and none is taken for a coin', LONG, async ($, on) => {
  const d = await desk($, on, { coins: { SEI: 0.3, CAKE: 2.5, COST: 3 } })
  await d.cmd('lab-chart', 'btc 1h')
  for (const [line, fees] of [['set 0.02', { tier: 0.02, coins: {} }], ['make it 0.02', { tier: 0.02, coins: {} }], ['my fee is 0.02', { tier: 0.02, coins: {} }], ['set btc to 0.02', { coins: { BTC: 0.02 } }], ['btc = 0.02', { coins: { BTC: 0.02 } }], ['set kraken to 0.3', { coins: { kraken: 0.3 } }], ['hyperliquid:btc 0.02', { coins: { BTC: 0.02 } }]] as const) {
    await d.cmd('lab-fee', 'reset')
    const said = await d.cmd('lab-fee', line)
    expect([line, said, d.store.get('fees')]).toEqual([line, said, fees])
  }
  await d.cmd('lab-fee', 'reset')
  for (const line of ['post only 0.01', 'set', 'make', 'foozle 0.02']) expect([line, next(await d.cmd('lab-fee', line)), d.store.get('fees')]).toEqual([line, '/lab-fee', undefined])
})

test('a broker closed to the country is spoken of the same way everywhere, and nobody is told to wait for it', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc binance 1h')
  d.b.how.binance = { status: 451, text: '{"code":0,"msg":"Service unavailable from a restricted location"}' }
  await d.wait(120_000)
  const wrong: string[] = []
  for (const line of ['/lab-chart btc binance 1h', '/lab-chart eth binance 1h', '/lab-scan rsi < 99', '/lab-scan rsi < 99 on binance', '/lab-scan btc binance rsi < 99', '/lab-test btc binance rsi < 45 hold 5', '/lab-after btc binance rsi < 45', '/lab-like btc binance', '/lab-alert eth binance above 9000', '/lab-chart compare eth binance', '/lab-watch eth binance']) {
    const said = await d.type(line)
    if (!/Binance refuses requests from here/.test(said)) wrong.push(`${line} => ${said.slice(0, 220)}`)
    if (/in a (?:minute|moment)|country|so there is no chart[^]*older ones/i.test(said)) wrong.push(`${line} says ${said.slice(0, 260)}`)
  }
  expect(wrong).toEqual([])
})
