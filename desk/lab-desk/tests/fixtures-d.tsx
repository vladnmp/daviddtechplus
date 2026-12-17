// Fixtures for the pane and the terminal (1.5.5, stream D): the desk on the market whose candle reads answer the range
// asked (fixtures-c), a mount at a width in px, the drawn tree read as rows and words, the terminal chart as text, and a
// measure of the desktop pane's height from the tree it drew, so the room the pane gives its chart can be checked
// against what is really around it.

import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { INTERVALS } from '../hooks/data'
import { NOW, engine } from './fixtures'
import { PANE, rangeDesk, seriesOf, typed } from './fixtures-c'
import type { RangeWorld } from './fixtures-c'

export type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[]; text?: string }
export type Mounted = {
  find: (q: Record<string, unknown>) => Promise<{ props: Record<string, unknown>; text?: string } | undefined>
  findAll: (q: Record<string, unknown>) => Promise<{ props: Record<string, unknown>; text?: string }[]>
  press: (q: Record<string, unknown>) => Promise<void>
  select: (q: Record<string, unknown>) => Promise<void>
  drawn: () => Promise<unknown>
  unmount: () => Promise<void>
}

/** The desktop pane's columns for a width in px, as the pane reads them back (7.7 px a column). */
export const colsOf = (px: number): number => Math.round(px / 7.7)
/** The width in px the pane draws at for those columns. */
export const pxOf = (columns: number): number => Math.max(300, Math.round(columns * 7.7))

export const mountAt = async ($: Engine, surface: 'desktop' | 'terminal', columns: number, rows: number): Promise<Mounted> =>
  (await $.ui.mount({ ...PANE, surface, props: { ...PANE.props, bodyColumns: columns, scroll: { offset: 0, bodyRows: rows } } })) as unknown as Mounted

/** The desk on the range market: a chart open, the first-run guide skipped. */
export async function deskD($: Engine, on: On, surface: 'desktop' | 'terminal' = 'desktop', chart = 'BTC 1h', opts: Parameters<typeof rangeDesk>[3] = {}): Promise<RangeWorld> {
  const w = await rangeDesk($, on, surface, opts)
  await $.command.run(typed('lab-chart', chart))
  const m = await mountAt($, 'desktop', 94, 34)
  if (await m.find({ key: 'guide-skip' })) await m.press({ key: 'guide-skip' })
  await m.unmount()
  return w
}

/**
 * The desk on the same market with the read of older candles (5,000 at once) held until `open()` is called, so a test
 * sees what the pane says while that read runs. Every other read answers at once.
 */
export async function gatedDesk($: Engine, on: On, surface: 'desktop' | 'terminal', chart: string): Promise<{ open: () => void; big: () => number; toasts: string[] }> {
  let req = { coin: 'BTC', interval: '1h', startTime: 0, endTime: NOW }
  let release: () => void = () => undefined
  const gate = new Promise<void>(r => void (release = r))
  let big = 0
  const toasts: string[] = []
  engine(on, {
    delay: body => {
      if (!body.includes('"candleSnapshot"')) return undefined
      req = (JSON.parse(body) as { req: typeof req }).req
      const asked = Math.round((req.endTime - req.startTime) / (INTERVALS[req.interval] ?? 3_600_000))
      if (asked < 4000) return undefined
      big++
      return gate
    },
    candles: () => {
      const step = INTERVALS[req.interval] ?? 3_600_000
      return seriesOf(req.interval).filter(k => k.t >= req.startTime && k.t <= req.endTime).slice(-5000).map(k => ({ t: k.t, T: k.t + step - 1, s: 'BTC', i: req.interval, o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: String(k.v), n: 100 }))
    },
  })
  mock.clock(on, { now: NOW })
  mock.store(on)
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  on('session.surfaces', () => ({ value: [surface] }))
  await $.session.start({ cwd: '/work', surface, isInteractive: true })
  await $.command.run(typed('lab-chart', chart))
  const m = await mountAt($, 'desktop', 94, 34)
  if (await m.find({ key: 'guide-skip' })) await m.press({ key: 'guide-skip' })
  await m.unmount()
  return { open: () => release(), big: () => big, toasts }
}

export const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''))
export const all = (n: Node | string, pick: (x: Node) => boolean): Node[] => (typeof n === 'string' ? [] : [...(pick(n) ? [n] : []), ...(n.children ?? []).flatMap(c => all(c, pick))])
/** The pane's plain words (every Text). */
export const textsOf = async (m: Mounted): Promise<string[]> => (await m.findAll({ type: 'Text' })).map(x => String(x.text ?? ''))
/** The desktop chart's picture. */
export const svgOf = async (m: Mounted): Promise<string> => String((await m.find({ type: 'Svg' }))?.props?.source ?? '')
/** Candles a picture draws (one hover column each). */
export const hits = (svg: string): number => svg.split('class="hit"').length - 1
export const wordsOf = (svg: string): string => svg.replace(/<[^>]+>/g, '')

/** The Trades menu's options, and those that are trades (their keys). */
export async function menuOf(m: Mounted): Promise<{ value: string; options: { value: string; label: string }[]; rows: { value: string; label: string }[] }> {
  const menu = await m.find({ type: 'Select', key: 'trades' })
  const options = ((menu?.props?.options ?? []) as { value: string; label: string }[]).slice()
  return { value: String(menu?.props?.value ?? ''), options, rows: options.filter(o => /^\d+:\d+:\d+$/.test(o.value)) }
}

/** The terminal chart's rows as text. */
export async function rasterOf(m: Mounted): Promise<string[]> {
  const p = ((await m.find({ type: 'Raster' }))?.props ?? {}) as { cells?: string; columns?: number; rows?: number }
  const bin = atob(p.cells ?? '')
  const u32 = (i: number) => (bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8) | (bin.charCodeAt(i + 2) << 16) | (bin.charCodeAt(i + 3) << 24)) >>> 0
  const out: string[] = []
  for (let y = 0; y < (p.rows ?? 0); y++) {
    let line = ''
    for (let x = 0; x < (p.columns ?? 0); x++) line += String.fromCodePoint(u32((y * (p.columns ?? 0) + x) * 12) || 32)
    out.push(line)
  }
  return out
}

/** Cells as rows of text. */
export const cellRows = (cells: readonly (readonly [number, number, number])[], columns: number): string[] =>
  Array.from({ length: Math.round(cells.length / columns) }, (_, y) => String.fromCodePoint(...cells.slice(y * columns, (y + 1) * columns).map(c => c[0] || 32)))

/** The terminal pane's rows of buttons as their labels, row by row (each row a Box the pane keyed "nav-0", "nav-1", …). */
export function navRows(tree: Node): string[][] {
  return all(tree, n => n.type === 'Box' && /^nav-\d+$/.test(String(n.props.key ?? ''))).map(row => all(row, n => n.type === 'Button').map(b => String(b.props.label ?? '')))
}

// ---- The desktop pane's height, from the tree it drew ---------------------------------------------------------------
// The app's own sizes as measured (5 Dec): a button is 7.2 px a character and 18, a picker its label and value at 7.2 px
// and 52, both 28 px tall; a line of text 20 px (a footnote 17, the title 32), 6.8 px a character when it wraps; rows of
// a column are 10 px apart.

const BTN = (label: string): number => Math.round(label.length * 7.2 + 18)
const SEL = (label: string, value: string): number => Math.round((label.length + value.length) * 7.2 + 52)
const lines = (chars: number, width: number): number => Math.max(1, Math.ceil((chars * 6.8) / Math.max(100, width)))

type Size = { w: number; h: number }

/** One node's size in a row of `width` px. */
function sizeOf(n: Node | string, width: number): Size {
  if (typeof n === 'string') return { w: n.length * 6.8, h: 20 }
  const p = n.props
  if (n.type === 'Button') return { w: BTN(String(p.label ?? '')), h: 28 }
  if (n.type === 'Select') {
    const value = ((p.options ?? []) as { value: string; label: string }[]).find(o => o.value === p.value)?.label ?? ''
    return { w: SEL(String(p.label ?? ''), value), h: 28 }
  }
  if (n.type === 'Link') return { w: String(p.label ?? '').length * 6.8, h: 20 }
  if (n.type === 'Svg') return { w: width, h: Number(p.height ?? 0) }
  if (n.type === 'Text') {
    const text = textOf(n)
    const px = p.size === 'title' ? 13 : p.size === 'heading' ? 9.6 : 6.8
    const lineH = p.size === 'title' ? 32 : p.size === 'heading' ? 24 : p.size === 'footnote' ? 17 : 20
    if (String(p.wrap ?? 'wrap').startsWith('truncate')) return { w: Math.min(width, text.length * px), h: lineH }
    // Words kept together by no-break spaces wrap as units (the readings); plain text by its length.
    const units = text.split(' ').filter(u => u !== '')
    if (text.includes(' ') && units.length > 1) {
      let rows = 1
      let x = 0
      for (const u of units) {
        const w = Math.ceil((u.length + 1) * px)
        if (x > 0 && x + w > Math.max(100, width)) {
          rows++
          x = w
        } else x += w
      }
      return { w: Math.min(width, text.length * px), h: rows * lineH }
    }
    return { w: Math.min(width, text.length * px), h: lines(text.length, width) * lineH }
  }
  if (n.type !== 'Box') return { w: 0, h: 0 }
  if (p.position === 'absolute') return { w: 0, h: 0 }
  const kids = (n.children ?? []).filter(k => typeof k !== 'string' || k !== '')
  const pad = p.borderStyle ? 12 : 0
  const inner = width - 2 * pad
  if ((p.flexDirection ?? 'row') === 'column') {
    const gap = Number(p.rowGap ?? 0) * 10
    const hs = kids.map(k => sizeOf(k, inner).h).filter(h => h > 0)
    return { w: width, h: hs.reduce((a, b) => a + b, 0) + Math.max(0, hs.length - 1) * gap + 2 * pad }
  }
  const colGap = Number(p.columnGap ?? 0) * 8
  const rowGap = Number(p.rowGap ?? 0) * 10
  const sizes = kids.map(k => sizeOf(k, inner))
  if (p.flexWrap !== 'wrap') return { w: sizes.reduce((a, s) => a + s.w, 0) + Math.max(0, sizes.length - 1) * colGap, h: Math.max(0, ...sizes.map(s => s.h)) + 2 * pad }
  let h = 0
  let rowH = 0
  let x = 0
  let rows = 0
  for (const s of sizes) {
    if (x > 0 && x + colGap + s.w > inner) {
      h += rowH
      rows++
      rowH = 0
      x = 0
    }
    x += (x > 0 ? colGap : 0) + s.w
    rowH = Math.max(rowH, s.h)
  }
  return { w: width, h: h + rowH + rows * rowGap + 2 * pad }
}

/** The height in px of everything the desktop pane drew, the chart included, at `width` px. */
export function paneHeight(tree: Node, width: number): number {
  return sizeOf(tree, width).h
}

/** Rows of a wrapping row of the drawn pane (its key), counted from the tree: 1 when all of it shares a row. */
export function rowsOf(tree: Node, key: string, width: number): number {
  const box = all(tree, n => n.type === 'Box' && n.props.key === key)[0]
  if (!box) return 0
  const colGap = Number(box.props.columnGap ?? 0) * 8
  let rows = 1
  let x = 0
  for (const k of box.children ?? []) {
    const w = sizeOf(k, width).w
    if (x > 0 && x + colGap + w > width) {
      rows++
      x = w
    } else x += (x > 0 ? colGap : 0) + w
  }
  return rows
}
