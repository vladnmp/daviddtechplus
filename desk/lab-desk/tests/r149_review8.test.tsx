// Review round 8 for 1.4.9: a coin slot next to an across list is a name ("net", "coin" there is the market); in an
// across list only now, be, net and cost close it as words ("across coin mstr hood" runs COIN); a word or a name no
// read knows leaves the markets wording and the Next lines as the names asked make them; in the second look only
// "coin" and "be" after long or short are words; /lab-fee "reset net" with an own fee on NET points to "net reset".
// No network.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { LOOK_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { BAND, NOW, XYZ_FIXTURE, candlesFixture, engine, typed } from './fixtures'

/** $.store, readable by the test. */
function world(on: On): { store: Map<string, unknown> } {
  const store = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.read', (_, e, next) => {
    if (e.path.replaceAll('\\', '/').startsWith('/data/')) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
  on('fs.write', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  return { store }
}

const settle = async ($: Engine) => {
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
}

const call = async ($: Engine, tool: string, input: Record<string, unknown>) => String((await $.tool.call({ tool, ...input } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string) => (await $.command.run(typed(command, args))).text ?? ''

/** The tries ledger's coins and intervals. */
const ledgerKeys = (store: Map<string, unknown>) => Object.keys((store.get('ledger') as Record<string, unknown> | undefined) ?? {})

/** The markets read with the crypto traders' stocks and the everyday-word tickers listed too, as the live read lists them. */
const LISTED = ['NOW', 'BE', 'NET', 'COST', 'COIN', 'MSTR', 'HOOD', 'TSLA', 'ARM', 'ICE', 'LITE', 'BIRD']
const withListed = () =>
  JSON.stringify([
    { ...XYZ_FIXTURE[0], universe: [...XYZ_FIXTURE[0].universe, ...LISTED.map(t => ({ name: `xyz:${t}`, szDecimals: 2, deployerFeeScale: '1.0', growthMode: 'enabled' }))] },
    [...XYZ_FIXTURE[1], ...LISTED.map(() => ({ funding: '0.00001', openInterest: '1000.0', markPx: '100.0', midPx: '100.0', prevDayPx: '99.0', dayNtlVlm: '1000000.0', oraclePx: '100.0' }))],
  ])

const words = (t: string) => t.split('\n').filter(l => /taken as the word/.test(l))

test('#1 test across with a coin named on its own: "net" (or "coin") there is the market, tested with the rest; the Next lines say it in capitals', { timeoutMs: 240_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withListed, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const tool = await call($, TEST_TOOL_NAME, { coin: 'net', coins: ['nvda', 'tsla'], enter: 'rsi < 30', hold: 5, mark: false })
  expect(tool).toMatch(/^Test across 3 markets on 1h: /)
  expect(tool).toContain("Each market's own fee a side (NET 0.009%, NVDA 0.009%, TSLA 0.009%: Hyperliquid's)")
  expect(words(tool)).toEqual([])
  const head = await run($, 'lab-test', 'net rsi < 30 hold 5 across nvda tsla')
  expect(head).toMatch(/^Test across 3 markets on 1h: /)
  expect(head).toContain('NET 0.009%')
  expect(words(head)).toEqual([])
  expect(await call($, TEST_TOOL_NAME, { coin: 'coin', coins: ['nvda', 'tsla'], enter: 'rsi < 30', hold: 5, mark: false })).toContain('COIN 0.009%')
  // The same word said again in the list: the slot names it, so it runs once, as the market.
  const twice = await call($, TEST_TOOL_NAME, { coin: 'net', coins: ['nvda', 'net'], enter: 'rsi < 30', hold: 5, mark: false })
  expect(twice).toMatch(/^Test across 2 markets on 1h: /)
  expect(twice).toContain('NET 0.009%')
  expect(ledgerKeys(store).sort()).toEqual(['xyz:COIN 1h', 'xyz:NET 1h', 'xyz:NVDA 1h', 'xyz:TSLA 1h'])
  // The Next lines name NET in capitals, so followed they run it again.
  const one = await call($, TEST_TOOL_NAME, { coin: 'net', coins: ['nvda'], enter: 'rsi < 30', hold: 5, mark: false })
  expect(one).toBe('Test: across takes 2 to 5 coins, all named after it.\nNext: /lab-test rsi < 30 hold 5 across NET nvda')
  const followed = await run($, 'lab-test', 'rsi < 30 hold 5 across NET nvda')
  expect(followed).toContain('NET 0.009%')
  expect(words(followed)).toEqual([])
  expect(await call($, TEST_TOOL_NAME, { coin: 'net', coins: ['btc', 'eth', 'sol', 'nvda', 'tsla'], enter: 'rsi < 30', hold: 5, mark: false })).toBe(
    'Test: across takes 2 to 5 coins, and NET named on its own makes 6.\nNext: /lab-test rsi < 30 hold 5 across NET BTC ETH SOL nvda',
  )
  await settle($)
})

test('#2 test across: an everyday ticker in a plain list of names (coin, arm, ice, lite, bird) is the market; only now, be, net and cost close a list as words', { timeoutMs: 240_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withListed, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const list = await run($, 'lab-test', 'rsi < 30 hold 5 across coin mstr hood')
  expect(list).toMatch(/^Test across 3 markets on 1h: /)
  expect(list).toContain("Each market's own fee a side (COIN 0.009%, MSTR 0.009%, HOOD 0.009%: Hyperliquid's)")
  expect(words(list)).toEqual([])
  const mixed = await run($, 'lab-test', 'rsi < 30 hold 5 across btc coin')
  expect(mixed).toMatch(/^Test across 2 coins on 1h: /)
  expect(mixed).toContain('(BTC 0.045%, COIN 0.009%')
  for (const coins of [['coin', 'mstr', 'hood'], 'coin, mstr']) {
    const t = await call($, TEST_TOOL_NAME, { enter: 'rsi < 30', hold: 5, coins, mark: false })
    expect(t).toContain('COIN 0.009%')
    expect(words(t)).toEqual([])
  }
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across Coin, MSTR and HOOD')).toContain('(COIN 0.009%, MSTR 0.009%, HOOD 0.009%')
  const four = await run($, 'lab-test', 'rsi < 30 hold 5 across arm ice lite bird')
  expect(four).toContain('(ARM 0.009%, ICE 0.009%, LITE 0.009%, BIRD 0.009%')
  // "cost" still closes a list as the word.
  const cost = await run($, 'lab-test', 'rsi < 30 hold 5 across coin cost')
  expect(cost).toContain('(COIN 0.009%')
  expect(words(cost)).toEqual(['· cost: taken as the word; COST in capitals is the market.'])
  expect(ledgerKeys(store).sort()).toEqual(['BTC 1h', 'xyz:ARM 1h', 'xyz:BIRD 1h', 'xyz:COIN 1h', 'xyz:HOOD 1h', 'xyz:ICE 1h', 'xyz:LITE 1h', 'xyz:MSTR 1h'])
  // #4 (c): a word or a name no read knows leaves the markets wording as the markets asked make it.
  for (const tail of ['now', 'for now']) {
    const t = await run($, 'lab-test', `rsi < 30 hold 5 across gold nvda ${tail}`)
    expect(t).toMatch(new RegExp(`^Test across ${tail === 'now' ? 3 : 4} markets on 1h: `))
    expect(t).toContain("Each market's own fee a side (Gold 0.09%, NVDA 0.009%: Hyperliquid's) and its real funding.")
    expect(t).not.toMatch(/\bcoins?\b/)
  }
  await settle($)
})

test('#4 test across with a word or a name no read knows: the too-few and the deep-on-markets Next lines name the markets asked, never BTC ETH SOL', { timeoutMs: 240_000 }, async ($, on) => {
  // Markets answer 100 candles on 4h: too few for a test.
  engine(on, { markets: true, xyzBody: withListed, candles: c => (c.startsWith('xyz:') ? candlesFixture(100) : candlesFixture(600)) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 4h')
  for (const tail of ['', ' now', ' for now']) {
    const t = await run($, 'lab-test', `rsi < 30 hold 5 across gold nvda${tail}`)
    expect(t).toMatch(/^Next: a shorter timeframe has more candles: \/lab-test rsi < 30 hold 5 across gold nvda on 1h\.$/m)
    expect(t).not.toMatch(/BTC ETH SOL/)
  }
  for (const tail of ['', ' now', ' for now']) {
    const t = await run($, 'lab-test', `rsi < 30 hold 5 across gold nvda${tail} deep`)
    expect(t).toMatch(/^Next: the same without deep runs on Hyperliquid's own candles: \/lab-test rsi < 30 hold 5 across gold nvda on 4h\.$/m)
    expect(t).not.toMatch(/BTC ETH SOL|Binance public API/)
  }
  // "coin" in a plain list is the market: the Next line says COIN, never "market" from the markets wording.
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 across coin mstr hood')).toMatch(/^Next: a shorter timeframe has more candles: \/lab-test rsi < 30 hold 5 across COIN mstr hood on 1h\.$/m)
  expect(ledgerKeys(store)).toEqual([])
  await settle($)
})

test('#2 test across with the markets read down: "coin" in a plain list is a market to wait for, and the Next line names it in capitals', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, isXyzDown: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const t = await run($, 'lab-test', 'rsi < 30 hold 5 across coin mstr hood')
  expect(t).toContain('· COIN: the markets read could not be had just now; ask again in a minute.')
  expect(t).toMatch(/^Next: in a minute, \/lab-test rsi < 30 hold 5 across COIN mstr hood on 1h\.$/m)
  expect(words(t)).toEqual([])
  expect(ledgerKeys(store)).toEqual([])
  await settle($)
})

test('#3 second look: "long arm here", "short ice here", "long net here", "long lite here", "long bird here" brief on the stock; "long coin here" stays on the chart coin', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withListed, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const cases: [string, string, string][] = [
    ['long arm here, it broke out', 'ARM', 'long'],
    ['short ice here', 'ICE', 'short'],
    ['long net here', 'NET', 'long'],
    ['long lite here', 'LITE', 'long'],
    ['long bird here', 'BIRD', 'long'],
  ]
  for (const [idea, coin, side] of cases) {
    const t = await call($, LOOK_TOOL_NAME, { idea })
    expect(t).toMatch(new RegExp(`^Second look at: ${idea} \\(${coin}, ${side}\\)\\.`, 'm'))
    expect(t).toMatch(new RegExp(`^· ${coin} 100\\.00, .*a US-listed stock or fund`, 'm'))
  }
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long coin here, it bounced off support' })).toMatch(/^Second look at: long coin here, it bounced off support \(BTC, long\)\./m)
  await settle($)
})

test('#3 second look with the markets read down: "long arm here" says ARM could not be checked, never a quiet brief on the chart coin', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, isXyzDown: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const t = await call($, LOOK_TOOL_NAME, { idea: 'long arm here, it broke out' })
  expect(t).toMatch(/^Second look at: long arm here, it broke out \(BTC, long\)\./m)
  expect(t).toContain("The markets read could not be had just now, so arm can't be checked and this brief is on BTC; ask again in a minute for arm.")
  await settle($)
})

test('#5 /lab-fee "reset net" with your own fee on NET: nothing changed, and the Next line ("net reset") takes it off', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, xyzBody: withListed, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await run($, 'lab-fee', 'net 0.02')).toMatch(/^NET's fee is set: 0\.02% a side/)
  const said = 'Nothing was changed: "net" after the reset reads as a word here (NET in capitals is the market).\nNext: /lab-fee net reset takes your own fee for NET off.'
  expect(await run($, 'lab-fee', 'reset net')).toBe(said)
  expect(await run($, 'lab-fee', 'off net')).toBe(said)
  expect((store.get('fees') as { coins: Record<string, number> }).coins).toEqual({ 'xyz:NET': 0.02 })
  // The Next line runs as said.
  expect(await run($, 'lab-fee', 'net reset')).toMatch(/^NET's own fee is gone\. /)
  expect((store.get('fees') as { coins: Record<string, number> }).coins).toEqual({})
  // With no own fee left: as round 7 said it.
  expect(await run($, 'lab-fee', 'reset net')).toBe('Nothing was changed: "net" after the reset reads as a word here (NET in capitals is the market).\nNext: /lab-fee shows the fees the tests use.')
  await settle($)
})
