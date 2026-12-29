// 1.5.5 stream B2: a test's and the Swarm's trades on the chart. Each trade's readout is drawn once, at a fixed
// place, and shown while one of its candles is hovered; one trade at a time shows its zones; the picked trade is drawn
// last with its tag; a layer with no trade in view says which chart bar button brings one in.

import { expect, test } from 'claude-code/testing'
import type { Candle, Layer, Mark } from '../types'
import { fmtPrice } from '../hooks/data'
import { chartBarLabels, deskSvg, pastInput, pressWord } from '../hooks/svg'
import { resultPct } from '../hooks/tester'
import { type Leg, TEST_INK, bars, hoversOf, inputOf, keyOf, readoutsOf, tradesLayer, tradesOf, wordsOf } from './fixtures-b2'

const UP = '#26a69a'
const h1 = bars('1h')
const n = h1.length
// Eight test trades in the last 130 hours (two of them sharing candles) and two of the Swarm's, one over those two.
const LEGS: Leg[] = [[n - 120, n - 112], [n - 100, n - 95], [n - 90, n - 80], [n - 85, n - 78], [n - 60, n - 52], [n - 40, n - 38], [n - 30, n - 21, 'short'], [n - 15, n - 9]]
const SWARM: Leg[] = [[n - 88, n - 82], [n - 50, n - 44]]
const both = (): Layer[] => [...tradesLayer(LEGS, 'test'), ...tradesLayer(SWARM, 'swarm')]
const draw = (extra: Parameters<typeof inputOf>[2] = {}, layers: readonly Layer[] = both(), candles: readonly Candle[] = h1, interval = '1h') => deskSvg(inputOf(candles, layers, extra), interval, 'BTC', null)
/** The trade with this number in the test's (or the Swarm's) layer. */
const tradeNo = (no: number, layers: readonly Layer[] = both(), ink = TEST_INK) => tradesOf(inputOf(h1, layers).marks).find(m => m.info?.no === no && m.ink === ink) as Mark
/** The picture before its hover groups: what shows at rest, the picked trade's readout aside. */
const resting = (svg: string) => svg.slice(0, svg.indexOf('<g class="c">'))
/** Take profit levels drawn (each trade with its zones draws one). */
const takeLines = (svg: string) => (svg.match(new RegExp(`<line x1="[\\d.-]+" x2="[\\d.-]+" y1="([\\d.-]+)" y2="\\1" stroke="${UP}" stroke-width="1.5"/>`, 'g')) ?? []).length
/** The first line's y of a readout. */
const yOf = (r: { svg: string }) => Number(/<text class="b q" x="[\d.]+" y="([\d.]+)"/.exec(r.svg)?.[1] ?? NaN)
/** The prices on the price scale. */
const scaleOf = (svg: string) => [...svg.matchAll(/<g class="s\d+"><text class="t"[^>]*>([\d,.]+)<\/text><\/g>/g)].map(m => Number((m[1] ?? '').replace(/,/g, '')))
/** A readout's trade, by the entry price its words say. */
const readoutAt = (svg: string, leg: Leg) => readoutsOf(svg).filter(r => r.words.includes(`at ${fmtPrice((h1[leg[0]] as Candle).c)}`))

test('a pick at 1400 px keeps every candle\'s hover; the picked trade\'s readout is the one at rest, a hover shows the hovered candle\'s', () => {
  const plain = draw({ width: 1400 })
  const picked = draw({ width: 1400, pickedKey: keyOf(tradeNo(5)) })
  expect(picked.length).toBeLessThanOrEqual(110_000)
  const hov = hoversOf(picked)
  expect(hov.length).toBe(hoversOf(plain).length)
  expect(hov.length).toBeGreaterThan(100)
  // Each hover group says as much as without the pick: its crosshair and the candle's prices.
  expect(hov.map(h => (h.svg.match(/<text/g) ?? []).length)).toEqual(hoversOf(plain).map(h => (h.svg.match(/<text/g) ?? []).length))
  expect(hov.filter(h => h.names.length > 0).length).toBeGreaterThan(40)
  const reads = readoutsOf(picked)
  const own = reads.filter(r => r.isPicked)
  expect(own.length).toBe(1)
  expect(own[0]?.isHidden).toBe(false)
  expect(own[0]?.words).toStartWith('Trade 5 · ')
  expect(reads.filter(r => !r.isPicked).every(r => r.isHidden)).toBe(true)
  expect(picked).toContain('svg:has(.c:hover) .rp{display:none}')
  // While a candle of the picked trade is hovered, its rule shows it again (more specific than the one hiding it).
  expect(picked).toContain(`svg:has(.c:hover>.q${own[0]?.k}) .r${own[0]?.k}{display:inline}`)
  // Without a pick no readout shows at rest.
  expect(readoutsOf(plain).every(r => r.isHidden && !r.isPicked)).toBe(true)
})

test('each trade\'s readout is drawn once, at a fixed place under its own candles; each of its candles names it', () => {
  const svg = draw({ width: 1400 })
  const reads = readoutsOf(svg)
  expect(reads.length).toBe(LEGS.length + SWARM.length)
  expect(new Set(reads.map(r => r.k)).size).toBe(reads.length)
  expect(new Set(reads.map(r => r.words)).size).toBe(reads.length)
  const hov = hoversOf(svg)
  // No hover group says a trade's words; it only names the readout to show.
  expect(hov.every(h => !wordsOf(h.svg).includes('Trade '))).toBe(true)
  const first = n - hov.length
  const lastHit = /<rect class="hit" x="([\d.-]+)" y="[\d.]+" width="([\d.]+)"/.exec(hov.at(-1)?.svg ?? '')
  const plotRight = Number(lastHit?.[1]) + Number(lastHit?.[2])
  for (const leg of [LEGS[0], LEGS[4], LEGS[7]] as Leg[]) {
    const [r] = readoutAt(svg, leg)
    if (!r) throw new Error('no readout')
    expect(r.words).toContain('Trade ')
    expect(readoutAt(svg, leg).length).toBe(1)
    // The candles naming it are its own, from its entry to its exit.
    const at = hov.flatMap((h, i) => (h.names.includes(r.k) ? [i + first] : []))
    expect(at).toEqual(Array.from({ length: leg[1] - leg[0] + 1 }, (_, i) => leg[0] + i))
    // Its box sits under those candles (a trade at the chart's edge keeps it inside the plot).
    const box = /<rect class="ko" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/.exec(r.svg)
    const hits = at.map(i => Number(/<rect class="hit" x="([\d.-]+)"/.exec(hov[i - first]?.svg ?? '')?.[1]))
    const left = Number(box?.[1])
    const mid = left + Number(box?.[2]) / 2
    // Centred on the trade, unless that would put it past the plot's edge (then it keeps 4 px from it).
    const isClamped = left <= 4 || left + Number(box?.[2]) >= plotRight - 4.5
    if (!isClamped) expect(mid).toBeGreaterThanOrEqual(Math.min(...hits) - 1)
    if (!isClamped) expect(mid).toBeLessThanOrEqual(Math.max(...hits) + 30)
    expect(left).toBeGreaterThanOrEqual(4)
    expect(left + Number(box?.[2])).toBeLessThanOrEqual(plotRight)
  }
  // Plain numbers: the box and its words have the same place whichever candle shows them.
  for (const r of reads) expect(r.svg).not.toMatch(/style=|transform/)
})

test('the test\'s readouts and the Swarm\'s sit on rows of their own; two of one layer sharing candles stack', () => {
  const svg = draw({ width: 1400 })
  const testYs = LEGS.flatMap(leg => readoutAt(svg, leg).map(yOf))
  const swarmYs = SWARM.flatMap(leg => readoutAt(svg, leg).map(yOf))
  expect(testYs.length).toBe(LEGS.length)
  expect(swarmYs.length).toBe(SWARM.length)
  expect(swarmYs.filter(y => testYs.includes(y))).toEqual([])
  // The test's first row is the lowest, over the time scale; the Swarm's is the next one up.
  expect(Math.max(...testYs)).toBeGreaterThan(Math.max(...swarmYs))
  // Trades 3 and 4 share candles: one row over the other.
  const y3 = yOf(readoutAt(svg, LEGS[2] as Leg)[0] as { svg: string })
  const y4 = yOf(readoutAt(svg, LEGS[3] as Leg)[0] as { svg: string })
  expect(y3).not.toBe(y4)
  // Narrow, the same.
  const narrow = draw({ width: 720 })
  const t2 = LEGS.flatMap(leg => readoutAt(narrow, leg).map(yOf))
  const s2 = SWARM.flatMap(leg => readoutAt(narrow, leg).map(yOf))
  expect(s2.filter(y => t2.includes(y))).toEqual([])
})

test('CSS sizes or places nothing outside the hover groups; the picture at rest is plain attributes', { timeoutMs: 30_000 }, () => {
  const pk = keyOf(tradeNo(7))
  for (const width of [400, 720, 1100, 1400])
    for (const extra of [{}, { pickedKey: pk }, { theme: 'light' as const }]) {
      const svg = draw({ width, ...extra })
      expect(svg).not.toContain(' style="')
      const css = [...svg.matchAll(/<style>([^<]*)<\/style>/g)].map(m => m[1] ?? '').join('')
      for (const [, sel, body] of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
        const geometry = (body ?? '').split(';').some(d => /^\s*(rx|ry|x|y|cx|cy|r|width|height|d|transform)\s*:/.test(d))
        if (geometry) expect(sel?.trim()).toStartWith('.h ')
      }
    }
})

test('zones only for the picked trade, the hovered one, or when two trades or fewer are in view', () => {
  const svg = draw({ width: 1400 })
  expect(takeLines(resting(svg))).toBe(0)
  // Each hidden readout carries its trade's zones, clipped to the price pane.
  for (const r of readoutsOf(svg)) {
    expect(takeLines(r.svg)).toBe(1)
    expect(r.svg).toContain('<g clip-path="url(#pp)">')
  }
  const picked = draw({ width: 1400, pickedKey: keyOf(tradeNo(5)) })
  expect(takeLines(resting(picked))).toBe(1)
  const rp = readoutsOf(picked).find(r => r.isPicked)
  expect(rp && takeLines(rp.svg)).toBe(0)
  // Two in view: both whole at rest; three: none.
  const two = tradesLayer([[n - 30, n - 21, 'short'], [n - 15, n - 9]])
  expect(takeLines(resting(draw({ width: 1400 }, two)))).toBe(2)
  const three = tradesLayer([[n - 40, n - 38], [n - 30, n - 21, 'short'], [n - 15, n - 9]])
  expect(takeLines(resting(draw({ width: 1400 }, three)))).toBe(0)
  // Over the volume band (its tallest bar's top) a zone is softer.
  const bars = [...picked.matchAll(/<path d="([^"]+)" fill="#(?:26a69a|ef5350)" fill-opacity="\.22"\/>/g)].flatMap(m => [...(m[1] ?? '').matchAll(/M[\d.-]+ ([\d.-]+)/g)].map(p => Number(p[1])))
  const volTop = Math.min(...bars)
  const zones = [...resting(picked).matchAll(/<rect x="[\d.-]+" y="([\d.-]+)" width="[\d.]+" height="([\d.]+)" fill="#(?:26a69a|ef5350)" fill-opacity="([\d.]+)"\/>/g)]
  expect(zones.length).toBeGreaterThan(0)
  for (const m of zones) {
    if (m[3] === '.16') expect(Number(m[1]) + Number(m[2])).toBeLessThanOrEqual(volTop + 0.2)
    else expect([m[3], Number(m[1]) >= volTop - 0.2]).toEqual(['.08', true])
  }
})

test('the picked trade is drawn last at full strength with its tag, and keeps its label in a crowded narrow chart', () => {
  const svg = draw({ width: 1400, pickedKey: keyOf(tradeNo(2)) })
  const tag = svg.indexOf('>Trade 2</text>')
  expect(tag).toBeGreaterThan(0)
  const faded = svg.indexOf('<g opacity=".5">')
  expect(faded).toBeGreaterThan(0)
  expect(faded).toBeLessThan(tag)
  // Every trade's dashed line is drawn in between: the others' in the faded group, the picked one's last.
  const dashes = (s: string) => (s.match(/stroke-dasharray="4 3"/g) ?? []).length
  expect(dashes(svg.slice(faded, tag))).toBe(LEGS.length + SWARM.length)
  expect(dashes(svg.slice(tag, svg.indexOf('<g class="c">')))).toBe(0)
  const lastDash = svg.lastIndexOf('stroke-dasharray="4 3"', tag)
  const before = svg.lastIndexOf('stroke-dasharray="4 3"', lastDash - 1)
  expect(svg.slice(before, lastDash)).toContain('</g>')
  // The tag itself comes after the result labels (checkpoint 2a, fix 2: it is placed once the readout at rest is, and
  // left out where that readout would cover it), still over every trade.
  expect(svg.slice(lastDash, tag)).toContain('paint-order="stroke"')
  // No pick, nothing faded and no tag.
  const plain = draw({ width: 1400 })
  expect(plain).not.toContain('<g opacity=".5">')
  expect(plain).not.toMatch(/>Trade \d+<\/text>/)
  // A crowded narrow chart thins the result labels; the picked trade's is always kept.
  const crowd: Leg[] = Array.from({ length: 12 }, (_, k) => [n - 48 + 2 * k, n - 47 + 2 * k] as Leg)
  const layers = tradesLayer(crowd)
  const labels = (s: string) => [...resting(s).matchAll(/paint-order="stroke">([^<]+)<\/text>/g)].map(m => m[1])
  const thin = draw({ width: 400 }, layers)
  const results = tradesOf(inputOf(h1, layers).marks).map(m => resultPct(m.info?.ret ?? 0))
  expect(labels(thin).length).toBeLessThan(crowd.length)
  const dropped = tradesOf(inputOf(h1, layers).marks).filter(m => {
    const r = resultPct(m.info?.ret ?? 0)
    return results.filter(x => x === r).length === 1 && !labels(thin).includes(r)
  })
  expect(dropped.length).toBeGreaterThan(0)
  for (const m of dropped) expect(labels(draw({ width: 400, pickedKey: keyOf(m) }, layers))).toContain(resultPct(m.info?.ret ?? 0))
})

test('only the picked trade widens the price scale to its stop and take profit', () => {
  const far = tradesLayer(LEGS, 'test', h1, { stop: 0.02, take: 0.035 })
  const none = scaleOf(draw({ width: 1100 }, []))
  // However many trades are in view, the candles keep the scale they have alone.
  expect(scaleOf(draw({ width: 1100 }, far))).toEqual(none)
  const pick = tradesOf(inputOf(h1, far).marks).find(m => m.info?.no === 7) as Mark
  const wide = scaleOf(draw({ width: 1100, pickedKey: keyOf(pick) }, far))
  expect(wide).not.toEqual(none)
  expect(Math.max(...wide) - Math.min(...wide)).toBeGreaterThan(Math.max(...none) - Math.min(...none))
})

test('two trades in one 1d candle draw one arrow with x2', () => {
  const d0 = h1.findIndex((c, i) => i > n - 120 && new Date(c.t).getUTCHours() === 2)
  const day: Leg[] = [[d0, d0 + 3], [d0 + 6, d0 + 9]]
  const layers = tradesLayer(day)
  const svg = draw({ width: 1100 }, layers, bars('1d'), '1d')
  const arrows = (resting(svg).match(/l4 6h-8Z" fill="#9198a1"\/>/g) ?? []).length
  expect(arrows).toBe(1)
  expect(resting(svg)).toContain('>x2</text>')
})

test('a layer with no trade in view says which chart bar button brings one in, in that button\'s own word', () => {
  expect(pressWord('earlier', 1100)).toBe('Earlier')
  expect(pressWord('later', 1100)).toBe('Later')
  expect(pressWord('earlier', 400)).toBe('◀')
  expect(pressWord('later', 400)).toBe('▶')
  const old = tradesLayer([[20, 26], [40, 44]])
  for (const width of [400, 720, 1100, 1400]) {
    const press = pressWord('earlier', width)
    expect(chartBarLabels(width)[0]).toContain(press)
    expect(wordsOf(draw({ width }, old))).toContain(`Past test trades · none in view, press ${press}`)
  }
  // Looking back before the trades: press Later.
  const later = tradesLayer([[n - 20, n - 15]])
  for (const width of [400, 1100]) {
    const press = pressWord('later', width)
    expect(chartBarLabels(width)[1]).toContain(press)
    expect(wordsOf(deskSvg(pastInput(inputOf(h1, later, { width }), 200), '1h', 'BTC', null))).toContain(`none in view, press ${press}`)
  }
  // On 15 minute candles the interval stays in the words when there is room.
  expect(wordsOf(draw({ width: 1400 }, old, bars('15m'), '15m'))).toContain('Past test trades · 1h · none in view, press Earlier')
})

test('at most 40 readouts: the newest 40 trades in view, and the picked one among them however old', { timeoutMs: 30_000 }, () => {
  // Three layers of 20 trades (a layer keeps 20 with their prices), one every 2 hours over the last 120: 60 in view.
  const legs = (from: number) => Array.from({ length: 20 }, (_, j) => [from + 2 * j, from + 2 * j + 1] as Leg)
  const many = [...tradesLayer(legs(n - 125), 'test'), ...tradesLayer(legs(n - 85), 'swarm'), ...tradesLayer(legs(n - 45), 'more')]
  const svg = draw({ width: 1400 }, many)
  expect(svg.length).toBeLessThanOrEqual(110_000)
  const reads = readoutsOf(svg)
  expect(reads.length).toBe(40)
  // The test's trades are the oldest: none of them gets a readout.
  const testTrades = tradesOf(inputOf(h1, many).marks).filter(m => m.ink === TEST_INK)
  expect(testTrades.length).toBe(20)
  const when = (t: number) => { const d = new Date(t); return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:00` }
  expect(reads.filter(r => testTrades.some(m => r.words.includes(`in ${when(m.t ?? 0)} at ${fmtPrice(m.info?.entry ?? 0)} · out`))).length).toBe(0)
  expect(reads.filter(r => r.words.includes(`in ${when(testTrades.at(-1)?.t ?? 0)} at `)).length).toBe(0)
  // Picked, an old one is among them (one still in view when the pick's zones make the picture fit fewer candles).
  const old = testTrades[17] as Mark
  const picked = readoutsOf(draw({ width: 1400, pickedKey: keyOf(old) }, many))
  expect(picked.length).toBe(40)
  expect(picked.find(r => r.isPicked)?.words).toStartWith('Trade 18 · ')
})
