// "/lab tour": a short guided try-out. Each step says what the next command does and puts it in the prompt box;
// running it (or one like it) moves the tour on. Pure: no `$`.

export type TourStep = {
  /** What goes in the prompt box. */
  fill: string
  /** One line on what it does. */
  say: string
  /** Whether the person's command counts as this step (they may pick another coin or formula). */
  done: (command: string, args: string) => boolean
}

const first = (args: string) => (args.trim().toLowerCase().split(/\s+/)[0] ?? '')

export const TOUR: readonly TourStep[] = [
  {
    fill: '/lab-chart ETH 4h',
    say: 'a coin and timeframe; the chart beside the chat opens or changes.',
    done: (c, a) => c === 'lab-chart' && !/^(replay|next|close|reset|save|compare)\b/.test(first(a)),
  },
  {
    fill: '/lab-ind trend',
    say: 'three averages, EMA 20, 50 and 200. After the tour, picking Trend under Show on chart in the pane paints the same three.',
    done: (c, a) => c === 'lab-ind' && a.trim() !== '' && !/^(what|explain|learn|plot|export|remove|clear|list|help)\b/.test(first(a)),
  },
  {
    fill: '/lab-mark fib',
    say: 'a Fibonacci retracement over the recent swing.',
    done: (c, a) => c === 'lab-mark' && a.trim() !== '',
  },
  {
    fill: '/lab-ind what rsi',
    say: 'what RSI measures and how people read it, in plain words, with its value on your chart now.',
    // The learn card: the three words the step before leaves out.
    done: (c, a) => c === 'lab-ind' && /^(what|explain|learn)\b/.test(first(a)),
  },
  {
    fill: '/lab-scan oversold',
    say: 'checks your coins on the latest candle; oversold means RSI under 30. Join up to 4 with "and", e.g. oversold and uptrend.',
    done: c => c === 'lab-scan',
  },
  {
    fill: '/lab-chart replay',
    say: 'practice: the last candles hide. In the pane, guess Higher or Lower for the next candle and keep score; Next candle shows one without a guess.',
    done: (c, a) => c === 'lab-chart' && first(a) === 'replay',
  },
]

/** The last fill: a question for Claude, not a command. */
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
  // The first command that does not undo what was just done ("/lab-watch off hides it" is not a next step).
  for (const cmd of line.matchAll(/\/lab(?:-[a-z]+)*\b/g)) {
    const words = [cmd[0]]
    const ws = line.slice((cmd.index ?? 0) + cmd[0].length).trim().split(/\s+/)
    for (const [i, w] of ws.entries()) {
      // "rsi goes above 70" in a rule: "goes" is part of the rule there, not the verb that ends the command.
      if (w === '' || (NEXT_VERB.test(w) && !/^(?:above|over|below|under)$/i.test(ws[i + 1] ?? '')) || w === 'or') break
      const clean = w.replace(/[,.;:]+$/, '')
      // A placeholder ("<rule>") or a formula cut at its brackets is not a command to run as it is.
      // So is a head that ends in a colon ("/lab-swarm BTC 4h: ..."): the part after it is what makes it run.
      if (/<[a-z]+>/i.test(clean) || clean.includes('…') || w.endsWith(':')) return null
      if (/[()"]/.test(clean) && !/^[("]/.test(clean)) return null
      if (clean === '' || /[()"]/.test(clean)) break
      words.push(clean)
      if (clean !== w) break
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
const UNDO_WORD = /^(off|clear|remove|reset|stop|forget|none)$/i

/** The words for step `i` (0-based), and whether the line went into the prompt box. */
export function tourText(i: number, isFilled: boolean): string {
  const total = TOUR.length
  const step = TOUR[i]
  if (!step) {
    const where = isFilled ? 'It is in the prompt box: Enter sends it to Claude.' : `Type it in the chat: ${TOUR_QUIZ}`
    return `Tour done. Last one: ask Claude to quiz you on your practice chart. ${where} From now on you can also just ask Claude, e.g. "show ETH on 4 hours". Then the honest test: /lab-test rsi < 30 exit rsi > 50 stop 4% take profit 10% on 4h deep. Everything else: /lab help.`
  }
  const where = isFilled ? 'It is in the prompt box: press Enter.' : `Type: ${step.fill}`
  return `Tour ${i + 1}/${total} · ${step.fill}: ${step.say} ${where}${i === 0 ? ' (/lab tour off stops the tour.)' : ''}`
}
