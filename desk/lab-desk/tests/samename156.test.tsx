// Files with the minute in their name (1.5.6): two runs in one minute, on any rules, each keep their own picture and
// list, and the reply names the files it wrote. A name that is free stays as it always was; a taken one gets -2, -3.

import { describe, expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { SWARM_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { parseListCsv } from '../hooks/testlist'
import { BANNED, rangeDesk, seriesOf, typed } from './fixtures-c'
import type { RangeWorld } from './fixtures-c'

const flat = (p: string) => p.replaceAll('\\', '/')

/** The desk on a disk that also says which files it holds. */
async function disk($: Engine, on: On): Promise<RangeWorld> {
  let w: RangeWorld | null = null
  on('fs.exists', (_, e) => ({ value: w !== null && w.files.has(flat(e.path)) }))
  w = await rangeDesk($, on)
  return w
}

/** What a file named in a reply holds ("lab-charts/…"), or undefined when no such file was written. */
const held = (w: RangeWorld, file: string): string | undefined => [...w.files].find(([p]) => p.endsWith(`/${file}`) || p === file)?.[1]
/** The working folder's full path, as the engine gives it (from a file just written), with an empty lab-charts/. */
async function emptied($: Engine, w: RangeWorld): Promise<string> {
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'save'))
  const root = ([...w.files.keys()].find(p => p.includes('lab-charts/')) ?? '').replace(/lab-charts\/.*$/, '')
  w.files.clear()
  return root
}
/** The names in lab-charts/, sorted. */
const names = (w: RangeWorld): string[] => [...w.files.keys()].map(p => /lab-charts\/(.+)$/.exec(p)?.[1] ?? '').filter(x => x !== '').sort()

/** The saved list of a layer on BTC, as a later session finds it: its full path and how many trades. */
const kept = (w: RangeWorld, layer: string) => (w.store.get('testlist') as { layer: string; path: string; n: number }[]).filter(x => x.layer === layer).map(x => [flat(x.path), x.n])

const ask = async ($: Engine, tool: string, args: Record<string, unknown>) => String((await $.tool.call({ tool, ...args } as never)).result ?? '')
const pictureOf = (text: string) => /^Picture: (\S+\.svg) /m.exec(text)?.[1] ?? ''
const listNamed = (text: string) => /^Test trades: (\S+\.csv) /m.exec(text)?.[1] ?? ''
const stem = (file: string) => file.replace(/_trades\.csv$|\.svg$/, '')

describe('two runs in one minute', () => {
  test('two tests of different rules: each keeps its picture and its list, the pair shares a name, and the reply names them', { timeoutMs: 60_000 }, async ($, on) => {
    const w = await disk($, on)
    const one = await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close > open', hold: 3 })
    // A name that is free is the name it always had.
    expect(pictureOf(one)).toBe('lab-charts/btc_1h_test_2026-11-16_1200.svg')
    expect(listNamed(one)).toBe('lab-charts/btc_1h_test_2026-11-16_1200_trades.csv')
    const first = { picture: held(w, pictureOf(one)), list: held(w, listNamed(one)) }
    expect(first.picture).toContain('<svg')
    const rows = parseListCsv(first.list ?? '')?.rows ?? []
    expect(rows.length).toBeGreaterThan(20)

    const two = await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close < open', hold: 7 })
    expect(pictureOf(two)).toBe('lab-charts/btc_1h_test_2026-11-16_1200-2.svg')
    expect(listNamed(two)).toBe('lab-charts/btc_1h_test_2026-11-16_1200-2_trades.csv')
    // The first run's files are as they were, and the second's are its own.
    expect(held(w, pictureOf(one))).toBe(first.picture)
    expect(held(w, listNamed(one))).toBe(first.list)
    expect(held(w, pictureOf(two))).toContain('close &lt; open')
    const rows2 = parseListCsv(held(w, listNamed(two)) ?? '')?.rows ?? []
    expect(rows2).not.toEqual(rows)
    // The list a later session finds is the second run's own file.
    expect(kept(w, 'test')).toEqual([[`/work/${listNamed(two)}`, rows2.length]])

    // A third keeps counting; a run that leaves the chart alone does the same.
    const three = await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close > open', hold: 9, mark: false })
    expect([pictureOf(three), listNamed(three)]).toEqual(['lab-charts/btc_1h_test_2026-11-16_1200-3.svg', 'lab-charts/btc_1h_test_2026-11-16_1200-3_trades.csv'])
    expect(names(w).length).toBe(6)
    // The next minute's name is free again.
    await w.clock.advance(60_000)
    const later = await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close > open', hold: 4, mark: false })
    expect(pictureOf(later)).toBe('lab-charts/btc_1h_test_2026-11-16_1201.svg')
    for (const text of [one, two, three, later]) expect(text).not.toMatch(BANNED)
  })

  test('two tests asked at once never land in one file', { timeoutMs: 60_000 }, async ($, on) => {
    const w = await disk($, on)
    const texts = await Promise.all([
      ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close > open', hold: 3, mark: false }),
      ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close < open', hold: 7, mark: false }),
    ])
    expect(names(w).length).toBe(4)
    expect(new Set(texts.map(pictureOf)).size).toBe(2)
    for (const text of texts) {
      expect(stem(pictureOf(text))).toBe(stem(listNamed(text)))
      const isFirst = text.includes('close > open')
      expect(held(w, pictureOf(text))).toContain(isFirst ? 'close &gt; open' : 'close &lt; open')
      expect(held(w, listNamed(text))).toContain(isFirst ? 'closed after 3 candles' : 'closed after 7 candles')
    }
  })

  test('a picture or a list left by an earlier session is never written over', { timeoutMs: 60_000 }, async ($, on) => {
    const w = await disk($, on)
    // Only a picture under the first name, only a list under the second.
    const at = 'lab-charts/btc_1h_test_2026-11-16_1200'
    const root = await emptied($, w)
    w.files.set(`${root}${at}.svg`, 'mine')
    w.files.set(`${root}${at}-2_trades.csv`, 'mine too')
    const text = await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close > open', hold: 3, mark: false })
    expect([pictureOf(text), listNamed(text)]).toEqual([`${at}-3.svg`, `${at}-3_trades.csv`])
    expect([held(w, `${at}.svg`), held(w, `${at}-2_trades.csv`)]).toEqual(['mine', 'mine too'])
  })

  test('a run with no unseen trade has a picture and no list: its name is taken for the next run all the same', { timeoutMs: 60_000 }, async ($, on) => {
    const w = await disk($, on)
    const none = await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close > 9000000', hold: 3, mark: false })
    expect([pictureOf(none), listNamed(none)]).toEqual(['lab-charts/btc_1h_test_2026-11-16_1200.svg', ''])
    const again = await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close > 8000000', hold: 3, mark: false })
    expect(pictureOf(again)).toBe('lab-charts/btc_1h_test_2026-11-16_1200-2.svg')
    const traded = await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close > open', hold: 3 })
    expect([pictureOf(traded), listNamed(traded)]).toEqual(['lab-charts/btc_1h_test_2026-11-16_1200-3.svg', 'lab-charts/btc_1h_test_2026-11-16_1200-3_trades.csv'])
    expect(names(w).length).toBe(4)
  })

  test("two tests on the member's own candle file in one minute", { timeoutMs: 60_000 }, async ($, on) => {
    const rows = seriesOf('1h').map(k => [new Date(k.t).toISOString(), k.o, k.h, k.l, k.c, k.v].join(','))
    const w = await disk($, on)
    w.files.set(`${await emptied($, w)}lab-charts/SPY_1h.csv`, `time,open,high,low,close,volume\n${rows.join('\n')}\n`)
    const on1h = { file: 'lab-charts/SPY_1h.csv', coin: 'SPY', fee: 0.01, enter: 'close > open' }
    const one = await ask($, TEST_TOOL_NAME, { ...on1h, hold: 3 })
    const two = await ask($, TEST_TOOL_NAME, { ...on1h, hold: 7 })
    expect([pictureOf(one), listNamed(one)]).toEqual(['lab-charts/spyfile_1h_test_2026-11-16_1200.svg', 'lab-charts/spyfile_1h_test_2026-11-16_1200_trades.csv'])
    expect([pictureOf(two), listNamed(two)]).toEqual(['lab-charts/spyfile_1h_test_2026-11-16_1200-2.svg', 'lab-charts/spyfile_1h_test_2026-11-16_1200-2_trades.csv'])
    expect(held(w, listNamed(one))).toContain('closed after 3 candles')
    expect(held(w, listNamed(two))).toContain('closed after 7 candles')
  })

  test('two Swarms: each keeps the list of its strongest rule, and the reply speaks of no picture (a Swarm has none)', { timeoutMs: 60_000 }, async ($, on) => {
    const w = await disk($, on)
    await $.command.run(typed('lab-chart', 'BTC 1h'))
    const rules = (hold: number) => [3, 5, 7].map(k => `close > open hold ${k + hold} short`)
    await ask($, SWARM_TOOL_NAME, { coin: 'BTC', interval: '1h', rules: rules(0) })
    const [name] = names(w)
    expect(name).toBe('btc_1h_swarm_2026-11-16_1200_trades.csv')
    const first = held(w, `lab-charts/${name}`)
    const two = await ask($, SWARM_TOOL_NAME, { coin: 'BTC', interval: '1h', rules: rules(20) })
    expect(two).toMatch(/ This replaces the trades of your last Swarm run on BTC; its list stays in lab-charts\/\.$/m)
    expect(names(w)).toEqual(['btc_1h_swarm_2026-11-16_1200-2_trades.csv', 'btc_1h_swarm_2026-11-16_1200_trades.csv'])
    expect(held(w, `lab-charts/${name}`)).toBe(first)
    const second = held(w, 'lab-charts/btc_1h_swarm_2026-11-16_1200-2_trades.csv') ?? ''
    expect(kept(w, 'swarm')).toEqual([['/work/lab-charts/btc_1h_swarm_2026-11-16_1200-2_trades.csv', parseListCsv(second)?.rows.length]])
  })

  // Only the card, or only the numbers, of an earlier save is there: its name is taken all the same.
  for (const end of ['_card.svg', '.csv'])
    test(`a chart saved next to an earlier save's ${end} leaves it as it is`, { timeoutMs: 60_000 }, async ($, on) => {
      const w = await disk($, on)
      const at = 'lab-charts/btc_1h_2026-11-16_1200'
      const root = await emptied($, w)
      w.files.set(`${root}${at}${end}`, 'mine')
      const text = String((await $.command.run(typed('lab-chart', 'save'))).text ?? '')
      expect(text).toContain(`Saved ${at}-2.svg (the chart as drawn), ${at}-2_card.svg (a card to post, 1200 x 675) and ${at}-2.csv`)
      expect(held(w, `${at}${end}`)).toBe('mine')
      expect(names(w)).toEqual([`${at}${end}`, `${at}-2.csv`, `${at}-2.svg`, `${at}-2_card.svg`].map(f => f.replace('lab-charts/', '')).sort())
    })

  test('the chart saved twice: the first picture, card and numbers stay, and each reply names its own three files', { timeoutMs: 60_000 }, async ($, on) => {
    const w = await disk($, on)
    await $.command.run(typed('lab-chart', 'BTC 1h'))
    const one = String((await $.command.run(typed('lab-chart', 'save'))).text ?? '')
    expect(names(w)).toEqual(['btc_1h_2026-11-16_1200.csv', 'btc_1h_2026-11-16_1200.svg', 'btc_1h_2026-11-16_1200_card.svg'])
    const before = new Map(w.files)
    await $.command.run(typed('lab-ind', 'ema 20'))
    const two = String((await $.command.run(typed('lab-chart', 'save'))).text ?? '')
    expect(names(w).length).toBe(6)
    for (const [p, text] of before) expect(w.files.get(p)).toBe(text)
    expect(one).toContain('Saved lab-charts/btc_1h_2026-11-16_1200.svg (the chart as drawn), lab-charts/btc_1h_2026-11-16_1200_card.svg (a card to post, 1200 x 675) and lab-charts/btc_1h_2026-11-16_1200.csv')
    expect(two).toContain('Saved lab-charts/btc_1h_2026-11-16_1200-2.svg (the chart as drawn), lab-charts/btc_1h_2026-11-16_1200-2_card.svg (a card to post, 1200 x 675) and lab-charts/btc_1h_2026-11-16_1200-2.csv')
    expect(two).toContain('"read lab-charts/btc_1h_2026-11-16_1200-2.csv and tell me')
    expect(held(w, 'lab-charts/btc_1h_2026-11-16_1200-2.csv')).toContain('EMA 20')
    expect(held(w, 'lab-charts/btc_1h_2026-11-16_1200.csv')).not.toContain('EMA 20')
  })
})
