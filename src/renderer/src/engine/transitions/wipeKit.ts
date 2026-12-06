import type { ParamDef } from '@/lib/params'
import { bool } from '@/engine/effects/params'
import { easeIn, easeInOut, easeOut, scratch, smoothstep, type Params } from '@/engine/effects/util'
import type { TransitionDef } from './types'
import { boolParam, colorParam, maskBlend, num, numberParam, selectParam, str, unit, wipeRamp } from './helpers'

/**
 * Shared machinery for mask-based wipes. A wipe is described by its coverage mask (where `to` shows) as a
 * function of progress; defineWipe adds the common controls every wipe gets:
 *  - Easing: re-times progress (Linear = the raw transition progress).
 *  - Reverse: plays the pattern backwards. The frame shows the complement of the mask at 1 − p with the
 *    layers swapped, so the outgoing clip shrinks back along the pattern (a left-to-right wipe uncovers
 *    from the right, an opening shape closes, a clockwise sweep runs counter-clockwise). It still starts
 *    on exactly `from` and ends on exactly `to`.
 *  - Border / Border color / Border glow: a coloured band centred on the moving edge, found generically
 *    from a hard-edged version of the mask, fading in and out over the first and last 10 %.
 */
export interface WipeSpec {
  type: string
  name: string
  defaultDuration?: number
  params: ParamDef[]
  /**
   * Paints the coverage mask at progress p (0 = nothing covered, 1 = frame covered) onto a cleared
   * context whose fill and stroke style are opaque white. With `hard`, soft edges and alpha fades are
   * dropped (edges sit where the soft edge is half covered); the border is traced from that version.
   */
  mask(m: CanvasRenderingContext2D, p: number, params: Params, w: number, h: number, hard: boolean): void
}

export const WIPE_COMMON_PARAMS: ParamDef[] = [
  selectParam('easing', 'Easing', 'linear', [['linear', 'Linear'], ['in', 'Ease in'], ['out', 'Ease out'], ['in-out', 'Ease in-out']]),
  boolParam('reverse', 'Reverse', false),
  numberParam('border', 'Border', 0, 0, 60, 1, 'px'),
  colorParam('borderColor', 'Border color', '#ffffff'),
  numberParam('glow', 'Border glow', 0, 0, 100, 1, 'px')
]

export function applyEasing(kind: string, t: number): number {
  switch (kind) {
    case 'in': return easeIn(t)
    case 'out': return easeOut(t)
    case 'in-out': return easeInOut(t)
    default: return t
  }
}

export function defineWipe(spec: WipeSpec): TransitionDef {
  return {
    type: spec.type,
    name: spec.name,
    category: 'Wipe',
    defaultDuration: spec.defaultDuration ?? 1,
    params: [...spec.params, ...WIPE_COMMON_PARAMS],
    render(ctx, from, to, p, params, w, h) {
      const q = applyEasing(str(params, 'easing'), p)
      const reverse = bool(params, 'reverse')
      const mp = reverse ? 1 - q : q
      const paint = (m: CanvasRenderingContext2D): void => spec.mask(m, mp, params, w, h, false)
      if (reverse) maskBlend(ctx, to, from, w, h, paint)
      else maskBlend(ctx, from, to, w, h, paint)

      const bw = num(params, 'border') * unit(h)
      if (bw < 0.25) return
      // No border at the very ends, so the transition eases out of / into the plain clips.
      const fade = smoothstep(0, 0.1, p) * smoothstep(0, 0.1, 1 - p)
      if (fade <= 0) return
      drawEdgeBand(ctx, (m) => spec.mask(m, mp, params, w, h, true), bw, String(params.borderColor || '#ffffff'), num(params, 'glow') * unit(h), fade, w, h)
    }
  }
}

/**
 * Draws a band of width `bw` centred on the edge of a hard mask: band = blur(M) × blur(1 − M), whose alpha
 * peaks on the edge, then sharpened by repeated additive doubling (×32, clamped) into a near-solid band.
 * The mask is edge-extended before blurring so edges meeting the frame border keep their full width, and
 * the frame border itself never gets a band (only one of M / 1 − M is present there).
 */
function drawEdgeBand(
  ctx: CanvasRenderingContext2D,
  drawHard: (m: CanvasRenderingContext2D) => void,
  bw: number,
  color: string,
  glow: number,
  alpha: number,
  w: number,
  h: number
): void {
  // With k = 32, k·a(1 − a) ≥ ½ for |x| ≤ 2.15σ, so σ = bw / 4.3 gives a band ≈ bw wide.
  const sigma = Math.max(0.35, bw / 4.3)
  const hard = scratch('tr-band-hard', w, h)
  hard.ctx.fillStyle = '#fff'
  hard.ctx.strokeStyle = '#fff'
  drawHard(hard.ctx)
  hard.ctx.setTransform(1, 0, 0, 1, 0, 0)
  hard.ctx.globalAlpha = 1
  hard.ctx.filter = 'none'

  const cw = hard.canvas.width
  const ch = hard.canvas.height
  const pad = Math.ceil(sigma * 3 + 2)
  const W = cw + pad * 2
  const H = ch + pad * 2

  // Edge-replicated copy of the mask.
  const P = scratch('tr-band-pad', W, H)
  const pc = P.ctx
  pc.imageSmoothingEnabled = false
  const src = hard.canvas
  pc.drawImage(src, pad, pad)
  pc.drawImage(src, 0, 0, 1, ch, 0, pad, pad, ch)
  pc.drawImage(src, cw - 1, 0, 1, ch, pad + cw, pad, pad, ch)
  pc.drawImage(src, 0, 0, cw, 1, pad, 0, cw, pad)
  pc.drawImage(src, 0, ch - 1, cw, 1, pad, pad + ch, cw, pad)
  pc.drawImage(src, 0, 0, 1, 1, 0, 0, pad, pad)
  pc.drawImage(src, cw - 1, 0, 1, 1, pad + cw, 0, pad, pad)
  pc.drawImage(src, 0, ch - 1, 1, 1, 0, pad + ch, pad, pad)
  pc.drawImage(src, cw - 1, ch - 1, 1, 1, pad + cw, pad + ch, pad, pad)

  // Its complement.
  const N = scratch('tr-band-inv', W, H)
  N.ctx.fillStyle = '#fff'
  N.ctx.fillRect(0, 0, W, H)
  N.ctx.globalCompositeOperation = 'destination-out'
  N.ctx.drawImage(P.canvas, 0, 0)

  const A = scratch('tr-band', W, H)
  const ac = A.ctx
  ac.filter = `blur(${sigma.toFixed(2)}px)`
  ac.drawImage(P.canvas, 0, 0)
  ac.globalCompositeOperation = 'destination-in'
  ac.drawImage(N.canvas, 0, 0)
  ac.filter = 'none'
  ac.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 5; i++) ac.drawImage(A.canvas, 0, 0)
  ac.globalCompositeOperation = 'source-in'
  ac.fillStyle = color
  ac.fillRect(0, 0, W, H)

  const sx = w / cw
  const sy = h / ch
  const dx = -pad * sx
  const dy = -pad * sy
  const dw = W * sx
  const dh = H * sy
  ctx.globalAlpha = alpha
  if (glow > 0.5) {
    ctx.globalCompositeOperation = 'lighter'
    ctx.filter = `blur(${glow.toFixed(2)}px)`
    ctx.drawImage(A.canvas, dx, dy, dw, dh)
    ctx.filter = `blur(${(glow / 3).toFixed(2)}px)`
    ctx.drawImage(A.canvas, dx, dy, dw, dh)
    ctx.filter = 'none'
  }
  ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(A.canvas, dx, dy, dw, dh)
  ctx.globalAlpha = 1
}

/**
 * Ramp for a soft edge as in wipeRamp; with `hard`, a hard edge placed where the soft edge would be
 * half covered (so the border sits in the middle of the soft edge).
 */
export function edgeRamp(p: number, soft: number, hard: boolean): { f: (u: number) => number; breaks: number[] } {
  if (!hard) return wipeRamp(p, soft)
  const s = Math.max(soft, 0)
  return wipeRamp(p * (1 + s) - s / 2, 0)
}

/** Progress of a hard edge equivalent to a soft edge of width `soft` at p (see edgeRamp). */
export function hardProgress(p: number, soft: number): number {
  return soft > 0 ? p * (1 + soft) - soft / 2 : p
}

export const AXIS_DIRECTIONS: [string, string][] = [
  ['ltr', 'Left to right'], ['rtl', 'Right to left'], ['ttb', 'Top to bottom'], ['btt', 'Bottom to top']
]

/**
 * Transforms m so that a wipe travelling in `dir` runs along local +x, and returns the local [length,
 * breadth] of the frame (local x ∈ [0, length], y ∈ [0, breadth]).
 */
export function axisFrame(m: CanvasRenderingContext2D, dir: string, w: number, h: number): [number, number] {
  switch (dir) {
    case 'rtl': m.transform(-1, 0, 0, 1, w, 0); return [w, h]
    case 'ttb': m.transform(0, 1, 1, 0, 0, 0); return [h, w]
    case 'btt': m.transform(0, -1, 1, 0, 0, h); return [h, w]
    default: return [w, h]
  }
}

/** Smooth 1-D value noise over t ∈ [0, 1] with `count` segments; consumes count + 1 random numbers. */
export function valueNoise(rnd: () => number, count: number): (t: number) => number {
  const v = Array.from({ length: count + 1 }, () => rnd())
  return (t) => {
    const x = Math.min(1, Math.max(0, t)) * count
    const i = Math.min(count - 1, Math.floor(x))
    const f = x - i
    const s = f * f * (3 - 2 * f)
    return v[i] + (v[i + 1] - v[i]) * s
  }
}
