// /lab tour: six steps, each one's command put in the prompt box; running it (or one like it) moves the tour on.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { TOUR, TOUR_QUIZ, dropNext, nextSuggestion } from '../hooks/tour'
import { NOW, engine, typed } from './fixtures'

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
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

const banned = /\b(buy|sell|signals?|targets?|edge)\b/i

test('the tour walks chart, set, fib, what RSI means, scan and replay, then hands Claude the quiz', async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const said: string[] = []
  const start = (await $.command.run(typed('lab', 'tour'))).text ?? ''
  said.push(start)
  expect(start).toBe('Tour 1/6 · /lab-chart ETH 4h: a coin and timeframe; the chart beside the chat opens or changes. It is in the prompt box: press Enter. (/lab tour off stops the tour.)')
  expect(w.fills.at(-1)).toBe('/lab-chart ETH 4h')
  // Something off the tour leaves it where it is.
  const off = (await $.command.run(typed('lab-ind', 'list'))).text ?? ''
  expect(off).not.toMatch(/Tour \d/)
  // Each step: run what is in the box (the person may change the coin), and the next one comes.
  expect(TOUR.map(s => s.fill)).toEqual(['/lab-chart ETH 4h', '/lab-ind trend', '/lab-mark fib', '/lab-ind what rsi', '/lab-scan oversold', '/lab-chart replay'])
  const runs = ['SOL 4h', 'trend', 'fib', 'what rsi', 'oversold', 'replay']
  for (const [i, step] of TOUR.entries()) {
    const [command, ...rest] = (i === 0 ? `/lab-chart ${runs[0]}` : step.fill).slice(1).split(' ')
    const text = (await $.command.run(typed(command ?? '', i === 0 ? (runs[0] ?? '') : rest.join(' ')))).text ?? ''
    said.push(text)
    // One guide at a time: the tour says what comes next, so the reply keeps no "Next:" step of its own.
    expect(text).not.toMatch(/Next: /)
    if (i + 1 < TOUR.length) {
      expect(text).toMatch(new RegExp(`\\n\\nTour ${i + 2}/6 · .+ It is in the prompt box: press Enter\\.$`))
      expect(w.fills.at(-1)).toBe(TOUR[i + 1]?.fill)
    } else {
      expect(text).toMatch(/\n\nTour done\. Last one: ask Claude to quiz you on your practice chart\. It is in the prompt box: Enter sends it to Claude\. From now on you can also just ask Claude, e\.g\. "show ETH on 4 hours"\. Then the honest test: \/lab-test rsi < 30 exit rsi > 50 stop 4% take profit 10% on 4h deep\. Everything else: \/lab help\.$/)
      expect(w.fills.at(-1)).toBe(TOUR_QUIZ)
    }
  }
  // Each step in plain words; "just ask Claude" comes once, at the end (asking Claude never moves a step on).
  expect(said[1]).toContain('\n\nTour 2/6 · /lab-ind trend: three averages, EMA 20, 50 and 200. After the tour, picking Trend under Show on chart in the pane paints the same three. It is in the prompt box: press Enter.')
  expect(said[2]).toContain('\n\nTour 3/6 · /lab-mark fib: a Fibonacci retracement over the recent swing. It is in the prompt box: press Enter.')
  expect(said[3]).toContain('\n\nTour 4/6 · /lab-ind what rsi: what RSI measures and how people read it, in plain words, with its value on your chart now. It is in the prompt box: press Enter.')
  expect(said[4]).toMatch(/^RSI 14: .+\nHow people read it: .+\nWatch: .+\nSOL 4h now: [^\n]+\n\nTour 5\/6 · /)
  expect(said[4]).toContain('\n\nTour 5/6 · /lab-scan oversold: checks your coins on the latest candle; oversold means RSI under 30. Join up to 4 with "and", e.g. oversold and uptrend. It is in the prompt box: press Enter.')
  expect(said[5]).toMatch(/^Scan: oversold/)
  // Done: commands no longer carry tour words.
  expect((await $.command.run(typed('lab-chart', 'replay off'))).text).not.toMatch(/Tour/)
  for (const t of said) expect(t).not.toMatch(banned)
  for (const t of said) expect(t).not.toMatch(/expected move/i)
})

test('a step that did not work keeps the tour where it is; a new tour starts live', async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 20'))
  const start = (await $.command.run(typed('lab', 'tour'))).text ?? ''
  expect(start).toMatch(/^Tour 1\/6/)
  // The tour turned replay off, so the scan step reads live candles later.
  expect((await $.command.run(typed('lab-scan', 'rsi < 30'))).text).toMatch(/^Scan:/)
  // A coin it does not know, with a chart already open: the tour waits on step 1.
  const nope = (await $.command.run(typed('lab-chart', 'NOPEZZ 4h'))).text ?? ''
  expect(nope).toMatch(/^No perp named NOPEZZ/)
  expect(nope).not.toMatch(/Tour \d/)
  expect(w.fills.at(-1)).toBe(TOUR[0]?.fill)
  expect((await $.command.run(typed('lab-chart', 'BTC 1h'))).text ?? '').toMatch(/\n\nTour 2\/6 · /)
  await $.command.run(typed('lab-ind', 'trend'))
  await $.command.run(typed('lab-mark', 'fib'))
  // An indicator it does not know: no card, so the tour waits on step 4 and the box keeps its command.
  const bad = (await $.command.run(typed('lab-ind', 'what xyz'))).text ?? ''
  expect(bad).not.toMatch(/Tour \d/)
  expect(bad).not.toContain('How people read it:')
  expect(w.fills.at(-1)).toBe(TOUR[3]?.fill)
  // Your own formula is no longer the step: it paints, and the tour still waits.
  const plot = (await $.command.run(typed('lab-ind', 'plot ta.mom(close, 10)'))).text ?? ''
  expect(plot).not.toMatch(/Tour \d/)
  expect(w.fills.at(-1)).toBe(TOUR[3]?.fill)
  // Another indicator's card counts.
  const good = (await $.command.run(typed('lab-ind', 'what macd'))).text ?? ''
  expect(good).toMatch(/\nHow people read it: /)
  expect(good).toMatch(/\n\nTour 5\/6 · \/lab-scan oversold/)
  expect(good).not.toMatch(/Next: /)
  expect(w.fills.at(-1)).toBe('/lab-scan oversold')
  // A scan it cannot read starts with "Scan:" too, but says what to type: the tour waits on step 5.
  const typo = (await $.command.run(typed('lab-scan', 'oversold and'))).text ?? ''
  expect(typo).toMatch(/^Scan: say a condition on each side of "and"/)
  expect(typo).not.toMatch(/Tour \d/)
  expect(w.fills.at(-1)).toBe('/lab-scan oversold')
  expect((await $.command.run(typed('lab-scan', 'oversold and uptrend'))).text ?? '').toMatch(/^Scan: [^\n]+\n[\s\S]*\n\nTour 6\/6 · /)
})

test('/lab tour off stops it, and the /lab menu offers it', async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab', ''))).text).toMatch(/\/lab tour shows you around in 2 minutes/)
  await $.command.run(typed('lab', 'tour'))
  expect((await $.command.run(typed('lab', 'tour off'))).text).toBe('Tour off. /lab tour starts it again.')
  expect((await $.command.run(typed('lab-chart', 'ETH 1h'))).text).not.toMatch(/Tour/)
})

test('off the tour, the reply names its next step and the empty prompt box shows it dim', async ($, on) => {
  const suggested: string[] = []
  on('prompt.suggest', (_, e) => {
    suggested.push(e.text)
    return { isShown: true }
  })
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(suggested.at(-1)).toMatch(/^\/lab-watch/)
  await $.command.run(typed('lab-ind', 'what rsi'))
  expect(suggested.at(-1)).toMatch(/^\/lab-ind rsi( 14)?$/)
  await $.command.run(typed('lab-scan', 'close > 1'))
  expect(suggested.at(-1)).toMatch(/^\/lab-chart [A-Z]+ 1h$/)
  // In the tour the box holds the tour's own step instead.
  const n = suggested.length
  await $.command.run(typed('lab', 'tour'))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(suggested.length).toBe(n)
})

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

test('/lab help lists your own formula in Pine and the honest test, as the tour\'s last line says', async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const help = (await $.command.run(typed('lab', 'help'))).text ?? ''
  expect(help).toContain('· /lab-ind plot ta.ema(close, 20) - ta.ema(close, 50): your own indicator, a formula in Pine')
  expect(help).toMatch(/· \/lab-test rsi < 30 exit rsi > 50 stop 4% take profit 10%: the honest test, .+ saved as one picture; add deep for years of history/)
  expect(help.split('\n').filter(l => l.startsWith('Next:')).length).toBe(1)
  expect(help).not.toMatch(banned)
})
