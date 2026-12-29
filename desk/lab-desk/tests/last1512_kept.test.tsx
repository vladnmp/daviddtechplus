import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-pa'

type D = Awaited<ReturnType<typeof desk>>
const fees = (d: D) => JSON.stringify(d.store.get('fees') ?? null)
const alertsOf = (d: D) => ((d.store.get('alerts') as { coin?: string; price?: number }[] | undefined) ?? []).filter(a => typeof a.coin === 'string').map(a => `${a.coin} ${a.price}`)
const nextOf = (said: string) => /^Next: (.*)$/m.exec(said)?.[1] ?? ''

/** An answer that says nothing was changed has changed nothing: every own fee stands as it was. */
test('a fee line that answers "nothing was changed" leaves every fee that was set', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart btc 1h')
  const wrong: string[] = []
  const lines = [
    'reset maker 0.01', 'maker 0.01 off', 'default maker 0.015', 'reset btc maker 0.01', 'btc maker 0.01 reset', 'kraken reset maker 0.16', 'reset btc 0.02 eth 0.03', 'off 0.02 0.03', 'btc off 0.02 0.03', 'reset my maker fee to 0.01', 'set default maker 0.01', 'make btc default maker 0.01', 'eth maker 0.01 +0.02',
    'reset maker', 'maker reset', 'maker off', 'btc maker reset', 'kraken maker reset', 'reset the maker fee', 'maker default',
  ]
  for (const l of ['/lab-fee 0.03', '/lab-fee btc 0.12', '/lab-fee kraken 0.26']) await d.type(l)
  const was = fees(d)
  for (const line of lines) {
    const typed = await d.type(`/lab-fee ${line}`)
    if (!/nothing was changed/i.test(typed) || fees(d) !== was) wrong.push(`${line} | ${typed} | ${fees(d)}`)
    await d.type(nextOf(typed))
    if (fees(d) !== was) wrong.push(`${line} | the line below: ${nextOf(typed)} | ${fees(d)}`)
    const tool = await d.tool('chart', { fees: line })
    if (fees(d) !== was) wrong.push(`${line} | through the tool: ${tool} | ${fees(d)}`)
  }
  expect(wrong).toEqual([])
  // The words alone still do what they say.
  expect(await d.type('/lab-fee btc reset')).toContain("BTC's own fee is gone.")
  // A question takes nothing off: it shows the fee and the line that would.
  const kept = JSON.stringify(d.store.get('fees'))
  for (const line of ['reset kraken?', 'kraken reset?', 'btc off?', 'reset?', 'default ?']) {
    expect(await d.type(`/lab-fee ${line}`)).toMatch(/^(?:Tests on|Fees the tests use)/)
    expect(JSON.stringify(d.store.get('fees'))).toBe(kept)
  }
  expect(await d.type('/lab-fee reset kraken.')).toContain('Tests on Kraken pay')
  expect(fees(d)).toBe('{"tier":0.03,"coins":{}}')
  expect(await d.type('/lab-fee reset')).toContain('Your own fees are gone.')
  expect(fees(d)).toBe('null')
})

test('two brokers in one fee line: the line below names the broker that was said, not the coin of the chart', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart btc kraken 1h')
  await d.type('/lab-fee btc 0.12')
  const next: Record<string, string> = {}
  for (const line of ['kraken 0.25 coinbase 0.5', '0.25 kraken 0.5 coinbase', 'kraken 0.25 btc 0.05', 'binance 0.05 bybit 0.06', 'reset kraken 0.2 coinbase 0.5', 'btc kraken 0.2 eth coinbase 0.3', 'eth 0.02 sol 0.03']) next[line] = nextOf(await d.type(`/lab-fee ${line}`))
  expect(next).toEqual({
    'kraken 0.25 coinbase 0.5': '/lab-fee kraken 0.25',
    '0.25 kraken 0.5 coinbase': '/lab-fee kraken 0.25',
    'kraken 0.25 btc 0.05': '/lab-fee kraken 0.25',
    'binance 0.05 bybit 0.06': '/lab-fee binance 0.05',
    'reset kraken 0.2 coinbase 0.5': '/lab-fee kraken 0.2',
    'btc kraken 0.2 eth coinbase 0.3': '/lab-fee btc kraken 0.2',
    'eth 0.02 sol 0.03': '/lab-fee eth 0.02',
  })
  expect(JSON.parse(fees(d))).toEqual({ coins: { 'kraken:BTC/USD': 0.12 } })
  await d.type('/lab-fee kraken 0.25')
  expect(JSON.parse(fees(d))).toEqual({ coins: { 'kraken:BTC/USD': 0.12, kraken: 0.25 } })
})

test('alerts at Kraken stay when the line names Hyperliquid, and the other way round', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart btc kraken 1h')
  await d.type('/lab-alert btc 200000')
  await d.type('/lab-alert btc 210000')
  const was = alertsOf(d)
  for (const line of ['btc hyperliquid', 'hyperliquid', 'btc on hyperliquid', 'btc coinbase']) await d.type(`/lab-alert remove ${line}`)
  expect(await d.type('/lab-alert remove btc hyperliquid')).toContain('No alerts on BTC at Hyperliquid.')
  expect(await d.tool('chart', { remove_alerts: ['btc hyperliquid'] })).toContain('No alerts on BTC at Hyperliquid.')
  expect(alertsOf(d)).toEqual(was)
  await d.type('/lab-alert btc hyperliquid 300000')
  expect(alertsOf(d)).toContain('BTC 300000')
  await d.type('/lab-alert remove btc hyperliquid')
  expect(alertsOf(d)).toEqual(was)
  await d.type('/lab-alert btc hyperliquid 300000')
  await d.type('/lab-alert remove btc kraken')
  expect(alertsOf(d)).toEqual(['BTC 300000'])
})

test('a number in a note that counts something is no second price, with the name in front or behind', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart sol 1h')
  const at = Math.round(d.price('SOL') * 0.95)
  const notes = ['200 ema', '200ema', '100 day average', '52 week low', '90 day low', '28 nov', '61.8 fib', '50 percent', '20 period average', '3 touches']
  const out: string[] = []
  for (const note of notes) for (const line of [`support ${at} ${note}`, `${at} ${note}`]) {
    const said = (await d.type(`/lab-mark ${line}`)).split('\n')[0] ?? ''
    if (!said.startsWith(`Drew level ${at}`) || !said.includes(note)) out.push(`${line} | ${said}`)
    await d.type('/lab-mark clear')
  }
  expect(out).toEqual([])
  // Two prices stay a zone, named before or behind.
  for (const line of [`demand ${at} ${at + 4}`, `${at} ${at + 4} demand`, `demand ${at} ${at + 4} weekly`, `support ${at}-${at + 4}`]) expect(await d.type(`/lab-mark ${line}`)).toContain(`Drew zone ${at}`)
})

test('two prices typed as a zone stay a zone, whatever the note says', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart sol 1h')
  const [a, b] = [Math.round(d.price('SOL')) - 6, Math.round(d.price('SOL')) - 3]
  const out: string[] = []
  const notes = ['day range', 'week low', 'may low', 'fib zone', 'market low', 'marked', 'decent demand', 'decision area', 'novice', 'month high', 'weekly', 'average entry']
  const lines = notes.flatMap(n => [`${a} ${b} ${n}`, `demand ${a} ${b} ${n}`, `${a}.5 ${b}.5 ${n}`])
  for (const line of [...lines, `${a}-${b} day range`, `between ${a} and ${b} week low`, `${a} to ${b} week low`, `${a}-200 ema`, `${a} to 90 day low`, `demand ${a}-90 day low`]) {
    const said = (await d.type(`/lab-mark ${line}`)).split('\n')[0] ?? ''
    if (!said.startsWith('Drew zone')) out.push(`${line} | ${said}`)
    await d.type('/lab-mark clear')
  }
  expect(out).toEqual([])
})

test('a dash on its own before a count begins the note; between two prices it is a zone', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart sol 1h')
  const [a, b] = [Math.round(d.price('SOL')) - 6, Math.round(d.price('SOL')) - 3]
  const out: string[] = []
  const want: [string, string][] = [[`${a} - 200 ema`, 'level'], [`${a} - 52 week low`, 'level'], [`demand ${a} - 28 nov low`, 'level'], [`${a} - 61.8 fib`, 'level'], [`${a} - ${b} day range`, 'zone'], [`${a} - ${b} week low`, 'zone'], [`${a} - ${b}`, 'zone'], [`${a}-${b} day range`, 'zone'], [`${a} - 90 year range`, 'zone']]
  for (const [line, kind] of want) {
    const said = (await d.type(`/lab-mark ${line}`)).split('\n')[0] ?? ''
    if (!said.startsWith(`Drew ${kind}`)) out.push(`${line} | ${said}`)
    await d.type('/lab-mark clear')
  }
  expect(out).toEqual([])
})

test('a bare small number behind a named price keeps its place in the note', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-chart btc 1h')
  expect(await d.type('/lab-mark support 48000 2')).toContain('support 2')
  expect(await d.type('/lab-mark high 48000 2024')).toContain('high 2024')
  expect(await d.type('/lab-mark demand 48000 490000')).toContain('Type both prices in full')
})

test('a polite line about the rules is about the rules', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.type('/lab-rules add max 5 trades a day')
  for (const line of ['remove 9 please', 'please remove 9', 'delete 9.', 'clear my rules please']) expect(await d.type(`/lab-rules ${line}`)).not.toContain('/lab-rules add')
})
