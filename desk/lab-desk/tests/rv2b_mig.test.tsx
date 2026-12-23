// Review 2b, the migration rule: a member from before 1.5.5 must never get "Tour 1 of 3" after the update, also when
// the one read of the store's keys fails in their first 1.5.5 session. This member never finished the old guide, so their
// keys are all that tells them from a new one (with guideDone in the store the keys are never read).

import { expect, mock, test } from 'claude-code/testing'

import { NOW, candlesFixture, engine, typed } from './fixtures'

test('P. the store\'s keys cannot be read in the first 1.5.5 session: an old member still gets no tour, and none is stored', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const m = new Map<string, unknown>(Object.entries({ watch: ['BTC', 'ETH'], layouts: { swing: ['ema 50'] } }))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  let asked = 0
  on('store.keys', () => {
    asked++
    throw new Error('store busy')
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const said = String((await $.command.run(typed('lab', '') as never)).text ?? '')
  expect(asked).toBeGreaterThan(0)
  expect(said).not.toMatch(/Tour \d of 3/)
  // And the wrong guess is not kept for good: nothing is, so the next session decides again.
  expect(m.get('tourStep')).toBeUndefined()
})
