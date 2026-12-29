import { expect, test } from 'claude-code/testing'
import { OWN, followAll } from './fixtures-follow'
import { LONG, desk } from './fixtures-pa'

/** Coins whose names lie one letter beside everyday words: SEI (set), LIT (list), AAVE (save), TAO (too), CAKE (make). */
const NEAR = { coins: { SEI: 0.3, LIT: 1.4, AAVE: 180, TAO: 400, CAKE: 2.5, NEO: 9, ENS: 20, ALT: 0.09, MOVE: 0.3, COST: 3, BOT: 1 } }
/** Two things in one fee line, one of them "reset": nothing goes, and the line below names what was said. */
const TAKEN = [
  'reset maker 0.01', 'maker 0.01 off', 'default maker 0.015', 'off 0.02 0.03', 'reset btc maker 0.01', 'btc maker 0.01 reset', 'btc maker reset 0.01', 'reset btc 0.02 eth 0.03', 'btc off 0.02 0.03', 'kraken reset maker 0.16', 'reset kraken 0.2 coinbase 0.5',
  'reset my maker fee to 0.01', 'set default maker 0.01', 'make btc default maker 0.01', 'btc maker 0.01 eth +0.02', 'btc +0.02 maker 0.01', 'kraken 0.25 coinbase 0.5', '0.25 kraken 0.5 coinbase', 'kraken 0.25 btc 0.05', 'binance 0.05 bybit 0.06', 'btc kraken 0.2 eth coinbase 0.3', 'sp500 0.02 gold 0.03',
]
/** The line below an answer, typed as printed with the member's own things saved: it runs, and it takes nothing nobody named. */
const run = async (d: Awaited<ReturnType<typeof desk>>, lines: readonly string[], own: readonly string[] = OWN) => {
  const at = () => [...d.files].find(([k]) => /rules/i.test(k))
  const got = await followAll({
    type: l => (l.startsWith('T ') ? d.tool('chart', JSON.parse(l.slice(2)) as Record<string, unknown>) : d.type(l)),
    get: k => d.store.get(k),
    rules: () => at()?.[1] ?? String(d.store.get('myRules') ?? ''),
    rulesBack: text => void (at() ? d.files.set(at()?.[0] ?? '', text) : d.store.set('myRules', text)),
  }, lines, own)
  expect(got.wrong).toEqual([])
  expect(got.followed >= lines.length * 0.8).toBe(true)
}

test('the line below an answer about a fee leaves every fee that was set', LONG, async ($, on) => {
  await run(await desk($, on, NEAR), [
    'maker 0.01', '0.01 maker', 'btc maker 0.01', 'kraken 0.16 maker', 'binance maker 0.02', 'btc kraken maker 0.16', 'gold maker 0.01', 'my maker fee is 0.01', 'maker = 0.01', 'maker/taker 0.02 0.05', 'foozle maker 0.01',
    'set 0.02', 'set btc 0.02', 'set kraken to 0.3', 'make it 0.02', 'use 0.02', 'post only 0.01', '0.2 both sides', '0.1 round trip', '45', 'btc 45', '0', '-0.01', 'btc 0.02 eth 0.03', 'spot 0.1 perp 0.05', 'foozle 0.02', 'btc', 'kraken', '', 'help',
    ...TAKEN,
  ].map(x => `/lab-fee ${x}`.trim()).concat(['T {"fees":"btc maker 0.01"}', 'T {"fees":"maker 0.01"}', 'T {"fees":"kraken maker 0.16"}']))
})

test('the same about fees on a Kraken chart with an own fee for its coin', LONG, async ($, on) => {
  await run(await desk($, on, NEAR), TAKEN.map(x => `/lab-fee ${x}`).concat(['T {"fees":"maker 0.01 off"}', 'T {"fees":"kraken 0.25 coinbase 0.5"}']), ['/lab-chart btc kraken 1h', ...OWN.filter(l => !/^\/lab-chart /.test(l)), '/lab-fee btc 0.12'])
})

test('the line below an answer about the watchlist leaves every coin that was there', LONG, async ($, on) => {
  await run(await desk($, on, NEAR), [
    'show me btc', 'i want doge', 'put doge in', 'doge too', 'add doge to my list', 'add doge to the list', 'set list btc eth', 'new list btc eth', 'replace sol with doge', 'btc -eth', 'btc usdt', '1. btc 2. eth',
    'take off sol', 'take sol off', 'sol off', 'off sol', 'hide sol', 'clear sol', 'kick sol', 'help', 'save', 'save btc eth', 'btc first', 'all', 'foo', 'btc foo', 'ad doge', 'remvoe sol', 'delte sol', 'remove doge', 'undo', 'list',
  ].map(x => `/lab-watch ${x}`).concat(['T {"watchlist":"KEEP btc"}', 'T {"watchlist":"replace sol with doge"}']))
})

test('the line below an answer about the rules saves no words about a rule as one', LONG, async ($, on) => {
  await run(await desk($, on, NEAR), [
    'undo 2', 'edit 2', 'edit 2 risk 2% a trade', 'edit rule 2 max 5 trades', 'change 2 to risk 2%', 'replace 2 with risk 2%', 'rule 2', '2', '#2', 'remove 1 and 2', 'remove 1-2', 'remove #1, #2', 'remove rule one', 'remove the first', 'remove last',
    'del 1', 'drop 1', 'drop rule 1', 'erase 1', 'take off 1', 'off 1', 'move 1 to 3', '# a comment', 'remove 9', 'help', 'max 5 trades a day', 'clear all my longs before the news', 'stop for the day after 2 losses', '',
  ].map(x => `/lab-rules ${x}`.trim()).concat(['T {"rules":"remove 1 and 2"}', 'T {"rules":"edit 2 risk 2%"}']))
})

test('the line below an answer about alerts, drawings and the rest saves no number nobody said', LONG, async ($, on) => {
  await run(await desk($, on, NEAR), [
    '/lab-alert', '/lab-alert list', '/lab-alert help', '/lab-alert btc drops 100%', '/lab-alert btc 150%', '/lab-alert undo', '/lab-alert btc', '/lab-alert foozle 5', '/lab-alert btc rsi',
    '/lab-mark', '/lab-mark list', '/lab-mark help', '/lab-mark undo', '/lab-mark btc/eur 48000', '/lab-mark remove foo', '/lab-mark hello',
    '/lab-ind help', '/lab-ind load', '/lab-ind load foozle', '/lab-ind layouts', '/lab-trades help', '/lab-chart help', '/lab-scan help', '/lab-tv help',
    '/lab-test rsi < 45 stop 2 atr(14)', '/lab-test rsi < 45 stop 1.5 atr take 3 atr', '/lab-test rsi < 45 trailing stop 2 atr', '/lab-test rsi < 45 hold 10 stop 2 atr 14', '/lab-test rsi < 45 hold 10, stop 2 atr',
  ])
})

test('the same with every list full: six coins, six indicators, twelve drawings and ten alerts', LONG, async ($, on) => {
  const full = [
    ...OWN.filter(l => !/^\/lab-(?:watch|mark|alert|ind) /.test(l)), '/lab-watch btc eth sol hype gold nvda', ...Array.from({ length: 12 }, (_, i) => `/lab-mark ${94000 + 100 * i} m${i}`),
    ...Array.from({ length: 10 }, (_, i) => `/lab-alert btc ${105000 + 100 * i}`), '/lab-ind ema 50, ema 100, sma 200, bb, rsi, macd', '/lab-ind save swing',
  ]
  await run(await desk($, on, NEAR), [
    '/lab-watch add tesla stock', '/lab-watch add nosuch, doge', '/lab-watch add dgoe', '/lab-watch add doge', '/lab-watch doge', '/lab-watch rmove sol', '/lab-watch list', '/lab-mark undo', '/lab-mark 95500 new one', '/lab-mark 9550 far', '/lab-mark list',
    '/lab-alert btc 111000', '/lab-alert btc drops 100%', '/lab-alert undo', '/lab-ind trend', '/lab-ind sma 20', '/lab-ind foo', '/lab-ind load foo', '/lab-ind layouts', '/lab-ind undo', '/lab-ind', '/lab-ind what adx', '/lab-ind help', '/lab-chart compare off', '/lab-chart fit', '/lab-chart eth', '/lab-scan rsi < 1',
  ], full)
})
