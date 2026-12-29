// The tour: three steps, Explain, Practice and Test, ending in the member's first honest test. One state for the pane
// card, the typed tour and the member's AI (kept in register.tsx, outside the Pane hook); here only its words. Pure: no `$`.

/** What ticks a step: the chart explained, practice left for the live chart after a guess, a test that ran. */
export type TourKey = 'explain' | 'live' | 'test'

export type TourStep = {
  key: TourKey
  /** The step's name on the card: "Tour · 1 of 3 · Explain". */
  title: string
  /** The card's line in the pane (stream D draws it). */
  card: string
  /** The line said in the chat after "Tour 1 of 3: " (the desktop app's words; `terminal` names the terminal's keys). */
  typed: string
  terminal: string
  /** The one runnable Next line: a command as typed, or ask Claude "...". */
  next: string
}

/** The starter test, by its full rule: BTC 1h, not deep, so its trades land on the chart the member is looking at. */
export const STARTER_RULE = 'rsi < 35 hold 24 stop 2% take profit 3%'
export const STARTER_ASK = 'test going long on BTC 1h when RSI is under 35, hold 24 candles, stop 2%, take profit 3%'
/** Step 1's ask, the words the welcome puts in the prompt box. */
export const EXPLAIN_ASK = 'explain this chart'
/** Said before the first test: a try is explained, not just counted. */
export const TRY_LINE = 'Each different test is counted, so luck is judged fairly.'

export const TOUR: readonly TourStep[] = [
  {
    key: 'explain',
    title: 'Explain',
    card: 'Press Explain this chart: Claude tells you what the chart shows, in plain words.',
    typed: 'press Explain this chart, or ask for it here.',
    terminal: 'type: explain this chart.',
    next: `Next: ask Claude "${EXPLAIN_ASK}"`,
  },
  {
    key: 'live',
    title: 'Practice',
    card: 'Press Practice and guess: Higher or Lower? Then press Back to live.',
    typed: 'press Practice and guess Higher or Lower for the next candle, then press Back to live.',
    terminal: 'press r for Practice (Replay), guess with u or d, then x for Back to live.',
    next: 'Next: /lab-chart practice',
  },
  {
    key: 'test',
    title: 'Test',
    card: `Press Test an idea. ${TRY_LINE}`,
    typed: `your own test, on BTC 1h. ${TRY_LINE}`,
    terminal: `your own test, on BTC 1h. ${TRY_LINE}`,
    next: `Next: ask Claude "${STARTER_ASK}"`,
  },
]

/**
 * What the pane's Test an idea asks Claude at the tour's step 3: the starter test, not deep, so its trades land on the
 * chart the member sees, with the try line said first.
 */
export const TOUR_TEST_ASK =
  `Run my first honest test on the Lab desk: ${STARTER_ASK}. Not deep, so its trades land on the chart I see. ` +
  `Tell me first, in one line, that each different test is counted, so luck is judged fairly; then the unseen part first and the luck line word for word, in plain words for a beginner.`

/** The closing line, once the first test ran: one calm line. */
export const TOUR_DONE = 'Tour done. You ran your test.'
/** Beside it in the pane while the test's trades are on the chart: one next thing to try (the terminal names its key). */
export const TOUR_DONE_HINT = 'Pick a trade in Trades to see it up close.'
export const TOUR_DONE_TERM = [`${TOUR_DONE} Press t for the next trade.`, TOUR_DONE]
/** The step said in the chat: "Tour 2 of 3: press Practice ...\nNext: /lab-chart practice". `step` is 1-based. */
export function tourText(step: number, isTerminal = false): string {
  const s = TOUR[step - 1]
  if (!s) return ''
  return `Tour ${step} of ${TOUR.length}: ${isTerminal ? s.terminal : s.typed}\n${s.next}`
}

/** The tour's line for the member's AI (chart_read, the context line): which step is open and what does it. */
export function tourAiLine(step: number): string {
  const s = TOUR[step - 1]
  if (!s) return ''
  // The test step: the member hears why tests are counted before the first one runs, on every surface.
  const first = s.key === 'test' ? ' Say that to them in one line before you run it.' : ''
  // The first step names the way past a step, once: the member asks, their AI calls tour: "next".
  const skip = step === 1 ? ' If they ask to skip a step, call tour: "next".' : ''
  return `${`Tour: step ${step} of ${TOUR.length} (${s.title}) is open for the member: ${s.typed}${first} ${s.next.replace(/^Next: /, 'Their next step: ')}.`.replace(/\.\.$/, '.')}${skip}`
}

/** How a step is done later, in its own Next words: `ask Claude "explain this chart"`, `/lab-chart practice`. */
const laterOf = (s: TourStep): string => s.next.replace(/^Next: /, '')

/**
 * What a typed /lab tour next says. `from` is the step the member was on: 1 or 2 was skipped (the tour is on the next
 * one now), 3 is the last and stays, 0 means the tour is off. The skipped step's "any time" part is its own Next words,
 * and the new step's lines are tourText, so the words cannot drift apart.
 */
export function tourSkipText(from: number, isTerminal = false): string {
  const s = TOUR[from - 1]
  if (!s) return 'The tour is off. /lab tour starts it.\nNext: /lab tour'
  if (from >= TOUR.length) return `Step ${from} (${s.title}) is the last step. It ends when your test runs; /lab tour off ends the tour now.\n${s.next}`
  return `Step ${from} (${s.title}) skipped. You can do it any time: ${laterOf(s)}.\n${tourText(from + 1, isTerminal)}`
}

/** The same for the member's AI (the chart tool's tour: "next"), with the open step's own line after it. Empty when the tour is off. */
export function tourSkipAi(from: number): string {
  const s = TOUR[from - 1]
  if (!s) return ''
  if (from >= TOUR.length) return `Step ${from} of ${TOUR.length} (${s.title}) is the last step: it ends when the first test runs; tour: "off" ends the tour now. ${tourAiLine(from)}`
  return `Skipped step ${from} of ${TOUR.length} (${s.title}); the member can still do it any time: ${laterOf(s)}. Tell them so in one line. ${tourAiLine(from + 1)}`
}

/**
 * The card's words for stream D: step 2's line turns to "Press Back to live." after one guess, and step 3's card shows
 * only on the live chart (null in practice).
 */
export function tourCardText(step: number, at: { isPractice: boolean; guesses: number }): string | null {
  const s = TOUR[step - 1]
  if (!s) return null
  if (s.key === 'live' && at.isPractice) return at.guesses > 0 ? 'Press Back to live, or guess again.' : 'Guess Higher or Lower for the next candle.'
  if (s.key === 'test' && at.isPractice) return null
  return s.card
}

/** The question for the practice chart (a Next line after practice; the tool words test reads it). */
export const TOUR_QUIZ =
  "Quiz me on my practice chart: read the Lab desk chart (chart_read), ask me one question about what it shows and what I expect next, and don't say what came next. After I answer, show the next candles with the chart tool and tell me how I did."

/** Verbs that end the command in a "Next:" line: "/lab-chart SOL 4h opens it". */
const NEXT_VERB = /^(opens|paints|lists|says|puts|picks|changes|removes|hides|jumps|goes|checks|stops|makes|draws|shows|adds|saves|loads|turns|sets|finds|runs|gives|scores|again)$/

/**
 * The next step a reply names, for the prompt box's dim suggestion (Tab takes it): the first command in its
 * "Next:" line, or the question in `ask Claude "..."`. Null when the reply names none.
 */
export function nextSuggestion(text: string): string | null {
  const at = text.lastIndexOf('Next: ')
  if (at < 0) return null
  const line = text.slice(at + 6).split('\n')[0] ?? ''
  const ask = /^ask Claude "([^"]+)"/.exec(line)
  if (ask) return ask[1] ?? null
  // "/lab-watch add btc, eth kraken, sol": the commas say which coin is at which broker, so they go on with it.
  const isList = /\b(?:kraken|coinbase|binance|bybit|hyperliquid)\b/i.test(line) && !/,\s+(?:\/lab|or\b|and\b|then\b|ask\b)/.test(line)
  // The first command that does not undo what was just done ("/lab-watch off hides it" is not a next step).
  for (const cmd of line.matchAll(/\/lab(?:-[a-z]+)*\b/g)) {
    const words = [cmd[0]]
    const ws = line.slice((cmd.index ?? 0) + cmd[0].length).trim().split(/\s+/)
    for (const [i, w] of ws.entries()) {
      // "rsi goes above 70" in a rule: "goes" is part of the rule there, not the verb that ends the command.
      if (w === '' || (NEXT_VERB.test(w) && !/^(?:above|over|below|under)$/i.test(ws[i + 1] ?? '')) || (w === 'or' && /^(?:\/|ask\b)/.test(ws[i + 1] ?? ''))) break
      const clean = w.replace(/[,.;:]+$/, '')
      // A placeholder ("<rule>") or a formula cut at its brackets is not a command to run as it is.
      // So is a head that ends in a colon ("/lab-swarm BTC 4h: ..."): the part after it is what makes it run.
      if (/<[a-z]+>/i.test(clean) || clean.includes('…') || w.endsWith(':')) return null
      if (/[()"]/.test(clean) && !/^[("]/.test(clean)) return null
      if (clean === '' || /[()"]/.test(clean)) break
      const goesOn = isList && w === `${clean},` && i < ws.length - 1
      words.push(goesOn ? w : clean)
      if (clean !== w && !goesOn) break
    }
    if (!words.slice(1).some(w => UNDO_WORD.test(w))) return words.join(' ')
  }
  return null
}

/**
 * The reply without its "Next:" step, for while the tour says what comes next: from the last "Next: " to the end of
 * its line (a line of its own goes whole), then trailing spaces and empty lines. No "Next: ", no change.
 */
export function dropNext(text: string): string {
  const at = text.lastIndexOf('Next: ')
  if (at < 0) return text
  const end = text.indexOf('\n', at)
  const before = text.slice(0, at).replace(/[ \t]+$/, '')
  let after = end < 0 ? '' : text.slice(end)
  if ((before === '' || before.endsWith('\n')) && after.startsWith('\n')) after = after.slice(1)
  return (before + after).replace(/\s+$/, '')
}

/** Words that take something away: never offered as the next step. */
const UNDO_WORD = /^(off|clear|remove|reset|stop|forget|none|undo)$/i

/**
 * The tour as a pane shows it: the step whose card shows (0: none), its words, and whether Back to live is the white
 * button (step 2 in practice, once a guess is in). Looking back the card steps aside (Now is the white button then);
 * in practice step 1 waits for the live chart, where its Explain button is, and so does step 3 (tourCardText).
 */
export function tourOnPane(step: number, at: { isPractice: boolean; isGuessed: boolean; isBack: boolean }): { step: number; text: string | null; isBackWhite: boolean } {
  const text = at.isBack || (at.isPractice && step === 1) ? null : tourCardText(step, { isPractice: at.isPractice, guesses: at.isGuessed ? 1 : 0 })
  const shown = text === null ? 0 : step
  return { step: shown, text, isBackWhite: at.isPractice && shown === 2 && at.isGuessed }
}

/** The card's heading: "Tour · 1 of 3 · Explain". */
export function tourTitle(step: number): string {
  const s = TOUR[step - 1]
  return s ? `Tour · ${step} of ${TOUR.length} · ${s.title}` : ''
}

/** The terminal's tour row, longest first (for fitLine): the same step in the keys that work there. */
export function tourTermForms(step: number, at: { isPractice: boolean; isGuessed: boolean }): string[] {
  const s = TOUR[step - 1]
  if (!s) return []
  const head = `Tour ${step} of ${TOUR.length} · `
  const short = `Tour ${step}/${TOUR.length} · `
  if (s.key === 'explain') return [`${head}${s.terminal}`, `${short}explain this chart`]
  if (s.key === 'live' && at.isPractice) return at.isGuessed ? [`${head}press x for Back to live, or guess again.`, `${head}press x for Back to live.`, `${short}x: Back to live`] : [`${head}guess with u (Higher) or d (Lower).`, `${short}guess: u or d`]
  if (s.key === 'live') return [`${head}${s.terminal}`, `${head}press r for Practice (Replay), then u or d.`, `${head}press r for Practice (Replay).`, `${short}r: Practice`]
  // Step 3 says the tests are counted, and why, down to 60 columns (the row has 51 characters there, beside Skip).
  return [
    `${head}ask Claude: ${STARTER_ASK}. ${TRY_LINE}`,
    `${head}ask Claude for your test. ${TRY_LINE}`,
    `${short}ask Claude for a test; each counts, to judge luck fairly.`,
    `${short}ask Claude; tests counted to judge luck`,
    `${short}ask Claude for a test`,
  ]
}
