// The desk on a store and files that can be busy, broken or silent for a moment, with another Claude Code window that is
// played by what it does to the store: one of this version, or one still on 1.5.10.

import { expect, mock } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Layer, Mark, PriceAlert } from '../types'
import { CHART_TOOL_NAME, READ_TOOL_NAME, listMark } from '../hooks/register'
import { NOW, engine, rowsIn, typed } from './fixtures'
import { BANNED } from './fixtures-t'

declare const setTimeout: (f: () => void, ms: number) => unknown

export const LONG = { timeoutMs: 60_000 }
export const level = (coin: string, price: number, label = ''): Mark => ({ coin, kind: 'level', price, label })
export const pins = (coin: string, name: string, at = NOW - 3_600_000): Layer => ({ coin, name, pane: 'price', ink: '#2962ff', at, pins: [{ t: NOW - 7_200_000, dir: 'up' }] })
export const alert = (coin: string, price: number, at = NOW - 3_600_000): PriceAlert => ({ coin, dir: 'above', price, note: '', at })

/** What cannot be read or written just now, and what never answers a read (`silent`) or a save (`stuck`; '*': no key does). `dropMs`: how long the store takes to wipe one note. */
export type Down = { reads: Set<string>; writes: Set<string>; silent: Set<string>; stuck: Set<string>; keys: boolean; dropMs: number; late: () => void }

/** `candles`: the engine's own when left out. `files`: a data folder on this PC, with these files in it. */
export type Room = { candles?: (coin: string) => Record<string, unknown>[]; files?: Record<string, string> }

export async function desk($: Engine, on: On, start: Record<string, unknown> = {}, setUp?: (down: Down) => void, room: Room = {}) {
  const w = engine(on, room.candles ? { candles: room.candles } : {})
  const clock = mock.clock(on, { now: NOW })
  // As the engine keeps it: each read gives a copy.
  const store = new Map<string, string>(Object.entries(start).map(([k, v]) => [k, JSON.stringify(v)]))
  /** What cannot be read or written just now. */
  const hung: (() => void)[] = []
  /** `late`: the reads that hang are answered after all. */
  const down: Down = { reads: new Set(), writes: new Set(), silent: new Set(), stuck: new Set(), keys: false, dropMs: 0, late: () => hung.splice(0).forEach(f => f()) }
  setUp?.(down)
  /** The keys asked for, in order. */
  const asked: string[] = []
  on('store.get', async (_, e) => {
    asked.push(e.key)
    if (down.silent.has(e.key) || down.silent.has('*')) await new Promise<void>(done => hung.push(done))
    if (down.reads.has(e.key) || down.reads.has('*')) throw new Error('store busy')
    const got = store.get(e.key)
    return { value: got === undefined ? undefined : (JSON.parse(got) as unknown) }
  })
  const stuck = async (key: string) => {
    if (down.stuck.has(key) || down.stuck.has('*')) await new Promise<void>(done => hung.push(done))
  }
  on('store.set', async (_, e) => {
    await stuck(e.key)
    if (down.writes.has(e.key)) throw new Error('store busy')
    store.set(e.key, JSON.stringify(e.value))
    return { value: undefined }
  })
  // One after the other, as the engine does them: each takes `dropMs` of the desk's clock.
  let dropping: Promise<void> = Promise.resolve()
  const turn = (): Promise<void> =>
    (dropping = dropping.then(async () => {
      const until = clock.now() + down.dropMs
      while (clock.now() < until) await new Promise<void>(r => setTimeout(() => r(), 1))
    }))
  on('store.delete', async (_, e) => {
    if (down.dropMs > 0) await turn()
    await stuck(e.key)
    if (down.writes.has(e.key)) throw new Error('store busy')
    store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', async () => {
    if (down.silent.has('*')) await new Promise<void>(done => hung.push(done))
    if (down.keys) throw new Error('store busy')
    return { value: [...store.keys()] }
  })
  const files = new Map<string, string>(Object.entries(room.files ?? {}))
  /** Files that are there and cannot be read just now. */
  const locked = new Set<string>()
  if (room.files) {
    // The engine gives the whole path, with a drive on Windows.
    const at = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
    on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
    on('fs.write', (_, e) => (files.set(at(e.path), e.text), { value: undefined }))
    on('fs.read', (_, e, next) => {
      if (locked.has(at(e.path))) return { deny: `read ${e.path} failed: EBUSY` } as never
      const got = files.get(at(e.path))
      if (got !== undefined) return { value: got }
      if (at(e.path).startsWith('/data/')) return { deny: `read ${e.path} failed: ENOENT` } as never
      return next(e)
    })
    // A file that cannot be read just now can still be seen.
    on('fs.stat', (_, e, next) => {
      const got = files.get(at(e.path))
      if (got !== undefined) return { value: { kind: 'file', size: got.length, mtimeMs: NOW - 3_600_000 } } as never
      return at(e.path).startsWith('/data/') ? ({ deny: `stat ${e.path} failed: ENOENT` } as never) : next(e)
    })
  }
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }) as never)
  /** Waits for an answer, the desk's clock moved on as far as it needs, up to `most` ms: null when it does not come. */
  const within = async <T,>(p: Promise<T>, most: number): Promise<T | null> => {
    let is = false
    p.then(() => (is = true), () => (is = true))
    for (let ms = 0; ms < most && !is; ms += 250) {
      await new Promise<void>(r => setTimeout(() => r(), 2))
      if (!is) await clock.advance(250)
    }
    return is ? p : null
  }
  const starting = $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  if (down.silent.size === 0) await starting
  else expect((await within(starting, 60_000)) === null ? 'the session never starts' : 'started').toBe('started')
  const startMs = clock.now() - NOW
  const kept = <T,>(key: string): T | undefined => (store.has(key) ? (JSON.parse(store.get(key) as string) as T) : undefined)
  /** A saved list's own rows: each names a coin. */
  const rows = <T,>(key: string): T[] => rowsIn<T>(kept(key))
  /** Its last row, as this version saves it: the number of the list of 1.5.10 it was last joined with (this one's, when a window on 1.5.10 has just saved it). */
  const joined = (key: string) => (kept<{ joined?: number }[]>(key) ?? [{ joined: 0 }]).find(x => x.joined !== undefined) ?? { joined: listMark(rows(key)) }
  return {
    w,
    clock,
    store,
    down,
    kept,
    asked,
    within,
    /** How long the start of the session took, by the desk's clock. */
    startMs,
    files,
    locked,
    marks: () => rows<Mark>('marks').map(m => `${m.coin} ${m.price}${m.label ? ` ${m.label}` : ''}`),
    layers: () => rows<Layer>('layers').map(l => `${l.coin} ${l.name}`),
    alerts: () => rows<PriceAlert>('alerts').map(a => `${a.coin} ${a.price}`),
    say: async (command: string, args = '') => {
      const text = String((await $.command.run(typed(command, args))).text ?? '')
      expect(text).not.toMatch(BANNED)
      return text
    },
    chart: async (fields: Record<string, unknown>) => {
      const text = String((await $.tool.call({ tool: CHART_TOOL_NAME, ...fields } as never)).result ?? '')
      expect(text).not.toMatch(BANNED)
      return text
    },
    workshop: async (fields: Record<string, unknown>) => String((await $.tool.call({ tool: 'mcp__lab-desk__chart_workshop', ...fields } as never)).result ?? ''),
    read: async () => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? ''),
    /** What the other window, of this version too, does to a saved list. */
    other: <T,>(key: string, fn: (all: T[]) => T[]) => void store.set(key, JSON.stringify([...fn(rows<T>(key)), ...(key === 'alerts' ? [] : [joined(key)])])),
    /** What a window still on 1.5.10 saves: its own list alone. */
    old: (key: string, own: readonly unknown[]) => void store.set(key, JSON.stringify(own)),
    /** The same once a third window, of this version, has joined it with its own: a number this window has not seen. */
    third: (key: string, own: readonly unknown[]) => void store.set(key, JSON.stringify([...own, { joined: clock.now() }])),
  }
}
