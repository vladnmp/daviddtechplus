import { expect, test } from 'claude-code/testing'
import { mountAt, svgOf } from './fixtures-d'
import { LONG, desk } from './fixtures-pa'

/** Drawings of the last round before 1.5.12: whose chart a line is for, what a note keeps, and which mark a "remove" takes off. BTC stands at 97,123. */
const MORE = { xyz: { COIN: 210, TSLA: 260, NOW: 890 } }
type Saved = { kind?: string; price?: number; price2?: number; label?: string; coin?: string }[]
const next = (said: string) => /\nNext: (\/.*)$/.exec(said)?.[1] ?? ''
const drawn = (store: Map<string, unknown>) => ((store.get('marks') as Saved | undefined) ?? []).filter(m => m.kind !== undefined)
const words = (m: { kind?: string; price?: number; price2?: number; label?: string } | undefined) => (m ? [m.kind, m.price, m.price2, m.label].filter(x => x !== undefined && x !== '').join(' ') : 'none')

test("the chart's own coin and broker in a mark line are the chart itself, however they are written", LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  const wrong: string[] = []
  for (const [chart, lines] of [
    ['btc kraken 1h', [['47500 on kraken', 'level 47500'], ['47500 floor on kraken', 'level 47500 floor on kraken'], ['btc kraken 47500 floor', 'level 47500 floor'], ['47500 floor on btc kraken', 'level 47500 floor'], ['kraken btc 47500', 'level 47500'], ['bitcoin 47500', 'level 47500'], ['btc/usd 47500', 'level 47500'], ['btc kraken fib', 'fib'], ['fib on kraken', 'fib'], ['btc kraken plan 47500 stop 46000 take 50000', 'plan 47500 plan']]],
    ['btc hyperliquid 1h', [['btc hyperliquid 98010', 'level 98010'], ['hyperliquid btc 98020', 'level 98020'], ['hyperliquid:BTC 98080', 'level 98080'], ['98000 floor on hyperliquid', 'level 98000 floor on hyperliquid'], ['98000 on hyperliquid', 'level 98000'], ['98000 floor on BTC', 'level 98000 floor'], ['btc fib 58000 65000', 'fib 58000 65000 fib'], ['support at 98000 on btc', 'level 98000 support']]],
  ] as [string, [string, string][]][])
    for (const [line, mark] of lines) {
      await d.cmd('lab-chart', chart)
      await d.cmd('lab-mark', 'clear')
      const said = await d.cmd('lab-mark', line)
      const [first] = drawn(d.store)
      if (mark.includes('0') ? words(first) !== mark : first?.kind !== mark || drawn(d.store).length !== 1) wrong.push(`${chart}: ${line} => ${drawn(d.store).map(words).join(' | ')}: ${said.slice(0, 120)}`)
      await d.cmd('lab-mark', 'clear')
    }
  // The line the desk prints with Kraken down draws as it stands.
  await d.cmd('lab-chart', 'btc hyperliquid 1h')
  await d.cmd('lab-mark', 'clear')
  d.b.how.kraken = { status: 503, text: '' }
  const said = await d.cmd('lab-mark', 'btc hyperliquid 98000')
  if (!/^Drew level 98,000/.test(said)) wrong.push(said.slice(0, 160))
  expect(wrong).toEqual([])
})

test('a line for another chart draws nothing, and its next line opens that chart, where the same line draws', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  const wrong: string[] = []
  for (const [chart, line, opens] of [
    ['btc 1h', 'eth 3000', '/lab-chart ETH'], ['btc 1h', '3000 floor on ETH', '/lab-chart ETH'], ['btc 1h', '3000 floor on eth', '/lab-chart ETH'], ['btc 1h', '47500 floor on kraken', '/lab-chart BTC kraken'], ['btc 1h', 'eth kraken 1500', '/lab-chart ETH kraken'],
    ['btc 1h', '98000 on SOL', '/lab-chart SOL'], ['btc 1h', '15 floor on $link', '/lab-chart LINK'], ['btc 1h', 'eth fib', '/lab-chart ETH'], ['btc kraken 1h', 'btc hyperliquid 98000', '/lab-chart BTC hyperliquid'], ['btc kraken 1h', 'eth 1500', '/lab-chart ETH'],
  ] as [string, string, string][]) {
    await d.cmd('lab-chart', chart)
    await d.cmd('lab-mark', 'clear')
    const said = await d.cmd('lab-mark', line)
    if (drawn(d.store).length !== 0 || next(said) !== opens || !/nothing was drawn for /.test(said)) wrong.push(`${chart}: ${line} => ${said.slice(0, 200)}`)
    await d.type(next(said))
    const again = await d.cmd('lab-mark', line)
    if (!/^Drew /.test(again)) wrong.push(`${chart}: ${line}, then ${next(said)} => ${again.slice(0, 160)}`)
    await d.cmd('lab-mark', 'clear')
  }
  expect(wrong).toEqual([])
})

test('a note that ends in a word which is also a coin, and an order size in a note, stay the note', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const [line, mark] of [
    ['98000 on top', 'level 98000 on top'], ['98000 on me', 'level 98000 on me'], ['98000 depends on near', 'level 98000 depends on near'], ['98000 on oil', 'level 98000 on oil'], ['98000 sell on trump', 'level 98000 sell on trump'],
    ['98000 gap on sp500', 'level 98000 gap on sp500'], ['98000 bounce on link', 'level 98000 bounce on link'], ['98000 on hype', 'level 98000 on hype'], ['98000 on nvda earnings', 'level 98000 on nvda earnings'], ['98000 kraken floor', 'level 98000 kraken floor'],
    ['98000 $500k sell wall', 'level 98000 $500k sell wall'], ['98000 $1m bid', 'level 98000 $1m bid'], ['98000 500k bid wall', 'level 98000 500k bid wall'], ['$98000 $99k demand', 'zone 98000 99000 demand'], ['98000 99000 demand', 'zone 98000 99000 demand'], ['58000 120000 range', 'zone 58000 120000 range'], ['58k 120k range', 'zone 58000 120000 range'],
  ] as [string, string][]) {
    await d.cmd('lab-mark', 'clear')
    const said = await d.cmd('lab-mark', line)
    if (drawn(d.store).map(words).join() !== mark) wrong.push(`${line} => ${drawn(d.store).map(words).join(' | ')}: ${said.slice(0, 120)}`)
  }
  expect(wrong).toEqual([])
})

test('a mark is taken off by what names it; a number that fits two asks back, and what is not understood takes nothing', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'xrp 1h')
  const LIST = ['2.2 res', '2.05 low', '2 floor', '3 moon', '1 dream']
  const wrong: string[] = []
  const labels = () => drawn(d.store).map(m => m.label).join()
  for (const [line, left] of [
    ['remove #2', 'res,floor,moon,dream'], ['remove # 2', 'res,floor,moon,dream'], ['remove number 2', 'res,floor,moon,dream'], ['remove 4', 'res,low,floor,dream'], ['remove 2.05', 'res,floor,moon,dream'], ['remove #1, #2', 'floor,moon,dream'], ['remove 4, 5', 'res,low,floor'], ['remove #4 and #5', 'res,low,floor'], ['remove res and moon', 'low,floor,dream'],
    ['remove 2', 'all'], ['remove 1', 'all'], ['remove 3', 'all'], ['remove all but 1', 'all'], ['remove everything except 4', 'all'], ['remove', 'all'], ['delete', 'all'], ['remove #9', 'all'], ['remove level', 'all'], ['remove 4, 9', 'all'],
    ['remove the moon on xrp', 'res,low,floor,dream'], ['remove all', ''], ['clear', ''],
  ] as [string, string][]) {
    await d.cmd('lab-mark', 'clear')
    for (const m of LIST) await d.cmd('lab-mark', m)
    const said = await d.cmd('lab-mark', line)
    const all = 'res,low,floor,moon,dream'
    if (labels() !== (left === 'all' ? all : left)) wrong.push(`${line} => ${labels()}: ${said.slice(0, 160)}`)
    if (left === 'all' && !/nothing was taken off/.test(said)) wrong.push(`${line} says ${said.slice(0, 160)}`)
    if (line === 'remove 2' && !(/remove #2/.test(said) && /remove #3/.test(said))) wrong.push(`${line} names not both: ${said}`)
    if (left !== 'all') {
      await d.cmd('lab-mark', 'undo')
      if (labels().split(',').sort().join() !== all.split(',').sort().join()) wrong.push(`${line}, undo => ${labels()}`)
    }
  }
  expect(wrong).toEqual([])
})

test('a number means the drawing it had in the list shown here, also when another window changed the list since', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  const labels = () => drawn(d.store).map(m => m.label).join()
  for (const line of ['remove 2', 'remove #2', 'remove 1, 2']) {
    await d.cmd('lab-mark', 'clear')
    for (const m of ['98000 roof', '97000 middle', '96000 floor', '95000 deep']) await d.cmd('lab-mark', m)
    expect(await d.cmd('lab-mark', 'list')).toMatch(/2\. level 97,000 middle/)
    d.store.set('marks', (d.store.get('marks') as Saved).filter(m => m.label !== 'roof'))
    const said = await d.cmd('lab-mark', line)
    expect([line, labels()]).toEqual([line, 'middle,floor,deep'])
    expect(said).toMatch(/changed in another window, and their numbers with them, so nothing was taken off\.\nNext: \/lab-mark list$/)
    await d.type(next(said))
    expect(await d.cmd('lab-mark', 'remove 2')).toMatch(/^Taken off BTC: level 96,000 floor\./)
    // A change made here moves the numbers in front of the member: the next number is the new one.
    expect(await d.cmd('lab-mark', 'remove 2')).toMatch(/^Taken off BTC: level 95,000 deep\./)
  }
  // Another note put at the same price over there: number 2 was the old one, its price names the level as it is now.
  await d.cmd('lab-mark', 'clear')
  for (const m of ['98000 roof', '97000 middle']) await d.cmd('lab-mark', m)
  await d.cmd('lab-mark', 'list')
  d.store.set('marks', (d.store.get('marks') as Saved).map(m => (m.label === 'middle' ? { ...m, label: 'mine' } : m)))
  expect(await d.cmd('lab-mark', 'remove 2')).toMatch(/so nothing was taken off\./)
  expect(await d.cmd('lab-mark', 'remove 97000')).toMatch(/^Taken off BTC: level 97,000 mine\./)
  // After a reset the numbers begin anew, with no word about another window.
  await d.cmd('lab-mark', 'list')
  await d.cmd('lab-chart', 'reset everything')
  await d.cmd('lab-chart', 'btc 1h')
  await d.cmd('lab-mark', '96500 new')
  expect(await d.cmd('lab-mark', 'remove 1')).toMatch(/^Taken off BTC: level 96,500 new\./)
})

test('a drawing at the price of another one says whose place it takes, and a count behind a small price is the note', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'xrp 1h')
  await d.cmd('lab-mark', '2.05 old low')
  expect(await d.cmd('lab-mark', '2.05 my floor')).toMatch(/^Drew level 2\.0500 my floor on XRP\. It takes the place of level 2\.0500 old low\./)
  expect(await d.cmd('lab-mark', '2.05 my floor')).not.toMatch(/takes the place/)
  for (const [line, mark] of [['2.08 2 touches', 'level 2.08 2 touches'], ['2.08 3 days', 'level 2.08 3 days'], ['2.08 2.12 demand', 'zone 2.08 2.12 demand'], ['2 3 range', 'zone 2 3 range']] as const) {
    await d.cmd('lab-mark', 'clear')
    await d.cmd('lab-mark', line)
    expect([line, drawn(d.store).map(words).join(' | ')]).toEqual([line, mark])
  }
})

test('the next line of a mark far from the price takes off that mark, also with others of its kind', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  for (const line of ['95000 96000 demand', '98000 99000 supply', 'fib 95000 99000', '2 low', '490 typo', '480 490 slip', 'fib 5 9']) {
    const before = drawn(d.store).map(words)
    const said = await d.cmd('lab-mark', line)
    if (!/far from the price now/.test(said)) continue
    await d.type(next(said))
    expect([line, drawn(d.store).map(words)]).toEqual([line, before])
    await d.cmd('lab-mark', 'undo')
  }
  expect(drawn(d.store)).toHaveLength(7)
})

test('words about marks out of view speak of the marks that are there alone', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  const pane = await mountAt($, 'desktop', 110, 34)
  await svgOf(pane)
  const said = await d.tool('chart', { marks: Array.from({ length: 14 }, (_, i) => ({ price: 47_000 + i * 100, label: `m${i}` })) })
  const kept = drawn(d.store).map(m => m.price)
  expect(kept).toHaveLength(12)
  const about = said.split('\n').flatMap(l => l.split(/(?<=\.) /)).find(l => /below the prices/.test(l)) ?? ''
  expect(about).not.toBe('')
  expect(about).not.toMatch(/47,000\b|47,100\b/)
  await pane.unmount()
})

test('a price at or below zero is refused with the reason, in a plan, a line and an alert', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  for (const line of ['plan short 98500 stop 2% take 150%', 'plan short 98500 stop 2% take 100%', 'plan long 98500 stop 120% take 2%', '-500 floor', '0 floor']) {
    expect([line, await d.cmd('lab-mark', line)]).toEqual([line, expect.stringMatching(/can't fall by 100% or more|Give a price over zero/)])
    expect(drawn(d.store)).toEqual([])
  }
  for (const line of ['btc drops 150%', 'btc drops 100%']) expect([line, await d.cmd('lab-alert', line)]).toEqual([line, expect.stringMatching(/can't fall by 100% or more, so no alert was set\.\nNext: \/lab-alert list$/)])
})
