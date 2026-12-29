import { expect, test } from 'claude-code/testing'
import { mountAt, svgOf } from './fixtures-d'
import { LONG, desk } from './fixtures-pa'

/** The Next lines of the last round before 1.5.12: a member's own words stay whole, a refused line is not offered again, and what is offered runs. */
const MORE = { xyz: { COIN: 210, TSLA: 260, NOW: 890 } }
const next = (said: string) => /\nNext: (.*)$/.exec(said)?.[1] ?? ''

/** Rules with every word the desk once cut a line at. */
const VERBS = 'opens paints lists says puts picks changes removes hides jumps goes checks stops makes draws shows adds saves loads turns sets finds runs gives scores again brings'.split(' ')
const RULES = [
  'never trade again after 2 losses', 'no longs when the trend turns down', 'only long if the 4h shows higher lows', 'out when price runs away, then wait', 'only trade when volume picks up', 'two losses, then stop for the day',
  'half size after a loss, or ask a friend', 'out at the stop, no moving it.', 'no trade before 14:00; none after 20:00', 'stop after 2 losses', 'clear head only', 'off the desk by 22:00', 'risk 1% a trade: never more', 'no trade (none at all) on Sundays',
  ...VERBS.map(v => `out when the chart ${v} a new low, then wait`), ...VERBS.map(v => `price ${v}`),
]

test("a member's own rule is printed back whole, and the line printed saves it letter for letter", LONG, async ($, on) => {
  const tips: string[] = []
  on('prompt.suggest', (_, e) => { tips.push(e.text); return { isShown: true } })
  const d = await desk($, on, MORE)
  const wrong: string[] = []
  const saved = () => String(d.store.get('myRules') ?? '')
  for (const rule of RULES) {
    tips.length = 0
    const line = next(await d.cmd('lab-rules', rule))
    if (line !== `/lab-rules add ${rule}`) wrong.push(`${rule} => ${line}`)
    if (tips.some(t => t !== line)) wrong.push(`${rule}: Tab gives ${tips.join(' | ')}`)
    await d.type(line)
    if (!saved().split('\n').includes(`- ${rule}`)) wrong.push(`${rule}: saved as ${saved().split('\n').at(-2)}`)
  }
  // The rules could not be written: the same line once more, whole.
  expect(wrong).toEqual([])
  for (const word of ['edit', 'open', 'show', 'undo', 'show my rules', 'edit rules', 'remove 1', 'clear', 'delete never trade again']) expect([word, next(await d.cmd('lab-rules', word))]).not.toEqual([word, expect.stringMatching(/ add /)])
})

test('a test, a second look and a drawing said again keep the words of the member', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const [name, args, want] of [
    ['lab-alert', 'when it goes up and then runs over the wall', 'when it goes up and then runs over the wall'], ['lab-test', 'when price turns down, then wait', 'when price turns down, then wait'],
    ['lab-mark', 'draw me a line where it stops again', 'draw me a line where it stops again'],
  ] as const) {
    const said = await d.cmd(name, args)
    if (!next(said).includes(want)) wrong.push(`${name} ${args} => ${next(said)}`)
  }
  expect(wrong).toEqual([])
})

test('every Next line is a command alone or a question: nothing of the desk stands behind it', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  const wrong: string[] = []
  for (const line of ['/lab-chart btc 1h', '/lab-fee', '/lab-fee 0.035', '/lab-fee btc 0.03', '/lab-fee btc reset', '/lab-fee reset', '/lab-fee kraken 0.3', '/lab-fee foo 0.1', '/lab-fee 5', '/lab-ind what trend', '/lab-ind what ema 50', '/lab-ind ema 50', '/lab-ind clear', '/lab-ind undo', '/lab-mark 98000 roof', '/lab-mark remove 1', '/lab-mark undo', '/lab-mark list', '/lab-alert btc above 120000', '/lab-alert list', '/lab-alert clear', '/lab-alert undo', '/lab-scan now', '/lab-scan rsi < 99', '/lab-scan rsi < 1', '/lab-tv', '/lab-tv list', '/lab-tv score', '/lab-trades', '/lab-trades review', '/lab-trades week', '/lab-trades open', '/lab-rules', '/lab-rules add no trade at night', '/lab-second-look long BTC here', '/lab-workshop', '/lab-workshop list', '/lab-workshop check', '/lab-like', '/lab-after rsi < 45', '/lab-watch list', '/lab-chart reset', '/lab-chart close', '/lab', '/lab help', '/lab new', '/lab tour', '/lab tour off']) {
    const said = await d.type(line)
    for (const l of said.split('\n').filter(x => x.startsWith('Next: ')))
      if (!/^Next: (?:ask Claude "[^"]+"|\/lab[a-z-]*(?: .*)?)$/.test(l) || new RegExp(`^Next: /.*\\s(?:${VERBS.join('|')})\\b|[.,;]$`).test(l)) wrong.push(`${line} => ${l}`)
  }
  expect(wrong).toEqual([])
})

test('a near name is offered only for a coin, never for a word of the commands or a time, nor one no longer traded, and what it offers runs', LONG, async ($, on) => {
  const d = await desk($, on, { ...MORE, gone: ['MATIC', 'BLAST', 'ONDO'] })
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const line of ['/lab-chart magic', '/lab-chart last week', '/lab-chart last', '/lab-chart yesterday', '/lab-fee undo', '/lab-fee last', '/lab-chart show', '/lab-chart week', '/lab-chart clear', '/lab-chart slo please thanks']) {
    const said = await d.type(line)
    if (/Nearest name here/.test(said)) wrong.push(`${line} => ${said}`)
    if (`/${next(said).replace(/^\//, '')}`.toLowerCase() === line.toLowerCase()) wrong.push(`${line} offers itself`)
    const after = next(said).startsWith('/') ? await d.type(next(said)) : ''
    if (/No (?:Hyperliquid )?perp|not (?:know|understand)|takes a coin/.test(after)) wrong.push(`${line} => ${next(said)} => ${after}`)
  }
  for (const [line, want] of [['/lab-chart slo', '/lab-chart SOL'], ['/lab-chart etherum 4h', '/lab-chart ETH 4h'], ['/lab-fee slo 0.03', '/lab-fee SOL 0.03']] as const) if (next(await d.type(line)).toLowerCase() !== want.toLowerCase()) wrong.push(`${line} no more offers ${want}`)
  expect(wrong).toEqual([])
})

test('two fees in one line, a clear that is not understood, a broker said to /lab: the line offered works', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  const two = await d.cmd('lab-fee', 'eth 0.02 sol 0.03')
  expect(two).toMatch(/nothing was changed\.\nNext: \/lab-fee eth 0\.02$/)
  expect(d.store.get('fees')).toBeUndefined()
  expect(await d.type(next(two))).toContain("ETH's fee is set: 0.02%")
  expect(next(await d.cmd('lab-alert', 'clear btc'))).toBe('/lab-alert list')
  expect(next(await d.cmd('lab-mark', 'clear all of the lines please'))).toBe('/lab-mark list')
  for (const [line, opens] of [['kraken', 'BTC/USD Kraken'], ['btc eur kraken', 'BTC/EUR Kraken'], ['eth on kraken 4h', 'ETH/USD Kraken 4h'], ['sol/eur kraken', 'SOL/EUR Kraken']] as const) {
    await d.cmd('lab-chart', 'btc hyperliquid 1h')
    expect([line, await d.type(next(await d.cmd('lab', line)))]).toEqual([line, expect.stringMatching(new RegExp(`^${opens}`))])
  }
})

test('the money and the broker of the member stay: BTC EUR Kraken is the euro pair, and beside a chart at a broker the next one is there too', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  expect(await d.cmd('lab-chart', 'btc eur kraken')).toMatch(/^BTC\/EUR Kraken 1h chart open/)
  await d.cmd('lab-chart', 'btc hyperliquid 1h')
  await d.cmd('lab-watch', 'btc eth sol')
  const wrong: string[] = []
  for (const [chart, tip, opens] of [['sol kraken', '/lab-chart ETH kraken 15m', 'ETH/USD Kraken 15m'], ['eth kraken', '/lab-chart BTC kraken 15m', 'BTC/USD Kraken 15m'], ['btc/eur kraken', '/lab-chart ETH/EUR kraken 15m', 'ETH/EUR Kraken 15m'], ['btc binance', '/lab-chart ETH binance 15m', 'ETH/USDT Binance 15m'], ['btc hyperliquid', '/lab-chart ETH 15m', 'ETH 15m']] as const) {
    const said = await d.cmd('lab-chart', chart)
    if (next(said) !== tip) wrong.push(`${chart} => ${next(said)}`)
    if (!(await d.type(next(said))).startsWith(opens)) wrong.push(`${chart}: ${next(said)} opens another`)
  }
  expect(wrong).toEqual([])
})

test('a stock whose name is an everyday word is printed so that it opens', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  const wrong: string[] = []
  for (const coin of ['NOW', 'COIN']) {
    await d.cmd('lab-chart', 'btc 1h')
    const said = await d.cmd('lab-watch', `${coin} btc`)
    const opened = await d.type(next(said))
    if (!opened.startsWith(`${coin} 1h chart open`)) wrong.push(`${next(said)} => ${opened.slice(0, 100)}`)
  }
  expect(wrong).toEqual([])
})

test('a list with a word that is no coin: the line below puts its new coins beside those that are there, and never the words said around them', LONG, async ($, on) => {
  const d = await desk($, on, { xyz: { ...MORE.xyz, ME: 4, MOVE: 5, BE: 90 } })
  await d.cmd('lab-watch', 'btc eth sol')
  const wrong: string[] = []
  for (const [typed, tip] of [
    ['show me btc', '/lab-watch list'],
    ['btc eth for now', '/lab-watch list'],
    ['btc link to be safe', '/lab-watch add LINK'],
    ['add doge for me', '/lab-watch add DOGE'],
    ['btc NOW BE foozle', '/lab-watch add NOW BE'],
    ['show me foozle', '/lab-watch list'],
    ['btc, eth, -sol', '/lab-watch list'],
    // Named as a new list where it is one, for the member to type.
    ['btc eth lnik', '/lab-watch add LINK'],
    // One that holds every coin that is there takes nothing away.
    ['btc eth sol lnik', '/lab-watch btc eth sol LINK'],
  ] as const) {
    const said = await d.cmd('lab-watch', typed)
    if (!said.includes('stays as it was: BTC, ETH, SOL') || next(said) !== tip) wrong.push(`${typed} => ${next(said)}`)
  }
  expect(await d.cmd('lab-watch', 'btc eth lnik')).toContain('stays as it was: BTC, ETH, SOL. /lab-watch BTC ETH LINK is a new list.')
  expect(wrong).toEqual([])
})

test('with no list of the member\'s own there is none to lose: the line below is the list as it was meant', LONG, async ($, on) => {
  const d = await desk($, on)
  for (const [typed, tip] of [['show me btc', '/lab-watch BTC'], ['btc eth for now', '/lab-watch BTC ETH'], ['btc lnik', '/lab-watch btc LINK']] as const) expect([typed, next(await d.cmd('lab-watch', typed))]).toEqual([typed, tip])
  expect(d.store.get('watch')).toBeUndefined()
})

test('prices with no candle in view: the typed answer gives the line that shows them again', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  const pane = await mountAt($, 'desktop', 110, 34)
  await svgOf(pane)
  const said = await d.cmd('lab-chart', 'prices 40000 to 41000')
  expect(said).toMatch(/so the chart looks empty\.\nNext: \/lab-chart fit$/)
  expect(await d.tool('chart', { view: 'prices 40000 to 41000' })).toContain('view "fit" shows them again')
  expect(await d.cmd('lab-chart', 'fit prices')).toMatch(/^The prices fit the candles in view/)
  await pane.unmount()
})

test('a list of coins behind "on" is the test across them, at their brokers', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  for (const [a, b] of [['rsi < 45 hold 5 on btc kraken, eth kraken', 'rsi < 45 hold 5 across btc kraken, eth kraken'], ['rsi < 45 hold 5 on btc, eth', 'rsi < 45 hold 5 across btc, eth'], ['rsi < 45 hold 5 on btc, eth and sol 4h', 'rsi < 45 hold 5 across btc, eth and sol 4h']] as const) {
    const said = await d.cmd('lab-test', a)
    expect(said).not.toMatch(/not part of a formula|out of place/)
    expect(said.split('\n')[0]).toBe((await d.cmd('lab-test', b)).split('\n')[0])
  }
})
