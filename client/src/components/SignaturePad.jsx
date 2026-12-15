import { useEffect, useRef, useState } from 'react'

// A signature, drawn with a finger, pen or mouse, or typed and shown in a
// handwriting font. onChange gets a PNG data URL cropped to the ink, or null
// while there's nothing (enough) there. The server checks it again
// (signatureImage in server/src/worksOrder.js).

const INK = '#1e3a8a'
const WIDTH = 900 // the canvas's own pixels; it's drawn at the box's width
const HEIGHT = 260
const SCRIPT_FONT = '"Segoe Script", "Brush Script MT", "Snell Roundhand", "Apple Chancery", cursive'

/** The part of `canvas` inside `box` (plus a margin), as a PNG data URL. */
function crop(canvas, box) {
  const pad = 12
  const x = Math.max(0, Math.floor(box.minX - pad))
  const y = Math.max(0, Math.floor(box.minY - pad))
  const w = Math.min(canvas.width, Math.ceil(box.maxX + pad)) - x
  const h = Math.min(canvas.height, Math.ceil(box.maxY + pad)) - y
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  out.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h)
  return out.toDataURL('image/png')
}

/** A typed name in the handwriting font, as a PNG data URL. */
function typedSignature(text) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const font = '64px ' + SCRIPT_FONT
  ctx.font = font
  const width = Math.min(1800, Math.ceil(ctx.measureText(text).width) + 40)
  canvas.width = width
  canvas.height = 120
  ctx.font = font // resizing clears it
  ctx.fillStyle = INK
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 20, 62, width - 40)
  return canvas.toDataURL('image/png')
}

export default function SignaturePad({ name = '', onChange, disabled = false }) {
  const [mode, setMode] = useState('draw')
  const [typed, setTyped] = useState(name)
  const [hasInk, setHasInk] = useState(false)
  const canvas = useRef(null)
  const stroke = useRef(null) // { last point } while drawing
  const box = useRef(null) // the ink's bounds

  // Typing: the signature is the typed name.
  useEffect(() => {
    if (mode === 'type') onChange(typed.trim().length >= 2 ? typedSignature(typed.trim()) : null)
  }, [mode, typed]) // eslint-disable-line react-hooks/exhaustive-deps

  const clear = () => {
    const c = canvas.current
    if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height)
    box.current = null
    setHasInk(false)
    onChange(null)
  }

  const switchTo = (next) => {
    if (next === mode) return
    clear()
    setMode(next)
  }

  const point = (e) => {
    const r = canvas.current.getBoundingClientRect()
    return { x: ((e.clientX - r.left) * WIDTH) / r.width, y: ((e.clientY - r.top) * HEIGHT) / r.height }
  }
  const grow = ({ x, y }) => {
    const b = box.current
    box.current = b
      ? { minX: Math.min(b.minX, x), minY: Math.min(b.minY, y), maxX: Math.max(b.maxX, x), maxY: Math.max(b.maxY, y) }
      : { minX: x, minY: y, maxX: x, maxY: y }
  }
  const down = (e) => {
    if (disabled) return
    e.preventDefault()
    canvas.current.setPointerCapture(e.pointerId)
    const p = point(e)
    stroke.current = p
    const ctx = canvas.current.getContext('2d')
    ctx.fillStyle = INK
    ctx.beginPath()
    ctx.arc(p.x, p.y, 2, 0, Math.PI * 2)
    ctx.fill()
    grow(p)
  }
  const move = (e) => {
    if (!stroke.current) return
    const p = point(e)
    const ctx = canvas.current.getContext('2d')
    ctx.strokeStyle = INK
    ctx.lineWidth = e.pointerType === 'pen' && e.pressure ? 2 + e.pressure * 4 : 4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(stroke.current.x, stroke.current.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    stroke.current = p
    grow(p)
  }
  const up = () => {
    if (!stroke.current) return
    stroke.current = null
    const b = box.current
    // A dot or a tick isn't a signature.
    const enough = b && (b.maxX - b.minX > 40 || b.maxY - b.minY > 40)
    setHasInk(Boolean(b))
    onChange(enough ? crop(canvas.current, b) : null)
  }

  const tab = (value, label) => (
    <button type="button" onClick={() => switchTo(value)} disabled={disabled}
      className={'rounded-md px-3 py-1 text-xs font-medium ' + (mode === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
      {label}
    </button>
  )

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="How to sign">
          {tab('draw', 'Draw')}
          {tab('type', 'Type')}
        </div>
        {mode === 'draw' && hasInk && <button type="button" className="text-xs font-medium text-brand-600 hover:underline" onClick={clear} disabled={disabled}>Clear</button>}
      </div>
      {mode === 'draw' ? (
        <div className="relative rounded-lg border border-slate-300 bg-white">
          <canvas
            ref={canvas}
            width={WIDTH}
            height={HEIGHT}
            className="block h-36 w-full cursor-crosshair touch-none rounded-lg sm:h-40"
            aria-label="Signature box: draw your signature here"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          />
          <div className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-dashed border-slate-300" />
          {!hasInk && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">Sign here</span>}
        </div>
      ) : (
        <div className="space-y-2">
          <input className="input" value={typed} maxLength={60} onChange={(e) => setTyped(e.target.value)} disabled={disabled} aria-label="Type your signature" placeholder="Your name" />
          <div className="flex h-24 items-center overflow-hidden rounded-lg border border-slate-300 bg-white px-4 text-4xl" style={{ fontFamily: SCRIPT_FONT, color: INK }}>
            {typed.trim() || <span className="font-sans text-sm text-slate-400">Your signature appears here</span>}
          </div>
        </div>
      )}
    </div>
  )
}
