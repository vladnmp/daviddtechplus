// /lab tour: three steps, Explain, Practice and Test, ending in the member's first honest test. One state for the
// pane card, the typed tour and the member's AI; each step ticks on what the member did, not on a button press.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME, READ_TOOL_NAME, warmSettled } from '../hooks/register'
import { STARTER_ASK, TOUR, TOUR_QUIZ, dropNext, nextSuggestion, tourCardText, tourText } from '../hooks/tour'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

const banned = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i
const ask = (text: string) => ({ text, origin: { kind: 'composer' }, wait: false }) as never

test('a new member: /lab opens BTC 1h on Tour 1 of 3; explain, practice and a real test each tick a step', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const context: string[][] = []
  on('prompt.submit', (_, e) => (context.push([...(e.context ?? [])]), { text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const said: string[] = []
  const welcome = (await $.command.run(typed('lab', ''))).text ?? ''
  said.push(welcome)
  expect(welcome).toBe('Lab desk is open: BTC 1 hour, live prices, read-only.\nTour 1 of 3: press Explain this chart, or ask for it here.\nNext: ask Claude "explain this chart"')
  expect(store.get('tourStep')).toBe(1)
  // Step 1: the member asks Claude about the chart; the chart and the next step ride along for Claude.
  await $.prompt.submit(ask('explain this chart'))
  expect(store.get('tourStep')).toBe(2)
  expect(context.at(-1)?.[0]).toMatch(/^Lab desk chart on screen: BTC 1h, price [\d,]+ · Trend \w+, Mood \w+ \(RSI \d+\), Range .+\. chart_read has the numbers\.$/)
  expect(context.at(-1)?.[1]).toBe('Tour: step 2 of 3 (Practice) is open for the member: press Practice and guess Higher or Lower for the next candle, then press Back to live. Their next step: /lab-chart practice.')
  // Step 2: practice alone does not tick; one guess and back to live does.
  const practice = (await $.command.run(typed('lab-chart', 'practice 20'))).text ?? ''
  said.push(practice)
  expect(practice).toMatch(/^Practice \(Replay\) from the /)
  expect(store.get('tourStep')).toBe(2)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'guess-up' })
  await pane.unmount()
  const live = (await $.command.run(typed('lab-chart', 'practice off'))).text ?? ''
  said.push(live)
  // 1.5.5 (stream P): practice off says the score after a guess, as the pane's Back to live does.
  expect(live).toBe(`Practice done: ${/Practice done: (\d) of 1 right/.exec(live)?.[1] ?? '?'} of 1 right. The chart is live again.\n\nTour 3 of 3: your first test, on BTC 1h. Each different test is counted, so luck is judged fairly.\nNext: ask Claude "${STARTER_ASK}"`)
  expect(store.get('tourStep')).toBe(3)
  // Step 3: the try line came before the test; a test that ran ends the tour, one try used.
  await warmSettled()
  const ran = (await $.command.run(typed('lab-test', 'rsi < 35 hold 24 stop 2% take profit 3%'))).text ?? ''
  said.push(ran)
  expect(ran).toMatch(/^Test: BTC 1h on Hyperliquid, long, enter when rsi < 35, exit after 24 candles, stop 2%, take profit 3%\./)
  expect(ran).toMatch(/\(30 needed; 1 try on BTC 1h so far\)/)
  expect(ran).toMatch(/\nTour done\. You ran your first test\.\nNext: /)
  expect(store.get('tourStep')).toBe(0)
  expect(store.get('lastVisit')).toEqual({ at: NOW, coin: 'BTC', tf: '1h', test: 'rsi < 35 hold 24 stop 2% take profit 3%', testOn: 'BTC 1h' })
  // Done: replies carry no tour words, and /lab gives the return line instead of the welcome.
  expect((await $.command.run(typed('lab-ind', 'ema 20'))).text).not.toMatch(/Tour/)
  const back = (await $.command.run(typed('lab', ''))).text ?? ''
  expect(back).not.toMatch(/Tour \d/)
  expect(back).toMatch(/^Lab desk is open: BTC 1 hour, live prices, read-only\.\nOn the chart: EMA 20\.\nSince last time: last test BTC 1h: rsi < 35 hold 24 stop 2% take profit 3% \(1 try there so far\)\.\nNew in \d+\.\d+\.\d+: /)
  for (const t of said) expect(t).not.toMatch(banned)
})

test('any key a member kept before 1.5.5 counts as the tour done: no "Tour 1 of 3", and /lab tour still starts it', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on, { watch: ['BTC', 'ETH'] })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(store.get('tourStep')).toBe(0)
  const open = (await $.command.run(typed('lab', ''))).text ?? ''
  expect(open).not.toMatch(/Tour \d/)
  expect(open).toMatch(/\nMore: \/lab help · \/lab tour · \/lab new\n/)
  // The tour is one typed word away, in practice too; it starts live, on BTC 1h. /lab guide is the same.
  await $.command.run(typed('lab-chart', 'ETH 4h'))
  await $.command.run(typed('lab-chart', 'practice 20'))
  const tour = (await $.command.run(typed('lab', 'guide'))).text ?? ''
  expect(tour).toMatch(/^Lab desk is open: BTC 1 hour, live prices, read-only\.\nTour 1 of 3: [^\n]*Explain this chart[^\n]*\.\nNext: ask Claude "explain this chart"$/)
  expect(store.get('tourStep')).toBe(1)
  // Off for good, and it says how to start it again.
  expect((await $.command.run(typed('lab', 'tour off'))).text).toBe('Tour off. /lab tour starts it again.\nNext: /lab help')
  expect(store.get('tourStep')).toBe(0)
  expect((await $.command.run(typed('lab-chart', 'ETH 1h'))).text).not.toMatch(/Tour/)
})

test('the terminal tour names the keys that exist there; the welcome\'s Next is an ask and step 3 names the full starter rule', () => {
  expect(TOUR.map(s => s.title)).toEqual(['Explain', 'Practice', 'Test'])
  expect(tourText(1)).toBe('Tour 1 of 3: press Explain this chart, or ask for it here.\nNext: ask Claude "explain this chart"')
  expect(tourText(2, true)).toBe('Tour 2 of 3: press r for Practice (Replay), guess with u or d, then x for Back to live.\nNext: /lab-chart practice')
  expect(tourText(3)).toBe(`Tour 3 of 3: your first test, on BTC 1h. Each different test is counted, so luck is judged fairly.\nNext: ask Claude "${STARTER_ASK}"`)
  expect(STARTER_ASK).toBe('test going long on BTC 1h when RSI is under 35, hold 24 candles, stop 2%, take profit 3%')
  // The card stream D draws: step 2 follows the practice, step 3 waits for the live chart.
  expect(tourCardText(2, { isPractice: false, guesses: 0 })).toBe('Press Practice and guess: Higher or Lower? Then press Back to live.')
  expect(tourCardText(2, { isPractice: true, guesses: 0 })).toBe('Guess Higher or Lower for the next candle.')
  expect(tourCardText(2, { isPractice: true, guesses: 1 })).toBe('Press Back to live, or guess again.')
  expect(tourCardText(3, { isPractice: true, guesses: 1 })).toBeNull()
  expect(tourCardText(3, { isPractice: false, guesses: 1 })).toBe('Press Test an idea. Each different test is counted, so luck is judged fairly.')
  for (const s of TOUR) for (const t of [s.card, s.typed, s.terminal, s.next]) expect(t).not.toMatch(banned)
  // Every Next runs as typed or is an ask.
  for (const s of TOUR) expect(s.next).toMatch(/^Next: (\/lab[a-z-]* [^<>]+|ask Claude "[^"]+")$/)
  expect(TOUR_QUIZ).toMatch(/chart_read/)
})

test('the member\'s AI reads the step in chart_read and can start or skip the tour with the chart tool', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab', 'tour'))
  await settle()
  // chart_read says the step for the member's AI and never moves it (fix 2b, owner decision: it is read-only); it
  // writes nothing. The tour line sits before the candles' CSV, and the data line stays last.
  const before = JSON.stringify([...store.entries()])
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })).result ?? '')
  const rows = read.split('\n')
  const csvAt = rows.findIndex(l => /^Last 1 candles?:$/.test(l))
  expect(csvAt).toBeGreaterThan(0)
  expect(rows[csvAt - 1]).toMatch(/^Tour: step 1 of 3 \(Explain\) is open for the member: press Explain this chart, or ask for it here\. Their next step: ask Claude "explain this chart"\. If they ask to skip a step, call tour: "next"\.$/)
  expect(rows.at(-1)).toMatch(/^Market data: /)
  expect(JSON.stringify([...store.entries()])).toBe(before)
  expect(store.get('tourStep')).toBe(1)
  const skip = String((await $.tool.call({ tool: CHART_TOOL_NAME, tour: 'skip' } as never)).result ?? '')
  expect(skip).toMatch(/^Tour off for good; \/lab tour starts it again\./)
  expect(store.get('tourStep')).toBe(0)
  const start = String((await $.tool.call({ tool: CHART_TOOL_NAME, tour: 'start' } as never)).result ?? '')
  expect(start).toMatch(/^The tour is on\. Tour: step 1 of 3 \(Explain\) is open for the member: /)
  expect(start).toMatch(/\nChart: BTC 1h, /)
  expect(store.get('tourStep')).toBe(1)
})

test('off the tour, the reply names its next step and the empty prompt box shows it dim, at most 3 times', { timeoutMs: 20000 }, async ($, on) => {
  const suggested: string[] = []
  on('prompt.suggest', (_, e) => {
    suggested.push(e.text)
    return { isShown: true }
  })
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on, { guideDone: true })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await settle()
  expect(suggested.at(-1)).toMatch(/^\/lab-watch/)
  await $.command.run(typed('lab-ind', 'what rsi'))
  await settle()
  expect(suggested.at(-1)).toMatch(/^\/lab-ind rsi( 14)?$/)
  // The same tip shows 3 times at most (kept in the store), and one the member ran is retired.
  for (let i = 0; i < 4; i++) {
    await $.command.run(typed('lab-ind', 'what macd'))
    await settle()
  }
  const macd = suggested.filter(s => /^\/lab-ind macd/.test(s)).length
  expect(macd).toBe(3)
  const tips = store.get('tips') as Record<string, number>
  expect(Object.values(tips).every(n => n <= 3)).toBe(true)
  // The tour puts its own step in the box: the welcome's ask.
  await $.command.run(typed('lab', 'tour'))
  await settle()
  expect(suggested.at(-1)).toBe('explain this chart')
})

async function settle(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve()
}

test('nextSuggestion reads the command or the question from a "Next:" line', () => {
  expect(nextSuggestion('Scan: x\nNext: /lab-chart SOL 4h opens it, or /lab-watch changes the coins scanned.')).toBe('/lab-chart SOL 4h')
  expect(nextSuggestion('Next: ask Claude "explain RSI 14 on this chart".')).toBe('explain RSI 14 on this chart')
  expect(nextSuggestion('Next: /lab-watch puts BTC ETH SOL above the prompt.')).toBe('/lab-watch')
  expect(nextSuggestion('Done. Next: /lab-ind lists values, /lab-ind clear removes all.')).toBe('/lab-ind')
  expect(nextSuggestion('Nothing next here.')).toBeNull()
  // Never a step that undoes the one just taken.
  expect(nextSuggestion('Watchlist above the prompt: BTC. Next: press a coin in it to open its chart, or /lab-watch off hides it.')).toBeNull()
  expect(nextSuggestion('Next: /lab-ind clear removes all, or /lab-ind ema 20 paints it.')).toBe('/lab-ind ema 20')
  expect(nextSuggestion('Next: the interval buttons in the pane switch candles, or /lab-chart ETH 15m opens another coin.')).toBe('/lab-chart ETH 15m')
  // Every "Next:" line the desk writes: none offers an undo.
  const lines = [
    'Next: ask Claude "explain RSI 14 on this chart".',
    'Next: /lab-ind rsi 14 paints it.',
    'Next: the interval buttons in the pane switch candles, or /lab-chart ETH 15m opens another coin.',
    'Next: /lab-watch puts BTC ETH SOL HYPE above the prompt.',
    'Next: press a coin in it to open its chart, or /lab-watch off hides it.',
    'Next: /lab-ind lists values, /lab-ind clear removes all.',
    'Next: /lab-chart SOL 1h opens it, or /lab-watch changes the coins scanned.',
    'Next: /lab-watch picks the coins to scan.',
  ]
  for (const l of lines) expect(nextSuggestion(l) ?? '').not.toMatch(/\b(off|clear|remove|reset|close|stop|forget|none)\b/)
  expect(nextSuggestion('Next: the interval buttons in the pane switch candles.')).toBeNull()
})

test('the dim next step never offers a placeholder or a formula cut at its brackets', () => {
  expect(nextSuggestion('Next: /lab-rules add <rule> adds one, or ask Claude "help me write my trading rules".')).toBe(null)
  expect(nextSuggestion('Next: if "opened after a losing trip" rings true, /lab-rules add puts it in your own words as a rule.')).toBe('/lab-rules add')
  expect(nextSuggestion('Next: /lab-second-look long SOL here checks an idea against your own rules.')).toBe('/lab-second-look long SOL here')
  expect(nextSuggestion('Next: /lab-trades review finds the leaks (time of day, after a loss, size, ...)')).toBe('/lab-trades review')
})

test('dropNext cuts the reply\'s last "Next:" step and nothing else', () => {
  // At the end of a facts line.
  expect(dropNext('BTC 1h chart open: 97,000, funding +10.95%/yr. Next: /lab-watch puts BTC ETH SOL HYPE above the prompt.')).toBe('BTC 1h chart open: 97,000, funding +10.95%/yr.')
  // On its own line: the line goes whole, no empty line left behind.
  expect(dropNext('Scan: oversold on 1h.\nNo coin matches.\nNext: /lab-watch picks the coins to scan.')).toBe('Scan: oversold on 1h.\nNo coin matches.')
  expect(dropNext('RSI 14: momentum.\nNext: /lab-ind rsi 14 paints it.\nWatch: 70 and 30.')).toBe('RSI 14: momentum.\nWatch: 70 and 30.')
  expect(dropNext('Next: /lab tour shows you around in 2 minutes.')).toBe('')
  // No "Next: ": unchanged, to the letter.
  expect(dropNext('Fib drawn on BTC 1h.  ')).toBe('Fib drawn on BTC 1h.  ')
  expect(dropNext('Next candle shows one more.')).toBe('Next candle shows one more.')
  // Two: only the last goes.
  expect(dropNext('A. Next: /lab-ind lists values.\nB.\nNext: /lab-chart SOL 1h opens it.\n\n')).toBe('A. Next: /lab-ind lists values.\nB.')
})

test('/lab help is five groups in under 80 characters a line; help all lists every command and every word', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const help = (await $.command.run(typed('lab', 'help'))).text ?? ''
  const lines = help.split('\n')
  expect(lines.filter(l => l !== '').length).toBeLessThanOrEqual(9)
  for (const l of lines) expect(l.length).toBeLessThan(80)
  for (const g of ['See', 'Watch', 'Look back', 'Test', 'Your trades']) expect(lines.some(l => l.startsWith(`${g} `))).toBe(true)
  expect(lines.filter(l => l.startsWith('Next:'))).toEqual(['Next: /lab-chart BTC 1h'])
  const all = (await $.command.run(typed('lab', 'help all'))).text ?? ''
  expect(all.startsWith('Long list. Most people need /lab help.')).toBe(true)
  expect(all).toContain('· /lab-ind plot ta.ema(close, 20) - ta.ema(close, 50): your own indicator, a formula in Pine')
  expect(all).toContain('· /lab-test ... deep: on years of history')
  for (const c of ['lab', 'lab-chart', 'lab-ind', 'lab-mark', 'lab-watch', 'lab-alert', 'lab-scan', 'lab-tv', 'lab-after', 'lab-like', 'lab-test', 'lab-swarm', 'lab-workshop', 'lab-fee', 'lab-trades', 'lab-second-look', 'lab-rules']) {
    expect(all).toMatch(new RegExp(`(^|\\n)· /${c}[: ]`))
  }
  expect(help).not.toMatch(banned)
  expect(all).not.toMatch(banned)
})
