// lab-desk: a tool's fields in the shape its list of fields asks for ("true" for true, one alert outside a list, a list
// of coins as text), and a line for each one that could not be read, so none is dropped in silence. Pure.

type Prop = { type?: unknown; items?: { type?: unknown }; enum?: readonly unknown[] }

const YES = /^\s*(?:true|yes|on|1)\s*$/i
const NO = /^\s*(?:false|no|off|0|)\s*$/i
const OTHER: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  guess: { up: 'higher', down: 'lower' },
  interval: { 1: '1m', 5: '5m', 15: '15m', 60: '1h', 240: '4h', 1440: '1d' },
}
const FORM: Readonly<Record<string, string>> = {
  marks: 'a list, like [{price: 48000, label: "support"}]',
  alerts: 'a list, like [{price: 48000}] or [{when: "rsi < 30"}]',
}

/** The fields to change, and what to say of those nobody can read. */
export function asFields(e: Readonly<Record<string, unknown>>, props: Readonly<Record<string, Prop>>): { fields: Record<string, unknown>; notes: string[] } {
  const fields: Record<string, unknown> = {}
  const notes: string[] = []
  for (const [k, p] of Object.entries(props)) {
    const v = e[k]
    if (v === undefined || v === null) continue
    const no = (form: string) => notes.push(`${k} not read: give ${FORM[k] ?? form}.`)
    if (p.type === 'boolean') {
      if (typeof v === 'boolean') continue
      if (YES.test(String(v))) fields[k] = true
      else if (NO.test(String(v))) fields[k] = false
      else no('true or false')
    } else if (p.type === 'string') {
      const text = typeof v === 'number' ? String(v) : Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string' || typeof x === 'number') ? v.join(k === 'watchlist' ? ', ' : ' ') : v
      if (typeof text !== 'string') no(p.enum ? p.enum.map(x => `"${x}"`).join(' or ') : 'it as text')
      else {
        const named = OTHER[k]?.[text.trim().toLowerCase()] ?? text
        if (k === 'guess' && !p.enum?.includes(named)) no('"higher" or "lower"')
        if (named !== v) fields[k] = named
      }
    } else if (p.type === 'number' || p.type === 'integer') {
      if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) fields[k] = Number(v)
    } else if (p.type === 'array' && p.items?.type === 'object' && !Array.isArray(v)) {
      if (typeof v === 'object') fields[k] = [v]
      else if (k !== 'layers') no('a list')
    }
  }
  return { fields, notes }
}
