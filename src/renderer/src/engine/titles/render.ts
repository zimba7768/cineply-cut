import type { TitleAnimation, TitleShapeLayer, TitleSpec, TitleTextCase, TitleTextLayer } from '@shared/types'
import { clamp01, easeOut, easeOutBack, prng, smoothstep, sourceSize, timeSeed } from '@/engine/effects/util'
import { cssFontFamily } from './fonts'

type Anim = { type: TitleAnimation; duration: number }

/** Animation state of a layer at one instant; the identity state is "at rest". */
interface AnimState {
  alpha: number
  dx: number
  dy: number
  scale: number
  sx: number // extra horizontal scale (tracking on shapes)
  sy: number // extra vertical scale (flip)
  rot: number // radians about the layer centre (spin)
  blur: number // px at sequence resolution
  reveal: number // typewriter: fraction of characters shown
  letter: number // letter-fade progress (1 = all letters visible)
  pop: number // letter-pop progress
  word: number // word-by-word progress
  rise: number // line mask-reveal progress
  track: number // tracking: extra letter spacing in ems
  glitch: number // glitch intensity 0..1
  glitchShift: number // signed RGB-split direction/size for this frame, -1..1
  wipeFrom: number // visible horizontal span of the layer, fractions of its width
  wipeTo: number
}

function progress(t: number, duration: number): number {
  return duration > 0 ? clamp01(t / duration) : 1
}

/** Classic bounce-out easing: lands at 1 after three diminishing hops. */
function bounceOut(t: number): number {
  const n = 7.5625
  const d = 2.75
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75
  if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375
  return n * (t - 2.625 / d) ** 2 + 0.984375
}

/**
 * Folds one animation into the state. q goes 0 (hidden) → 1 (at rest). `entering` is false for out
 * animations, which run in reverse; slides keep their direction (slide-up exits upwards).
 * `time` is seconds into this animation phase (only used to seed the glitch jitter).
 */
function applyAnim(st: AnimState, type: TitleAnimation, q: number, entering: boolean, w: number, h: number, time: number): void {
  if (type === 'none' || q >= 1) return
  const e = easeOut(q)
  const sign = entering ? 1 : -1
  switch (type) {
    case 'fade':
      st.alpha *= smoothstep(0, 1, q)
      break
    case 'slide-up':
    case 'slide-down':
    case 'slide-left':
    case 'slide-right': {
      const vertical = type === 'slide-up' || type === 'slide-down'
      const dist = (1 - e) * (vertical ? h * 0.08 : w * 0.1)
      const toward = type === 'slide-up' || type === 'slide-left' ? 1 : -1
      if (vertical) st.dy += dist * toward * sign
      else st.dx += dist * toward * sign
      st.alpha *= clamp01(q * 1.6)
      break
    }
    case 'zoom':
      st.scale *= entering ? 0.6 + 0.4 * e : 1 + 0.4 * (1 - e)
      st.alpha *= e
      break
    case 'pop':
      st.scale *= Math.max(0, easeOutBack(q, 2.2))
      st.alpha *= clamp01(q * 4)
      break
    case 'typewriter':
      st.reveal = Math.min(st.reveal, q)
      break
    case 'blur':
      st.blur += (1 - e) * 28
      st.alpha *= smoothstep(0, 1, q)
      break
    case 'wipe':
      if (entering) st.wipeTo = Math.min(st.wipeTo, e)
      else st.wipeFrom = Math.max(st.wipeFrom, 1 - e)
      break
    case 'letter-fade':
      st.letter = Math.min(st.letter, q)
      break
    case 'bounce':
      // Drops in from above and settles with diminishing hops.
      st.dy -= (1 - bounceOut(q)) * h * 0.35
      st.alpha *= clamp01(q * 6)
      break
    case 'spin':
      // Half a turn while growing from nothing; exits keep turning the same way.
      st.rot -= (1 - e) * Math.PI * sign
      st.scale *= e
      st.alpha *= clamp01(q * 3)
      break
    case 'flip':
      // Swings down about the horizontal axis with a little overshoot.
      st.sy *= Math.max(0, easeOutBack(q, 1.4))
      st.alpha *= clamp01(q * 3)
      break
    case 'tracking':
      st.track += (1 - e) * 0.5
      st.alpha *= smoothstep(0, 1, q)
      break
    case 'letter-pop':
      st.pop = Math.min(st.pop, q)
      break
    case 'word':
      st.word = Math.min(st.word, q)
      break
    case 'rise':
      st.rise = Math.min(st.rise, q)
      break
    case 'glitch': {
      // Deterministic jitter that changes 20× a second and calms down as q → 1.
      const g = 1 - q
      const r = prng(timeSeed(Math.floor(time * 20) / 20, entering ? 7 : 13))
      const amp = g * w * 0.03
      if (r() < 0.75) {
        st.dx += (r() * 2 - 1) * amp
        st.dy += (r() * 2 - 1) * amp * 0.25
      }
      st.alpha *= clamp01(q * 5) * (r() < 0.25 * g ? 0.3 : 1)
      if (g > st.glitch) {
        st.glitch = g
        st.glitchShift = (0.4 + 0.6 * r()) * (r() < 0.5 ? -1 : 1)
      }
      break
    }
  }
}

function animState(animIn: Anim, animOut: Anim, local: number, clipDuration: number, w: number, h: number): AnimState {
  const st: AnimState = {
    alpha: 1, dx: 0, dy: 0, scale: 1, sx: 1, sy: 1, rot: 0, blur: 0, reveal: 1, letter: 1, pop: 1, word: 1, rise: 1,
    track: 0, glitch: 0, glitchShift: 0, wipeFrom: 0, wipeTo: 1
  }
  applyAnim(st, animIn.type, progress(local, animIn.duration), true, w, h, local)
  applyAnim(st, animOut.type, progress(clipDuration - local, animOut.duration), false, w, h, clipDuration - local)
  return st
}

/** True when the state draws nothing at all. */
function invisible(st: AnimState): boolean {
  return st.alpha <= 0.001 || st.scale <= 0.001 || Math.abs(st.sx * st.sy) <= 1e-4 || st.wipeTo <= st.wipeFrom
}

/** Scale of the current transform; shadow and filter lengths are not transformed, so scale them by hand. */
function deviceScale(ctx: CanvasRenderingContext2D): number {
  const m = ctx.getTransform()
  return Math.hypot(m.a, m.b) || 1
}

/**
 * Applies the animation transform (offset, spin, scale about cx, cy), then the layer's own rotation
 * and slant, opacity, blur and wipe clip.
 */
function enterAnim(
  ctx: CanvasRenderingContext2D,
  st: AnimState,
  cx: number,
  cy: number,
  left: number,
  width: number,
  h: number,
  rotationDeg = 0,
  skewDeg = 0
): void {
  ctx.globalAlpha *= clamp01(st.alpha)
  ctx.translate(cx + st.dx, cy + st.dy)
  if (st.rot) ctx.rotate(st.rot)
  ctx.scale(st.scale * st.sx, st.scale * st.sy)
  if (rotationDeg) ctx.rotate((rotationDeg * Math.PI) / 180)
  if (skewDeg) ctx.transform(1, 0, -Math.tan((Math.max(-80, Math.min(80, skewDeg)) * Math.PI) / 180), 1, 0, 0)
  ctx.translate(-cx, -cy)
  if (st.blur > 0.05) ctx.filter = `blur(${(st.blur * deviceScale(ctx)).toFixed(2)}px)`
  if (st.wipeFrom > 0 || st.wipeTo < 1) {
    ctx.beginPath()
    ctx.rect(left + width * st.wipeFrom, -h, width * Math.max(0, st.wipeTo - st.wipeFrom), h * 3)
    ctx.clip()
  }
}

/**
 * A linear gradient across the box (x, y, w, h) at a CSS-style angle (0° points up, 90° right),
 * spanning the box's extent along that direction. Unparseable colours fall back to black instead of throwing.
 */
function linearGradient(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, angle: number, from: string, to: string): CanvasGradient {
  const a = (angle * Math.PI) / 180
  const vx = Math.sin(a)
  const vy = -Math.cos(a)
  const half = Math.abs((w / 2) * vx) + Math.abs((h / 2) * vy)
  const cx = x + w / 2
  const cy = y + h / 2
  const g = ctx.createLinearGradient(cx - vx * half, cy - vy * half, cx + vx * half, cy + vy * half)
  const stop = (at: number, c: string): void => {
    try {
      g.addColorStop(at, c)
    } catch {
      g.addColorStop(at, '#000000')
    }
  }
  stop(0, from)
  stop(1, to)
  return g
}

// ----------------------------------------------------------- background ----

function drawBackground(
  ctx: CanvasRenderingContext2D,
  bg: TitleSpec['background'],
  w: number,
  h: number,
  getImage: (mediaId: string) => CanvasImageSource | null
): void {
  switch (bg.type) {
    case 'solid':
      ctx.fillStyle = bg.color
      ctx.fillRect(0, 0, w, h)
      break
    case 'gradient':
      ctx.fillStyle = linearGradient(ctx, 0, 0, w, h, bg.angle, bg.from, bg.to)
      ctx.fillRect(0, 0, w, h)
      break
    case 'media': {
      const img = getImage(bg.mediaId)
      if (img) {
        const s = sourceSize(img)
        if (s.w > 0 && s.h > 0) {
          const k = Math.max(w / s.w, h / s.h)
          ctx.drawImage(img, (w - s.w * k) / 2, (h - s.h * k) / 2, s.w * k, s.h * k)
        }
      }
      if (bg.dim > 0) {
        ctx.fillStyle = `rgba(0,0,0,${clamp01(bg.dim)})`
        ctx.fillRect(0, 0, w, h)
      }
      break
    }
  }
}

// --------------------------------------------------------------- shapes ----

const GLITCH_RED = '#ff1f5a'
const GLITCH_CYAN = '#1fe7ff'

function drawShape(ctx: CanvasRenderingContext2D, s: TitleShapeLayer, local: number, dur: number, w: number, h: number): void {
  const st = animState(s.animIn, s.animOut, local, dur, w, h)
  // Per-letter animations fall back to whole-shape equivalents: typewriter reveals like a wipe,
  // letter-fade fades, letter-pop pops, word-by-word fades and rises, tracking stretches.
  st.wipeTo = Math.min(st.wipeTo, st.reveal)
  st.alpha *= st.letter
  if (st.pop < 1) {
    st.scale *= Math.max(0, easeOutBack(st.pop, 2.2))
    st.alpha *= clamp01(st.pop * 4)
  }
  if (st.word < 1) {
    st.alpha *= smoothstep(0, 1, st.word)
    st.dy += (1 - easeOut(st.word)) * h * 0.03
  }
  if (st.track > 0) st.sx *= 1 + st.track
  st.alpha *= clamp01(s.opacity ?? 1)
  if (invisible(st)) return
  const x = s.x * w
  const y = s.y * h
  const sw = s.w * w
  const sh = s.h * h
  const outline = s.outline?.enabled && s.outline.width > 0 ? s.outline : null
  ctx.save()
  enterAnim(ctx, st, x + sw / 2, y + sh / 2, x, sw, h, s.rotation ?? 0)
  if (st.rise < 1) {
    // Mask reveal: rises from behind the shape's own bottom edge.
    const ow = outline ? outline.width / 2 : 0
    const bottom = Math.max(y, y + sh) + ow
    ctx.beginPath()
    ctx.rect(x - w * 4, bottom - h * 4, w * 9, h * 4)
    ctx.clip()
    ctx.translate(0, (1 - easeOut(st.rise)) * (Math.abs(sh) + ow * 2))
  }
  // A line is a bar with fully rounded caps along its longer side.
  const r = s.kind === 'line' ? Math.min(Math.abs(sw), Math.abs(sh)) / 2 : Math.min(s.radius, Math.abs(sw) / 2, Math.abs(sh) / 2)
  const path = (ox: number): void => {
    ctx.beginPath()
    if (s.kind === 'ellipse') ctx.ellipse(x + ox + sw / 2, y + sh / 2, Math.abs(sw) / 2, Math.abs(sh) / 2, 0, 0, Math.PI * 2)
    else ctx.roundRect(x + ox, y, sw, sh, Math.max(0, r))
  }
  const fill = !outline || !outline.noFill
  if (outline) {
    ctx.lineWidth = outline.width
    ctx.lineJoin = 'round'
  }
  if (st.glitch > 0.01) {
    // RGB split: tinted copies either side of the shape.
    const d = st.glitchShift * st.glitch * Math.max(4, Math.min(Math.abs(sw), Math.abs(sh)) * 0.15, w * 0.004)
    ctx.save()
    ctx.globalAlpha *= 0.75
    for (const [ox, c] of [[-d, GLITCH_RED], [d, GLITCH_CYAN]] as const) {
      path(ox)
      if (fill) {
        ctx.fillStyle = c
        ctx.fill()
      }
      if (outline) {
        ctx.strokeStyle = c
        ctx.stroke()
      }
    }
    ctx.restore()
  }
  path(0)
  if (fill) {
    ctx.fillStyle = s.color
    ctx.fill()
  }
  if (outline) {
    ctx.strokeStyle = outline.color
    ctx.stroke()
  }
  ctx.restore()
}

// ----------------------------------------------------------------- text ----

export function titleFont(t: Pick<TitleTextLayer, 'italic' | 'fontWeight' | 'fontSize' | 'fontFamily'>): string {
  return `${t.italic ? 'italic ' : ''}${t.fontWeight} ${Math.max(1, t.fontSize)}px ${cssFontFamily(t.fontFamily)}`
}

/** The case a text layer is drawn in (older layers only have the `uppercase` flag). */
export function textCaseOf(t: Pick<TitleTextLayer, 'textCase' | 'uppercase'>): TitleTextCase {
  return t.textCase ?? (t.uppercase ? 'upper' : 'none')
}

export function applyTextCase(text: string, c: TitleTextCase): string {
  switch (c) {
    case 'upper':
      return text.toUpperCase()
    case 'lower':
      return text.toLowerCase()
    case 'title':
      // Capitalises the first letter of each word and leaves the rest as typed (keeps acronyms).
      return text.replace(/(^|[\s\-–—/(“"[])(\p{Ll})/gu, (_m, before: string, letter: string) => before + letter.toUpperCase())
    default:
      return text
  }
}

/*
 * Prefix widths for per-letter drawing: offsets[c] is the x of character c from the line start,
 * offsets[n] the full advance. Measuring prefixes keeps kerning, but costs O(n²) per line, so results
 * are cached by font + spacing + text and rebuilt only when those change (or fonts finish loading).
 */
const PREFIX_CACHE_LIMIT = 256
const prefixCache = new Map<string, number[]>()
if (typeof document !== 'undefined' && document.fonts) {
  document.fonts.addEventListener('loadingdone', () => prefixCache.clear())
}

function prefixOffsets(ctx: CanvasRenderingContext2D, chars: string[]): number[] {
  const key = `${ctx.font}|${ctx.letterSpacing}|${ctx.wordSpacing}|${chars.join('')}`
  let offsets = prefixCache.get(key)
  if (!offsets) {
    offsets = [0]
    let acc = ''
    for (const ch of chars) {
      acc += ch
      offsets.push(ctx.measureText(acc).width)
    }
    if (prefixCache.size >= PREFIX_CACHE_LIMIT) prefixCache.clear()
    prefixCache.set(key, offsets)
  }
  return offsets
}

/** Word number of every character (counted across lines); whitespace belongs to the word before it. */
function wordIndices(lines: string[][]): { ids: number[][]; count: number } {
  let n = -1
  const ids = lines.map((chars) => {
    let inWord = false
    return chars.map((ch) => {
      const space = /\s/.test(ch)
      if (!space && !inWord) n++
      inWord = !space
      return Math.max(0, n)
    })
  })
  return { ids, count: n + 1 }
}

/** Staggered progress of item `order` (0..1 through the sequence) when the whole run is at `p`. */
function stagger(p: number, order: number, spread: number): number {
  return clamp01((p - order * spread) / (1 - spread))
}

function drawText(ctx: CanvasRenderingContext2D, t: TitleTextLayer, local: number, dur: number, w: number, h: number): void {
  const st = animState(t.animIn, t.animOut, local, dur, w, h)
  st.alpha *= clamp01(t.opacity ?? 1)
  if (invisible(st)) return
  const text = applyTextCase(t.text, textCaseOf(t))
  const lines = text.split('\n').map((l) => Array.from(l))

  ctx.save()
  ctx.font = titleFont(t)
  const spacing = t.letterSpacing + st.track * t.fontSize
  ctx.letterSpacing = `${spacing}px`
  if (t.wordSpacing) ctx.wordSpacing = `${t.wordSpacing}px`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  // Canvas adds letter spacing after every glyph, including the last; drop that trailing gap.
  const measure = (s: string): number => (s ? ctx.measureText(s).width - spacing : 0)
  const widths = lines.map((l) => measure(l.join('')))
  const lh = t.fontSize * t.lineHeight
  const blockW = Math.max(0, ...widths)
  const blockH = lines.length * lh
  const anchor = t.x * w
  const left = t.align === 'left' ? anchor : t.align === 'center' ? anchor - blockW / 2 : anchor - blockW
  const top = t.y * h - blockH / 2
  const m = ctx.measureText('Hg')
  const ascent = m.fontBoundingBoxAscent || t.fontSize * 0.8
  const descent = m.fontBoundingBoxDescent || t.fontSize * 0.2
  const baselineShift = (ascent - descent) / 2

  const box = t.box
  const pad = box.enabled ? box.padding : 0
  const border = box.enabled ? Math.max(0, box.borderWidth ?? 0) : 0
  const stroke = t.stroke.enabled && t.stroke.width > 0
  const glow = t.glow?.enabled && t.glow.size > 0 && t.glow.strength > 0 ? t.glow : null
  const margin =
    pad + border / 2 + (t.stroke.enabled ? t.stroke.width : 0) + (t.shadow.enabled ? t.shadow.blur + Math.abs(t.shadow.x) : 0) + (glow ? glow.size : 0)
  enterAnim(ctx, st, left + blockW / 2, t.y * h, left - margin, blockW + margin * 2, h, t.rotation ?? 0, t.skew ?? 0)

  // Per-letter / per-word in animations fade the plate in with the first glyphs.
  const glyphIn = Math.min(st.letter, st.pop, st.word)
  if (box.enabled) {
    const plate = (): void => {
      ctx.beginPath()
      ctx.roundRect(left - pad, top - pad, blockW + pad * 2, blockH + pad * 2, Math.max(0, Math.min(box.radius, (blockH + pad * 2) / 2)))
    }
    ctx.save()
    ctx.globalAlpha *= glyphIn < 1 ? smoothstep(0, 0.4, glyphIn) : 1
    const fillAlpha = clamp01(box.opacity ?? 1)
    if (fillAlpha > 0) {
      ctx.save()
      ctx.globalAlpha *= fillAlpha
      ctx.fillStyle = box.color
      plate()
      ctx.fill()
      ctx.restore()
    }
    if (border > 0) {
      ctx.strokeStyle = box.borderColor ?? '#ffffff'
      ctx.lineWidth = border
      plate()
      ctx.stroke()
    }
    ctx.restore()
  }

  const ds = deviceScale(ctx)
  const shadow = (on: boolean): void => {
    if (on && t.shadow.enabled) {
      ctx.shadowColor = t.shadow.color
      ctx.shadowBlur = t.shadow.blur * ds
      ctx.shadowOffsetX = t.shadow.x * ds
      ctx.shadowOffsetY = t.shadow.y * ds
    } else {
      ctx.shadowColor = 'transparent'
      ctx.shadowBlur = 0
    }
  }
  if (stroke) {
    ctx.strokeStyle = t.stroke.color
    ctx.lineWidth = t.stroke.width * 2 // stroked behind the fill, so only the outer half shows
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
  }
  const gradient = t.gradient?.enabled ? t.gradient : null
  ctx.fillStyle = gradient ? linearGradient(ctx, left, top, blockW, blockH, gradient.angle, gradient.from, gradient.to) : t.color

  // Underline / strikethrough: a bar relative to the baseline, painted with the text's fill and stroke.
  const deco = t.decoration === 'underline' || t.decoration === 'strike' ? t.decoration : null
  const decoT = Math.max(1, t.fontSize * 0.065)
  let decoY = 0
  if (deco === 'underline') decoY = t.fontSize * 0.1
  else if (deco === 'strike') {
    const xh = ctx.measureText('x').actualBoundingBoxAscent || t.fontSize * 0.5
    decoY = -xh * 0.55 - decoT / 2
  }

  // Outer glow: only the shadow of the glyphs is wanted, so the glyphs are drawn far outside the frame
  // with a shadow offset that brings it back exactly on top of where they would be.
  const glowOff = (w + h) * 4
  const paintGlow = (s: string, x: number, y: number, segW: number): void => {
    if (!glow) return
    const tm = ctx.getTransform()
    ctx.save()
    ctx.shadowColor = glow.color
    ctx.shadowBlur = glow.size * (Math.hypot(tm.a, tm.b) || 1)
    ctx.shadowOffsetX = tm.a * glowOff
    ctx.shadowOffsetY = tm.b * glowOff
    ctx.fillStyle = '#000000'
    ctx.strokeStyle = '#000000'
    const base = ctx.globalAlpha
    // strength 0..1 → up to three stacked passes, the last one partial.
    for (let k = clamp01(glow.strength) * 3; k > 0.001; k -= 1) {
      ctx.globalAlpha = base * Math.min(1, k)
      if (stroke) {
        ctx.strokeText(s, x - glowOff, y)
        if (segW > 0) ctx.strokeRect(x - glowOff, y + decoY, segW, decoT)
      }
      ctx.fillText(s, x - glowOff, y)
      if (segW > 0) ctx.fillRect(x - glowOff, y + decoY, segW, decoT)
    }
    ctx.restore()
  }
  const split = st.glitch > 0.01 ? st.glitchShift * st.glitch * t.fontSize * 0.12 : 0
  const paint = (s: string, x: number, y: number, segW: number): void => {
    paintGlow(s, x, y, segW)
    if (split) {
      ctx.save()
      shadow(false)
      ctx.globalAlpha *= 0.75
      ctx.fillStyle = GLITCH_RED
      ctx.fillText(s, x - split, y)
      ctx.fillStyle = GLITCH_CYAN
      ctx.fillText(s, x + split, y)
      ctx.restore()
    }
    shadow(true)
    if (stroke) {
      ctx.strokeText(s, x, y)
      if (segW > 0) ctx.strokeRect(x, y + decoY, segW, decoT)
      shadow(false)
    }
    ctx.fillText(s, x, y)
    if (segW > 0) ctx.fillRect(x, y + decoY, segW, decoT)
  }

  const total = lines.reduce((n, l) => n + l.length, 0)
  let budget = st.reveal >= 1 ? total : Math.floor(st.reveal * total + 1e-6)
  // Letter animations draw glyph by glyph; word-by-word alone draws whole words (keeps kerning inside words).
  const perLetter = st.letter < 1 || st.pop < 1
  const words = st.word < 1 ? wordIndices(lines) : null
  const strokeW = stroke ? t.stroke.width : 0
  let index = 0
  const baseAlpha = ctx.globalAlpha
  for (let i = 0; i < lines.length; i++) {
    const chars = lines[i]
    const lw = widths[i]
    const x = t.align === 'left' ? left : t.align === 'center' ? left + (blockW - lw) / 2 : left + blockW - lw
    const y = top + i * lh + lh / 2 + baselineShift
    const shown = Math.min(chars.length, budget)
    budget -= shown

    // Rise: each line slides up from behind a mask at its own baseline, one line after another.
    let lineVisible = shown > 0
    let masked = false
    if (lineVisible && st.rise < 1) {
      const a = lines.length > 1 ? stagger(st.rise, i / (lines.length - 1), 0.5) : st.rise
      if (a <= 0) lineVisible = false
      else if (a < 1) {
        const bottom = y + descent + strokeW
        ctx.save()
        ctx.beginPath()
        ctx.rect(left - w * 4, bottom - h * 4, w * 9, h * 4)
        ctx.clip()
        ctx.translate(0, (1 - easeOut(a)) * (ascent + descent + strokeW * 2))
        masked = true
      }
    }

    if (lineVisible) {
      if (!perLetter && !words) {
        const s = chars.slice(0, shown).join('')
        paint(s, x, y, deco ? (shown === chars.length ? lw : measure(s)) : 0)
      } else {
        const offs = prefixOffsets(ctx, chars)
        let c0 = 0
        while (c0 < shown) {
          // Segment [c0, c1): one glyph, or one word (with its trailing spaces) in word-only mode.
          let c1 = c0 + 1
          if (!perLetter && words) while (c1 < shown && words.ids[i][c1] === words.ids[i][c0]) c1++
          let alpha = 1
          let dy = 0
          let sc = 1
          if (st.letter < 1) {
            // Letters fade and rise in one after another.
            const a = stagger(st.letter, total > 1 ? (index + c0) / (total - 1) : 0, 0.7)
            alpha *= a
            dy += (1 - easeOut(a)) * t.fontSize * 0.25
          }
          if (st.pop < 1) {
            // Letters scale up with an overshoot, one after another.
            const a = stagger(st.pop, total > 1 ? (index + c0) / (total - 1) : 0, 0.6)
            sc *= Math.max(0, easeOutBack(a, 2.6))
            alpha *= clamp01(a * 3)
          }
          if (words) {
            // Words fade and rise in one after another.
            const a = stagger(st.word, words.count > 1 ? words.ids[i][c0] / (words.count - 1) : 0, words.count > 1 ? 0.75 : 0)
            alpha *= smoothstep(0, 1, a)
            dy += (1 - easeOut(a)) * t.fontSize * 0.4
          }
          if (alpha > 0 && sc > 0.001) {
            const sx = x + offs[c0]
            const adv = offs[c1] - offs[c0] - (c1 === chars.length ? spacing : 0)
            const segW = deco ? adv : 0
            const s = c1 === c0 + 1 ? chars[c0] : chars.slice(c0, c1).join('')
            ctx.globalAlpha = baseAlpha * alpha
            if (sc !== 1) {
              const gx = sx + adv / 2
              const gy = y - baselineShift
              ctx.save()
              ctx.translate(gx, gy)
              ctx.scale(sc, sc)
              ctx.translate(-gx, -gy)
              paint(s, sx, y + dy, segW)
              ctx.restore()
            } else {
              paint(s, sx, y + dy, segW)
            }
          }
          c0 = c1
        }
        ctx.globalAlpha = baseAlpha
      }
    }
    if (masked) ctx.restore()
    index += chars.length
  }
  ctx.restore()
}

/**
 * Draws a title clip at `localTime` seconds into a clip of `clipDuration` onto ctx.
 * w×h are the sequence dimensions: all title coordinates are sequence pixels, so to render at
 * another size apply a scale transform to ctx first (the transform is respected, including for
 * shadows and blur). getImage returns a drawable for a background media item (or null while loading).
 */
export function renderTitle(
  ctx: CanvasRenderingContext2D,
  spec: TitleSpec,
  localTime: number,
  clipDuration: number,
  w: number,
  h: number,
  getImage: (mediaId: string) => CanvasImageSource | null
): void {
  ctx.save()
  try {
    drawBackground(ctx, spec.background, w, h, getImage)
    for (const s of spec.shapes) drawShape(ctx, s, localTime, clipDuration, w, h)
    for (const t of spec.texts) drawText(ctx, t, localTime, clipDuration, w, h)
  } finally {
    ctx.restore()
  }
}
