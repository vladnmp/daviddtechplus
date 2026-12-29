// 1.5.7, where the streams meet: the try count and the tests read their candles through R1's doors. What Hyperliquid
// sends badly is "could not be read", never "this coin has no candles", and it never holds up a verdict. And the book of
// open troubles goes on when this PC's clock is set back.

import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { INFO_URL } from '../hooks/data'
import { clearDoors, clockBack, noteClock } from '../hooks/door'
import { clearTroubles, openTroubles } from '../hooks/troubles'
import { NOW, engine, typed } from './fixtures'
import type { World } from './fixtures'
import type { Frame } from './fixtures-tries'
import { FRAMES, asSent, madeUpMarket } from './fixtures-tries'
import { PAGE, started } from './fixtures-r1'
import { HOOK, banned } from './fixtures-r2'

const LONG = { timeoutMs: 120_000 }
const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const
/** A market with nothing in it where RULE looks good by luck on 1h (tests/tries_all.test.tsx). */
const LUCKY = 9
const RULE = 'rsi 7 < 40 hold 4 fee 0'
const OLD = Array.from({ length: 11 }, (_, i) => ({ w: `rsi ${5 + i} < 35 hold 4`, u: 1 }))
/** Eleven old tries on each of three other timeframes: too many to count one by one, so their candles are read. */
const LEDGER = {
  ledger: Object.fromEntries(['1m', '5m', '15m'].map(iv => [`BTC ${iv}`, OLD])),
  triesTotal: Object.fromEntries(['1m', '5m', '15m'].map(iv => [`BTC ${iv}`, OLD.length])),
}
type How = { status: number; text: string } | 'throw' | 'never' | null
const ODD = { status: 200, text: JSON.stringify(Array.from({ length: 300 }, (_, i) => ({ time: NOW - i * 3_600_000, close: '1' }))) }

/** The desk on that market, with a door in front of its candles: `how` says how a coin's read on a timeframe ends. */
function made(on: On, how: (iv: string, coin: string) => How, kept0: Record<string, unknown> = {}) {
  const market = madeUpMarket(LUCKY)
  const kept = new Map<string, unknown>(Object.entries(kept0))
  const hung: (() => void)[] = []
  const door = { how }
  on('http.fetch', { url: INFO_URL }, async (_, e, next) => {
    const ask = JSON.parse(typeof e.init?.body === 'string' ? e.init.body : '{}') as { type?: string; req?: { interval?: string; coin?: string } }
    const end = ask.type === 'candleSnapshot' ? door.how(ask.req?.interval ?? '', ask.req?.coin ?? '') : null
    if (end === 'never') return new Promise<never>((_, fail) => void hung.push(() => fail(new Error('fetch failed'))))
    if (end === 'throw') throw new Error('fetch failed')
    if (end !== null) return { value: { status: end.status, ok: end.status < 300, headers: {}, text: end.text } }
    return next(e)
  })
  const w: World = engine(on, {
    candles: coin => {
      const iv = (JSON.parse(w.requests.at(-1) ?? '{}') as { req?: { interval?: string } }).req?.interval as Frame
      const f = FRAMES.find(x => x.iv === iv)
      return f ? asSent(market[iv], coin, iv, f.step) : []
    },
  })
  const clock = mock.clock(on, { now: NOW })
  on('store.get', (_, e) => ({ value: kept.get(e.key) }))
  on('store.set', (_, e) => (kept.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (kept.delete(e.key), { value: undefined }))
  return { clock, door, endHung: () => hung.splice(0).forEach(end => end()) }
}
const luckOf = (text: string) => text.split('\n').find(l => l.startsWith('Luck check')) ?? ''

const WAYS: readonly (readonly [string, How])[] = [
  ['500 null', { status: 500, text: 'null' }],
  ['refused with a page', { status: 403, text: PAGE }],
  ['busy', { status: 429, text: 'null' }],
  ['broken off', 'throw'],
  ['rows in another form', ODD],
  ['a list in another form', { status: 200, text: '{"candles":[]}' }],
  ['cut short', { status: 200, text: '[{"t":17' }],
  ['never', 'never'],
]
for (const [name, how] of WAYS)
  test(`the other timeframes' candles: ${name}; the verdict comes all the same and says what it left out`, LONG, async ($, on) => {
    const d = made(on, iv => (iv === '1h' ? null : how), LEDGER)
    await $.session.start(START)
    let text: string | null = null
    const run = $.command.run(typed('lab-test', `btc ${RULE} on 1h`)).then(r => void (text = r.text ?? ''))
    for (let k = 0; k < 30 && text === null; k++) await d.clock.advance(1000)
    const inTime = text
    d.endHung()
    await run
    expect(inTime).not.toBeNull()
    expect(luckOf(String(inTime))).toMatch(/judged with 30 tries on other timeframes/)
    expect(inTime).toMatch(/^3 earlier tries on BTC 1m, 5m and 15m could not be run again, so the luck check leaves them out/m)
  })

for (const [cmd, args] of [['lab-test', `btc ${RULE} on 1h`], ['lab-after', 'BTC rsi < 30 on 1h'], ['lab-like', 'BTC 1h'], ['lab-swarm', 'BTC 1h: rsi 7 < 40 hold 4; rsi 7 < 30 hold 4']] as const)
  test(`/${cmd}: candles in a form the desk cannot read are "could not be read", never "has only 0 closed candles"`, LONG, async ($, on) => {
    const d = made(on, () => ODD)
    await $.session.start(START)
    const run = async () => (await $.command.run(typed(cmd, args))).text ?? ''
    const text = await run()
    expect(text).not.toMatch(/only 0|0 closed candles/)
    expect(text).toMatch(/could not (be )?read/i)
    expect(text).not.toMatch(banned)
    // Well again: the bad answer is not kept as the coin's history.
    d.door.how = () => null
    expect(await run()).not.toMatch(/could not (be )?read|only 0/i)
  })

test('a coin to compare whose candles the desk cannot read is not said to be on the chart', LONG, async ($, on) => {
  const d = made(on, (_, coin) => (coin === 'ETH' ? ODD : null))
  await $.session.start(START)
  const run = async (args: string) => (await $.command.run(typed('lab-chart', args))).text ?? ''
  await run('BTC 1h')
  expect(await run('compare ETH')).toBe('Hyperliquid changed how it sends candles, so ETH is not on the chart yet. Try again in a minute.\nNext: /lab-chart compare ETH')
  d.door.how = () => null
  expect(await run('compare ETH')).toMatch(/^ETH is on the BTC chart as a % line/)
})

test('the clock set back two hours: a trouble that is over since is not the reason given for a new one', LONG, async ($, on) => {
  let feed: { status: number; body: unknown } = { status: 200, body: { ok: true, alerts: [] } }
  const r = await started($, on, { feed: () => feed }, { alerts: [{ coin: 'BTC', dir: 'above', price: 900_000, note: '', at: NOW }], alertsSeenAt: NOW })
  r.pc.offMs = 2 * 3_600_000
  await r.run('lab-tv', `link ${HOOK}`)
  await r.beats(2)
  feed = { status: 200, body: { ok: true, items: [] } }
  await r.beats(8)
  expect(await r.read()).toMatch(/^TradingView alerts not read since .*: the feed changed how it sends them\./m)
  // The clock is right again, and so is the feed; later the feed is down.
  r.pc.offMs = 0
  feed = { status: 200, body: { ok: true, alerts: [] } }
  await r.beats(4)
  expect(await r.read()).not.toMatch(/TradingView alerts not read/)
  feed = { status: 500, body: null }
  await r.beats(8)
  expect(await r.read()).toMatch(/^TradingView alerts not read since .*: the feed did not answer\.$/m)
})

test('a clock that was ahead and is set right: its own trouble closes too', async () => {
  clearDoors()
  clearTroubles()
  let now = NOW + 2 * 3_600_000
  const $ = { clock: { now: async () => now } } as never
  const theirs = (ms: number) => new Date(NOW + ms).toUTCString()
  for (let k = 0; k < 2; k++) await noteClock($, theirs(0))
  expect(openTroubles().map(t => t.kind)).toEqual(['clock'])
  now = NOW + 1000
  clockBack(now)
  expect(openTroubles().map(t => t.since <= now)).toEqual([true])
  for (let k = 0; k < 2; k++) await noteClock($, theirs(1000))
  expect(openTroubles()).toEqual([])
})
