import { expect, test } from 'claude-code/testing'
import { BAND } from './fixtures'
import { LONG, desk } from './fixtures-pa'

/** The typed words of the watchlist: nothing typed takes the member's saved list away by accident (finds 24, 3, 31 and the tool's own field). */
const MINE = ['BTC', 'ETH', 'SOL', 'HYPE', 'kPEPE']
/** [the words, the list after them, shown (true) or hidden]. */
const SAY: [string, string[], boolean][] = [
  ['add doge', [...MINE, 'DOGE'], true],
  ['add doge to my watchlist', [...MINE, 'DOGE'], true],
  ['+doge', [...MINE, 'DOGE'], true],
  ['add BTC', MINE, true],
  ['remove kpepe', MINE.slice(0, 4), true],
  ['remove kpepe, hype', MINE.slice(0, 3), true],
  ['delete ethereum', ['BTC', 'SOL', 'HYPE', 'kPEPE'], true],
  ['remove hype add doge', ['BTC', 'ETH', 'SOL', 'kPEPE', 'DOGE'], true],
  ['remove doge', MINE, true],
  ['on', MINE, true],
  ['show', MINE, true],
  ['list', MINE, true],
  ['', MINE, true],
  ['off', MINE, false],
  ['hide', MINE, false],
  ['clear', MINE, false],
  ['btc eht sol', MINE, true],
  ['btc nosuchcoin', MINE, true],
  ['what do you think', MINE, true],
  ['add nosuchcoin', MINE, true],
  ['add', MINE, true],
  ['remove', MINE, true],
  ['btc - eth - sol', ['BTC', 'ETH', 'SOL'], true],
  ['btc eth', ['BTC', 'ETH'], true],
]
for (const [k, door] of (['typed', 'asked by Claude'] as const).entries())
  test(`the watchlist's words, ${door}`, LONG, async ($, on) => {
    const d = await desk($, on)
    await d.cmd('lab-chart', 'btc 1h')
    const wrong: string[] = []
    for (const [words, list, isShown] of SAY) {
      if (k === 1 && words === '') continue
      await d.cmd('lab-watch', MINE.join(' '))
      const said = k === 0 ? await d.cmd('lab-watch', words) : await d.tool('chart', { watchlist: words })
      const saved = JSON.stringify(d.store.get('watch'))
      // What comes above the prompt: the bare command shows the member's own list, hidden or not.
      const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
      const isBand = (await band.find({ type: 'Button', key: 'coin-BTC' })) !== undefined
      await band.unmount()
      const back = await d.cmd('lab-watch', '')
      const names = list.join(', ')
      if (saved !== JSON.stringify(list) || isBand !== isShown || !back.startsWith(`Watchlist above the prompt: ${names} (`)) wrong.push(`${words} => ${saved} ${isBand ? 'shown' : 'hidden'}: ${said.slice(0, 140)}`)
    }
    expect(wrong).toEqual([])
  })

test('a word that is no coin is named, with the coin it is near, and the next line works as printed', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-watch', 'btc eth sol')
  for (const [words, name, after] of [['btc eht doge', 'EHT', ['BTC', 'ETH', 'SOL', 'DOGE']], ['add dgoe', 'DGOE', ['BTC', 'ETH', 'SOL', 'DOGE']], ['add bitcion', 'BITCION', ['BTC', 'ETH', 'SOL']], ['btc zzzzz', 'ZZZZZ', ['BTC', 'ETH', 'SOL']]] as const) {
    await d.cmd('lab-watch', 'btc eth sol')
    const said = await d.cmd('lab-watch', words)
    expect(said).toContain(name)
    expect(said).toContain('stays as it was')
    expect(d.store.get('watch')).toEqual(['BTC', 'ETH', 'SOL'])
    const next = /\nNext: \/lab-watch ?(.*)$/.exec(said)
    expect(next).not.toBe(null)
    await d.cmd('lab-watch', next?.[1] ?? '')
    expect(d.store.get('watch')).toEqual([...after])
  }
  // The list as it was meant is said beside it, for the one who wants a new list.
  await d.cmd('lab-watch', 'btc eth sol')
  const said = await d.cmd('lab-watch', 'btc eht doge')
  await d.type(/(\/lab-watch [^/]*) is a new list\./.exec(said)?.[1] ?? '')
  expect(d.store.get('watch')).toEqual(['BTC', 'ETH', 'DOGE'])
})

test('undo brings the list before the last change back; a full list takes no seventh coin', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-watch', 'btc eth sol')
  expect(await d.cmd('lab-watch', 'doge')).toMatch(/Before: BTC, ETH, SOL; \/lab-watch undo/)
  await d.cmd('lab-watch', 'undo')
  expect(d.store.get('watch')).toEqual(['BTC', 'ETH', 'SOL'])
  await d.cmd('lab-watch', 'btc eth sol hype doge xrp')
  expect(await d.cmd('lab-watch', 'add kpepe')).toMatch(/holds 6 at most, so the watchlist stays as it was: BTC, ETH, SOL, HYPE, DOGE, XRP\./)
  expect(d.store.get('watch')).toHaveLength(6)
  await d.cmd('lab-watch', 'btc')
  await d.cmd('lab-watch', 'remove btc')
  await d.cmd('lab-watch', 'undo')
  expect(d.store.get('watch')).toEqual(['BTC'])
})

test('a hidden list stays hidden in the next session, comes back whole, is what a scan reads, and goes with a reset', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-watch', 'btc doge')
  await d.cmd('lab-watch', 'off')
  await d.cmd('lab-chart', 'btc 1h')
  expect(await d.cmd('lab-scan', 'rsi < 99')).toMatch(/DOGE/)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await band.find({ type: 'Button', key: 'coin-DOGE' })).toBeUndefined()
  await band.unmount()
  expect(await d.cmd('lab-watch', '')).toMatch(/^Watchlist above the prompt: BTC, DOGE /)
  await d.cmd('lab-watch', 'off')
  await d.cmd('lab-chart', 'reset everything')
  expect([...d.store.keys()].filter(k => /watch/i.test(k))).toEqual([])
  expect(await d.cmd('lab-watch', '')).toMatch(/^Watchlist above the prompt: BTC, ETH, SOL, HYPE /)
})

test('coins of another broker go in and out by name', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-watch', 'btc eth sol')
  await d.cmd('lab-watch', 'add btc kraken')
  expect(d.store.get('watch')).toEqual(['BTC', 'ETH', 'SOL', 'kraken:BTC/USD'])
  await d.cmd('lab-watch', 'remove btc kraken')
  expect(d.store.get('watch')).toEqual(['BTC', 'ETH', 'SOL'])
})
