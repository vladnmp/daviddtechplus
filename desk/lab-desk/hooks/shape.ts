// The three-way answer (1.5.7): every reader of the desk gives rows, none, or "could not be read", and never one for
// another. With it the tests a form must pass: a list where a list must be, rows that can be read, and what was seen
// when they could not. Pure: no `$`.

import type { TroubleKind } from '../types'
import type { SourceName } from './kinds'

/**
 * What was seen in an answer that could not be read, for the facts the member's AI gets. Names and counts only; `rows`,
 * the raw rows of the open coin, are cleaned (hooks/troubles.ts, cleanText) before they are said anywhere.
 */
export type SeenFacts = {
  status?: number
  /** The source's own error number. */
  code?: number
  body?: 'a list' | 'an object' | 'a web page' | 'text' | 'nothing'
  rowsIn?: number
  rowsRead?: number
  /** Field names that came and those the desk looks for: letters only, FIELDS_SHOWN at most. */
  fields?: string[]
  wanted?: string[]
  rows?: unknown[]
}

/**
 * A reader's answer. 'rows': at least one, `dropped` of them left out as unreadable (at most DROP_MAX of all);
 * 'none': the source answered well and there is nothing; 'unreadable': nobody knows, with the kind and the source.
 */
export type Answer<T> =
  | { is: 'rows'; rows: T[]; dropped: number }
  | { is: 'none' }
  | { is: 'unreadable'; kind: TroubleKind; source: SourceName; seen?: SeenFacts }

/** With more than this share of the rows unreadable, the whole answer is. */
export const DROP_MAX = 0.1
export const FIELDS_SHOWN = 12

export const noRows = (): Answer<never> => ({ is: 'none' })
export const notReadable = (source: SourceName, kind: TroubleKind, seen?: SeenFacts): Answer<never> => ({ is: 'unreadable', kind, source, ...(seen ? { seen } : {}) })
/** Rows as an answer: none when there are none. */
export const withRows = <T>(rows: readonly T[], dropped = 0): Answer<T> => (rows.length === 0 ? { is: 'none' } : { is: 'rows', rows: [...rows], dropped })
/** The rows, or null when they could not be read: whoever asks must say which of the two it is. */
export const rowsIn = <T>(a: Answer<T>): T[] | null => (a.is === 'unreadable' ? null : a.is === 'none' ? [] : a.rows)

/** What kind of body an answer is, in words. */
export function bodyOf(raw: unknown): SeenFacts['body'] {
  if (raw === null || raw === undefined || raw === '') return 'nothing'
  if (Array.isArray(raw)) return 'a list'
  if (typeof raw === 'string') return /^\s*</.test(raw) ? 'a web page' : 'text'
  return typeof raw === 'object' ? 'an object' : 'text'
}

/** The field names of the first rows: letters only, none that could be an address or a long code, FIELDS_SHOWN at most. */
export function fieldsOf(raw: unknown): string[] {
  const rows = Array.isArray(raw) ? raw.slice(0, 5) : [raw]
  const names = rows.flatMap(x => (typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.keys(x) : []))
  return [...new Set(names)].filter(n => /^[A-Za-z]{1,24}$/.test(n)).slice(0, FIELDS_SHOWN)
}

/**
 * A list read row by row. `rowOf` gives the row, null for one it cannot read, or 'skip' for a good one that is not asked
 * for (a spot trade, another coin). Not a list, no row readable, or more than DROP_MAX of them not: unreadable, as
 * `changed`. An empty list, or one with only rows to skip, is none.
 */
export function readRows<T>(source: SourceName, raw: unknown, rowOf: (row: unknown) => T | null | 'skip', wanted: readonly string[] = []): Answer<T> {
  const facts = (): SeenFacts => ({ body: bodyOf(raw), fields: fieldsOf(raw), wanted: wanted.slice(0, FIELDS_SHOWN) })
  if (!Array.isArray(raw)) return notReadable(source, 'changed', facts())
  const rows: T[] = []
  let dropped = 0
  let asked = 0
  for (const x of raw as unknown[]) {
    const row = rowOf(x)
    if (row === 'skip') continue
    asked++
    if (row === null) dropped++
    else rows.push(row as T)
  }
  if (dropped > 0 && (rows.length === 0 || dropped > asked * DROP_MAX)) return notReadable(source, 'changed', { ...facts(), rowsIn: asked, rowsRead: rows.length })
  return withRows(rows, dropped)
}
