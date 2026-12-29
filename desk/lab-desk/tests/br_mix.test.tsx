// Alerts typed in every mix of opening words, name, verb, price and broker. One rule holds for all of them: an alert is set only on a
// coin that was named, at the broker that was named, or on the chart's coin when none was. Anything else is refused.
import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-br'

const OPEN = ['', 'when ', 'tell me when ', 'alert me if ', 'please ping me once ', 'the price of ', 'if ']
/** A name as typed, and how the desk writes that coin; null when there is no such coin. */
const NAMES: readonly [string, string | null][] = [['btc', 'BTC'], ['$SOL', 'SOL'], ['bitcoin', 'BTC'], ['shiba', null], ['gold', 'Gold'], ['s&p 500', 'S&P 500'], ['wif', null], ['', 'ETH']]
const VERBS = [' above ', ' hits ', ' ', ' goes below ', ' reaches ', ' > ', ' at ']
const TAILS = ['', ' breakout', ' or below 7', ' and tell me', ', retest']
const BROKER = ['', ' on kraken', ' on coinbase', ' on hyperliquid', ' at binance']
const HOW = [(s: string, b: string) => s + b, (s: string, b: string) => (b === '' ? s : `${b.trim()} ${s}`)]
/** Every n-th mix, so each run of the test sees all words beside many others. */
function mixes(skip: number, step: number): [string, string | null, string][] {
  const out: [string, string | null, string][] = []
  let i = 0
  for (const h of HOW) for (const b of BROKER) for (const t of TAILS) for (const v of VERBS) for (const [n, coin] of NAMES) for (const o of OPEN)
    if (i++ % step === skip) out.push([h(`${o}${n}${v}90000${t}`, b).replace(/\s+/g, ' ').trim(), coin, b.replace(/^ (?:on|at) /, '')])
  return out
}
const AT: Record<string, string> = { kraken: ' Kraken', coinbase: ' Coinbase', binance: ' Binance', hyperliquid: '' }
for (const [chart, home] of [['eth hyperliquid 1h', ''], ['eth kraken 1h', ' Kraken']] as const)
  for (const part of [0, 1, 2, 3])
    test(`alerts in many words on ${chart}, part ${part + 1}`, LONG, async ($, on) => {
      const d = await desk($, on)
      await d.cmd('lab-chart', chart)
      const wrong: string[] = []
      let set = 0
      for (const [words, coin, broker] of mixes(part * 41 + 3, 173)) {
        await d.cmd('lab-alert', 'clear')
        const said = await d.cmd('lab-alert', words)
        const list = (await d.cmd('lab-alert', 'list')).split('\n').filter(l => /^\d+\. /.test(l)).map(l => l.replace(/^\d+\. /, ''))
        if (list.length > 0) set++
        const isMarket = coin === 'Gold' || coin === 'S&P 500'
        const at = isMarket ? '' : broker === '' ? home : AT[broker]
        const want = coin === null ? null : isMarket ? coin : `${coin}${at === '' ? '' : at === ' Binance' ? '/USDT Binance' : `/USD${at}`}`
        const isRight = (l: string) => want !== null && !(isMarket && broker !== '' && broker !== 'hyperliquid') && (l.startsWith(`${want} above`) || l.startsWith(`${want} below`))
        // "alert set" for each one in the list, and nothing in the list when it is refused.
        // One that names a coin there is, or none, is set, unless the price is past already; "or below 7" after a verb is not read.
        const isKnown = want !== null && !(isMarket && broker !== '' && broker !== 'hyperliquid')
        if (list.length === 0 && isKnown && !/ or /.test(words) && !/^\S+(?: \S+){0,2} is already (?:above|below)/.test(said)) wrong.push(`${words} => ${said.slice(0, 120)}`)
        if (!list.every(isRight) || /^Alerts? set/.test(said) !== list.length > 0) wrong.push(`${words} => ${list.join(' | ') || said.slice(0, 120)}`)
      }
      expect(wrong).toEqual([])
      expect(set).toBeGreaterThan(12)
    })

/** Two alerts in one sentence, each coin with a broker beside it, or none: the second without one goes where the first is. */
const COINS: readonly [string, string][] = [['btc', 'BTC'], ['sol', 'SOL'], ['ETH', 'ETH']]
const BESIDE = ['', ' kraken', ' coinbase', ' on kraken', ' binance']
const full = (coin: string, at: string) => (at === '' ? coin : at === ' Binance' ? `${coin}/USDT Binance` : `${coin}/USD${at}`)
const brokerOf = (said: string) => ({ kraken: ' Kraken', coinbase: ' Coinbase', binance: ' Binance' })[said.replace(/^ (?:on )?/, '')] ?? null
for (const [chart, home] of [['doge hyperliquid 1h', ''], ['eth kraken 1h', ' Kraken']] as const)
  for (const part of [0, 1, 2])
    test(`two alerts in one sentence on ${chart}, part ${part + 1}`, LONG, async ($, on) => {
      const d = await desk($, on)
      await d.cmd('lab-chart', chart)
      const wrong: string[] = []
      let set = 0, i = 0
      for (const [a, A] of COINS) for (const [b, B] of COINS) for (const x of BESIDE) for (const y of BESIDE) for (const join of [' or ', ', ', ' and ']) for (const open of ['', 'tell me when ']) {
        if (i++ % 47 !== part * 13 + 1 || a === b) continue
        const words = `${open}${a}${x} above 900000${join}${b}${y} below 1`
        await d.cmd('lab-alert', 'clear')
        const said = await d.cmd('lab-alert', words)
        const list = (await d.cmd('lab-alert', 'list')).split('\n').filter(l => /^\d+\. /.test(l)).map(l => l.replace(/^\d+\. /, ''))
        if (list.length > 0) set++
        const at = brokerOf(x), then = brokerOf(y)
        // "btc above 9 or sol kraken below 1": one broker said, and it is said of both.
        const first = full(A, at ?? (then !== null ? then : home)), alone = full(A, at ?? home)
        const second = full(B, then ?? at ?? home)
        if (list.length > 0 && !(list.length === 2 && (list[0]?.startsWith(`${first} above`) || list[0]?.startsWith(`${alone} above`)) && list[1]?.startsWith(`${second} below`))) wrong.push(`${words} => ${list.join(' | ')}`)
        if (list.length === 0 && /^Alerts? set/.test(said)) wrong.push(`${words} => said set: ${said.slice(0, 100)}`)
        if (list.length === 0 && join === ' or ') wrong.push(`${words} => refused: ${said.slice(0, 140)}`)
      }
      expect(wrong).toEqual([])
      expect(set).toBeGreaterThan(3)
    })
