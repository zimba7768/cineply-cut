import { clamp01, deg, prng } from '@/engine/effects/util'
import type { TransitionDef } from './types'
import { num, numberParam, rampStops, selectParam, str, unit, wipeRamp } from './helpers'
import { AXIS_DIRECTIONS, axisFrame, defineWipe, hardProgress, valueNoise } from './wipeKit'

/** Additional mask wipes. All get the common Easing / Reverse / Border controls from defineWipe. */

const centerParams = [numberParam('cx', 'Center X', 0.5, 0, 1), numberParam('cy', 'Center Y', 0.5, 0, 1)]

/** Distance from (cx, cy) to the farthest frame corner. */
function cornerReach(cx: number, cy: number, w: number, h: number): number {
  return Math.max(Math.hypot(cx, cy), Math.hypot(w - cx, cy), Math.hypot(cx, h - cy), Math.hypot(w - cx, h - cy))
}

// ------------------------------------------------------------------ edges ----

const zigZag = defineWipe({
  type: 'zigzag-wipe',
  name: 'Zig-Zag Wipe',
  params: [
    selectParam('direction', 'Direction', 'ltr', AXIS_DIRECTIONS),
    numberParam('teeth', 'Teeth', 6, 1, 40, 1),
    numberParam('depth', 'Tooth depth', 160, 0, 500, 1, 'px')
  ],
  mask(m, p, params, w, h) {
    const [L, B] = axisFrame(m, str(params, 'direction'), w, h)
    const teeth = Math.max(1, Math.round(num(params, 'teeth')))
    const depth = num(params, 'depth') * unit(h)
    // The tips lead, the valleys trail by `depth`; valleys reach the far side exactly at p = 1.
    const lead = p * (L + depth)
    m.beginPath()
    m.moveTo(-2, 0)
    for (let k = 0; k <= teeth * 2; k++) m.lineTo(lead - (k % 2 === 0 ? depth : 0), (k * B) / (teeth * 2))
    m.lineTo(-2, B)
    m.closePath()
    m.fill()
  }
})

const wave = defineWipe({
  type: 'wave-wipe',
  name: 'Wave Wipe',
  params: [
    selectParam('direction', 'Direction', 'ltr', AXIS_DIRECTIONS),
    numberParam('waves', 'Waves', 2, 0.5, 12, 0.5),
    numberParam('amplitude', 'Amplitude', 80, 0, 400, 1, 'px'),
    numberParam('motion', 'Wave motion', 1, -4, 4, 0.25)
  ],
  mask(m, p, params, w, h) {
    const [L, B] = axisFrame(m, str(params, 'direction'), w, h)
    const waves = Math.max(0.01, num(params, 'waves'))
    const amp = num(params, 'amplitude') * unit(h)
    // `motion` = how many wavelengths the ripple travels along the edge during the transition.
    const phase = p * num(params, 'motion') * Math.PI * 2
    const lead = p * (L + amp * 2)
    const steps = Math.min(720, Math.max(48, Math.ceil(waves * 40)))
    m.beginPath()
    m.moveTo(-2, 0)
    for (let k = 0; k <= steps; k++) {
      const y = (k / steps) * B
      const x = lead - amp * (1 + Math.sin((y / B) * waves * Math.PI * 2 + phase))
      m.lineTo(x, y)
    }
    m.lineTo(-2, B)
    m.closePath()
    m.fill()
  }
})

const interlace = defineWipe({
  type: 'interlace',
  name: 'Interlace',
  params: [
    numberParam('strips', 'Strips', 8, 2, 40, 1),
    selectParam('orientation', 'Orientation', 'horizontal', [['horizontal', 'Horizontal'], ['vertical', 'Vertical']]),
    numberParam('stagger', 'Stagger', 0.4, 0, 0.9),
    numberParam('softness', 'Softness', 0, 0, 0.5)
  ],
  mask(m, p, params, w, h, hard) {
    const [L, B] = axisFrame(m, str(params, 'orientation') === 'vertical' ? 'ttb' : 'ltr', w, h)
    const n = Math.max(1, Math.round(num(params, 'strips')))
    const stagger = Math.min(0.9, Math.max(0, num(params, 'stagger')))
    const soft = num(params, 'softness')
    const size = B / n
    for (let i = 0; i < n; i++) {
      // Strips start one after another; even strips come from the start side, odd ones from the far side.
      const k = clamp01((p - (stagger * i) / Math.max(1, n - 1)) / (1 - stagger))
      if (k <= 0) continue
      const fromFar = i % 2 === 1
      const y = i * size
      if (soft > 0 && !hard) {
        const { f, breaks } = wipeRamp(k, soft)
        m.fillStyle = rampStops(fromFar ? m.createLinearGradient(L, 0, 0, 0) : m.createLinearGradient(0, 0, L, 0), f, breaks)
        m.fillRect(0, y, L, size + 0.5)
      } else {
        const len = clamp01(hardProgress(k, soft)) * L
        m.fillRect(fromFar ? L - len : 0, y, len, size + 0.5)
      }
    }
  }
})

// ----------------------------------------------------------------- shapes ----

const BOX_ORIGINS: [string, string][] = [
  ['tl', 'Top left'], ['t', 'Top'], ['tr', 'Top right'], ['l', 'Left'],
  ['r', 'Right'], ['bl', 'Bottom left'], ['b', 'Bottom'], ['br', 'Bottom right']
]

const boxWipe = defineWipe({
  type: 'box-wipe',
  name: 'Box Wipe',
  params: [
    selectParam('origin', 'Grow from', 'tl', BOX_ORIGINS),
    numberParam('radius', 'Corner radius', 0, 0, 400, 1, 'px')
  ],
  mask(m, p, params, w, h) {
    const origin = str(params, 'origin')
    const radius = num(params, 'radius') * unit(h)
    // The final box overshoots the frame just enough for rounded corners to clear its corners.
    const e = radius > 0 ? radius * (1 - Math.SQRT1_2) + 1 : 0
    const bw = p * (w + 2 * e)
    const bh = p * (h + 2 * e)
    const ax = origin.includes('l') ? 0 : origin.includes('r') ? 1 : 0.5
    const ay = origin.includes('t') ? 0 : origin.includes('b') ? 1 : 0.5
    const x = -e + ax * (w + 2 * e - bw)
    const y = -e + ay * (h + 2 * e - bh)
    m.beginPath()
    if (radius > 0) m.roundRect(x, y, bw, bh, Math.min(radius, bw / 2, bh / 2))
    else m.rect(x, y, bw, bh)
    m.fill()
  }
})

const spiral = defineWipe({
  type: 'spiral-wipe',
  name: 'Spiral Wipe',
  defaultDuration: 1.5,
  params: [
    ...centerParams,
    selectParam('style', 'Style', 'sweep', [['sweep', 'Sweep'], ['stripes', 'Spiral stripes']]),
    numberParam('turns', 'Turns', 3, 1, 10, 0.5),
    selectParam('direction', 'Direction', 'cw', [['cw', 'Clockwise'], ['ccw', 'Counter-clockwise']]),
    numberParam('angle', 'Start angle', 0, -180, 180, 1, '°')
  ],
  mask(m, p, params, w, h) {
    const cx = num(params, 'cx') * w
    const cy = num(params, 'cy') * h
    const R = cornerReach(cx, cy, w, h) + 2
    const n = Math.max(1, num(params, 'turns'))
    const sign = str(params, 'direction') === 'ccw' ? -1 : 1
    const a0 = deg(num(params, 'angle') - 90)
    const at = (rho: number, a: number): [number, number] => [cx + rho * Math.cos(a), cy + rho * Math.sin(a)]
    m.beginPath()
    if (str(params, 'style') === 'stripes') {
      // One Archimedean spiral strip (pitch R / n per turn) thickening from nothing to the full pitch while
      // turning once; neighbouring turns meet at p = 1.
      const pitch = R / n
      const spin = a0 + sign * p * Math.PI * 2
      const PER_TURN = 120
      const K = Math.ceil((n + 2) * PER_TURN)
      const edge = (k: number, off: number): [number, number] => {
        const t = -1 + k / PER_TURN
        return at(Math.max(0, pitch * (t + off)), spin + sign * t * Math.PI * 2)
      }
      for (let k = 0; k <= K; k++) {
        const [x, y] = edge(k, p)
        if (k === 0) m.moveTo(x, y)
        else m.lineTo(x, y)
      }
      for (let k = K; k >= 0; k--) {
        const [x, y] = edge(k, 0)
        m.lineTo(x, y)
      }
    } else {
      // A radial "hand" of length R / n sweeps n + 1 turns, laying down an Archimedean spiral strip: at an
      // angle φ turns behind the hand the covered radius is R (L − φ) / n.
      const L = p * (n + 1)
      const hand = a0 + sign * L * Math.PI * 2
      const K = 360
      for (let k = 0; k <= K; k++) {
        const phi = k / K
        const [x, y] = at(Math.min(R, Math.max(0, (R * (L - phi)) / n)), hand - sign * phi * Math.PI * 2)
        if (k === 0) m.moveTo(x, y)
        else m.lineTo(x, y)
      }
    }
    m.closePath()
    m.fill()
  }
})

const star = defineWipe({
  type: 'star-wipe',
  name: 'Star Wipe',
  params: [
    ...centerParams,
    numberParam('points', 'Points', 5, 3, 12, 1),
    numberParam('inner', 'Inner radius', 0.45, 0.15, 0.9),
    numberParam('spin', 'Spin', 0, -720, 720, 1, '°')
  ],
  mask(m, p, params, w, h) {
    const cx = num(params, 'cx') * w
    const cy = num(params, 'cy') * h
    const n = Math.max(3, Math.round(num(params, 'points')))
    const ri = Math.min(0.95, Math.max(0.05, num(params, 'inner')))
    // Distance from the centre to an edge of a unit star: the star covers the frame once that clears every corner.
    const t = Math.PI / n
    const inscribed = (ri * Math.sin(t)) / Math.hypot(ri * Math.cos(t) - 1, ri * Math.sin(t))
    const R = (p * (cornerReach(cx, cy, w, h) + 2)) / inscribed
    const a0 = -Math.PI / 2 + deg(num(params, 'spin')) * p
    m.beginPath()
    for (let k = 0; k < n * 2; k++) {
      const r = k % 2 === 0 ? R : R * ri
      const a = a0 + k * t
      if (k === 0) m.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a))
      else m.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a))
    }
    m.closePath()
    m.fill()
  }
})

/** Unit heart outline (classic parametric curve) centred on its largest inscribed circle, plus that circle's radius. */
let heartShape: { pts: [number, number][]; inscribed: number } | null = null
function heart(): { pts: [number, number][]; inscribed: number } {
  if (heartShape) return heartShape
  const raw: [number, number][] = []
  const K = 160
  for (let k = 0; k < K; k++) {
    const t = (k / K) * Math.PI * 2
    const x = 16 * Math.pow(Math.sin(t), 3)
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))
    raw.push([x / 17, y / 17])
  }
  const distTo = (px: number, py: number): number => {
    let best = Infinity
    for (let i = 0; i < raw.length; i++) {
      const [ax, ay] = raw[i]
      const [bx, by] = raw[(i + 1) % raw.length]
      const dx = bx - ax
      const dy = by - ay
      const s = clamp01(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))
      best = Math.min(best, Math.hypot(px - ax - s * dx, py - ay - s * dy))
    }
    return best
  }
  let cy = 0
  let inscribed = 0
  for (let y = -0.3; y <= 0.4; y += 0.005) {
    const d = distTo(0, y)
    if (d > inscribed) {
      inscribed = d
      cy = y
    }
  }
  heartShape = { pts: raw.map(([x, y]) => [x, y - cy]), inscribed }
  return heartShape
}

const heartWipe = defineWipe({
  type: 'heart-wipe',
  name: 'Heart Wipe',
  params: [...centerParams, numberParam('spin', 'Spin', 0, -720, 720, 1, '°')],
  mask(m, p, params, w, h) {
    const cx = num(params, 'cx') * w
    const cy = num(params, 'cy') * h
    const { pts, inscribed } = heart()
    const s = (p * (cornerReach(cx, cy, w, h) + 2)) / inscribed
    const a = deg(num(params, 'spin')) * p
    const cos = Math.cos(a) * s
    const sin = Math.sin(a) * s
    m.beginPath()
    pts.forEach(([x, y], k) => {
      const px = cx + x * cos - y * sin
      const py = cy + x * sin + y * cos
      if (k === 0) m.moveTo(px, py)
      else m.lineTo(px, py)
    })
    m.closePath()
    m.fill()
  }
})

const shapeGrid = defineWipe({
  type: 'shape-grid',
  name: 'Shape Grid',
  params: [
    selectParam('shape', 'Shape', 'circle', [['circle', 'Circles'], ['diamond', 'Diamonds'], ['square', 'Squares']]),
    numberParam('columns', 'Columns', 12, 2, 40, 1),
    selectParam('order', 'Order', 'diagonal', [['diagonal', 'Diagonal'], ['ltr', 'Left to right'], ['ttb', 'Top to bottom'], ['center', 'From centre'], ['random', 'Random']]),
    numberParam('stagger', 'Stagger', 0.6, 0, 0.9),
    numberParam('seed', 'Seed', 1, 1, 100, 1)
  ],
  mask(m, p, params, w, h) {
    const shape = str(params, 'shape')
    const order = str(params, 'order')
    const cols = Math.max(1, Math.round(num(params, 'columns')))
    const rows = Math.max(1, Math.round((cols * h) / w))
    const stagger = Math.min(0.9, Math.max(0, num(params, 'stagger')))
    const rnd = prng(Math.round(num(params, 'seed')) * 15485863)
    const cw = w / cols
    const ch = h / rows
    const cover = Math.hypot(cw, ch) / 2 + 1
    const maxCenter = Math.hypot((cols - 1) / 2, (rows - 1) / 2) || 1
    m.beginPath()
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const r = rnd()
        const u = i / Math.max(1, cols - 1)
        const v = j / Math.max(1, rows - 1)
        let d: number
        switch (order) {
          case 'ltr': d = u; break
          case 'ttb': d = v; break
          case 'center': d = Math.hypot(i - (cols - 1) / 2, j - (rows - 1) / 2) / maxCenter; break
          case 'random': d = r; break
          default: d = (u + v) / 2
        }
        const k = clamp01((p - stagger * d) / (1 - stagger))
        if (k <= 0) continue
        const x = (i + 0.5) * cw
        const y = (j + 0.5) * ch
        if (shape === 'square') {
          const sw = k * (cw + 1)
          const sh = k * (ch + 1)
          m.rect(x - sw / 2, y - sh / 2, sw, sh)
        } else if (shape === 'diamond') {
          // Half-diagonals of (cw, ch) just cover the cell.
          const a = k * (cw + 1)
          const b = k * (ch + 1)
          m.moveTo(x, y - b)
          m.lineTo(x + a, y)
          m.lineTo(x, y + b)
          m.lineTo(x - a, y)
          m.closePath()
        } else {
          m.moveTo(x + k * cover, y)
          m.arc(x, y, k * cover, 0, Math.PI * 2)
        }
      }
    }
    m.fill()
  }
})

// ------------------------------------------------------------------ brush ----

const brushStrokes = defineWipe({
  type: 'brush-strokes',
  name: 'Brush Strokes',
  defaultDuration: 1.5,
  params: [
    numberParam('strokes', 'Strokes', 5, 2, 16, 1),
    selectParam('direction', 'Direction', 'alternate', [['alternate', 'Back and forth'], ['ltr', 'Left to right'], ['rtl', 'Right to left']]),
    numberParam('roughness', 'Roughness', 0.5, 0, 1),
    numberParam('seed', 'Seed', 1, 1, 100, 1)
  ],
  mask(m, p, params, w, h) {
    const n = Math.max(1, Math.round(num(params, 'strokes')))
    const dir = str(params, 'direction')
    const rough = clamp01(num(params, 'roughness'))
    const rnd = prng(Math.round(num(params, 'seed')) * 2654435761)
    const bh = h / n
    // Each stroke runs for D of the transition, overlapping the previous one by `overlap`.
    const overlap = 0.45
    const D = 1 / (n * (1 - overlap) + overlap)
    const amp = bh * (0.05 + 0.2 * rough) + 1
    const tip = bh * (0.45 + 0.8 * rough)
    const x0 = -tip - 4
    const span = w + tip + 4
    const JAGS = 16
    const step = Math.max(4, w / 64)
    for (let i = 0; i < n; i++) {
      // Draw all random numbers first so the pattern is the same at every progress.
      const top = valueNoise(rnd, 14)
      const bottom = valueNoise(rnd, 14)
      const jag = Array.from({ length: JAGS + 1 }, () => rnd())
      const t = clamp01((p - i * D * (1 - overlap)) / D)
      if (t <= 0) continue
      const k = 0.5 - 0.5 * Math.cos(Math.PI * t)
      const y0 = i * bh
      const y1 = y0 + bh
      // Ragged edges always reach past the stroke's nominal band, so neighbouring strokes overlap.
      const yTop = (x: number): number => y0 - amp * (0.3 + 0.7 * top((x - x0) / (span + tip)))
      const yBot = (x: number): number => y1 + amp * (0.3 + 0.7 * bottom((x - x0) / (span + tip)))
      // Leading edge: the middle of the brush leads, bristles trail raggedly; at k = 1 it is past the frame.
      const front = -2 + k * (span + 4)
      const fx = (j: number): number => {
        const v = j / JAGS
        return front - tip * Math.min(1, 0.55 * (1 - Math.sin(Math.PI * v)) + (0.1 + 0.35 * rough) * jag[j])
      }
      const mirror = dir === 'rtl' || (dir === 'alternate' && i % 2 === 1)
      m.save()
      if (mirror) m.transform(-1, 0, 0, 1, w, 0)
      m.beginPath()
      m.moveTo(x0, yTop(x0))
      const xt = fx(0)
      for (let x = x0 + step; x < xt; x += step) m.lineTo(x, yTop(x))
      for (let j = 0; j <= JAGS; j++) {
        const x = fx(j)
        const v = j / JAGS
        m.lineTo(x, yTop(x) + (yBot(x) - yTop(x)) * v)
      }
      const xb = fx(JAGS)
      let x = x0
      while (x + step < xb) x += step
      for (; x > x0; x -= step) m.lineTo(x, yBot(x))
      m.lineTo(x0, yBot(x0))
      m.closePath()
      m.fill()
      m.restore()
    }
  }
})

export const NEW_WIPE_TRANSITIONS: TransitionDef[] = [
  zigZag, wave, interlace, boxWipe, spiral, star, heartWipe, shapeGrid, brushStrokes
]
