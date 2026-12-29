// The desk of fixtures-nums with a data folder that answers as a disk does: a file that is not there is ENOENT, and one
// another program holds (`locked`) is there and cannot be read.

import { mock } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { NOW, engine, typed } from './fixtures'
import type { World, WorldOptions } from './fixtures'

export { D, H, LONG, M15, fred, hourly, noisy, rowsOf, wave } from './fixtures-nums'

declare const setTimeout: (f: () => void, ms: number) => unknown

export type Desk = { w: World; store: Map<string, unknown>; /** Keys the store cannot give just now. */ busy: Set<string>; files: Map<string, string>; /** Files another program holds: there, and not to be read. */ locked: Set<string>; toasts: string[]; cmd: (name: string, args: string) => Promise<string>; tool: (name: string, f: Record<string, unknown>) => Promise<string>; wait: (ms: number) => Promise<void> }

/** The desk with a store, a data folder and a clock that goes on by itself while a call runs. */
export async function desk($: Engine, on: On, opts: WorldOptions, kept: Record<string, string> = {}, at = { now: NOW }): Promise<Desk> {
  const w = engine(on, { mainExtra: ['AVAX', 'LINK', 'DOGE', 'XRP', 'SUI', 'ARB', 'OP', 'NEAR'].map(name => ({ name, markPx: '100', prevDayPx: '99' })), ...opts })
  const clock = mock.clock(on, { now: NOW })
  const store = new Map<string, unknown>()
  const busy = new Set<string>()
  on('store.get', (_, e) => {
    if (busy.has(e.key)) throw new Error('store busy')
    return { value: store.get(e.key) }
  })
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  const files = new Map(Object.entries(kept))
  const key = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  const locked = new Set<string>()
  const isMine = (p: string) => key(p).startsWith('/data/')
  on('fs.stat', (_, e, next) => (files.has(key(e.path)) ? { value: { kind: 'file' as const, isLink: false, size: (files.get(key(e.path)) ?? '').length, mtimeMs: NOW - 60_000 } } : isMine(e.path) ? ({ deny: `stat ${e.path} failed: ENOENT` } as never) : next(e)))
  on('fs.write', (_, e) => (files.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => (locked.has(key(e.path)) ? ({ deny: `read ${e.path} failed: EBUSY` } as never) : files.has(key(e.path)) ? { value: files.get(key(e.path)) as string } : isMine(e.path) ? ({ deny: `read ${e.path} failed: ENOENT` } as never) : next(e)))
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const go = async <T,>(p: Promise<T>): Promise<T> => {
    let is = false
    p.then(() => { is = true }, () => { is = true })
    while (!is) {
      await new Promise<void>(r => setTimeout(() => r(), 1))
      at.now += 50
      await clock.advance(50)
    }
    return p
  }
  return {
    w, store, busy, files, locked, toasts,
    cmd: async (name, args) => String(((await go($.command.run(typed(name, args)))) as { text?: string }).text ?? ''),
    tool: async (name, f) => String(((await go($.tool.call({ tool: `mcp__lab-desk__${name}`, ...f } as never))) as { result?: string }).result ?? ''),
    wait: ms => ((at.now += ms), clock.advance(ms)),
  }
}
