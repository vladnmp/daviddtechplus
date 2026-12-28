// What the last reviewer of 1.5.11 found (28 Dec 2026), each as the member sees it: a clear in one of two new windows on
// the day of the update, a test run in the other window, a slow save, and a reset on a slow PC.

import { expect, test } from 'claude-code/testing'

import type { Layer } from '../types'
import { listMark } from '../hooks/register'
import { NOW } from './fixtures'
import { LONG, desk, level } from './fixtures-keep'

const H = 3_600_000
type Desk = Awaited<ReturnType<typeof desk>>
/** The saved layers with the last value of each. */
const values = (d: Desk) => (d.kept<Layer[]>('layers') ?? []).filter(l => l.name).map(l => `${l.name} ${l.points?.at(-1)?.[1]}`).sort()
const layer = (name: string, v: number, at = NOW - H): Layer => ({ coin: 'BTC', name, pane: 'price', ink: '#2962ff', at, points: [[NOW - 2 * H, v]] })
const paint = (d: Desk, name: string, v: number) => d.chart({ layers: [{ name, values: [v, v] }] })

test('the day of the update: what one of two new windows clears stays cleared, though 1.5.10 saved the list', LONG, async ($, on) => {
  // As a window on 1.5.10 saved them, before it was closed; both new windows have read them.
  const marks = [level('BTC', 90_000, 'one'), level('BTC', 91_000, 'two')]
  const layers = [layer('model', 1), layer('bias', 2)]
  const d = await desk($, on, { marks, layers, tourStep: 0 })
  await d.say('lab-chart', 'BTC 1h')
  expect(await d.say('lab-mark', 'list')).toContain('level 90,000 one')
  // The other one clears the marks and takes a layer off.
  d.store.set('marks', JSON.stringify([{ joined: listMark(marks) }]))
  d.store.set('layers', JSON.stringify([layers[1], { joined: listMark(layers) }]))
  await d.clock.advance(180_000)
  expect(d.marks()).toEqual([])
  expect(values(d)).toEqual(['bias 2'])
  expect(await d.say('lab-mark', 'list')).not.toContain('90,000')
  await paint(d, 'mine', 7)
  expect(values(d)).toEqual(['bias 2', 'mine 7'])
})

test('a list of 1.5.10 has one number, whenever it is read, and another list has another', LONG, async ($, on) => {
  const d = await desk($, on, { tourStep: 0 })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '90000 mine')
  const joined = () => (d.kept<{ joined?: number }[]>('marks') ?? []).at(-1)?.joined
  const theirs = [level('BTC', 95_000, 'theirs')]
  d.old('marks', theirs)
  await d.clock.advance(65_000)
  expect(joined()).toBe(listMark(theirs))
  d.old('marks', theirs)
  await d.clock.advance(65_000)
  expect(joined()).toBe(listMark(theirs))
  d.old('marks', [...theirs, level('BTC', 96_000)])
  await d.clock.advance(65_000)
  expect(joined()).toBe(listMark([...theirs, level('BTC', 96_000)]))
  expect(listMark(theirs)).not.toBe(listMark([...theirs, level('BTC', 96_000)]))
  expect(d.marks().sort()).toEqual(['BTC 90000 mine', 'BTC 95000 theirs', 'BTC 96000'])
})

test('a test run in another window never swaps the pins of the one run here; the saved list has the one run last', LONG, async ($, on) => {
  const d = await desk($, on, { tourStep: 0 })
  await d.say('lab-chart', 'BTC 1h')
  await paint(d, 'test', 1)
  await d.clock.advance(1_000)
  // The other window runs its own test.
  d.other<Layer>('layers', all => [...all.filter(l => l.name !== 'test'), layer('test', 2, d.clock.now())])
  await paint(d, 'mine', 7)
  expect(values(d)).toEqual(['mine 7', 'test 2'])
  expect(await d.read()).toMatch(/^test: 1\.00$/m)
  // Run again here: now this one is the last.
  await d.clock.advance(1_000)
  await paint(d, 'test', 3)
  expect(values(d)).toEqual(['mine 7', 'test 3'])
  expect(await d.read()).toMatch(/^test: 3\.00$/m)
  // A layer the member names is one for all windows: the one painted last.
  await d.clock.advance(1_000)
  d.other<Layer>('layers', all => [...all.filter(l => l.name !== 'mine'), layer('mine', 8, d.clock.now())])
  await paint(d, 'other', 5)
  expect(values(d)).toEqual(['mine 8', 'other 5', 'test 3'])
})

for (const name of ['test', 'swarm'])
  test(`a ${name} run in another window and cleared there does not come back with the one run here before`, LONG, async ($, on) => {
    const d = await desk($, on, { tourStep: 0 })
    await d.say('lab-chart', 'BTC 1h')
    await paint(d, name, 1)
    await d.clock.advance(1_000)
    // The other window runs its own, and this one looks: its own stays on the chart, theirs in the saved list.
    d.other<Layer>('layers', all => [...all.filter(l => l.name !== name), layer(name, 2, d.clock.now())])
    await paint(d, 'mine', 7)
    expect(values(d)).toEqual(['mine 7', `${name} 2`])
    // Cleared over there: whatever is painted here later, neither of the two is saved again.
    d.other<Layer>('layers', all => all.filter(l => l.name !== name))
    for (const v of [8, 9]) {
      await d.clock.advance(1_000)
      await paint(d, 'mine', v)
      expect(values(d)).toEqual([`mine ${v}`])
      expect(await d.read()).toMatch(new RegExp(`^${name}: 1\\.00$`, 'm'))
    }
    // Run again here, it is a new one: saved as ever.
    await d.clock.advance(1_000)
    await paint(d, name, 3)
    expect(values(d)).toEqual(['mine 9', `${name} 3`])
  })

test('after one save that took too long the next one is waited for, and said as it is', LONG, async ($, on) => {
  const d = await desk($, on, { tourStep: 0 })
  d.down.stuck.add('fees')
  expect(await d.within(d.say('lab-fee', 'BTC 0.02'), 10_000)).toContain('could not save that just now')
  d.down.stuck.clear()
  d.down.late()
  await d.clock.advance(1_000)
  const text = await d.within(d.say('lab-fee', 'BTC 0.03'), 10_000)
  expect(text).not.toContain('could not')
  expect(text).toContain('0.03')
  expect(JSON.stringify(d.kept('fees'))).toContain('0.03')
})

test('while a save hangs the desk does not wait long for the next ones, and it does again once that one has ended', LONG, async ($, on) => {
  const d = await desk($, on, { tourStep: 0 })
  await d.say('lab-chart', 'BTC 1h')
  d.down.stuck.add('*')
  const took = async (command: string, args: string) => {
    const from = d.clock.now()
    const text = await d.within(d.say(command, args), 30_000)
    return { text, ms: d.clock.now() - from }
  }
  expect((await took('lab-fee', 'BTC 0.02')).ms).toBeLessThanOrEqual(2_500)
  // The same note, and another one: no second long wait on a store that is stuck.
  for (const [command, args] of [['lab-fee', 'BTC 0.03'], ['lab-watch', 'ETH SOL']] as const) {
    const got = await took(command, args)
    expect(got.text).not.toBe(null)
    expect(got.ms).toBeLessThanOrEqual(1_000)
  }
  // It ends after all: a save that takes a second and a half is waited for, and said as saved.
  d.down.stuck.clear()
  d.down.late()
  await d.clock.advance(1_000)
  d.down.dropMs = 1_500
  const reset = await took('lab-chart', 'reset everything')
  expect(reset.text).toContain('The desk keeps nothing now.')
})

test('a reset with many notes on a slow PC says that all is wiped once it is; a store gone silent holds it for one of them', LONG, async ($, on) => {
  const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`kept${i}`, i]))
  const d = await desk($, on, { ...many, tourStep: 0 })
  d.down.dropMs = 100
  const text = await d.within(d.say('lab-chart', 'reset everything'), 30_000)
  expect(text).toContain('The desk keeps nothing now.')
  expect(text).not.toContain('Could not be wiped')
  d.down.dropMs = 0
  for (const [k, v] of Object.entries(many)) d.store.set(k, String(v))
  d.down.stuck.add('*')
  const from = d.clock.now()
  expect(await d.within(d.say('lab-chart', 'reset everything'), 30_000)).toContain('Could not be wiped just now')
  expect(d.clock.now() - from).toBeLessThan(6_000)
})
