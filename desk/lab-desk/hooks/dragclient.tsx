// The chart under the hand: drawn on the drawing side, over the picture. At rest it draws nothing but the cross of the
// mouse; while the chart is moved it draws the candles itself, from what the hooks handed over (Feed), and once their
// new sharp picture is there it is gone again. It draws from its props and its own kept state alone: no `$`, and
// nothing kept outside the state, so a chart that is closed or put into practice leaves no candle behind.
import type { ClientModule } from 'claude-code'
import { areaCols, autoOf, blockShift, blur, buildBlock, clockFor, cornerOf, costOf, crossMarks, fitView, frameOf, headOf, isBlockOld, isButtonDown, isReady, newHand, noteOf, poke, takeFeed, takePost, tick, zoneAt } from './dragview'
import type { Block, Feed, Hand, Layer, Rect, Strip, Word } from './dragview'

/** Everything kept between two drawings. Changed in place; a new drawing is asked for only by the mouse and the clock. */
type Kept = {
  hand: Hand
  block: Block | null
  /** The block's boxes, made once: a drag only moves the two boxes that hold them. */
  flat: unknown[]
  price: unknown[]
  stop: (() => void) | null
  hadFocus: boolean
  /** What the last drawing showed, in short: the clock asks for a new one only when that has changed. */
  look: string
  /** Draws again; posts and the clock follow from what the hand needs. */
  draw: () => void
  run: () => void
}

/** Two decimals, as all places in cells. */
const tidy = (v: number): number => Math.round(v * 100) / 100

const lookOf = (hand: Hand, now: number): string =>
  [hand.mode, hand.isShown, hand.place.end, hand.place.part, hand.across, hand.fit.lo, hand.fit.hi, hand.isFitLate, hand.still?.shown, noteOf(hand, now)?.text].join()

const DragChart: ClientModule<Feed, { kept: Kept; k: number }> = (feed, surface) => {
  const { Box, Text } = surface.elements
  const size = { cols: surface.columns, rows: surface.rows }
  const now = Date.now()
  let kept = surface.state?.kept as Kept
  if (!kept) {
    let k = 0
    const own: Kept = {
      hand: newHand(),
      block: null,
      flat: [],
      price: [],
      stop: null,
      hadFocus: true,
      look: '',
      draw: () => surface.setState({ kept: own, k: ++k }),
      run: () => {
        const post = takePost(own.hand, Date.now())
        if (post) surface.post(post)
        const isFast = clockFor(own.hand) === 16
        if (isFast && !own.stop) own.stop = surface.every(16, beat)
        else if (!isFast && own.stop) {
          own.stop()
          own.stop = null
        }
      },
    }
    const beat = (): void => {
      const t = Date.now()
      if (clockFor(own.hand) !== 0) {
        tick(own.hand, t, surface.isMotionReduced)
        fitView(own.hand, t)
        if (lookOf(own.hand, t) !== own.look) own.draw()
      }
      own.run()
    }
    surface.onPointer(e => {
      const t = Date.now()
      const was = own.hand.hover
      poke(own.hand, e, { cols: surface.columns, rows: surface.rows }, t, surface.isMotionReduced)
      fitView(own.hand, t)
      own.run()
      if (own.hand.hover || was || own.hand.isShown) own.draw()
    })
    // The slow clock runs all the time (it does nothing at rest); the fast one only while something moves. Should the fast
    // one ever not start, the slow one still ends a glide and tells the hooks the place.
    surface.every(500, beat)
    kept = own
    own.draw()
  }

  const { hand } = kept
  takeFeed(hand, feed, now, surface.isMotionReduced)
  if (kept.hadFocus && !surface.isWindowFocused) blur(hand, size, now, surface.isMotionReduced)
  kept.hadFocus = surface.isWindowFocused
  fitView(hand, now)
  kept.run()
  kept.look = lookOf(hand, now)
  const ink = hand.feed.ink
  if (size.cols === 0 || size.rows === 0 || !isReady(hand) || !ink) return <Box width="100%" height="100%" />
  if (hand.isShown && hand.mode !== 'wait' && hand.mode !== 'land' && hand.frames.length < 2000) hand.frames.push(now)

  const box = (r: Rect) => <Box position="absolute" left={r.x} top={r.y} width={r.w} height={r.h} backgroundColor={r.ink} />
  const strip = (s: Strip, up: number, rows: number, x = s.x) => (
    <Box position="absolute" left={x} top={0} width={s.w} height={rows} {...(s.gap > 0 ? { columnGap: s.gap } : {})}>
      {s.cells.map(c => (c.h > 0 ? <Box width={c.w} marginTop={tidy(c.y + up)} height={c.h} backgroundColor={c.ink} /> : <Box width={c.w} />))}
    </Box>
  )
  const word = (w: Word) => (
    <Box position="absolute" left={w.x} top={w.y} {...(w.w ? { width: w.w, justifyContent: 'center' as const } : {})} {...(w.bg ? { backgroundColor: w.bg } : {})}>
      <Text color={w.ink} wrap="clip" {...(w.isBold ? { weight: 'semibold' as const } : {})}>{w.text}</Text>
    </Box>
  )
  const area = areaCols(hand, size)
  const [top, high] = [(hand.geo.top / hand.geo.h) * size.rows, ((hand.geo.foot - hand.geo.top) / hand.geo.h) * size.rows]
  const kids: unknown[] = []
  if (hand.isShown) {
    const frame = frameOf(hand, size)
    if (!kept.block || isBlockOld(kept.block, hand, size)) {
      kept.block = buildBlock(hand, size, costOf(frame.rects, frame.words))
      const { blur, over } = kept.block
      // The price layer's boxes count their rows from `over` above the price area, the others from the top.
      const draw = ({ rects, lines, strips, words }: Layer, up: number, rows: number): unknown[] => [
        ...rects.map(r => box({ ...r, y: tidy(r.y + up) })),
        ...(lines[0] ? [<Box position="absolute" left={lines[0].x} top={0} width={lines[0].w} height={rows} blur={blur}>{lines.map(l => strip(l, up, rows, 0))}</Box>] : []),
        ...strips.map(s => strip(s, up, rows)),
        ...words.map(w => word({ ...w, y: tidy(w.y + up) })),
      ]
      kept.flat = draw(kept.block.flat, 0, size.rows)
      kept.price = draw(kept.block.price, over - top, tidy(high + 2 * over))
    }
    const [dx, dy] = blockShift(kept.block, hand, size)
    kids.push(
      ...frame.rects.map(box),
      <Box position="absolute" left={0} top={0} width={area} height={size.rows} overflow="hidden">
        <Box key="flat" position="absolute" left={dx} top={0} width={area} height={size.rows}>{kept.flat as never}</Box>
      </Box>,
      <Box position="absolute" left={0} top={tidy(top)} width={area} height={tidy(high)} overflow="hidden">
        <Box key="price" position="absolute" left={dx} top={tidy(dy - kept.block.over)} width={area} height={tidy(high + 2 * kept.block.over)}>{kept.price as never}</Box>
      </Box>,
      ...frame.words.map(word),
    )
  } else {
    kept.block = null
    kept.flat = kept.price = []
  }

  const cross = crossMarks(hand, size)
  const head = headOf(hand, size)
  // At rest the picture's own names lie under these words: a plate over them, as high as either.
  if (head.length > 0 && !hand.isShown) kids.push(box({ x: 0, y: 0, w: area, h: Math.max(head.length, (hand.geo.top / hand.geo.h) * size.rows), ink: ink.bg }))
  kids.push(...cross.rects.map(box))
  head.forEach((row, y) => {
    kids.push(<Box position="absolute" left={0.8} top={y} width={area - 1} columnGap={2}>{row.map(e => <Text color={e.ink} wrap="clip">{e.text}</Text>)}</Box>)
  })
  kids.push(...cross.words.map(word))
  const at = hand.hover
  if (at !== null && !isButtonDown(hand)) {
    const on = zoneAt(hand, at.x, at.y, size)
    if (on !== 'scale' && on !== 'fit') for (const c of cornerOf(hand, size)) kids.push(word({ x: c.x, y: c.y, w: c.w, text: c.word, ...(on === c.key ? { ink: ink.bg, bg: ink.text } : { ink: ink.bright, bg: ink.grid }) }))
  }
  const auto = autoOf(hand, size)
  if (auto) kids.push(word(auto))
  const note = noteOf(hand, now)
  if (note) kids.push(word({ x: note.side === 'left' ? 1 : Math.max(1, area - note.text.length - 2), y: size.rows / 2 - 0.5, text: ` ${note.text} `, ink: ink.bright, bg: ink.grid }))
  return <Box width="100%" height="100%" overflow="hidden" {...(hand.isShown ? { backgroundColor: ink.bg } : {})}>{kids as never}</Box>
}
export default DragChart
