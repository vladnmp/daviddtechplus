// The rule of a reply's Next line, shared by the closure tests of 1.5.6 (stream N): at most one, on its own line, the
// last one before the data and source lines, and it runs as typed (or it is a question for Claude).

import { COMMANDS } from '../hooks/help'
import { nextTip } from '../hooks/nextline'

const NAMES = COMMANDS.map(c => c.name)
const UNDO = /\b(off|clear|remove|reset|stop|forget|none|undo)\b/i
/** What the desk said behind a command before 1.5.12: the prompt box now takes the line whole, so nothing may stand there but the member's own words. */
const CLAUSE = / (opens|paints|lists|says|tells|puts|picks|changes|removes|hides|jumps|goes|checks|stops|makes|draws|shows|adds|saves|loads|turns|sets|finds|runs|gives|scores|brings|again)\b/
const OWN_WORDS = /^\/lab-(?:rules add|second-look|test|after|scan|swarm|mark|workshop) /
/** Lines that may stand under the Next line. */
const CLOSING = /^(Market data: |Source: |Price data: )/

/**
 * The one reply whose Next line is not the last: chart_trades {position: true} with no plan drawn puts "Resting orders"
 * after it (tests/position.test.tsx holds that order).
 */
export const EXEMPT = ['chart_trades {position: true}'] as const

export type Next = { line: string; ask: string | null; command: string | null }

/** The reply's Next line, its question or its command (up to a clause); null when it has none. */
export function nextOf(reply: string): Next | null {
  const line = reply.split('\n').filter(l => l.startsWith('Next: ')).at(-1)
  if (line === undefined) return null
  const ask = /^Next: ask Claude "([^"]+)"/.exec(line)?.[1] ?? null
  if (ask !== null) return { line, ask, command: null }
  const rest = line.slice(6)
  return { line, ask, command: rest }
}

/** What is wrong with a reply's Next line, or '' when it holds to the rule (or the reply has none). */
export function nextProblem(reply: string): string {
  const n = reply.split('Next: ').length - 1
  if (n === 0) return ''
  if (n > 1) return `${n} Next lines`
  const lines = reply.split('\n')
  const at = lines.findIndex(l => l.startsWith('Next: '))
  if (at < 0) return `Next inside a line: ${lines.find(l => l.includes('Next: '))}`
  const line = lines[at] ?? ''
  const under = lines.slice(at + 1).filter(l => l !== '' && !CLOSING.test(l))
  if (under.length > 0) return `under the Next line: ${under[0]}`
  if (/^Next: ask Claude "/.test(line)) return /^Next: ask Claude "[^"]+"$/.test(line) ? '' : `a question that does not close: ${line}`
  const name = /^Next: \/([a-z-]+)(?: .+)?$/.exec(line)?.[1]
  if (name === undefined) return `neither a command nor a question: ${line}`
  if (!NAMES.includes(name)) return `no such command: ${line}`
  if (/<[a-z ]+>|…/i.test(line)) return `a gap to fill in: ${line}`
  const rest = line.slice(6)
  if (!OWN_WORDS.test(rest) && CLAUSE.test(rest)) return `words of the desk behind the command: ${line}`
  if (/ (?:then|or) \/lab/.test(rest) || (/[.,;]$/.test(rest) && !rest.startsWith('/lab-rules add '))) return `more than one command: ${line}`
  const tab = nextTip(reply)
  // Tab never offers a word that takes something away, nor a formula with brackets: the line itself is the command.
  if (tab === null) return UNDO.test(rest) || /[()"]|:(?:\s|$)/.test(rest) ? '' : `Tab offers nothing: ${line}`
  return tab === rest ? '' : `Tab offers "${tab}" of: ${line}`
}
