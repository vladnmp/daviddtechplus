import { expect, test } from 'claude-code/testing'
import { COMMANDS, shortHelp } from '../hooks/help'
import { nextProblem } from './fixtures-next'
import { LONG, desk } from './fixtures-pa'
import type { Pa } from './fixtures-pa'

/** The Next line of every reply runs exactly as it is printed (finds 2, 26, 1, 4, 6, 41, 128, 66): typed whole, in four worlds. */
const REFUSED = /isn't a word|out of place|can't be read|No (?:Hyperliquid )?perp|No coin called|No indicator called|does not know|takes a coin, a broker|^Usage|Give a price|Unknown timeframe|^Compare two things|is already (?:above|below)|There is no|Nothing was changed|has no .* pair|^Test: "|there are no \S+ candles/m
/** What a member types: right, half right and wrong words of every command. */
const TYPED: readonly (readonly string[])[] = [
  ['/lab', '/lab help', '/lab help all', '/lab new', '/lab tuor', '/lab ethereum 4h', '/lab close', '/lab ?', '/lab alert sol 300'],
  ['/lab-chart', '/lab-chart eth 4h', '/lab-chart zzzz', '/lab-chart etherum', '/lab-chart show ETH 4h with RSI', '/lab-chart btc day', '/lab-chart compare', '/lab-chart compare sol', '/lab-chart compare off', '/lab-chart save', '/lab-chart context off', '/lab-chart context on', '/lab-chart reset', '/lab-chart undo'],
  ['/lab-ind', '/lab-ind ema 50', '/lab-ind what mood', '/lab-ind what rsi', '/lab-ind list', '/lab-ind remove ema', '/lab-ind clear', '/lab-ind undo', '/lab-ind save swing', '/lab-ind load swing', '/lab-ind layouts', '/lab-ind export pine', '/lab-ind wobble'],
  ['/lab-mark', '/lab-mark trend lows', '/lab-mark fib', '/lab-mark list', '/lab-mark remove 9', '/lab-mark clear', '/lab-mark undo', '/lab-mark help'],
  ['/lab-watch', '/lab-watch add doge', '/lab-watch etherum', '/lab-watch list', '/lab-watch off', '/lab-watch on'],
  ['/lab-alert', '/lab-alert sol 300', '/lab-alert rsi < 30', '/lab-alert list', '/lab-alert remove 1', '/lab-alert clear', '/lab-alert undo', '/lab-alert drops 2 percent', '/lab-alert etherum 9000'],
  ['/lab-scan', '/lab-scan now', '/lab-scan rsi < 90', '/lab-scan 1h rsi < 60', '/lab-scan rsi low'],
  ['/lab-tv', '/lab-tv on', '/lab-tv score', '/lab-tv off', '/lab-tv clear'],
  ['/lab-after', '/lab-after rsi < 45', '/lab-after a big drop', '/lab-after eth 1h rsi < 45', '/lab-like', '/lab-like eth 1h', '/lab-like eth 1h deep'],
  ['/lab-test', '/lab-test rsi < 45 hold 5', '/lab-test rsi low', '/lab-test rsi < 0 hold 5', '/lab-test btc 30m rsi < 45 hold 5', '/lab-test eth daily rsi < 45 hold 5', '/lab-test rsi < 45 hold 5 trailing stop 3%'],
  ['/lab-swarm', '/lab-workshop', '/lab-workshop list', '/lab-workshop check', '/lab-workshop undo', '/lab-workshop forget dip', '/lab-fee', '/lab-fee btc', '/lab-fee 5', '/lab-fee kraken', '/lab-fee etherum 0.05'],
  ['/lab-trades', '/lab-trades week', '/lab-trades review', '/lab-trades yesterday', '/lab-rules', '/lab-rules never trade on sunday', '/lab-rules remove 1', '/lab-second-look', '/lab-chart close', '/lab-chart close'],
]
const WORLDS: readonly (readonly [string, readonly string[]])[] = [
  ['a new member', []],
  ['another coin', ['/lab-chart sol 4h']],
  ['another broker', ['/lab-chart btc kraken 1h']],
  ['practice', ['/lab-chart btc 1h', '/lab-chart practice 50']],
]
const list = (d: Pa) => JSON.stringify(d.store.get('watch') ?? null)

for (const [world, first] of WORLDS)
  for (const [k, lines] of TYPED.entries())
    test(`every Next line runs as printed: ${world}, part ${k + 1}`, LONG, async ($, on) => {
      const d = await desk($, on)
      for (const line of first) await d.type(line)
      const wrong: string[] = []
      for (const line of lines) {
        const said = await d.type(line)
        if (/in the prompt box|^Ask Claude: /m.test(said)) continue
        const next = said.split('\n').findLast(l => l.startsWith('Next: '))?.slice(6)
        if (next === undefined) {
          wrong.push(`${line}: no next step: ${said.slice(0, 200)}`)
          continue
        }
        const bad = nextProblem(said)
        if (bad !== '') wrong.push(`${line}: ${bad}`)
        if (next === line) {
          if (!/again/.test(said)) wrong.push(`${line}: the same line again: ${said.slice(0, 200)}`)
          continue
        }
        // The list before the wipe: its next line is the wipe itself, asked for by name.
        if (next.startsWith('ask Claude ') || line === '/lab-chart reset') continue
        const before = list(d)
        const got = await d.type(next)
        if (REFUSED.test(got)) wrong.push(`${line} => ${next} => ${got.slice(0, 200)}`)
        if (!next.startsWith('/lab-watch') && list(d) !== before) wrong.push(`${line} => ${next} changed the watchlist`)
      }
      expect(wrong).toEqual([])
    })

test('each row of /lab help runs as it is shown, with the words for Claude or without them', LONG, async ($, on) => {
  const d = await desk($, on)
  const rows = shortHelp().split('\n').flatMap(l => /(\/lab-\S.*?)\s\s+(".+")$/.exec(l)?.slice(1, 3) as [string, string] | undefined ? [/(\/lab-\S.*?)\s\s+(".+")$/.exec(l)?.slice(1, 3) as [string, string]] : [])
  const wrong: string[] = []
  if (rows.length !== 5) wrong.push(`${rows.length} rows with a command that has words`)
  for (const [line, ask] of rows)
    for (const typed of [line, `${line}  ${ask}`]) {
      const said = await d.type(typed)
      if (REFUSED.test(said)) wrong.push(`${typed} => ${said.slice(0, 160)}`)
    }
  expect(wrong).toEqual([])
})

test('/lab with a word it does not know says so, opens nothing and names the nearest', LONG, async ($, on) => {
  const d = await desk($, on)
  const got: Record<string, string> = {}
  for (const w of ['hlep', 'tuor', '?', 'commands', 'close', 'reset', 'ethereum 4h', 'how do i see ethereum', 'btc kraken']) got[w] = (await d.cmd('lab', w)).split('\n').at(-1) ?? ''
  expect(got).toEqual({ hlep: 'Next: /lab help', tuor: 'Next: /lab tour', '?': 'Next: /lab help', commands: 'Next: /lab help', close: 'Next: /lab-chart close', reset: 'Next: /lab-chart reset', 'ethereum 4h': 'Next: /lab-chart ETH 4h', 'how do i see ethereum': 'Next: /lab-chart ETH', 'btc kraken': expect.stringMatching(/^Next: \/lab-chart .*(?:kraken|Kraken|BTC)/) })
  expect(await d.cmd('lab', 'tuor')).toMatch(/^\/lab does not know "tuor"/)
  await d.cmd('lab', 'tour')
  expect((await d.cmd('lab', 'skip')).split('\n').at(-1)).toBe('Next: /lab tour next')
})

test('every command is in the list above', () => {
  for (const c of COMMANDS) expect(TYPED.flat().some(l => l === `/${c.name}` || l.startsWith(`/${c.name} `))).toBe(true)
})
