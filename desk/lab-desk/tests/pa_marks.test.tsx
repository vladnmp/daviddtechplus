import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-pa'

/** Typed drawings: percents of a plan, one mark taken off, examples at the coin's own price (finds 23, 8, 40, 108). BTC stands at 97,123 and SOL at 182.35. */
const PLANS: [string, RegExp][] = [
  ['plan 97000 stop 1% take 99000', /^Plan drawn on BTC: long from 97,000\. Stop 96,030, .* Take profit 99,000,/],
  ['plan short 97000 sl 98000 tp 2%', /^Plan drawn on BTC: short from 97,000\. Stop 98,000, .* Take profit 95,060,/],
  ['plan 97000 stop 98000 take 2 percent', /^Plan drawn on BTC: short from 97,000\. Stop 98,000, .* Take profit 95,060,/],
  ['plan long 97000 stop 1% take 2%', /^Plan drawn on BTC: long from 97,000\. Stop 96,030, .* Take profit 98,940,/],
  ['long 97000 sl 1.5 pct tp 3 pct', /^Plan drawn on BTC: long from 97,000\. Stop 95,545, .* Take profit 99,910,/],
  ['plan short 97000 1% stop 2% take', /^Plan drawn on BTC: short from 97,000\. Stop 97,970, .* Take profit 95,060,/],
  ['plan 97000 stop 1% take 2%', /^Long or short\? [^\n]*\nNext: \/lab-mark plan long 97000 stop 1% take 2%$/],
  ['plan 97000 stop 96000 take 99000', /^Plan drawn on BTC: long from 97,000\. Stop 96,000,/],
]
test('a stop or a take profit in percent is that far from the entry, never a price of 1 dollar', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const [words, re] of PLANS) {
    await d.cmd('lab-mark', 'clear')
    const said = await d.cmd('lab-mark', words)
    const drawn = (d.store.get('marks') as { stop?: number }[] | undefined ?? []).filter(m => typeof m.stop === 'number')
    if (!re.test(said) || drawn.some(m => (m.stop ?? 0) < 1000) || (drawn.length > 0) !== said.startsWith('Plan drawn')) wrong.push(`${words} => ${said.slice(0, 170)} ${JSON.stringify(drawn)}`)
  }
  expect(wrong).toEqual([])
  // The same from Claude.
  await d.cmd('lab-mark', 'clear')
  await d.tool('chart', { marks: [{ kind: 'plan', price: 97000, stop: '1%', take: 99000 }] })
  expect((d.store.get('marks') as { stop?: number }[]).map(m => m.stop)).toContain(96030)
})

const LIST = ['98000 resistance', '95000 96000 demand', 'fib', 'plan 97000 stop 95500 take 99500']
const OFF: [string, string][] = [['remove 98000', 'level'], ['remove 1', 'level'], ['remove 98,000', 'level'], ['remove resistance', 'level'], ['remove 95000-96000', 'zone'], ['remove demand', 'zone'], ['remove 2', 'zone'], ['delete the fib', 'fib'], ['remove plan', 'plan'], ['del 4', 'plan']]
test('one mark is taken off by its number, price, kind or label, and undo brings it back; a wrong one takes nothing', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  for (const m of LIST) await d.cmd('lab-mark', m)
  const kinds = () => (d.store.get('marks') as { kind?: string }[]).map(m => m.kind).filter(k => k !== undefined).sort().join()
  const all = kinds()
  expect(all).toBe('fib,level,plan,zone')
  const wrong: string[] = []
  for (const [words, kind] of OFF) {
    const said = await d.cmd('lab-mark', words)
    if (kinds() !== all.split(',').filter(k => k !== kind).join()) wrong.push(`${words} => ${said.slice(0, 120)} (${kinds()})`)
    await d.cmd('lab-mark', 'undo')
    expect(kinds()).toBe(all)
    // The numbers follow the list: the one brought back stands at its place again.
    await d.cmd('lab-mark', 'clear')
    for (const m of LIST) await d.cmd('lab-mark', m)
  }
  expect(wrong).toEqual([])
  for (const words of ['remove 490', 'remove 9', 'remove nothing like it']) {
    expect(await d.cmd('lab-mark', words)).toMatch(/nothing was taken off\.\nNext: \/lab-mark list$/)
    expect(kinds()).toBe(all)
  }
  expect(await d.cmd('lab-mark', '490 typo')).toMatch(/490 is far from the price now \([\d,.]+\)\.\nNext: \/lab-mark remove 490$/)
  await d.cmd('lab-mark', 'remove 490')
  expect(kinds()).toBe(all)
})

test('the examples of /lab-mark stand at the price of the coin on the chart', LONG, async ($, on) => {
  const d = await desk($, on)
  for (const coin of ['SOL', 'kPEPE', 'eth kraken']) {
    await d.cmd('lab-chart', `${coin} 1h`)
    for (const line of ['/lab-mark help', '/lab-mark', '/lab-mark nonsense words', '/lab-mark undo', '/lab-mark plan 5', '/lab help all', '/lab new', '/lab-alert']) {
      const said = await d.type(line)
      const seen = [...said.matchAll(/\/lab-mark (?:plan |fib )?(\d[\d.,]*)|(?:^|\D)(65000|58000|47120)\b/gm)].map(m => m[1] ?? m[2] ?? '')
      // An alert's example names its own coin, and waits over its price.
      for (const [, c = '', p] of said.matchAll(/\/lab-alert (BTC|SOL) (?:above )?(\d[\d.]*)/g)) expect(Math.abs(Number(p) / d.price(c) - 1.03) < 0.02).toBe(true)
      const now = coin === 'SOL' ? d.price('SOL') : coin === 'kPEPE' ? d.price('kPEPE') : 1500
      expect(`${coin} ${line}: ${seen.filter(x => Math.abs(Number(x) / now - 1) > 0.2).join()}`).toBe(`${coin} ${line}: `)
    }
  }
})

test('layers and test trades that were taken off come back with undo, asked or typed (find 62)', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const names = () => (d.store.get('layers') as { name?: string }[] | undefined ?? []).map(l => l.name).filter(n => n !== undefined).sort().join()
  const paint = () => d.tool('chart', { layers: [{ name: 'mine', values: [97000, 97100, 97200] }, { name: 'other', values: [97000, 97100, 97300] }] })
  await paint()
  expect(names()).toBe('mine,other')
  await d.tool('chart', { clear_layers: true })
  expect(names()).toBe('')
  expect(await d.tool('chart', { undo: true })).toMatch(/Back on BTC: the layers mine, other\./)
  expect(names()).toBe('mine,other')
  await d.tool('chart', { remove_layers: ['mine'] })
  expect(names()).toBe('other')
  expect(await d.cmd('lab-chart', 'undo')).toMatch(/Back on BTC: the layer mine\./)
  expect(names()).toBe('mine,other')
  await d.cmd('lab-mark', 'remove mine')
  expect(names()).toBe('other')
  await d.cmd('lab-mark', 'undo')
  expect(names()).toBe('mine,other')
  // A drawing goes by name from Claude too.
  await d.cmd('lab-mark', '98000 resistance')
  await d.cmd('lab-mark', '96000 support')
  expect(await d.tool('chart', { remove: ['mark 98000'] })).toMatch(/Taken off BTC: level 98,000 resistance\./)
  expect((d.store.get('marks') as { price?: number }[]).map(m => m.price).filter(p => p !== undefined)).toEqual([96000])
})
