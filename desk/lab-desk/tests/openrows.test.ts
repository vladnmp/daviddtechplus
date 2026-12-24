// The rows of open trades (1.5.7, stream P): their order and numbers, what each says, and every form at every width. What
// is held against a member's eye here: a stop is never said to be missing when it was not read, nothing is cut off, play
// money always says play, and a sum over some trades never looks like the sum of all.
import { expect, test } from 'claude-code/testing'

import { cutRows, findRow, FULL_ROWS, isToLook, listRows, openRows, programTrouble, rowName, saidRows, stopsSaid, takesOf } from '../hooks/openrows'
import { flatRow, fullForm, HISTORY_ASK, headLines, lastedWords, moneyWords, moreButton, openReply, openState, orderWords, paneForm, plainWords, priceWords, railForm, restLine, rowButton, rowMissing, rowSentence, rowWord, stopCell, termForm, TROUBLE_ASK, UNDER_LINES } from '../hooks/openwords'
import type { Form, OpenLook, Words } from '../hooks/openwords'
import type { LiveView, OpenOrder, OpenTrade, Row, StopState } from '../hooks/opentypes'
import { AT, closeLimit, DAY, DESKS, entryOrder, HOUR, loneOrder, MIN, OF, openList, planOrders, planProgram, planTrades, playOpen, PRICES, program, PROGRAMS, READ_AT, stopAt, stopOrder, takeOrder, trade } from './fixtures-open'
import type { Desk } from './fixtures-open'

const T = (w: readonly { text: string }[]) => plainWords(w)
const long = (s: string) => [...s].length

const lookOf = (d: Pick<Desk, 'list' | 'program' | 'prices' | 'isPractice'>, now = AT): OpenLook => ({ list: d.list, rows: listRows(d.list, d.program, d.prices), now, ...(d.isPractice ? { isPractice: true } : {}) })
const deskNamed = (part: string): Desk => {
  const d = DESKS.find(x => x.name.includes(part))
  if (!d) throw new Error(`no made-up desk called ${part}`)
  return d
}

/** Every line of a form: each row's own line and the ones under it. */
const formLines = (f: Form): { row: Row; text: string; isUnder: boolean }[] => f.rows.flatMap(r => [{ row: r.row, text: T(flatRow(f, r)), isUnder: false }, ...r.under.map(u => ({ row: r.row, text: T(u), isUnder: true }))])

const PANES = [62, 70, 78, 93, 105, 116]
const TERMS = [37, 39, 53, 79, 99, 105]
const FULLS: [number, boolean][] = [[38, true], [40, true], [54, true], [80, true], [100, true], [41, false], [52, false], [62, false], [93, false], [137, false]]

type Placed = { where: string; room: number; lines: ReturnType<typeof formLines> }
/** All forms of some rows, each with the room it was given. */
function everyForm(rows: readonly Row[], now = AT): Placed[] {
  return [
    { where: 'rail', room: 42, lines: formLines(railForm(rows, 42, now)) },
    ...PANES.map(c => ({ where: `pane ${c}`, room: c, lines: formLines(paneForm(rows, c, now)) })),
    ...TERMS.map(c => ({ where: `terminal ${c}`, room: c, lines: formLines(termForm(rows, c, now)) })),
    ...FULLS.map(([c, isTerm]) => ({ where: `full ${c}${isTerm ? ' terminal' : ''}`, room: isTerm ? c - 3 : c, lines: formLines(fullForm(rows, c, now, isTerm)) })),
    ...[37, 48].map(c => ({ where: `button ${c}`, room: c, lines: rows.map(row => ({ row, text: rowButton(row, c, now), isUnder: false })).filter(l => l.text !== '') })),
  ]
}
const HEADS: [number, { isTerm?: boolean; lines?: 1 | 2 }][] = [[23, {}], [30, {}], [41, {}], [42, { lines: 2 }], [52, {}], [62, {}], [81, {}], [104, {}], [35, { isTerm: true }], [37, { isTerm: true }], [51, { isTerm: true }], [77, { isTerm: true }], [103, { isTerm: true }]]
const headsOf = (look: OpenLook) => HEADS.flatMap(([room, how]) => headLines(look, room, how).map(w => ({ room, text: T(w) })))

/** Everything a member can read of one desk. */
const allWords = (look: OpenLook): string[] => [...everyForm(look.rows, look.now).flatMap(p => p.lines.map(l => l.text)), ...headsOf(look).map(h => h.text), ...openReply(look, { isShown: true }).split('\n'), ...look.rows.map(r => rowSentence(r, look.now))]

/** One own long ETH with this stop, its orders, and the row it becomes. */
const ethWith = (stop: StopState, orders: OpenOrder[] = [], more: Partial<OpenTrade> = {}): Row => openRows([trade('ETH', 'long', 2, 1518.2, stop, more)], orders, null, PRICES)[0] as Row

// ---- the plan's example ----

test('the plan\'s example reads as planned: three trades, an order alone and the play trade, one order of rows', () => {
  const look = lookOf(deskNamed('example'))
  expect(look.rows.map(r => `${r.no} ${rowName(r)}`)).toEqual(['1 BTC short', '2 ETH long', '3 SOL long', '4 HYPE', '5 ETH long play'])
  expect(T(headLines(look, 81)[0] as Words)).toBe('Open trades 3 · 6 orders · +$62.80 · 1 no stop')
  expect(formLines(paneForm(look.rows, 93, AT)).map(l => l.text)).toEqual([
    'BTC       short 0.05  +$18.00  +0.4%  no stop · liq 104,200',
    'ETH       long 2       +$6.40  +0.2%  stop 1,513.80  take profit 1,527.00  +1 order',
    'SOL       long 12     +$38.40  +1.8%  stop 178.00    take profit 192.00',
    'HYPE      long order 40 at 30.50 · 2.9% away',
    'ETH       long play      about +0.1%  stop 1,516.27  take profit 1,525.39  ends by 14:07',
  ])
  expect(formLines(termForm(look.rows, 53, AT)).map(l => l.text)).toEqual([
    'BTC   short 0.05  +$18.00  +0.4%  no stop',
    'ETH   long 2       +$6.40  +0.2%  stop 1,513.80  +2',
    'SOL   long 12     +$38.40  +1.8%  stop 178.00    +1',
    'HYPE  long order 40 at 30.50 · 2.9% away',
    'ETH   long play      about +0.1%  stop 1,516.27',
  ])
  expect(look.rows.map(r => rowButton(r, 37, AT))).toEqual(['BTC short +$18.00 no stop', 'ETH long +$6.40', 'SOL long +$38.40', 'HYPE long order 30.50', 'ETH long play about +0.1%'])
})

test('the reply says the same list with the same numbers, the play trade apart, and one next step', () => {
  const reply = openReply(lookOf(deskNamed('example')), { isShown: true })
  expect(reply.split('\n')).toEqual([
    'Open now, 14:05 UTC. The desk only reads.',
    `Your Hyperliquid account ${OF}: 3 trades, 6 orders, +$62.80.`,
    '1. BTC short 0.05 from 97,480: +$18.00 (+0.4%). No stop on Hyperliquid. Liquidation 104,200. Open 1d 4h.',
    '2. ETH long 2 from 1,518.20: +$6.40 (+0.2%). Stop 1,513.80, take profit 1,527.00, long order 1 at 1,515.20. Open 36m.',
    '3. SOL long 12 from 182.40: +$38.40 (+1.8%). Stop 178.00, take profit 192.00. Open 5h.',
    '4. HYPE long order 40 at 30.50, 2.9% from the price. Nothing open on HYPE.',
    'Binance test, play money (your program):',
    "5. ETH long play 0.0329 from 1,519.31. Stop 1,516.27 and take profit 1,525.39 rest there. Ends by 14:07 UTC. About +0.1% by Hyperliquid's price; its own result is said when it closes.",
    'The pane shows the same list. "Open BTC" shows it on its chart.',
    'Next: /lab-trades open BTC',
  ])
})

// ---- the stop ----

test('each stop state has its own words, in full and where two prices do not fit', () => {
  const said = (stop: StopState, orders: OpenOrder[] = []) => [T(stopCell(ethWith(stop, orders))), T(stopCell(ethWith(stop, orders), 'short'))]
  const two = [stopOrder('ETH', 'long', 1500, 1), stopOrder('ETH', 'long', 1510, 1)]
  expect(said(stopAt(1513.8))).toEqual(['stop 1,513.80', 'stop 1,513.80'])
  expect(said(stopAt(1510, 2), two)).toEqual(['2 stops, first 1,510.00', '2 stops'])
  expect(said({ is: 'part', px: 1510, count: 1, size: 0.5 })).toEqual(['stop 1,510.00 for 0.5', 'stop for part'])
  expect(said({ is: 'part', px: 1510, count: 2, size: 1.5 }, two)).toEqual(['2 stops for 1.5, first 1,510.00', 'stop for part'])
  expect(said({ is: 'check', px: 1510, count: 1, why: 'opens' })).toEqual(['check stop 1,510.00', 'check stop'])
  expect(said({ is: 'check', px: 1100, count: 1, why: 'late' })).toEqual(['check stop 1,100.00', 'check stop'])
  expect(said({ is: 'none' })).toEqual(['no stop', 'no stop'])
  expect(said({ is: 'new' })).toEqual(['stop: reading', 'stop: reading'])
  expect(said({ is: 'unread' })).toEqual(['stop not read', 'stop not read'])
  expect(said({ is: 'unread', px: 1510 })).toEqual(['stop not read', 'stop not read'])
  expect(said({ is: 'watched', px: 1510 })).toEqual(['stop 1,510.00', 'stop 1,510.00'])
  expect(said({ is: 'unset', px: 1510 })).toEqual(['stop not set yet', 'stop not set'])
  expect(said({ is: 'kept', px: 1510 })).toEqual(['stop still at the exchange', 'stop still rests'])
  expect(said({ is: 'unwatched', px: 1510 })).toEqual(['stop not watched now', 'stop not watched now'])
  expect(said({ is: 'asked' })).toEqual(['order not answered', 'no answer'])
})

test('only two good reads make "no stop": a trade without a stop order that was not read, or read once, never says it', () => {
  for (const stop of [{ is: 'new' }, { is: 'unread' }, { is: 'unread', px: 1500 }] as StopState[]) {
    const list = openList([trade('ETH', 'long', 2, 1518.2, stop)])
    const look = lookOf({ list, program: null, prices: PRICES })
    for (const s of allWords(look)) expect(s).not.toMatch(/no stop/i)
    // Nor is it silent: every place says that the stop is not known.
    for (const h of headsOf(look).filter(x => !/^Open trades 1/.test(x.text) || x.room !== 42)) expect(h.text).toMatch(/stop: reading|stop not read/)
    for (const p of everyForm(look.rows).filter(x => !x.where.startsWith('button'))) expect(p.lines.some(l => /stop: reading|stop not read/.test(l.text))).toBe(true)
  }
  expect(allWords(lookOf(deskNamed('take profit and no stop'))).filter(s => /no stop/i.test(s)).length).toBeGreaterThan(20)
})

test('a stop that was not read is not said twice: the order of the older read is "it was", never beside it as a stop', () => {
  const rows = openRows([trade('SOL', 'long', 12, 182.4, { is: 'unread' })], [stopOrder('SOL', 'long', 178), takeOrder('SOL', 'long', 192)], null, PRICES)
  expect(formLines(fullForm(rows, 80, AT, true))[1]?.text).toBe('stop not read, it was 178.00 · take profit 192.00')
  for (const l of everyForm(rows).flatMap(p => p.lines)) expect(l.text).not.toMatch(/stop 178/)
  expect(rowSentence(rows[0] as Row, AT)).toContain('Its stop could not be read just now; the last one known is 178.00.')
  expect(rowSentence(rows[0] as Row, AT)).not.toMatch(/, stop 178|Stop 178/)
})

test('a stop to check says what is wrong with it, and its liquidation price stands beside it when it would come too late', () => {
  const opens = ethWith({ is: 'check', px: 1500, count: 1, why: 'opens' }, [stopOrder('ETH', 'long', 1500, 2, false)], { liquidation: 1204.5 })
  expect(formLines(fullForm([opens], 80, AT, true))[1]?.text).toBe('check stop 1,500.00, could open a new short')
  expect(rowSentence(opens, AT)).toContain('is not marked "reduce only": once the position closes it would open a short.')
  const late = ethWith({ is: 'check', px: 1100, count: 1, why: 'late' }, [stopOrder('ETH', 'long', 1100)], { liquidation: 1204.5 })
  expect(formLines(fullForm([late], 80, AT, true))[1]?.text).toBe('check stop 1,100.00, past the liquidation price · liq 1,204.50')
  expect(rowSentence(late, AT)).toContain('Its stop 1,100.00 is past the liquidation price 1,204.50, so it would come too late.')
})

test('one button a trade says the stop unless it is in order, and the next step goes to the trade without one', () => {
  const look = lookOf(deskNamed('Every state a stop'))
  expect(look.rows.map(r => rowButton(r, 37, AT))).toEqual(['BTC long +$1,060.00 stop for part', 'ETH long +$128.40', 'SOL long +$224.00 check stop', 'HYPE long +$284.00 check stop', 'AVAX short +$90.00 no stop', 'LINK long +$40.80', 'XRP long +$10.72 stop not read', 'DOGE short +$44.00 stop for part'])
  // SOL's stop to check stands higher in the list; AVAX has none at all.
  expect(openReply(look)).toMatch(/\nNext: \/lab-trades open AVAX$/)
})

// ---- order, numbers, cutting ----

test('rows and numbers stay put while a trade\'s value moves over another one\'s: 10,049 and 10,051', () => {
  const trades = [trade('ETH', 'long', 1, 10_050, stopAt(9_000)), trade('SOL', 'long', 100, 100, stopAt(90))]
  const at = (sol: number) => openRows(trades, [], null, { ETH: 10_050, SOL: sol }).map(r => `${r.no} ${r.coin} ${Math.round((r.price ?? 0) * (r.size ?? 0))}`)
  expect(at(100.49)).toEqual(['1 ETH 10050', '2 SOL 10049'])
  expect(at(100.51)).toEqual(['1 ETH 10050', '2 SOL 10051'])
  // Nor does a price that is missing move a row, or the order the reads came in.
  expect(openRows([...trades].reverse(), [], null, {}).map(r => r.coin)).toEqual(['ETH', 'SOL'])
})

test('a list that is cut keeps the trade without a stop, then the one to check, with their own numbers, in every place', () => {
  const { rows } = lookOf(deskNamed('Twenty'))
  const none = rows.find(r => r.stop?.is === 'none') as Row
  const check = rows.find(r => r.stop?.is === 'check') as Row
  expect([none.no, check.no]).toEqual([18, 3])
  for (const max of [1, 2, 4, 6, 8, FULL_ROWS]) {
    const { shown, hidden } = cutRows(rows, max)
    expect(shown.length).toBe(max)
    expect(hidden).toBe(21 - max)
    expect(shown).toContain(none)
    if (max > 1) expect(shown).toContain(check)
    expect(shown.map(r => r.no)).toEqual([...shown.map(r => r.no)].sort((a, b) => a - b))
  }
  expect(cutRows(rows, 4).shown.map(r => r.no)).toEqual([1, 2, 3, 18])
  expect(cutRows(rows, 21)).toEqual({ shown: rows, hidden: 0 })
  // "+1 more" is one more row; the line that counts orders without a chart is no row, and goes before one.
  const alone = lookOf(deskNamed('Orders and no trade')).rows
  expect([4, 5, 6].map(max => [cutRows(alone, max).shown.map(r => r.no), cutRows(alone, max).hidden])).toEqual([[[1, 2, 3, 4], 1], [[1, 2, 3, 4, 5], 1], [[1, 2, 3, 4, 5, 0], 0]])
  expect(moreButton(3)).toBe('+3 more')
  expect(restLine(9)).toBe('and 9 more: ask "show my open trades"')
  // A play trade without a stop is no alarm, and takes no place from one of the member's own.
  const play = openRows([], [], program({ open: playOpen({ stop: null }) }), PRICES)[0] as Row
  expect(play.stop?.is).toBe('none')
  expect(isToLook(play)).toBe(false)
})

test('the member\'s own trade and the play trade on one coin are two rows, and every line of the play one says play', () => {
  const { rows } = lookOf(deskNamed('example'))
  expect(rows.filter(r => r.coin === 'ETH').map(r => r.id)).toEqual(['|ETH|long', 'play|ETH|long'])
  for (const [name, v] of PROGRAMS) {
    const list = openRows([trade('ETH', 'long', 2, 1518.2, stopAt(1513.8))], [], v, PRICES)
    const play = list[1] as Row
    expect(play.account).toBe('play')
    for (const p of [...everyForm(list), ...everyForm([play])]) {
      for (const l of p.lines.filter(x => !x.isUnder)) expect(`${name}, ${p.where}: ${/\bplay\b/.test(l.text)}`).toBe(`${name}, ${p.where}: ${l.row === play}`)
      // Play money is no money won or lost: no $ and no green or red.
      for (const l of p.lines.filter(x => x.row === play)) expect(l.text).not.toMatch(/\$/)
    }
    const tones = [railForm([play], 42, AT), paneForm([play], 116, AT), fullForm([play], 100, AT, true)].flatMap(f => f.rows.flatMap(r => [...r.cells.flatMap(c => c.words), ...r.under.flat()])).map(b => b.tone)
    expect(tones.includes('ok') || tones.includes('err')).toBe(false)
    expect(rowSentence(play, AT)).toMatch(/\bplay\b/)
    expect(rowName(play)).toMatch(/ play$/)
    expect(rowWord(play)).toBe('ETH play')
  }
})

// ---- every width ----

test('no form is wider than its place, at any width, for everything a member may hold', () => {
  for (const d of DESKS) {
    const look = lookOf(d)
    for (const h of headsOf(look)) expect(`${d.name}: ${long(h.text) <= h.room ? 'fits' : `${h.room} < ${h.text}`}`).toBe(`${d.name}: fits`)
    for (const p of everyForm(look.rows)) for (const l of p.lines) expect(`${d.name}, ${p.where}: ${long(l.text) <= p.room ? 'fits' : l.text}`).toBe(`${d.name}, ${p.where}: fits`)
  }
  for (const [name, v] of PROGRAMS) for (const p of everyForm(openRows([], [], v, PRICES))) for (const l of p.lines) expect(`${name}, ${p.where}: ${long(l.text) <= p.room ? 'fits' : l.text}`).toBe(`${name}, ${p.where}: fits`)
})

/** The same made-up numbers in every run. */
function dice(seed: number) {
  let s = seed
  const next = () => (s = (s * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648
  return { next, pick: <X>(list: readonly X[]): X => list[Math.floor(next() * list.length)] as X }
}
const COINS = [...Object.keys(PRICES), 'FARTCOIN', 'xyz:SILVER', 'xyz:EUR']
function rolled(seed: number): { list: ReturnType<typeof openList>; program: LiveView | null; prices: Record<string, number> } {
  const { next, pick } = dice(seed)
  const trades: OpenTrade[] = []
  const resting: OpenOrder[] = []
  const prices: Record<string, number> = {}
  for (const coin of COINS.filter(() => next() < 0.4)) {
    const entry = 10 ** (next() * 10 - 5)
    const side = pick(['long', 'short'] as const)
    const size = Number((10 ** (next() * 9 - 1) / entry).toPrecision(pick([1, 3, 6])))
    const near = (by: number) => Number((entry * (1 + by * (side === 'long' ? 1 : -1))).toPrecision(5))
    if (next() < 0.9) prices[coin] = entry * (0.6 + next() * 0.9)
    if (next() < 0.25) {
      for (let i = 0; i <= next() * 8; i++) resting.push(loneOrder(coin, pick(['long', 'short', null] as const), next() < 0.9 ? near(-0.05 * i) : null, size))
      continue
    }
    const stops = Math.floor(next() * 3)
    for (let i = 0; i < stops; i++) resting.push(stopOrder(coin, side, near(-0.03 * (i + 1)), stops > 1 || next() < 0.3 ? size / 2 : null, next() < 0.8))
    for (let i = 0; i < next() * 4 - 1; i++) resting.push(next() < 0.5 ? takeOrder(coin, side, near(0.04 * (i + 1)), next() < 0.5 ? size / 2 : null) : closeLimit(coin, side, near(pick([-0.01, 0.02])), size / 3))
    if (next() < 0.3) resting.push(entryOrder(coin, side, near(-0.01), size))
    const px = near(-0.03)
    const stop = pick<StopState>(stops === 0 ? [{ is: 'none' }, { is: 'new' }, { is: 'unread' }, { is: 'unread', px }] : [stopAt(px, stops), { is: 'part', px, count: stops, size: size / 2 }, { is: 'check', px, count: 1, why: pick(['opens', 'late'] as const) }, { is: 'unread', px }])
    const state = next() < 0.85 ? 'open' : pick(['checking', 'closed'] as const)
    trades.push(trade(coin, side, size, entry, stop, { state, since: next() < 0.9 ? AT - next() * 400 * DAY : null, liquidation: next() < 0.6 ? near(-0.2) : null, ...(state === 'closed' && next() < 0.8 ? { end: { at: AT - 3 * MIN, px, money: next() < 0.8 ? (next() - 0.5) * size * entry : null, pct: 1, cause: pick(['stop', 'take', 'limit', 'liquidated', 'unknown'] as const) } } : {}) }))
  }
  return { list: openList(trades, resting, { others: pick([0, 0, 1, 12]) }), program: next() < 0.5 ? (pick(PROGRAMS)[1] as LiveView) : null, prices }
}

test('12 made-up accounts, big and tiny, long names and ladders: nothing is too wide, cut off, missing or not a number', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const look = lookOf(rolled(seed))
    for (const h of headsOf(look)) expect(`${seed}: ${long(h.text) <= h.room ? 'fits' : `${h.room} < ${h.text}`}`).toBe(`${seed}: fits`)
    const said: string[] = []
    for (const p of everyForm(look.rows)) {
      for (const l of p.lines) {
        said.push(l.text)
        if (long(l.text) > p.room) expect(`${seed}, ${p.where} (${p.room})`).toBe(l.text)
      }
      // Every row is there with its coin, and no more than two lines stand under one.
      if (!p.where.startsWith('button')) for (const row of look.rows) {
        const own = p.lines.filter(l => l.row === row)
        if (own.length < 1 || own.length > 1 + UNDER_LINES || (own[0]?.text ?? '').trim() === '') expect(`${seed}, ${p.where}: ${rowName(row)}`).toBe('one line and at most two under it')
      }
    }
    for (const s of [...said, ...openReply(look).split('\n')]) if (/NaN|undefined|Infinity|null|\[object|\s-?0\.0+\s|e[-+]\d/.test(s)) expect(`${seed}: ${s}`).toBe('a number or a word')
  }
})

test('a narrower place never drops the stop: whatever goes, each of the member\'s own open trades still says how it is', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { rows } = lookOf(rolled(seed))
    const own = rows.filter(r => r.kind === 'trade' && r.account === '' && r.state === 'open')
    for (const p of everyForm(rows).filter(x => !x.where.startsWith('button'))) for (const r of own) {
      const text = p.lines.filter(l => l.row === r).map(l => l.text).join(' | ')
      const want = { stop: /\bstop \d|stop set|\d stops/, part: /stop (\S+ )?for|stops for/, check: /check stop/, none: /no stop/, new: /stop: reading/, unread: /stop not read/ }[r.stop?.is as 'stop']
      if (!want.test(text)) expect(`${seed}, ${p.where}, ${r.stop?.is}: ${text}`).toBe('says how its stop stands')
    }
  }
})

test('money stands under money: the numbers of one list end in one column', () => {
  const { rows } = lookOf(deskNamed('Markets, tiny'))
  for (const f of [paneForm(rows, 93, AT), termForm(rows, 79, AT), railForm(rows, 42, AT), fullForm(rows, 93, AT, false)]) {
    const ends = f.rows.map(r => /[+−]\$[\d.,MK]+/i.exec(T(flatRow(f, r)))).map(m => (m ? m.index + m[0].length : -1))
    expect(new Set(ends).size).toBe(1)
    const percent = f.rows.map(r => T(flatRow(f, r)).indexOf('%'))
    expect(new Set(percent).size).toBe(1)
  }
})

// ---- every order ----

test('every resting order is a cell of a row or is counted, and the head counts them all', () => {
  const desks = [...DESKS.filter(d => d.list).map(d => ({ name: d.name, list: d.list as NonNullable<Desk['list']>, program: d.program, prices: d.prices })), ...Array.from({ length: 100 }, (_, i) => ({ name: `made up ${i + 1}`, ...rolled(i + 1) }))]
  for (const d of desks) {
    const rows = listRows(d.list, d.program, d.prices)
    const own = rows.filter(r => r.account === '')
    expect(`${d.name}: ${own.reduce((n, r) => n + r.orders.length, 0)}`).toBe(`${d.name}: ${d.list.resting.length}`)
    for (const r of own.filter(x => x.kind === 'trade')) {
      expect(`${d.name}, ${rowName(r)}: ${stopsSaid(r.stop, r.orders) + (r.take ? 1 : 0) + r.more}`).toBe(`${d.name}, ${rowName(r)}: ${r.orders.length}`)
      expect(r.more).toBeGreaterThanOrEqual(0)
    }
  }
  const { list, rows } = lookOf(deskNamed('Orders and no trade'))
  expect(T(headLines({ list, rows, now: AT }, 60)[0] as Words)).toBe('Open trades: none · 10 orders')
  expect(rows[rows.length - 1]).toMatchObject({ kind: 'others', no: 0, more: 2 })
})

test('orders have the names a member knows: a long order, a take profit, a closing order, a stop for a part', () => {
  const r = { side: 'long', size: 2, entry: 1518.2 } as const
  expect(orderWords(entryOrder('ETH', 'long', 1515.2, 1), r)).toBe('long order 1 at 1,515.20')
  expect(orderWords(takeOrder('ETH', 'long', 1527), r)).toBe('take profit 1,527.00')
  expect(orderWords(closeLimit('ETH', 'long', 1540, 0.5), r)).toBe('take profit 1,540.00 for 0.5')
  // It closes the trade at a loss, so it is no take profit.
  expect(orderWords(closeLimit('ETH', 'long', 1500, 0.5), r)).toBe('closing order 0.5 at 1,500.00')
  expect(orderWords(stopOrder('ETH', 'long', 1500, 0.5), r)).toBe('stop 1,500.00 for 0.5')
  expect(orderWords(loneOrder('ETH', 'short', null, 2), { side: null, size: null, entry: null })).toBe('short order 2, price not read')
  expect(takesOf(ethWith({ is: 'none' }, [takeOrder('ETH', 'long', 1600), takeOrder('ETH', 'long', 1540), closeLimit('ETH', 'long', 1500, 1)])).map(o => o.trigger)).toEqual([1540, 1600])
  // An order on a coin that has a market's name is not the market's: both come by their full names.
  const gold = openRows([trade('xyz:GOLD', 'long', 1, 4480, stopAt(4390))], [stopOrder('xyz:GOLD', 'long', 4390), stopOrder('GOLD', 'long', 3)], null, PRICES)
  expect(gold.map(x => [x.coin, x.orders.length, x.more])).toEqual([['xyz:GOLD', 1, 0], ['GOLD', 1, 0]])
  // Left behind after their trade closed: a stop is called a stop, and what can only close has no side.
  const NONE = { side: null, size: null, entry: null }
  expect(orderWords({ ...stopOrder('BTC', 'short', 99_000, 0.25), isReduceOnly: true }, NONE)).toBe('stop order 0.25 at 99,000')
  expect(orderWords({ ...stopOrder('BTC', 'short', 99_000, 0.25), isReduceOnly: false }, NONE)).toBe('long stop order 0.25 at 99,000')
  expect(orderWords({ ...takeOrder('BTC', 'short', 90_000), isReduceOnly: true }, NONE)).toMatch(/^take profit order .*at 90,000$/)
  const left = openRows([], [stopOrder('BTC', 'short', 99_000), takeOrder('BTC', 'short', 90_000)].map(o => ({ ...o, isReduceOnly: true })), null, {})
  expect(formLines(paneForm(left, 93, AT))[0]?.text).toBe('BTC      2 closing orders, 99,000 to 90,000')
  // An order without a price does not shake the others out of their order.
  const mixed = openRows([], [loneOrder('SOL', 'long', null, 1), loneOrder('SOL', 'long', 150, 1), loneOrder('SOL', 'long', null, 2), loneOrder('SOL', 'long', 180, 1)], null, PRICES)[0] as Row
  expect(mixed.orders.map(o => o.limit)).toEqual([180, 150, null, null])
})

test('a ladder of orders is not read out: the nearest five and how many more', () => {
  const ladder = Array.from({ length: 40 }, (_, i) => loneOrder('SOL', 'long', 180 - i, 1))
  const rows = openRows([], ladder, null, PRICES)
  expect(rowSentence(rows[0] as Row, AT)).toBe('SOL long order 1 at 180.00, long order 1 at 179.00, long order 1 at 178.00, long order 1 at 177.00, long order 1 at 176.00 and 35 more orders. Nothing open on SOL.')
  expect(formLines(paneForm(rows, 93, AT))[0]?.text).toBe('SOL      40 long orders, 180.00 to 141.00')
})

// ---- not read is not nothing ----

test('what could not be read is said so: no head, row or reply calls it empty, and no old result is shown as one of now', () => {
  const first = lookOf(deskNamed('very first read failed'))
  expect(openState(first)).toBe('failed')
  for (const s of allWords(first)) expect(s).not.toMatch(/nothing (is )?open now|none|no open trade|stop set|on all/i)
  expect(openReply(first)).toContain('could not be read yet: no internet on this PC. That does not mean that nothing is open')

  const orders = lookOf(deskNamed('Nothing open, orders not read'))
  expect(openState(orders)).toBe('failed')
  for (const h of headsOf(orders)) expect(h.text).toContain('orders not read')
  expect(openReply(orders)).toContain('Its orders could not be read just now, so there may be some.')
  expect(openReply(orders)).not.toMatch(/no resting orders|nothing open now/)

  const old = lookOf(deskNamed('rows of the read before'))
  expect(T(headLines(old, 81)[0] as Words)).toBe('Open trades 3 · Hyperliquid does not answer · read 14:02 UTC')
  expect(old.rows.filter(r => r.account === '').every(r => r.isOld && r.money === null && r.move === null)).toBe(true)
  for (const s of allWords(old)) expect(s).not.toMatch(/\$\d|no stop/i)
  for (const h of headsOf(old)) expect(h.text).toMatch(/not read|does not answer/)
  expect(rowSentence(old.rows[3] as Row, AT)).not.toMatch(/Nothing open/)

  // A good answer of two minutes ago is no "now", and after five the age stays before the sum.
  const held = lookOf(deskNamed('Nothing was open'))
  expect(T(headLines(held, 81)[0] as Words)).toBe(`Open trades: ${OF} had nothing open, read 2 min ago`)
  for (const h of headsOf(held)) expect(h.text).toMatch(/read 2 min ago/)
  for (const s of allWords(held)) expect(s).not.toMatch(/open now[^,]|nothing open now/)
  expect(openReply(held)).toContain('had nothing open and no resting orders, read 2 min ago.')
  const stale = lookOf(deskNamed('Held back for long'))
  for (const c of [35, 41, 52, 81]) expect(T(headLines(stale, c)[0] as Words)).toMatch(/1 no stop · read 9 min ago$/)

  // The stops when the orders alone failed: rows, money, and not one word that they are missing or set.
  const half = lookOf(deskNamed('Orders not read'))
  expect(T(headLines(half, 81)[0] as Words)).toBe('Open trades 3 · +$62.80 · stops not read')
  for (const s of allWords(half)) expect(s).not.toMatch(/no stop|stop set|on all|0 orders|no resting/i)
})

test('a trade without a price, an entry or a size says so and spoils no sum', () => {
  const look = lookOf(deskNamed('entry of zero'))
  const [btc, , newcoin, sol] = look.rows as [Row, Row, Row, Row]
  expect([newcoin.coin, newcoin.price, newcoin.money]).toEqual(['NEWCOIN', null, null])
  expect([sol.coin, sol.entry, sol.move, sol.money]).toEqual(['SOL', null, null, null])
  expect(Math.abs((btc.money ?? 0) - 18) < 1e-6).toBe(true)
  expect(T(headLines(look, 81)[0] as Words)).toBe('Open trades 4 · 3 orders · +$24.40 for 2 of 4 · 1 stop not read')
  expect(openReply(look)).toContain('3. NEWCOIN long 100 from 4.20. Its price could not be read, so there is no result now.')
  expect(openReply(look)).toContain('4. SOL long 12. Its entry price could not be read, so there is no result.')
  const dark = lookOf({ list: openList(planTrades(), planOrders()), program: null, prices: {} })
  expect(T(headLines(dark, 81)[0] as Words)).toBe('Open trades 3 · 6 orders · result not known · 1 no stop')
  const noSize = openRows([trade('ETH', 'long', 0, 1518.2, { is: 'new' })], [], null, PRICES)[0] as Row
  expect([noSize.size, noSize.money, noSize.move !== null]).toEqual([null, null, true])
})

test('the head says "on all" only when a stop covers every trade, and names the worst where room is short', () => {
  const headOf = (stops: StopState[], columns = 81) => T(headLines(lookOf({ list: openList(stops.map((s, i) => trade(['BTC', 'ETH', 'SOL', 'HYPE'][i] as string, 'long', 1, 100, s))), program: null, prices: {} }), columns)[0] as Words)
  expect(headOf([stopAt(90), stopAt(90)])).toBe('Open trades 2 · result not known · stops on all')
  expect(headOf([stopAt(90)])).toBe('Open trades 1 · result not known · stop set')
  for (const s of [{ is: 'part', px: 90, count: 1, size: 0.5 }, { is: 'check', px: 90, count: 1, why: 'opens' }, { is: 'none' }, { is: 'new' }, { is: 'unread' }] as StopState[]) expect(headOf([stopAt(90), s])).not.toMatch(/on all|stop set/)
  const mixed: StopState[] = [{ is: 'part', px: 90, count: 1, size: 0.5 }, { is: 'unread' }, { is: 'check', px: 90, count: 1, why: 'late' }, { is: 'none' }]
  expect(headOf(mixed, 104)).toBe('Open trades 4 · result not known · 1 no stop · 1 check stop · 1 stop not read · 1 stop for part')
  expect(headOf(mixed, 60)).toBe('Open 4 · result not known · 1 no stop · 1 check stop')
  for (const c of [20, 23, 30, 40, 50, 70]) expect(headOf(mixed, c)).toContain('1 no stop')
  // Even beside a button in a pane of 320 px the word on the stops is what stays.
  expect(headOf([stopAt(90), { is: 'unread' }, stopAt(90), stopAt(90)], 23)).toBe('1 stop not read')
})

test('each state of the list has its one line', () => {
  const head = (part: string, columns = 81) => T(headLines(lookOf(deskNamed(part)), columns)[0] as Words)
  expect(head('Before the first')).toBe('Open trades: reading…')
  expect(head('No address, no program')).toBe('Open trades: none yet')
  expect(head('No address, the program')).toBe('Open trades: play money')
  expect(head('Nothing open')).toMatch(/^Open trades: none/)
  expect(T(headLines(lookOf({ list: openList([]), program: null, prices: {} }), 81)[0] as Words)).toBe(`Open trades: ${OF} has nothing open now`)
  expect(head('Practice')).toBe('Open trades: back when you leave practice')
  expect(head('held its own reads')).toBe('Open trades 3 · 6 orders · +$62.80 · 1 no stop · read 2 min ago')
  expect(DESKS.map(d => openState(lookOf(d))).filter((s, i, a) => a.indexOf(s) === i).sort()).toEqual(['empty', 'failed', 'list', 'noaddress', 'practice', 'reading'])
  // The practice reply shows no trade: its numbers would be of today, on a chart that stands in the past.
  expect(openReply(lookOf(deskNamed('Practice')))).toBe('You are practising, so your open trades wait: they are back when you leave practice.\nNext: /lab-chart practice off')
})

// ---- closed, checking, the program ----

test('a trade that just closed keeps its place with its result, and its order that still rests is a row of its own', () => {
  const look = lookOf(deskNamed('trade closed, one liquidated'))
  expect(formLines(paneForm(look.rows, 93, AT)).map(l => l.text)).toEqual([
    'BTC       short 0.05 · not in the last read, checking',
    'ETH       long closed 14:03 · +$10.70 · at the stop',
    'SOL       long closed 14:01',
    'XRP       long liquidated 13:59 · −$240.20',
    'HYPE      long closed',
    'ETH       long order 1 at 1,490.00 · 2.1% away',
  ])
  expect(look.rows.slice(0, 5).every(r => r.move === null && r.money === null)).toBe(true)
  // It is not open any more and not called open: the head counts the one that is being checked.
  expect(T(headLines(look, 81)[0] as Words)).toBe('Open trades 1 · 1 order · checking')
  expect(rowSentence(look.rows[2] as Row, AT)).toBe('SOL long closed 14:01 UTC, 170.00. Its result is not known: the desk does not have all of its fills.')
})

test('the play trade ends by the hold\'s last close, its result is "about" on the test exchange, and by hand it has no end', () => {
  const row = (v: LiveView) => openRows([], [], v, PRICES)[0] as Row
  const test_ = row(planProgram())
  expect(test_.endsBy).toBe(playOpen().t + 4 * MIN)
  expect([test_.isAbout, test_.money]).toEqual([true, null])
  expect(row(program({ venue: 'practice', open: playOpen() })).isAbout).toBe(false)
  const hand = PROGRAMS.find(([n]) => n === 'a trade by hand')?.[1] as LiveView
  expect(row(hand).endsBy).toBe(null)
  // What does not rest at the exchange is not shown as resting.
  const loose = row(program({ open: playOpen({ isStopResting: false, isTakeResting: false }) }))
  expect([loose.stop?.is, loose.take]).toEqual(['unset', null])
})

test('a program that is not running says so with its stop, and claims no result of now', () => {
  const kept = openRows([], [], program({ open: playOpen() }, false), PRICES)
  expect(formLines(paneForm(kept, 93, AT))[0]?.text).toBe('ETH      long play · program not running since 14:02 UTC · stop still at the exchange')
  expect(formLines(termForm(kept, 53, AT))[0]?.text).toBe('ETH  long play · not running · stop still rests')
  expect(formLines(termForm(kept, 37, AT))[0]?.text).toBe('ETH  long play · not running')
  const loose = openRows([], [], program({ venue: 'practice', open: playOpen() }, false), PRICES)
  expect(formLines(termForm(loose, 37, AT))[0]?.text).toBe('ETH  long play · stop not watched now')
  expect([kept[0]?.move, loose[0]?.move]).toEqual([null, null])
  expect(openRows([], [], program({}, false), PRICES).map(r => T(paneForm([r], 93, AT).rows[0]?.cells.flatMap(c => c.words) ?? []))).toEqual(['1m play · program not running since 14:02 UTC'])
})

test('a trouble of the program shows on its row, in its own words, and its button is marked', () => {
  const open = openRows([], [], program({ status: 'error', note: 'Binance test exchange: play money. Trouble: order not answered.' }), PRICES)
  expect(programTrouble(open[0]?.program ?? null)).toBe('order not answered')
  expect(formLines(paneForm(open, 62, AT))[0]?.text).toBe('ETH      1m play · trouble: order not answered')
  expect(paneForm(open, 62, AT).rows[0]?.isTrouble).toBe(true)
  const key = openRows([], [], program({ open: playOpen() }, true, { troubles: [{ kind: 'key', source: 'exchange', t: AT }] }), PRICES)
  for (const p of everyForm(key)) expect(`${p.where}: ${p.lines.some(l => l.text.includes('trouble'))}`).toBe(`${p.where}: true`)
  expect(paneForm(openRows([], [], planProgram(), PRICES), 93, AT).rows[0]?.isTrouble).toBe(false)
  // One that is not running has no trouble of now: that it does not run is the news.
  expect(programTrouble(program({ status: 'error', note: 'Trouble: order not answered.' }, false))).toBe('')
})

// ---- "open 3" ----

test('a number means the list last shown: it never slides to another trade, and a trade that is gone is said to be gone', () => {
  const before = lookOf(deskNamed('example')).rows
  const said = saidRows(before)
  expect(said.map(s => `${s.no} ${s.name}`)).toEqual(['1 BTC short', '2 ETH long', '3 SOL long', '4 HYPE', '5 ETH long play'])
  // BTC closed and went: SOL is 2 now, but "3" is still the SOL the member read.
  const after = openRows(planTrades().filter(t => t.coin !== 'BTC'), planOrders(), planProgram(), PRICES)
  expect(after.find(r => r.coin === 'SOL')?.no).toBe(2)
  expect(findRow(after, said, 3)).toMatchObject({ is: 'row', row: { coin: 'SOL' } })
  expect(findRow(after, said, '1')).toEqual({ is: 'gone', name: 'BTC short' })
  expect(rowMissing({ is: 'gone', name: 'BTC short' }, after)).toBe('BTC short is not in the list any more. In the list now: 1. ETH long, 2. SOL long, 3. HYPE, 4. ETH long play.\nNext: /lab-trades open ETH')
  // The same coin turned round is another trade.
  const turned = openRows([trade('SOL', 'short', 3, 185, { is: 'new' })], [], null, PRICES)
  expect(findRow(turned, said, '3')).toEqual({ is: 'gone', name: 'SOL long' })
  // The program's row is one row through all its trades.
  expect(findRow(openRows([], [], program(), PRICES), said, '#5')).toMatchObject({ is: 'row', row: { kind: 'program' } })
  expect(findRow(before, said, 9)).toEqual({ is: 'unknown', word: '9' })
  expect(findRow(before, [], 2)).toMatchObject({ is: 'row', row: { coin: 'ETH', account: '' } })
})

test('a coin finds its row by any name the desk knows, the member\'s own trade before the play one', () => {
  const rows = openRows([...planTrades(), trade('xyz:GOLD', 'long', 1, 4480, stopAt(4390)), trade('kPEPE', 'long', 1e6, 0.011, stopAt(0.01))], planOrders(), planProgram(), PRICES)
  const at = (word: string) => {
    const f = findRow(rows, [], word)
    return f.is === 'row' ? rowName(f.row) : f.is
  }
  expect([at('eth'), at('ETH play'), at('play'), at('eth long play')]).toEqual(['ETH long', 'ETH long play', 'ETH long play', 'ETH long play'])
  expect([at('gold'), at('GOLD'), at('xyz:gold'), at('kpepe'), at('hype')]).toEqual(['Gold long', 'Gold long', 'Gold long', 'kPEPE long', 'HYPE'])
  expect([at('eth short'), at('btc long'), at('DOGE'), at('')]).toEqual(['unknown', 'unknown', 'unknown', 'unknown'])
  // What the reply names is found again.
  for (const r of rows) expect(findRow(rows, [], rowWord(r))).toMatchObject({ is: 'row', row: { id: r.id } })
})

// ---- words ----

test('no words a member should not read, one next step with one command, and every line ends clean', () => {
  const BANNED = /\b(buy|buying|sell|selling|signals?|targets?|edge|the only|the first|not financial advice)\b|expected move/i
  const looks = [...DESKS.map(d => lookOf(d)), ...PROGRAMS.map(([, v]) => lookOf({ list: openList([]), program: v, prices: PRICES }))]
  for (const look of looks) {
    for (const s of [...allWords(look), HISTORY_ASK, TROUBLE_ASK, rowMissing({ is: 'unknown', word: 'x' }, look.rows)]) {
      if (BANNED.test(s) || /NaN|undefined|Infinity|\[object/.test(s) || s !== s.trimEnd() || s.includes('..')) expect(s).toBe('easy words')
    }
    const next = openReply(look).split('\n').filter(l => l.startsWith('Next:'))
    expect(next.length <= 1).toBe(true)
    for (const n of next) expect(n).toMatch(/^Next: (\/lab-(trades open [\w ]+|chart practice off)|ask Claude "set my Hyperliquid address for the Lab")$/)
  }
})

test('numbers as the member set them: a stop keeps its digits, a tiny price its zeros, big money its commas', () => {
  expect([97_480, 1513.8, 1519.31, 182.4, 30.5, 4.2, 0.1912, 0.0105, 0.00001234, 0.000000001].map(priceWords)).toEqual(['97,480', '1,513.80', '1,519.31', '182.40', '30.50', '4.20', '0.1912', '0.0105', '0.00001234', '0.000000001'])
  expect([0, -3, Number.NaN, Infinity, null].map(priceWords)).toEqual(['-', '-', '-', '-', '-'])
  expect([18, -6.8, 0.001, 0, -1234.5, 12_345.6].map(v => moneyWords(v))).toEqual(['+$18.00', '−$6.80', '$0.00', '$0.00', '−$1,234.50', '+$12,346'])
  expect([18, 240.2, -4560, 115_400, 1_165_487].map(v => moneyWords(v, true))).toEqual(['+$18.00', '+$240', '−$4,560', '+$115k', '+$1.17M'])
  expect([30_000, 36 * MIN, 5 * HOUR, 28 * HOUR, 12 * DAY + HOUR, 3 * DAY].map(lastedWords)).toEqual(['<1m', '36m', '5h', '1d 4h', '12d', '3d'])
  // A result that rounds to nothing has no colour and no sign.
  const flat = openRows([trade('ETH', 'long', 0.0001, 1521.4, stopAt(1500))], [], null, { ETH: 1521.41 })[0] as Row
  expect(paneForm([flat], 93, AT).rows[0]?.cells[1]?.words).toEqual([{ text: '$0.00' }])
  expect(READ_AT < AT).toBe(true)
})
