import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-pa'

/** What the desk prints can be typed back, and a line below an answer holds the member's own numbers alone. */
const next = (said: string) => /^Next: (.*)$/m.exec(said)?.[1] ?? ''
type Row = Record<string, unknown>
const kept = (v: unknown): Row[] => ((v as Row[] | undefined) ?? []).map(({ coin, price, note, dir, when, interval, forming }) => ({ coin, price, note, dir, when, interval, forming }))

test('an alert is typed back as the list of alerts prints it, and is the same alert', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const line of ['btc above 105000', 'btc 91000 old low', 'btc rsi < 20', 'btc rsi < 20 forming', 'eth rsi < 5 and close > ema 200 on 4h', 'gold rsi < 5 on 4h', 'gold above 9000 top', 'btc kraken above 65000', 'eth kraken rsi < 2', 'btc/eur kraken below 12000 floor', 'btc 92000 (old) low (4h)']) {
    await d.cmd('lab-alert', 'clear')
    await d.cmd('lab-alert', line)
    const was = kept(d.store.get('alerts'))
    const row = /^1\. (.*)$/m.exec(await d.cmd('lab-alert', 'list'))?.[1]
    if (was.length !== 1 || row === undefined) { wrong.push(`${line}: not set`); continue }
    await d.cmd('lab-alert', 'clear')
    const said = await d.cmd('lab-alert', row)
    if (JSON.stringify(kept(d.store.get('alerts'))) !== JSON.stringify(was)) wrong.push(`${row} => ${said.slice(0, 160)}`)
  }
  expect(wrong).toEqual([])
})

test('when or if in front of a condition only joins it, with the coin before it, behind it or without one', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  const alert = async (line: string) => {
    await d.cmd('lab-alert', 'clear')
    const said = await d.cmd('lab-alert', line)
    return { said, is: JSON.stringify(kept(d.store.get('alerts'))) }
  }
  for (const [plain, ...ways] of [
    ['btc rsi < 20', 'btc when rsi < 20', 'btc if rsi < 20', 'when btc rsi < 20', 'if btc rsi < 20', 'when rsi < 20', 'if rsi < 20', 'BTC when rsi < 20 on 1h', 'tell me when btc rsi < 20'],
    ['btc above 105000', 'btc when above 105000', 'when btc above 105000', 'if btc goes above 105000'],
    ['eth rsi < 5 on 4h', 'eth when rsi < 5 on 4h', 'eth if rsi < 5 on 4h'],
  ] as const) {
    const a = await alert(plain)
    for (const way of ways) {
      const b = await alert(way)
      if (a.is === '[]' || a.is !== b.is) wrong.push(`/lab-alert ${way} => ${b.said.slice(0, 160)}`)
    }
  }
  const same = async (command: string, plain: string, ...ways: string[]) => {
    const a = (await d.cmd(command, plain)).split('\n')[0]
    for (const way of ways) {
      const b = (await d.cmd(command, way)).split('\n')[0]
      if (a !== b) wrong.push(`/${command} ${way} => ${b?.slice(0, 160)}`)
    }
  }
  await same('lab-scan', 'rsi < 30', 'when rsi < 30', 'if rsi < 30')
  await same('lab-scan', 'btc rsi < 30 on 4h', 'btc when rsi < 30 on 4h', 'btc if rsi < 30 on 4h')
  await same('lab-after', 'rsi < 45', 'when rsi < 45', 'if rsi < 45')
  await same('lab-after', 'btc rsi < 45 ahead 5', 'btc when rsi < 45 ahead 5', 'btc if rsi < 45 ahead 5')
  await same('lab-test', 'rsi < 45 exit rsi > 55', 'when rsi < 45 exit when rsi > 55', 'if rsi < 45 exit if rsi > 55')
  // The member's AI asks the same through the tools.
  const toolSame = async (name: string, plain: Record<string, unknown>, way: Record<string, unknown>) => {
    const [a, b] = [(await d.tool(name, plain)).split('\n')[0], (await d.tool(name, way)).split('\n')[0]]
    if (a !== b || a === undefined || /isn't a word it knows/.test(a)) wrong.push(`${name} ${JSON.stringify(way)} => ${b?.slice(0, 160)}`)
  }
  for (const w of ['when', 'if']) {
    await toolSame('chart_read', { scan: 'rsi < 30' }, { scan: `${w} rsi < 30` })
    await toolSame('chart_history', { mode: 'after', when: 'rsi < 45' }, { mode: 'after', when: `${w} rsi < 45` })
    await toolSame('chart_test', { enter: 'rsi < 45', exit: 'rsi > 55' }, { enter: `${w} rsi < 45`, exit: `${w} rsi > 55` })
    await d.cmd('lab-alert', 'clear')
    await d.tool('chart', { alerts: [{ coin: 'BTC', when: `${w} rsi < 20 on 1h` }] })
    if (JSON.stringify(kept(d.store.get('alerts'))) !== (await alert('btc rsi < 20')).is) wrong.push(`chart alerts when: ${w} rsi < 20`)
  }
  // In a sentence it is part of what is asked: that goes to the member's Claude whole.
  const whole = await d.cmd('lab-alert', 'when it goes up and then runs over the wall')
  if (next(whole) !== 'ask Claude "when it goes up and then runs over the wall"') wrong.push(`a sentence => ${next(whole)}`)
  expect(wrong).toEqual([])
})

test('a scan on Hyperliquid said at the end reads the coins of the list there, also when the chart is at another broker', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-watch', 'btc eth')
  for (const chart of ['btc 1h', 'btc kraken 1h']) {
    await d.cmd('lab-chart', chart)
    for (const line of ['rsi < 99 on hyperliquid', 'rsi < 99 hyperliquid', 'rsi < 99 on 4h on hyperliquid']) {
      const said = await d.cmd('lab-scan', line)
      expect([chart, line, said]).toEqual([chart, line, expect.stringMatching(/^Scan: rsi < 99 on (?:1h|4h), [^\n]*2 coins/)])
      expect([chart, line, said]).not.toEqual([chart, line, expect.stringMatching(/Kraken/)])
    }
  }
  expect(await d.tool('chart_read', { scan: 'rsi < 99 on hyperliquid' })).toMatch(/^Scan: rsi < 99 on 1h, /)
  // What a silent broker offers there runs as printed.
  await d.cmd('lab-chart', 'btc hyperliquid 1h')
  d.b.how.kraken = { status: 503, text: 'down' }
  await d.wait(120_000)
  // A coin asked for there before is known there still: the same line again, as it was typed.
  const again: string[] = []
  for (const line of ['/lab-scan rsi < 98 on kraken', '/lab-scan btc kraken rsi < 98']) {
    again.push(next(await d.type(line)))
    expect([line, again.at(-1)]).toEqual([line, expect.stringMatching(/^\/lab-scan [^:]*$/)])
  }
  // Nothing known there: the line at Hyperliquid runs as printed.
  d.b.how.coinbase = { status: 503, text: 'down' }
  const said = await d.cmd('lab-scan', 'rsi < 98 on coinbase')
  expect(next(said)).toBe('/lab-scan rsi < 98 on hyperliquid')
  expect(await d.type(next(said))).toMatch(/^Scan: rsi < 98 on 1h/)
  // The broker answers again: the lines it gave while silent run there.
  delete d.b.how.kraken
  await d.wait(120_000)
  for (const line of again) expect([line, await d.type(line)]).toEqual([line, expect.stringMatching(/^Scan: rsi < 98 on 1h, [^\n]*\n(?:Matches|No matches)[^]*BTC\/USD Kraken/)])
})

test('a zone with its name in front is a zone, and a count behind a price stays the note', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  for (const [line, price, price2, label] of [
    ['demand 97000 98000', 97000, 98000, 'demand'], ['demand zone 97000 98000', 97000, 98000, 'demand'], ['supply 98000 97000 old box', 97000, 98000, 'supply old box'], ['btc demand 97000 98000', 97000, 98000, 'demand'],
    ['support 97000 2 touches', 97000, undefined, 'support 2 touches'], ['resistance 97000 $500k wall', 97000, undefined, 'resistance $500k wall'],
  ] as const) {
    await d.cmd('lab-mark', 'clear')
    const said = await d.cmd('lab-mark', line)
    const m = ((d.store.get('marks') as Row[] | undefined) ?? []).filter(x => x.kind !== undefined).at(-1)
    expect([line, said, m?.price, m?.price2, m?.label]).toEqual([line, said, price, price2, label])
  }
})

test('a drawing is taken off by its whole note, also with a small word in it', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const notes = () => ((d.store.get('marks') as Row[] | undefined) ?? []).filter(x => x.kind !== undefined).map(x => x.label)
  for (const note of ['near the news', 'top of a range', 'from this week', 'my plan']) {
    await d.cmd('lab-mark', 'clear')
    await d.cmd('lab-mark', '97000 base')
    await d.cmd('lab-mark', `98000 ${note}`)
    const said = await d.cmd('lab-mark', `remove ${note}`)
    expect([note, said, notes()]).toEqual([note, expect.stringMatching(/^Taken off BTC: /), ['base']])
  }
})

test('a coin asked in a money the broker lacks: the answer names the pair it has, and the next line opens it', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  for (const [line, pair] of [['sol usdc coinbase', 'SOL/USD Coinbase'], ['btc eur binance', 'BTC/USDT Binance'], ['btc/eur bybit', 'BTC/USDT Bybit']] as const) {
    const said = await d.cmd('lab-chart', line)
    expect([line, said]).toEqual([line, expect.stringContaining(`It has ${pair.split(' ')[0]}.`)])
    expect([line, await d.type(next(said))]).toEqual([line, expect.stringMatching(new RegExp(`^${pair} 1h chart open`))])
    await d.cmd('lab-chart', 'btc hyperliquid 1h')
  }
  // A pair in euros asked for on a chart in dollars: the line opens it where it is.
  for (const chart of ['btc bybit 1h', 'btc hyperliquid 1h', 'btc kraken 1h']) {
    await d.cmd('lab-chart', chart)
    const said = await d.cmd('lab-mark', 'btc/eur 48000')
    expect([chart, await d.type(next(said))]).toEqual([chart, expect.stringMatching(/^BTC\/EUR Kraken 1h chart open/)])
  }
})

test('a stop in atr is repaired whole: the line below runs', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  for (const [line, step] of [
    ['rsi < 45 stop 2 atr(14)', '/lab-test rsi < 45 stop 4%'], ['rsi < 45 stop 1.5 atr take 3 atr', '/lab-test rsi < 45 stop 4% take 4%'], ['rsi < 45 trailing stop 2 atr', '/lab-test rsi < 45 stop 4%'], ['rsi < 45 hold 10, stop 2 atr 14', '/lab-test rsi < 45 hold 10 stop 4%'],
  ] as const) {
    const said = await d.cmd('lab-test', line)
    expect([line, next(said)]).toEqual([line, step])
    expect([line, await d.type(step)]).toEqual([line, expect.stringMatching(/^Test: BTC 1h/)])
  }
})

test('while a broker is silent no line below takes something of the member\'s own at another one', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  await d.cmd('lab-watch', 'btc eth sol')
  await d.cmd('lab-alert', 'btc 105000')
  d.b.how.kraken = { status: 503, text: 'down' }
  await d.wait(120_000)
  const own = () => JSON.stringify([d.store.get('watch'), kept(d.store.get('alerts'))])
  const was = own()
  for (const [line, step] of [['/lab-watch btc kraken', '/lab-watch list'], ['/lab-watch set btc kraken eth', '/lab-watch list'], ['/lab-watch remove btc kraken', '/lab-watch list'], ['/lab-alert remove btc kraken', '/lab-alert list'], ['/lab-alert btc kraken off', '/lab-alert list'], ['/lab-watch add btc kraken', '/lab-watch add btc hyperliquid']] as const) {
    const said = await d.type(line)
    expect([line, next(said)]).toEqual([line, step])
    await d.type(next(said))
    expect([line, own()]).toEqual([line, was])
  }
  // The same line at a broker that answers still stands below one that only asks or adds.
  expect(next(await d.type('/lab-alert btc kraken above 105500'))).toBe('/lab-alert btc hyperliquid above 105500')
})

test('a coin that stands in the list at two brokers is asked about, and the line below only shows the list', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc coinbase 1h')
  await d.cmd('lab-watch', 'btc hyperliquid, btc kraken, eth')
  const was = JSON.stringify(d.store.get('watch'))
  const said = await d.cmd('lab-watch', 'remove btc')
  expect(said).toMatch(/so say which one, like \/lab-watch remove BTC hyperliquid; /)
  expect(next(said)).toBe('/lab-watch list')
  await d.type(next(said))
  expect(JSON.stringify(d.store.get('watch'))).toBe(was)
  await d.type(/like (\/lab-watch [^;]+);/.exec(said)?.[1] ?? '')
  expect(d.store.get('watch')).toEqual(['kraken:BTC/USD', 'coinbase:ETH/USD'])
})

test('no line below an answer about alerts or drawings holds a price nobody said', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const line of ['/lab-alert undo', '/lab-mark undo', '/lab-alert btc drops 100%', '/lab-alert btc 150%', `/lab-alert btc ${d.price('BTC')}`, '/lab-alert btc kraken above 105000 on coinbase', '/lab-alert remove 7', '/lab-alert clear', '/lab-mark clear', '/lab-mark remove 7', '/lab-mark 97000 98000 box', '/lab-alert']) {
    const said = await d.type(line)
    const step = next(said)
    const odd = [...step.matchAll(/(?<![\w.])\d[\d.,]*/g)].map(x => x[0]).filter(n => !line.includes(n))
    if (/^\/lab-(?:alert|mark) /.test(step) && odd.length > 0) wrong.push(`${line} | Next: ${step}`)
  }
  expect(wrong).toEqual([])
})
