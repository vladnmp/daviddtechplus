// What the pane shows at this moment of what a run pinned on the chart: the chart holds about 300 candles, a pane draws
// the newest 60 to 150 of them, so a pinned trade or case may stand left of the picture.

import type { Mark } from '../types'

/**
 * Of a layer's `marks`, the pins in view on a picture of the candles from `from` up to `to` (ms), with the button that
 * brings the others in: "none in view now, press Earlier", "2 in view now, press Earlier for the others"; '' when all
 * are in view, or there are none. A trade that runs into the picture from the left counts, as in the legend.
 */
export function sightSaid(marks: readonly Mark[], from: number, to: number): string {
  const at = (m: Mark) => m.drawT ?? m.t ?? 0
  const pins = marks.filter(m => m.kind === 'pin')
  const seen = pins.filter(m => at(m) >= from && at(m) < to).length + marks.filter(m => m.kind === 'span' && !!m.trade && at(m) < from && (m.drawT2 ?? m.t2 ?? 0) >= from).length
  if (seen >= pins.length) return ''
  const isLeft = pins.some(m => at(m) < from)
  const isRight = pins.some(m => at(m) >= to)
  const press = `press ${[isLeft ? 'Earlier' : '', isRight ? 'Later' : ''].filter(x => x !== '').join(' or ')}`
  if (seen === 0) return `${pins.length === 1 ? 'not' : 'none'} in view now, ${press}`
  return `${seen} in view now, ${press} for ${pins.length - seen === 1 ? 'the other' : 'the others'}`
}
