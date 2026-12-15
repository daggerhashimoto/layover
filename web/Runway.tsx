import { useEffect, useRef, useState } from 'react'
import { preload } from 'react-dom'
import { Pause, Play } from './Icons'

const plate = '/art/night-flight.jpg'
const ground = '#0c0d0e'
const ramp = ' .,:;-~=+*#%@'
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const clamp = (n: number) => Math.min(1, Math.max(0, n))

// Wing tip, navigation beacon and three apron lights in source coordinates.
const lights = [
  [34, 591, 12],
  [1600, 599, 17],
  [935, 738, 14],
  [1181, 705, 18],
  [1507, 667, 20],
]

function bake(canvas: HTMLCanvasElement, image: HTMLImageElement, w: number, h: number, dpr: number) {
  const css = getComputedStyle(canvas)
  const art = (key: string) => parseFloat(css.getPropertyValue('--art-' + key))
  const scale = art('cell')
  const cols = Math.ceil(w / (3.7 * scale))
  const rows = Math.ceil(h / (6.1 * scale))
  const cw = w / cols
  const ch = h / rows
  const aspect = image.naturalWidth / image.naturalHeight
  const sw = Math.min(1, w / h / aspect) / art('zoom')
  const sh = Math.min(1, (h / w) * aspect) / art('zoom')
  const left = (1 - sw) * art('x')
  const top = (1 - sh) * art('y')

  // Only this tiny sampling buffer ever contains photographic pixels.
  const sampler = document.createElement('canvas')
  sampler.width = cols
  sampler.height = rows
  const sample = sampler.getContext('2d', { willReadFrequently: true })!
  sample.imageSmoothingQuality = 'medium'
  sample.drawImage(
    image,
    left * image.naturalWidth,
    top * image.naturalHeight,
    sw * image.naturalWidth,
    sh * image.naturalHeight,
    0,
    0,
    cols,
    rows,
  )
  const pixels = sample.getImageData(0, 0, cols, rows).data

  const page = document.createElement('canvas')
  canvas.width = page.width = Math.round(w * dpr)
  canvas.height = page.height = Math.round(h * dpr)
  const base = page.getContext('2d')!
  const ctx = canvas.getContext('2d', { alpha: false })!
  base.scale(dpr, dpr)
  base.font = '700 ' + 6.4 * scale + 'px "SF Mono", Menlo, Consolas, monospace'
  base.textBaseline = 'middle'
  const lamps = lights.map(([x, y, radius]) => ({
    x: ((x / 1672 - left) * w) / sw,
    y: ((y / 941 - top) * h) / sh,
    radius: Math.max(cw * 2, (radius * w) / (1672 * sw)),
  }))
  const reflected = Math.ceil(((0.853 - top) / sh) * rows)
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) * ch
    const fade = clamp(y / (h * 0.035)) * clamp((h - y) / (40 * scale))
    for (let col = 0; col < cols; col++) {
      const offset = (row * cols + col) * 4
      const r = pixels[offset],
        g = pixels[offset + 1],
        b = pixels[offset + 2]
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
      if (lum < 0.034) continue
      const warmth = clamp((r - b - 36) / 76)
      const skyBlend = (1 - warmth) * clamp((0.25 - lum) / 0.145)
      const norm = clamp((lum + warmth * 0.185 - 0.02) / 0.85)
      const tone = Math.pow(norm, 0.53) * (1 - skyBlend) + norm * 0.44 * skyBlend
      const noise = (bayer[(row & 3) * 4 + (col & 3)] / 16 - 0.5) * (0.85 / ramp.length)
      const glyph = ramp[Math.max(1, Math.floor(clamp(tone + noise) * (ramp.length - 1)))]
      const red = 162 + 93 * tone + warmth * 52
      const green = 169 + 85 * tone - warmth * (170 - g * 0.54)
      const blue = 179 + 68 * tone - warmth * 185
      base.fillStyle = 'rgb(' + red + ' ' + green + ' ' + blue + ')'
      base.globalAlpha = fade * (1 - 0.6 * skyBlend) * clamp(0.46 + tone * 0.83)
      base.fillText(glyph, col * cw, y)
    }
  }
  ctx.fillStyle = ground
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(page, 0, 0)
  // A sweep of warm light crosses only the existing glyphs during a lookup.
  // Keep the backing store to one narrow strip and restore its last position.
  const sweep = document.createElement('canvas')
  sweep.width = Math.ceil(cols * 0.18) * Math.ceil(cw * dpr)
  sweep.height = Math.ceil(page.height * 0.68)
  const strip = sweep.getContext('2d')!
  const flare = strip.createLinearGradient(0, 0, sweep.width, 0)
  flare.addColorStop(0, 'transparent')
  flare.addColorStop(0.65, 'rgba(255,98,38,.65)')
  flare.addColorStop(0.82, 'rgba(255,180,84,.9)')
  flare.addColorStop(0.87, '#fff4dc')
  flare.addColorStop(1, 'transparent')
  let lastX: number | undefined
  function illuminate(phase?: number) {
    if (lastX !== undefined) {
      ctx.fillRect(lastX, 0, sweep.width, sweep.height)
      ctx.drawImage(page, lastX, 0, sweep.width, sweep.height, lastX, 0, sweep.width, sweep.height)
      lastX = undefined
    }
    if (phase === undefined) return
    const x = Math.round(phase * (canvas.width + sweep.width) - sweep.width)
    strip.clearRect(0, 0, sweep.width, sweep.height)
    strip.drawImage(page, -x, 0)
    strip.globalCompositeOperation = 'source-atop'
    strip.fillStyle = flare
    strip.fillRect(0, 0, sweep.width, sweep.height)
    strip.globalCompositeOperation = 'source-over'
    ctx.fillRect(x, 0, sweep.width, sweep.height)
    ctx.drawImage(sweep, x, 0)
    lastX = x
  }
  // Work in backing pixels to avoid a fractional seam between reflection rows.
  return (seconds: number, phase?: number) => {
    illuminate(phase)
    for (let i = 0; i < lamps.length; i++) {
      const lamp = lamps[i]
      const x = Math.round((lamp.x - lamp.radius) * dpr)
      const y = Math.round((lamp.y - lamp.radius) * dpr)
      const size = Math.round(2 * lamp.radius * dpr)
      ctx.fillRect(x, y, size, size)
      ctx.drawImage(page, x, y, size, size, x, y, size, size)
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = 0.7 * Math.pow((1 + Math.sin(seconds * 3.25 + i * 2)) / 2, 4)
      ctx.drawImage(page, x, y, size, size, x, y, size, size)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
    }
    for (let r = Math.max(0, reflected); r < rows; r++) {
      const y = Math.round(r * ch * dpr)
      const height = Math.round((r + 1) * ch * dpr) - y
      const offset = Math.round(Math.sin(seconds * 1.75 + r * 0.77) * (0.55 + (r - reflected) * 0.06))
      ctx.fillRect(0, y, canvas.width, height)
      ctx.globalAlpha = 0.85 + 0.15 * Math.sin(r * 1.4 + seconds * 2.85)
      ctx.drawImage(
        page,
        0,
        y,
        canvas.width,
        height,
        Math.round(offset * cw * dpr),
        y,
        canvas.width,
        height,
      )
      ctx.globalAlpha = 1
    }
  }
}

export function Runway({ scanning }: { scanning: boolean }) {
  preload(plate, { as: 'image', fetchPriority: 'high' })
  const canvas = useRef<HTMLCanvasElement>(null)
  const started = useRef<number>(undefined)
  useEffect(() => {
    started.current = scanning ? performance.now() : undefined
  }, [scanning])
  const [failed, fail] = useState(false)
  const [paused, pause] = useState(false)
  const control = useRef<(stop: boolean) => void>(undefined)
  useEffect(() => {
    if (!window.ResizeObserver || !window.IntersectionObserver) {
      fail(true)
      return
    }
    const node = canvas.current!
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const source = new Image()
    let frame: ReturnType<typeof bake> | undefined
    let visible = false,
      stopped = false
    let next = 0,
      previous = 0,
      timer = 0,
      key = ''
    function draw(now: number) {
      if (now - previous >= 45) {
        const age = started.current === undefined ? -1 : (now - started.current) % 2150
        frame?.(now / 1000, age < 0 || age >= 1750 ? undefined : age / 1750)
        previous = now
      }
      next = requestAnimationFrame(draw)
    }
    function playback() {
      cancelAnimationFrame(next)
      if (!frame || !visible || document.hidden) return
      if (motion.matches || stopped) frame(1.4)
      else next = requestAnimationFrame(draw)
    }
    function layout() {
      const { clientWidth: w, clientHeight: h } = node
      // Dimensions can arrive several network chunks before the image is drawable.
      // Never cache the empty frame a resize would produce during that interval.
      if (!w || !h || !source.complete || !source.naturalWidth) return
      const dpr = Math.min(devicePixelRatio || 1, w * h < 400000 ? 3 : 2)
      const box = [w, h, dpr].join('/')
      if (key === box) return
      try {
        frame = bake(node, source, w, h, dpr)
        key = box
        playback()
      } catch {
        frame = undefined
        cancelAnimationFrame(next)
        fail(true)
      }
    }
    control.current = (stop) => {
      stopped = stop
      playback()
    }
    function scheduleLayout() {
      window.clearTimeout(timer)
      timer = window.setTimeout(layout, 140)
    }
    const resize = new ResizeObserver(scheduleLayout)
    const visibility = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting && entry.intersectionRatio >= 0.05
        playback()
      },
      { threshold: 0.05 },
    )
    window.addEventListener('resize', scheduleLayout)
    motion.addEventListener('change', playback)
    document.addEventListener('visibilitychange', playback)
    resize.observe(node)
    visibility.observe(node)
    source.onload = layout
    source.onerror = () => {
      if (source.src.endsWith('.jpg')) source.src = '/art/night-flight.png'
      else fail(true)
    }
    source.src = plate
    return () => {
      source.onload = source.onerror = null
      resize.disconnect()
      visibility.disconnect()
      document.removeEventListener('visibilitychange', playback)
      window.removeEventListener('resize', scheduleLayout)
      motion.removeEventListener('change', playback)
      cancelAnimationFrame(next)
      window.clearTimeout(timer)
    }
  }, [])
  return (
    <div className="runway" hidden={failed}>
      <canvas ref={canvas} aria-hidden="true" />
      <button
        className="artControl"
        aria-label={paused ? 'Play runway lights' : 'Pause runway lights'}
        onClick={() => {
          control.current?.(!paused)
          pause(!paused)
        }}
      >
        {paused ? <Play size={13} /> : <Pause size={13} />}
      </button>
    </div>
  )
}
