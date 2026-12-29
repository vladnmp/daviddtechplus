// 1.5.12, where its parts meet: words one part taught a command and another part's brokers, coins by the thousand and next steps read.
import { expect, test } from 'claude-code/testing'

import { RELEASES } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import { brokerWords } from '../hooks/venues'
import { nextProblem } from './fixtures-next'
import { desk as small } from './fixtures-br'
import { LONG, desk } from './fixtures-pa'
import type { Pa } from './fixtures-pa'

const watched = (d: Pa) => d.store.get('watch')
const next = (said: string) => said.split('\n').findLast(l => l.startsWith('Next: '))?.slice(6) ?? ''

test('a watchlist step that names brokers: each belongs to the coin before it, whatever verb opens the line', LONG, async ($, on) => {
  const read = (s: string) => brokerWords(s).asked.map(a => `${a.id}:${a.coin}`).join(' ')
  for (const verb of ['add', 'remove', 'set', 'only']) expect([verb, read(`${verb} btc kraken eth`)]).toEqual([verb, 'kraken:btc'])
  const d = await desk($, on)
  await d.type('/lab-chart btc 1h')
  await d.type('/lab-watch sol doge')
  await d.type('/lab-watch add btc kraken eth')
  expect(watched(d)).toEqual(['SOL', 'DOGE', 'kraken:BTC/USD', 'ETH'])
  await d.type('/lab-watch remove btc kraken')
  expect(watched(d)).toEqual(['SOL', 'DOGE', 'ETH'])
  // Signs are the same two verbs, typed and in the tool's field.
  await d.type('/lab-watch +xrp kraken -eth')
  expect(watched(d)).toEqual(['SOL', 'DOGE', 'kraken:XRP/USD'])
  await d.tool('chart', { watchlist: '+eth -doge' })
  expect(watched(d)).toEqual(['SOL', 'kraken:XRP/USD', 'ETH'])
})

test('a list that reads in two ways changes nothing, and its next line, typed as printed, is the clear one', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-watch sol')
  const said = await d.type('/lab-watch add btc eth kraken xrp')
  expect(watched(d)).toEqual(['SOL'])
  // Tab offers the whole line, commas and all: they say which coin is at which broker.
  expect(nextProblem(said)).toBe('')
  expect(nextSuggestion(said)).toBe('/lab-watch add btc, eth kraken, xrp')
  await d.type(next(said))
  expect(watched(d)).toEqual(['SOL', 'BTC', 'kraken:ETH/USD', 'XRP'])
})

test('on a chart of a broker that keeps silent: a coin stays its coin, a word nobody could look up changes nothing', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart btc kraken 1h')
  await d.type('/lab-watch btc')
  expect(watched(d)).toEqual(['kraken:BTC/USD'])
  d.b.how.kraken = { status: 503, text: '' }
  const said = await d.type('/lab-watch add thinkk')
  expect(said).toMatch(/^Kraken does not answer just now, so thinkk could not be looked up; the watchlist stays as it was\./)
  expect(said).not.toMatch(/No coin called/)
  expect(watched(d)).toEqual(['kraken:BTC/USD'])
  expect(await d.type(next(said))).toMatch(/^Your watchlist: BTC\/USD Kraken/)
  expect(await d.type('/lab-watch add sol')).toMatch(/Kraken does not answer just now: .*SOL\/USD/)
  expect(watched(d)).toEqual(['kraken:BTC/USD', 'kraken:SOL/USD'])
  await d.type('/lab-watch remove btc')
  expect(watched(d)).toEqual(['kraken:SOL/USD'])
})

test('a typo typed for the chart while its broker keeps silent leaves the chart as it is; a coin opens there and waits', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart btc kraken 1h')
  d.b.how.kraken = { status: 503, text: '' }
  const chartNow = async () => /^Chart: (.+?), /m.exec(await d.tool('chart_read', {}))?.[1]
  const said = await d.type('/lab-chart etherum 4h')
  expect(said).toMatch(/^Kraken does not answer just now, so etherum could not be looked up; the chart stays as it is\./)
  expect(await d.tool('chart', { coin: 'etherum' })).toMatch(/^Kraken does not answer just now, so etherum could not be looked up: it was not opened, and nothing on the chart was changed\./)
  expect(await chartNow()).toBe('BTC/USD Kraken 1h')
  expect(await d.type('/lab-chart sol 4h')).toMatch(/^SOL\/USD Kraken 4h chart open/)
  await d.type(next(said))
  expect(await chartNow()).toBe('BTC 4h')
})

test('the same on a chart of a coin Hyperliquid does not have: the next line opens one it has', LONG, async ($, on) => {
  const d = await small($, on)
  expect(await d.cmd('lab-chart', 'xrp kraken 1h')).toMatch(/^XRP\/USD Kraken 1h chart open/)
  d.b.how.kraken = { status: 503, text: '' }
  const said = await d.cmd('lab-chart', 'etherum')
  expect(said).toMatch(/could not be looked up/)
  expect(await d.cmd('lab-chart', next(said).replace('/lab-chart ', ''))).toMatch(/^BTC 1h chart open/)
})

test('on a chart of another broker the line below a refused alert shows the alerts and sets none nobody asked for', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart btc kraken 1h')
  for (const typed of ['/lab-alert zzzz hyperliquid above 5', '/lab-alert btc kraken above 5 or eth on coinbase and kraken']) {
    const said = await d.type(typed)
    expect([typed, said, next(said)]).toEqual([typed, expect.stringMatching(/so no(?:ne| alert) was set/), '/lab-alert list'])
    expect([typed, await d.type(next(said))]).toEqual([typed, expect.stringMatching(/^No alerts set\./)])
  }
})

test('two alerts in one call, one on a coin counted by the thousand: the answer never says that none was set', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart btc 1h')
  const said = await d.tool('chart', { alerts: [{ price: 90000 }, { coin: 'pepe', price: 0.00002 }] })
  expect(said).toMatch(/^Alert set: BTC below 90,000\./)
  expect(said).toMatch(/So no kPEPE alert was set; give the price of one kPEPE\./)
  expect(said).toMatch(/Alerts waiting: 1\) BTC below 90,000\./)
  // Its dollar pair is one PEPE too: the price is asked for again, by the thousand.
  const typed = await d.type('/lab-alert PEPE/USDT above 0.00002')
  expect(typed).toMatch(/no alert was set/)
  expect(await d.type(next(typed))).toMatch(/^Alert set: kPEPE above 0\.02/)
})

test('the entry of 1.5.12: its lines are short, in plain words, and each line it tells a member to type does what it says', LONG, async ($, on) => {
  const entry = RELEASES.find(r => r.v === '1.5.12')
  const lines = [entry?.line ?? '', ...(entry?.more ?? [])]
  for (const l of lines) {
    expect(l.length).toBeLessThanOrEqual(300)
    expect(l).not.toMatch(/\b(?:buy|sell|signals?|targets?|edge|expected move|first|only|sealed)\b/i)
  }
  expect(lines.some(l => l.startsWith('New since 1.5.7: your tries on all timeframes of a coin count together'))).toBe(true)
  const said = lines.join(' ')
  const d = await desk($, on)
  const says = async (words: string, typed: string, answer: RegExp) => {
    expect(said).toContain(words)
    expect([typed, await d.type(typed)]).toEqual([typed, expect.stringMatching(answer)])
  }
  expect(await d.type(entry?.tryIt ?? '')).toMatch(/^BTC 4h chart open/)
  await says('btc drops 2 percent', '/lab-alert btc drops 2 percent', /^Alert set: BTC below 95,181 \(2% under 97,123\)/)
  await says('stop 1 percent', '/lab-mark plan long 97000 stop 1 percent take 99000', /^Plan drawn on BTC: long from 97,000\. Stop 96,030, 1\.0% below\./)
  await says('48k to 49k', '/lab-mark 48k to 49k', /^Drew zone 48,000–49,000 on BTC/)
  await says('/lab-watch add doge', '/lab-watch add doge', /^Watchlist above the prompt: BTC, ETH, SOL, HYPE, DOGE /)
  await says('remove doge', '/lab-watch remove doge', /^Watchlist above the prompt: BTC, ETH, SOL, HYPE /)
  await says('a typo changes nothing', '/lab-watch btc eht', /the watchlist stays as it was/)
  await says('"btc kraken, eth coinbase" is each coin at its own broker', '/lab-watch btc kraken, eth coinbase', /^Watchlist above the prompt: BTC\/USD Kraken, ETH\/USD Coinbase \(/)
  await says('"btc, eth kraken" is both at Kraken', '/lab-watch btc, eth kraken', /^Watchlist above the prompt: BTC\/USD Kraken, ETH\/USD Kraken \(/)
  await says('/lab-mark remove 1', '/lab-mark remove 1', /^Taken off BTC: /)
  await d.type('/lab-mark clear')
  await says('/lab-chart undo', '/lab-chart undo', /back on BTC/)
})
