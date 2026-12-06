import { clamp01, deg, prng } from '@/engine/effects/util'
import type { TransitionDef } from './types'
import { num, numberParam, rampStops, selectParam, str, unit, wipeRamp } from './helpers'
import { defineWipe, edgeRamp, hardProgress } from './wipeKit'
import { NEW_WIPE_TRANSITIONS } from './wipeShapes'

const WIPE_DIRECTIONS: [string, string][] = [
  ['ltr', 'Left to right'], ['rtl', 'Right to left'], ['ttb', 'Top to bottom'], ['btt', 'Bottom to top'],
  ['tl', 'From top left'], ['tr', 'From top right'], ['bl', 'From bottom left'], ['br', 'From bottom right'],
  ['custom', 'Custom angle']
]

/** Start and end points of the wipe axis for a direction. */
function wipeAxis(dir: string, w: number, h: number): [number, number, number, number] {
  switch (dir) {
    case 'rtl': return [w, 0, 0, 0]
    case 'ttb': return [0, 0, 0, h]
    case 'btt': return [0, h, 0, 0]
    case 'tl': return [0, 0, w, h]
    case 'tr': return [w, 0, 0, h]
    case 'bl': return [0, h, w, 0]
    case 'br': return [w, h, 0, 0]
    default: return [0, 0, w, 0]
  }
}

/**
 * Wipe axis for an edge travelling at `angle` degrees (0° = left to right, 90° = top to bottom,
 * clockwise on screen), spanning exactly the frame's extent along that direction.
 */
function angleAxis(angle: number, w: number, h: number): [number, number, number, number] {
  const dx = Math.cos(deg(angle))
  const dy = Math.sin(deg(angle))
  const e = (Math.abs(dx) * w + Math.abs(dy) * h) / 2
  return [w / 2 - dx * e, h / 2 - dy * e, w / 2 + dx * e, h / 2 + dy * e]
}

const wipe = defineWipe({
  type: 'wipe',
  name: 'Wipe',
  params: [
    selectParam('direction', 'Direction', 'ltr', WIPE_DIRECTIONS),
    numberParam('angle', 'Custom angle', 45, 0, 360, 1, '°'),
    numberParam('softness', 'Softness', 0.05, 0, 0.5)
  ],
  mask(m, p, params, w, h, hard) {
    const dir = str(params, 'direction')
    const [x0, y0, x1, y1] = dir === 'custom' ? angleAxis(num(params, 'angle'), w, h) : wipeAxis(dir, w, h)
    const { f, breaks } = edgeRamp(p, num(params, 'softness'), hard)
    // Diagonal axes run corner to corner; the perpendicular gradient lines then sweep the whole frame.
    m.fillStyle = rampStops(m.createLinearGradient(x0, y0, x1, y1), f, breaks)
    m.fillRect(0, 0, w, h)
  }
})

const clockWipe = defineWipe({
  type: 'clock-wipe',
  name: 'Clock Wipe',
  params: [
    numberParam('angle', 'Start angle', 0, -180, 180, 1, '°'),
    selectParam('direction', 'Direction', 'cw', [['cw', 'Clockwise'], ['ccw', 'Counter-clockwise']]),
    numberParam('softness', 'Softness', 0, 0, 0.5)
  ],
  mask(m, p, params, w, h, hard) {
    const a0 = deg(num(params, 'angle') - 90)
    const ccw = str(params, 'direction') === 'ccw'
    const soft = num(params, 'softness')
    if (soft > 0 && !hard) {
      // Soft hand: a conic ramp, u = fraction of the turn from the start angle in the sweep direction.
      const { f, breaks } = wipeRamp(p, soft)
      const g = m.createConicGradient(a0, w / 2, h / 2)
      m.fillStyle = ccw ? rampStops(g, (u) => f(1 - u), breaks.map((b) => 1 - b)) : rampStops(g, f, breaks)
      m.fillRect(0, 0, w, h)
      return
    }
    const sweep = clamp01(hardProgress(p, soft)) * Math.PI * 2
    m.beginPath()
    m.moveTo(w / 2, h / 2)
    m.arc(w / 2, h / 2, Math.hypot(w, h), a0, ccw ? a0 - sweep : a0 + sweep, ccw)
    m.closePath()
    m.fill()
  }
})

const barnDoor = defineWipe({
  type: 'barn-door',
  name: 'Barn Door',
  params: [
    selectParam('orientation', 'Orientation', 'vertical', [['vertical', 'Vertical'], ['horizontal', 'Horizontal']]),
    selectParam('mode', 'Mode', 'open', [['open', 'Open'], ['close', 'Close']]),
    numberParam('softness', 'Softness', 0, 0, 0.5)
  ],
  mask(m, p, params, w, h, hard) {
    const vertical = str(params, 'orientation') === 'vertical'
    const open = str(params, 'mode') === 'open'
    const soft = num(params, 'softness')
    if (soft > 0 && !hard) {
      // Each half is a ramp along u = distance from the centre line (open) or from the frame edge (close).
      const { f, breaks } = wipeRamp(p, soft)
      const half = (ax: number, ay: number, bx: number, by: number, x: number, y: number, rw: number, rh: number): void => {
        m.fillStyle = rampStops(open ? m.createLinearGradient(ax, ay, bx, by) : m.createLinearGradient(bx, by, ax, ay), f, breaks)
        m.fillRect(x, y, rw, rh)
      }
      if (vertical) {
        half(w / 2, 0, w, 0, w / 2 - 0.5, 0, w / 2 + 0.5, h)
        half(w / 2, 0, 0, 0, 0, 0, w / 2 + 0.5, h)
      } else {
        half(0, h / 2, 0, h, 0, h / 2 - 0.5, w, h / 2 + 0.5)
        half(0, h / 2, 0, 0, 0, 0, w, h / 2 + 0.5)
      }
      return
    }
    const q = soft > 0 ? clamp01(hardProgress(p, soft)) : p
    if (vertical) {
      if (open) m.fillRect(w / 2 - (q * w) / 2, 0, q * w, h)
      else {
        m.fillRect(0, 0, (q * w) / 2, h)
        m.fillRect(w - (q * w) / 2, 0, (q * w) / 2, h)
      }
    } else if (open) m.fillRect(0, h / 2 - (q * h) / 2, w, q * h)
    else {
      m.fillRect(0, 0, w, (q * h) / 2)
      m.fillRect(0, h - (q * h) / 2, w, (q * h) / 2)
    }
  }
})

const venetianBlinds = defineWipe({
  type: 'venetian-blinds',
  name: 'Venetian Blinds',
  params: [
    numberParam('count', 'Blinds', 10, 2, 40, 1),
    selectParam('orientation', 'Orientation', 'horizontal', [['horizontal', 'Horizontal'], ['vertical', 'Vertical']]),
    numberParam('softness', 'Softness', 0, 0, 0.5)
  ],
  mask(m, p, params, w, h, hard) {
    const n = Math.max(1, Math.round(num(params, 'count')))
    const horizontal = str(params, 'orientation') === 'horizontal'
    const size = (horizontal ? h : w) / n
    const soft = num(params, 'softness')
    if (soft > 0 && !hard) {
      const { f, breaks } = wipeRamp(p, soft)
      for (let i = 0; i < n; i++) {
        const a = i * size
        m.fillStyle = rampStops(horizontal ? m.createLinearGradient(0, a, 0, a + size) : m.createLinearGradient(a, 0, a + size, 0), f, breaks)
        if (horizontal) m.fillRect(0, a, w, size + 0.5)
        else m.fillRect(a, 0, size + 0.5, h)
      }
      return
    }
    const q = soft > 0 ? clamp01(hardProgress(p, soft)) : p
    for (let i = 0; i < n; i++) {
      // +0.5px overlap hides hairline seams between strips.
      if (horizontal) m.fillRect(0, i * size, w, size * q + 0.5)
      else m.fillRect(i * size, 0, size * q + 0.5, h)
    }
  }
})

const checkerboard = defineWipe({
  type: 'checkerboard',
  name: 'Checkerboard',
  params: [numberParam('columns', 'Columns', 8, 2, 32, 1)],
  mask(m, p, params, w, h) {
    const cols = Math.max(1, Math.round(num(params, 'columns')))
    const rows = Math.max(1, Math.round((cols * h) / w))
    const cw = w / cols
    const ch = h / rows
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const local = clamp01((p - ((i + j) % 2) * 0.5) / 0.5)
        if (local > 0) m.fillRect(i * cw, j * ch, cw * local + 0.5, ch + 0.5)
      }
    }
  }
})

const radialBlinds = defineWipe({
  type: 'radial-blinds',
  name: 'Radial Blinds',
  params: [numberParam('count', 'Blades', 8, 2, 24, 1)],
  mask(m, p, params, w, h) {
    const n = Math.max(1, Math.round(num(params, 'count')))
    const step = (Math.PI * 2) / n
    const r = Math.hypot(w, h)
    m.beginPath()
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i * step
      m.moveTo(w / 2, h / 2)
      m.arc(w / 2, h / 2, r, a, a + step * p + 0.002)
      m.closePath()
    }
    m.fill()
  }
})

const inkSpread = defineWipe({
  type: 'ink-spread',
  name: 'Ink Spread',
  defaultDuration: 1.5,
  params: [numberParam('blots', 'Blots', 14, 3, 40, 1), numberParam('seed', 'Seed', 1, 1, 100, 1), numberParam('softness', 'Softness', 12, 0, 60, 1, 'px')],
  mask(m, p, params, w, h, hard) {
    const rnd = prng(Math.round(num(params, 'seed')) * 7919)
    const n = Math.max(1, Math.round(num(params, 'blots')))
    const full = Math.hypot(w, h)
    const soft = hard ? 0 : num(params, 'softness') * unit(h)
    if (soft > 0.1) m.filter = `blur(${soft.toFixed(2)}px)`
    m.beginPath()
    for (let i = 0; i < n; i++) {
      const x = rnd() * w
      const y = rnd() * h
      const start = rnd() * 0.5
      const k = clamp01((p - start) / (1 - start))
      // Each blot reaches the frame diagonal at p = 1, so the frame is always fully covered at the end.
      const r = Math.pow(k, 1.6) * full
      if (r <= 0) continue
      m.moveTo(x + r, y)
      m.arc(x, y, r, 0, Math.PI * 2)
    }
    m.fill()
  }
})

const randomBlocks = defineWipe({
  type: 'random-blocks',
  name: 'Random Blocks',
  params: [numberParam('columns', 'Columns', 16, 2, 64, 1), numberParam('seed', 'Seed', 1, 1, 100, 1)],
  mask(m, p, params, w, h, hard) {
    const cols = Math.max(1, Math.round(num(params, 'columns')))
    const rows = Math.max(1, Math.round((cols * h) / w))
    const rnd = prng(Math.round(num(params, 'seed')) * 104729)
    const cw = w / cols
    const ch = h / rows
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = clamp01((p - rnd() * 0.85) / 0.15)
        // Hard version (for the border): a block counts once it is half faded in.
        if (hard ? a < 0.5 : a <= 0) continue
        const x0 = Math.round(i * cw)
        const y0 = Math.round(j * ch)
        m.globalAlpha = hard ? 1 : a
        m.fillRect(x0, y0, Math.round((i + 1) * cw) - x0, Math.round((j + 1) * ch) - y0)
      }
    }
  }
})

export const WIPE_TRANSITIONS: TransitionDef[] = [
  wipe, clockWipe, barnDoor, venetianBlinds, checkerboard, radialBlinds, inkSpread, randomBlocks,
  ...NEW_WIPE_TRANSITIONS
]
