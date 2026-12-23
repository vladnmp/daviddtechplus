// Words in 1.5.5 (stream E): every command answers help with all its words, the two settings commands are out of the
// short list yet still run, an old word only ever stands beside its new one, and every help Next line runs as typed.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { COMMANDS, SHORT_HELP, commandHelp, helpAll, shortHelp } from '../hooks/help'
import { NOW, engine, typed } from './fixtures'
import { BANNED } from './fixtures-c'

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

const NAMES = COMMANDS.map(c => c.name)

test('all 17 command names stay; 5 in the short help, all 17 in help all; only /lab-fee and /lab-rules are hidden', () => {
  expect(NAMES.length).toBe(17)
  expect(new Set(NAMES).size).toBe(17)
  const short = shortHelp()
  expect(SHORT_HELP.map(r => r.command)).toEqual(['lab-chart', 'lab-alert', 'lab-after', 'lab-test', 'lab-trades'])
  expect(NAMES.filter(n => n !== 'lab' && new RegExp(`/${n}(\\s|$)`).test(short))).toEqual(['lab-chart', 'lab-alert', 'lab-after', 'lab-test', 'lab-trades'])
  const all = helpAll()
  for (const n of NAMES) expect(all).toMatch(new RegExp(`(^|\\n)· /${n}[: ]`))
  expect(COMMANDS.filter(c => c.isHidden === true).map(c => c.name)).toEqual(['lab-fee', 'lab-rules'])
  // No command name is taken twice: an alias never shadows another command.
  const aliases = COMMANDS.flatMap(c => [...(c.aliases ?? [])])
  for (const x of aliases) expect(NAMES).not.toContain(x)
  for (const c of COMMANDS) expect((c.aliases ?? []).length).toBeLessThanOrEqual(8)
  for (const t of [short, all]) expect(t).not.toMatch(BANNED)
})

test('every command answers help with all its words and one Next line that runs as typed; the hidden two still run', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  for (const c of COMMANDS.filter(x => x.name !== 'lab')) {
    const text = (await $.command.run(typed(c.name, 'help'))).text ?? ''
    // A command with its own help (the indicator list, the fee table) gives it first, then the same word list.
    const words = commandHelp(c.name) ?? ''
    expect(words.startsWith(`/${c.name}: `)).toBe(true)
    expect(text === words || text.endsWith(`\n\n${words}`)).toBe(true)
    for (const [w] of c.words) expect(text).toContain(`· /${c.name}${w === '' ? '' : ` ${w}`}:`)
    const next = text.split('\n').at(-1) ?? ''
    // Runs as typed: no placeholder such as <name> or 0x….
    expect(next).toMatch(/^Next: \/lab(-[a-z-]+)?( .+)?$/)
    expect(next).not.toMatch(/<[a-z ]+>|…/i)
    expect(NAMES).toContain(/^Next: \/([a-z-]+)/.exec(next)?.[1] ?? '')
  }
  expect((await $.command.run(typed('lab-fee', ''))).text ?? '').toMatch(/fee/i)
  expect((await $.command.run(typed('lab-rules', ''))).text ?? '').not.toBe('')
})

test('an old word stands only beside its new one: Practice (Replay), timeframe, forecast range', () => {
  const texts = [shortHelp(), helpAll(), ...NAMES.map(n => commandHelp(n) ?? '')]
  for (const t of texts) {
    // "replay" only as "Practice (Replay)" or "(replay off works too)".
    const bare = t.replace(/Practice \(Replay\)|\(replay off works too\)/g, '')
    expect(bare).not.toMatch(/\breplay\b/i)
    expect(t).not.toMatch(/\binterval\b/i)
    expect(t).not.toMatch(/DaviddTech\+ range/)
  }
  expect(helpAll()).toContain('/lab-chart practice off: back to the live chart (replay off works too)')
  expect(helpAll()).toContain('a coin or market and a timeframe')
})
