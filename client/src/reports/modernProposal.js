import { COMPANY } from './quotation'
import { loadImage } from './brand'
import { MONTHLY_SHARE, MONTHS } from '../solar/proposalCalc'

// A customer proposal rebuilt from an Easy-PV proposal (easyPvProposal.js) in
// a clean, modern style inspired by Tesla: a full-bleed aerial cover, big light
// numbers, monochrome with one blue accent, and Montserrat (a free, Gotham-like
// typeface -- Tesla's own fonts are licensed, so we can't ship them). A4
// landscape or portrait; portrait stacks what landscape puts side by side.
// Pages whose figures aren't in the source PDF are left out.

const A4_LONG = 841.89
const A4_SHORT = 595.28
// Page size for the export in progress, set from its orientation (one export at a time).
let W = A4_LONG
let H = A4_SHORT
let portrait = false
const M = 48

const INK = [23, 26, 32] // #171A20
const GREY = [92, 94, 98] // #5C5E62
const MUTED = [142, 142, 147]
const SOFT = [244, 244, 244]
const LINE = [224, 224, 224]
const WHITE = [255, 255, 255]
const BLUE = [62, 106, 225] // #3E6AE1
const SOLAR = [242, 169, 0]
const GRID = [180, 183, 189]
const GREEN = [46, 160, 90]

// --- Fonts ----------------------------------------------------------------------

const FONT_FILES = { light: 'Montserrat-Light', regular: 'Montserrat-Regular', medium: 'Montserrat-Medium', semibold: 'Montserrat-SemiBold' }
let fontsPromise = null

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** The Montserrat weights (public/fonts) as base64, loaded once. */
function loadFonts() {
  if (!fontsPromise) {
    fontsPromise = Promise.all(Object.entries(FONT_FILES).map(async ([weight, file]) => {
      const res = await fetch('/fonts/' + file + '.ttf')
      if (!res.ok) throw new Error('Could not load the ' + file + ' font')
      return [weight, file, toBase64(await res.arrayBuffer())]
    })).catch((err) => { fontsPromise = null; throw err })
  }
  return fontsPromise
}

// --- Drawing helpers -------------------------------------------------------------

const fmt = (n, dp = 0) => (n == null || Number.isNaN(n) ? '--' : Number(n).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp }))
const gbp = (n, dp = 0) => (n == null ? '--' : (n < 0 ? '-£' : '£') + fmt(Math.abs(n), dp))
const has = (...values) => values.every((v) => v !== null && v !== undefined && !Number.isNaN(v))
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0)

function make(doc) {
  const font = (weight, size, color = INK) => {
    doc.setFont('WP-' + weight, 'normal')
    doc.setFontSize(size)
    doc.setTextColor(...color)
  }
  const text = (str, x, y, { weight = 'regular', size = 10, color = INK, align = 'left', spacing = 0, maxWidth } = {}) => {
    font(weight, size, color)
    doc.setCharSpace(spacing)
    doc.text(Array.isArray(str) ? str : String(str), x, y, { align, maxWidth })
    doc.setCharSpace(0)
  }
  /** Small spaced capitals above a heading. */
  const eyebrow = (str, x, y, color = MUTED, align = 'left') => text(str.toUpperCase(), x, y, { weight: 'medium', size: 7.5, color, spacing: 1.6, align })
  const opacity = (value) => doc.setGState(new doc.GState({ opacity: value }))
  const fill = (color, x, y, w, h, alpha = 1, radius = 0) => {
    if (alpha < 1) opacity(alpha)
    doc.setFillColor(...color)
    if (radius) doc.roundedRect(x, y, w, h, radius, radius, 'F')
    else doc.rect(x, y, w, h, 'F')
    if (alpha < 1) opacity(1)
  }
  const hline = (x1, x2, y, color = LINE, width = 0.6) => {
    doc.setDrawColor(...color)
    doc.setLineWidth(width)
    doc.line(x1, y, x2, y)
  }
  const width = (str, weight, size) => { font(weight, size); return doc.getTextWidth(String(str)) }
  /** A big number with a smaller unit after it, e.g. "6.79" + " kWp". Returns the right edge. */
  const figure = (value, unit, x, y, { size = 26, color = INK, unitColor, weight = 'light', align = 'left' } = {}) => {
    const unitSize = Math.round(size * 0.42)
    const gap = unit === '%' ? 1 : 3
    const total = width(value, weight, size) + (unit ? gap + width(unit, 'regular', unitSize) : 0)
    const left = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x
    text(value, left, y, { weight, size, color })
    if (unit) text(unit, left + width(value, weight, size) + gap, y, { weight: 'regular', size: unitSize, color: unitColor || color })
    return left + total
  }
  /** A labelled stat: figure, then a short label underneath. */
  const stat = (value, unit, label, x, y, opts = {}) => {
    figure(value, unit, x, y, opts)
    text(label, x, y + (opts.size || 26) * 0.62 + 4, { weight: 'regular', size: opts.labelSize || 8.5, color: opts.labelColor || GREY, align: opts.align || 'left' })
  }
  return { font, text, eyebrow, opacity, fill, hline, width, figure, stat }
}

function footer(doc, d, pageNo, pages, customer, dark = false) {
  const color = dark ? [150, 152, 158] : MUTED
  const mark = 'WATTEN POWER'
  d.text(mark, M, H - 26, { weight: 'semibold', size: 6.5, color, spacing: 1.4 })
  const after = M + d.width(mark, 'semibold', 6.5) + mark.length * 1.4 + 10
  d.text('Solar proposal' + (customer ? ' for ' + customer : ''), after, H - 26, { weight: 'light', size: 7, color })
  d.text(String(pageNo).padStart(2, '0') + ' / ' + String(pages).padStart(2, '0'), W - M, H - 26, { weight: 'regular', size: 7, color, align: 'right' })
}

/** jsPDF's name for an image's format, from its data URL. */
const formatOf = (dataUrl) => (/^data:image\/png/.test(dataUrl) ? 'PNG' : 'JPEG')

/** A full-width image cropped to fill a box (like CSS object-fit: cover). */
function coverImage(doc, image, x, y, w, h) {
  const scale = Math.max(w / image.width, h / image.height)
  const dw = image.width * scale
  const dh = image.height * scale
  doc.addImage(image.dataUrl, formatOf(image.dataUrl), x + (w - dw) / 2, y + (h - dh) / 2, dw, dh, undefined, 'FAST')
}

/**
 * The cover photo with its darkening baked in (in the browser): a canvas
 * gradient is perfectly smooth, where bands drawn in the PDF can show seams.
 */
function shadeCover(image) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(null)
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1684
      canvas.height = Math.round((1684 * H) / W)
      const ctx = canvas.getContext('2d')
      const scale = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight)
      const dw = img.naturalWidth * scale
      const dh = img.naturalHeight * scale
      ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh)
      const shade = (y0, y1, stops) => {
        const g = ctx.createLinearGradient(0, y0 * canvas.height, 0, y1 * canvas.height)
        stops.forEach(([at, alpha]) => g.addColorStop(at, 'rgba(0,0,0,' + alpha + ')'))
        ctx.fillStyle = g
        ctx.fillRect(0, y0 * canvas.height, canvas.width, (y1 - y0) * canvas.height)
      }
      shade(0, 1, [[0, 0.18], [1, 0.18]])
      shade(0, 0.36, [[0, 0.55], [1, 0]])
      shade(0.46, 1, [[0, 0], [0.55, 0.55], [1, 0.84]])
      resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.9), width: canvas.width, height: canvas.height })
    }
    img.onerror = () => resolve(null)
    img.src = image.dataUrl
  })
}

/** Vertical fade to black between y0 and y1 (opacity from a to b), drawn as thin bands. */
function fade(d, y0, y1, a, b, steps = 36) {
  const h = (y1 - y0) / steps
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps
    d.fill([0, 0, 0], 0, y0 + i * h, W, h, a + (b - a) * t)
  }
}

/** A thin horizontal bar split into coloured parts, with a hairline gap between them. */
function splitBar(d, x, y, w, h, parts) {
  const total = parts.reduce((s, p) => s + (p.value || 0), 0)
  d.fill(SOFT, x, y, w, h)
  if (!total) return
  let at = x
  parts.forEach((p) => {
    const pw = (w * (p.value || 0)) / total
    if (pw > 1.5) d.fill(p.color, at, y, pw - 1.5, h)
    at += pw
  })
}

/** Legend rows under a split bar: dot, value and label. */
function legend(d, x, y, parts, total, columnWidth = 150) {
  parts.forEach((p, i) => {
    const cx = x + i * columnWidth
    d.fill(p.color, cx, y - 6, 7, 7, 1, 3.5)
    d.text(fmt(p.value) + ' kWh', cx + 12, y, { weight: 'medium', size: 9 })
    d.text(p.label + ' · ' + percent(p.value, total) + '%', cx + 12, y + 12, { weight: 'regular', size: 7.5, color: GREY })
  })
}

// --- Pages -------------------------------------------------------------------------

function coverPage(doc, d, p, images, o) {
  if (images.cover) {
    coverImage(doc, images.cover, 0, 0, W, H)
  } else if (images.aerial) {
    coverImage(doc, images.aerial, 0, 0, W, H)
    d.fill([0, 0, 0], 0, 0, W, H, 0.18)
    fade(d, 0, 210, 0.55, 0)
    fade(d, H * 0.48, H, 0, 0.82)
  } else {
    d.fill(INK, 0, 0, W, H)
  }
  d.text('WATTEN POWER', W / 2, 50, { weight: 'semibold', size: 10, color: WHITE, spacing: 5, align: 'center' })

  const titleY = portrait ? 150 : 128
  d.text('Your Solar System', W / 2, titleY, { weight: 'medium', size: portrait ? 34 : 38, color: WHITE, align: 'center' })
  const address = o.address || p.customer.address.join(', ')
  d.font('light', 12.5)
  const addressLines = address ? doc.splitTextToSize(address, W - 2 * M).slice(0, 2) : []
  if (address) d.text(addressLines, W / 2, titleY + 26, { weight: 'light', size: 12.5, color: WHITE, align: 'center' })
  const prepared = [o.customerName && 'Prepared for ' + o.customerName, p.preparedOn].filter(Boolean).join('  ·  ')
  if (prepared) d.text(prepared, W / 2, titleY + 46 + (addressLines.length - 1) * 15, { weight: 'regular', size: 9, color: [215, 217, 222], align: 'center' })

  const stats = [
    has(p.system.kw) && [fmt(p.system.kw, 2), 'kW', 'System size'],
    has(p.performance.generation) && [fmt(p.performance.generation), 'kWh', 'Generated each year'],
    has(p.finance.saving) && [gbp(p.finance.saving), '', 'Saved in year one'],
    has(p.finance.paybackYears) && [fmt(p.finance.paybackYears), p.finance.paybackYears === 1 ? 'year' : 'years', 'Estimated payback'],
  ].filter(Boolean)
  // One row of four in landscape; two rows of two in portrait.
  const perRow = portrait ? 2 : 4
  const rowsOfStats = Math.ceil(stats.length / perRow)
  const colW = Math.min(portrait ? 210 : 170, (W - 2 * M) / Math.min(perRow, Math.max(stats.length, 1)))
  stats.forEach(([value, unit, label], i) => {
    const inRow = Math.min(perRow, stats.length - Math.floor(i / perRow) * perRow)
    const startX = W / 2 - (colW * inRow) / 2
    const cx = startX + colW * (i % perRow) + colW / 2
    const sy = H - 133 - (rowsOfStats - 1 - Math.floor(i / perRow)) * 64
    d.figure(value, unit, cx, sy, { size: 26, color: WHITE, weight: 'medium', align: 'center' })
    d.text(label, cx, sy + 18, { weight: 'regular', size: 8.5, color: [205, 207, 212], align: 'center' })
  })

  // Two "buttons", as on a Tesla product page.
  const total = p.quote.total ?? null
  const pills = [
    total != null && { label: gbp(total, 2) + ' inc VAT', solid: true },
    p.validDays && { label: 'Valid for ' + p.validDays + ' days', solid: false },
  ].filter(Boolean)
  const pillW = portrait ? 200 : 190
  const gap = 14
  const pillsX = W / 2 - (pills.length * pillW + (pills.length - 1) * gap) / 2
  const pillY = H - 85
  pills.forEach((pill, i) => {
    const x = pillsX + i * (pillW + gap)
    if (pill.solid) d.fill(WHITE, x, pillY, pillW, 34, 0.94, 6)
    else d.fill([0, 0, 0], x, pillY, pillW, 34, 0.45, 6)
    d.text(pill.label, x + pillW / 2, pillY + 21, { weight: 'medium', size: 10, color: pill.solid ? INK : WHITE, align: 'center' })
  })
}

function systemPage(doc, d, p, images) {
  d.eyebrow('Your system', M, 58)
  d.text('Designed around your roof', M, 86, { weight: 'medium', size: 24 })

  // Landscape: picture on the left, specs on the right. Portrait: picture on top, specs below.
  const beside = images.layout && !portrait
  const right = beside ? 500 : M
  let specsTop = 140
  if (images.layout) {
    const ratio = images.layout.height / images.layout.width
    let w = portrait ? W - 2 * M : 420
    let h = w * ratio
    const maxH = portrait ? 300 : 360
    if (h > maxH) { h = maxH; w = h / ratio }
    doc.addImage(images.layout.dataUrl, formatOf(images.layout.dataUrl), M, 110, w, h, undefined, 'FAST')
    const roofs = p.performance.roofs.map((r) => r.name + ': ' + r.orientation + '° from south, ' + r.pitch + '° pitch').join('   ·   ')
    d.font('regular', 7.5)
    const caption = doc.splitTextToSize('Panel layout' + (roofs ? '   ·   ' + roofs : ''), w)
    d.text(caption, M, 110 + h + 16, { weight: 'regular', size: 7.5, color: GREY })
    if (portrait) specsTop = 110 + h + 16 + caption.length * 9 + 40
  }

  const specs = [
    has(p.system.kw) && [fmt(p.system.kw, 2), 'kWp', 'System size'],
    has(p.system.panelCount) && [String(p.system.panelCount), '', 'Solar panels'],
    has(p.system.panelWatts) && [String(p.system.panelWatts), 'W', 'Per panel'],
    has(p.system.inverterWatts) && [fmt(p.system.inverterWatts / 1000, 1), 'kW', 'Inverter output'],
    has(p.system.batteryKwh) && [fmt(p.system.batteryKwh, p.system.batteryKwh % 1 ? 1 : 0), 'kWh', 'Battery storage'],
    p.performance.roofs.length && [String(p.performance.roofs.length), '', p.performance.roofs.length === 1 ? 'Roof face' : 'Roof faces'],
  ].filter(Boolean).slice(0, 6)
  const perRow = beside ? 2 : portrait ? 3 : 4
  const colW = beside ? 150 : (W - 2 * M) / perRow
  const rowH = portrait ? 56 : 62
  specs.forEach(([value, unit, label], i) => {
    d.stat(value, unit, label, right + (i % perRow) * colW, specsTop + Math.floor(i / perRow) * rowH, { size: portrait ? 22 : 24 })
  })

  // The products: one list beside the picture, or a grid when there's room across the page.
  const listTop = specsTop + Math.ceil(specs.length / perRow) * rowH + 4
  const listRight = W - M
  const listCols = beside ? 1 : portrait ? 2 : 3
  const itemW = (listRight - right) / listCols
  d.hline(right, listRight, listTop)
  p.system.components.slice(0, beside ? 4 : listCols * 2).forEach((c, i) => {
    const x = right + (i % listCols) * itemW
    const y = listTop + 18 + Math.floor(i / listCols) * 62
    if (y > H - 80) return
    const image = images.products[c.type]
    const textX = image ? x + 58 : x
    const textW = x + itemW - textX - (listCols > 1 ? 14 : 0)
    if (image) doc.addImage(image.dataUrl, formatOf(image.dataUrl), x, y - 6, 46, 46, undefined, 'FAST')
    d.eyebrow(c.type, textX, y)
    const name = (c.count ? c.count + ' × ' : '') + c.name
    d.font('medium', 9.5)
    const nameLines = doc.splitTextToSize(name, textW)
    d.text(nameLines.slice(0, 2), textX, y + 13, { weight: 'medium', size: 9.5 })
    const specLine = c.specs.filter(([, v]) => v && !/not specified/i.test(v)).map(([l, v]) => l + ' ' + v).join('  ·  ')
    d.font('regular', 7.5)
    if (specLine) d.text(doc.splitTextToSize(specLine, textW).slice(0, 2), textX, y + 14 + Math.min(nameLines.length, 2) * 12, { weight: 'regular', size: 7.5, color: GREY })
  })
}

function energyPage(doc, d, p) {
  const e = p.energy
  const generation = p.performance.generation ?? e.generation
  d.eyebrow('Energy', M, 58)
  d.figure(fmt(generation), 'kWh', M, 112, { size: 50 })
  d.text('of clean electricity a year, estimated to the MCS standard' + (p.performance.zone ? ' (' + p.performance.zone + ')' : ''), M, 134, { weight: 'regular', size: 10.5, color: GREY })

  // Where the solar goes, and where the home's power comes from (left, or top in portrait).
  const barW = portrait ? W - 2 * M : 360
  let y = 186
  if (has(e.directUse, e.toGrid)) {
    d.text('Where your solar goes', M, y, { weight: 'medium', size: 10 })
    const parts = [{ value: e.directUse, color: SOLAR, label: 'Used at home' }, { value: e.toGrid, color: BLUE, label: 'Exported' }]
    splitBar(d, M, y + 10, barW, 12, parts)
    legend(d, M, y + 44, parts, e.directUse + e.toGrid)
    y += portrait ? 84 : 92
  }
  if (has(e.consumption, e.fromGrid)) {
    d.text('Where your home’s power comes from', M, y, { weight: 'medium', size: 10 })
    const parts = [
      { value: e.fromSolar ?? 0, color: SOLAR, label: 'Solar' },
      ...(e.fromBattery ? [{ value: e.fromBattery, color: GREEN, label: 'Battery' }] : []),
      { value: e.fromGrid, color: GRID, label: 'Grid' },
    ]
    splitBar(d, M, y + 10, barW, 12, parts)
    legend(d, M, y + 44, parts, e.consumption, parts.length > 2 ? 120 : 150)
    y += portrait ? 84 : 92
  }

  // Self-sufficiency and yearly use, big.
  const independence = has(e.consumption, e.fromSolar) ? percent(e.fromSolar + (e.fromBattery || 0), e.consumption) : p.performance.mcsIndependence
  const statsY = portrait ? y + 20 : Math.max(y + 16, 400)
  if (has(independence)) d.stat(String(independence), '%', 'Energy independence', M, statsY, { size: 30 })
  if (has(e.consumption)) d.stat(fmt(e.consumption), 'kWh', 'Your yearly electricity use', M + (portrait ? W / 2 - M : 170), statsY, { size: 30 })

  // Monthly profile and the roof faces (right, or below in portrait).
  const rx = portrait ? M : 470
  const rw = W - M - rx
  const chartTitleY = portrait ? statsY + 64 : 186
  d.text('Generation through the year', rx, chartTitleY, { weight: 'medium', size: 10 })
  const chartTop = chartTitleY + 14
  const chartH = portrait ? 110 : 120
  const barGap = 6
  const monthW = (rw - barGap * 11) / 12
  const max = Math.max(...MONTHLY_SHARE)
  MONTHLY_SHARE.forEach((share, i) => {
    const h = (share / max) * chartH
    const x = rx + i * (monthW + barGap)
    d.fill(SOLAR, x, chartTop + chartH - h, monthW, h, 0.35 + 0.65 * (share / max), 2)
    d.text(MONTHS[i][0], x + monthW / 2, chartTop + chartH + 12, { weight: 'regular', size: 7, color: MUTED, align: 'center' })
  })
  const peak = MONTHLY_SHARE.indexOf(max)
  d.text(fmt(generation * max) + ' kWh', rx + peak * (monthW + barGap) + monthW / 2, chartTop - 5, { weight: 'medium', size: 7.5, color: GREY, align: 'center' })
  d.text('Typical UK monthly profile applied to your yearly estimate.', rx, chartTop + chartH + 26, { weight: 'regular', size: 7, color: MUTED })

  if (p.performance.roofs.length) {
    let ty = portrait ? chartTop + chartH + 62 : 380
    // Columns spread across the table's width.
    const cols = [['Roof', 0], ['Facing', 0.19], ['Pitch', 0.45], ['Shade', 0.6], ['kWh/kWp', 0.77]].map(([label, at]) => [label, at * rw])
    cols.forEach(([label, dx]) => d.eyebrow(label, rx + dx, ty))
    d.hline(rx, W - M, ty + 7)
    for (const r of p.performance.roofs.slice(0, portrait ? 4 : 5)) {
      ty += 22
      const values = [r.name, r.orientation + '° from S', r.pitch + '°', r.shade != null ? fmt(r.shade, 2) : '--', r.kk != null ? fmt(r.kk) : '--']
      values.forEach((v, i) => d.text(v, rx + cols[i][1], ty, { weight: i ? 'regular' : 'medium', size: 9 }))
      d.hline(rx, W - M, ty + 8)
    }
  }

  d.text('Estimates follow the MCS method and are guidance for the first year, not a guarantee of performance.', M, H - 48, { weight: 'regular', size: 7, color: MUTED, maxWidth: W - 2 * M })
}

function savingsPage(doc, d, p) {
  const f = p.finance
  d.eyebrow('Savings', M, 58)
  d.figure(gbp(f.saving), '', M, 112, { size: 50 })
  d.text('estimated saving in your first year', M, 134, { weight: 'regular', size: 10.5, color: GREY })

  const last = p.cashflow[p.cashflow.length - 1]
  const tops = [
    has(f.paybackYears) && [fmt(f.paybackYears), f.paybackYears === 1 ? 'year' : 'years', 'Estimated payback'],
    last && [gbp(last.cumBenefit), '', (f.years || p.cashflow.length) + '-year benefit'],
    last && [gbp(last.cashflow), '', 'Net return after cost'],
  ].filter(Boolean)
  // Beside the big number in landscape; a row under it in portrait.
  if (portrait) tops.forEach(([v, u, l], i) => d.stat(v, u, l, M + i * ((W - 2 * M) / 3), 184, { size: 22 }))
  else tops.forEach(([v, u, l], i) => d.stat(v, u, l, W - M - 400 + i * 145, 104, { size: 22 }))

  // First-year bill before and after (left, or full width in portrait).
  const full = portrait ? W - 2 * M : 340
  let y = portrait ? 250 : 190
  d.text('Your first year', M, y, { weight: 'medium', size: 10 })
  if (has(f.before, f.after)) {
    const rows = [['Before solar', f.before, GRID], ['With solar', f.after, SOLAR]]
    rows.forEach(([label, value, color], i) => {
      const ry = y + 22 + i * 44
      d.text(label, M, ry, { weight: 'regular', size: 8.5, color: GREY })
      d.text(gbp(value), M + full, ry, { weight: 'medium', size: 9, align: 'right' })
      d.fill(SOFT, M, ry + 7, full, 12, 1, 6)
      d.fill(color, M, ry + 7, Math.max(12, (full * value) / Math.max(f.before, 1)), 12, 1, 6)
    })
    y += 112
  }
  const parts = [
    has(f.billBefore, f.billAfter) && ['Lower electricity bill', gbp(f.billBefore - f.billAfter)],
    has(f.exportIncome) && ['Paid for exported power', gbp(f.exportIncome)],
  ].filter(Boolean)
  parts.forEach(([label, value]) => {
    y += 22
    d.text(label, M, y, { weight: 'regular', size: 9, color: GREY })
    d.text(value, M + full, y, { weight: 'medium', size: 9, align: 'right' })
    d.hline(M, M + full, y + 8)
  })

  // Cumulative benefit against cost over the years (right, or below in portrait).
  if (p.cashflow.length > 1) {
    const cx = portrait ? M + 26 : 450
    const cw = W - M - cx
    const titleY = portrait ? y + 44 : 190
    const cy = titleY + 16
    const ch = portrait ? 150 : 200
    d.text('Your system over ' + p.cashflow.length + ' years', portrait ? M : cx, titleY, { weight: 'medium', size: 10 })
    // Four gridlines on a round step (1, 2, 2.5 or 5 x 10^n).
    const top = Math.max(...p.cashflow.map((r) => Math.max(r.cumBenefit, r.cumCost)), 1)
    const rough = top / 4
    const mag = 10 ** Math.floor(Math.log10(rough))
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= rough)
    const maxV = step * 4
    const px = (year) => cx + (year / p.cashflow.length) * cw
    const py = (v) => cy + ch - (v / maxV) * ch
    // Gridlines and labels.
    for (let i = 0; i <= 4; i++) {
      const v = (maxV / 4) * i
      d.hline(cx, cx + cw, py(v), [236, 236, 236], 0.5)
      d.text(v >= 1000 ? '£' + fmt(v / 1000, v % 1000 ? 1 : 0) + 'k' : '£' + fmt(v), cx - 6, py(v) + 2.5, { weight: 'regular', size: 6.5, color: MUTED, align: 'right' })
    }
    for (let year = 0; year <= p.cashflow.length; year += 5) d.text(String(year), px(year), cy + ch + 12, { weight: 'regular', size: 6.5, color: MUTED, align: 'center' })
    d.text('Years', cx + cw, cy + ch + 24, { weight: 'regular', size: 6.5, color: MUTED, align: 'right' })

    // Area under cumulative benefit.
    const pts = [[px(0), py(0)], ...p.cashflow.map((r) => [px(r.year), py(r.cumBenefit)])]
    d.opacity(0.16)
    doc.setFillColor(...SOLAR)
    const path = pts.slice(1).map(([x, yy], i) => [x - pts[i][0], yy - pts[i][1]])
    path.push([0, py(0) - pts[pts.length - 1][1]], [px(0) - pts[pts.length - 1][0], 0])
    doc.lines(path, pts[0][0], pts[0][1], [1, 1], 'F', true)
    d.opacity(1)
    doc.setDrawColor(...SOLAR)
    doc.setLineWidth(1.6)
    for (let i = 1; i < pts.length; i++) doc.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])

    // Cost line.
    const cost = p.cashflow[0].cumCost
    doc.setDrawColor(...INK)
    doc.setLineWidth(1)
    doc.line(px(0), py(cost), px(p.cashflow.length), py(cost))
    d.text('System cost ' + gbp(cost), px(p.cashflow.length), py(cost) - 5, { weight: 'medium', size: 7, color: INK, align: 'right' })

    // Payback point: where benefits first pass the cost.
    const i = p.cashflow.findIndex((r) => r.cashflow >= 0)
    if (i >= 0) {
      const prev = i ? p.cashflow[i - 1] : { year: 0, cashflow: -cost }
      const r = p.cashflow[i]
      const t = prev.cashflow === r.cashflow ? 0 : -prev.cashflow / (r.cashflow - prev.cashflow)
      const year = prev.year + t * (r.year - prev.year)
      const x = px(year)
      doc.setFillColor(...BLUE)
      doc.circle(x, py(cost), 3.5, 'F')
      d.text('Paid back', x + 6, py(cost) + 14, { weight: 'medium', size: 7, color: BLUE })
    }
    d.fill(SOLAR, cx, cy + ch + 34, 14, 3)
    d.text('Cumulative benefit (discounted)', cx + 20, cy + ch + 37, { weight: 'regular', size: 7, color: GREY })
  }

  // Assumptions strip.
  const items = [
    f.previousTariff && ['Current import tariff', f.previousTariff.rate + 'p/kWh', f.previousTariff.name],
    f.futureTariff && ['Future import tariff', f.futureTariff.rate + 'p/kWh', f.futureTariff.name],
    f.exportTariff && ['Export tariff', f.exportTariff.rate + 'p/kWh', f.exportTariff.name],
    has(f.inflation) && ['Inflation', f.inflation + '%', 'per year'],
    has(f.degradation) && ['Panel degradation', f.degradation + '%', 'per year'],
    has(f.discount) && ['Discount rate', f.discount + '%', 'for today’s money'],
  ].filter(Boolean)
  if (items.length) {
    // One row in landscape; rows of three in portrait.
    const perRow = portrait ? 3 : items.length
    const top = portrait ? H - 60 - Math.ceil(items.length / perRow) * 54 : 462
    d.hline(M, W - M, top - 14)
    d.eyebrow('Assumptions', M, top)
    const colW = (W - 2 * M) / perRow
    items.forEach(([label, value, note], i) => {
      const x = M + (i % perRow) * colW
      const ry = top + Math.floor(i / perRow) * 54
      d.text(value, x, ry + 22, { weight: 'medium', size: 11 })
      d.text(label, x, ry + 35, { weight: 'regular', size: 7.5, color: GREY })
      d.font('regular', 6.5)
      d.text(doc.splitTextToSize(note, colW - 10).slice(0, 2), x, ry + 46, { weight: 'regular', size: 6.5, color: MUTED })
    })
  }
}

function impactPage(doc, d, p, images) {
  const e = p.environment
  if (images.aerial) {
    coverImage(doc, images.aerial, 0, 0, W, H)
    d.fill(INK, 0, 0, W, H, 0.88)
  } else d.fill(INK, 0, 0, W, H)
  const soft = [170, 173, 180]
  d.eyebrow('Impact', M, 58, soft)
  d.figure(fmt(e.totalKg), 'kg', M, 140, { size: 72, color: WHITE })
  d.text('of CO2 kept out of the air every year', M, 168, { weight: 'light', size: 14, color: WHITE })

  const cards = [
    has(e.carMiles) && [fmt(e.carMiles), 'miles', 'of driving in an average diesel car'],
    has(e.trees) && [fmt(e.trees), 'trees', 'absorbing CO2 for a whole year'],
    has(e.exportedKwh) && [fmt(e.exportedKwh), 'kWh', 'of clean power shared with the grid'],
  ].filter(Boolean)
  d.text('That’s the same as', M, 250, { weight: 'medium', size: 10, color: soft })
  // Three cards across in landscape; stacked full width in portrait.
  const cardW = portrait ? W - 2 * M : 220
  const cardH = portrait ? 86 : 112
  cards.forEach(([v, u, l], i) => {
    const x = portrait ? M : M + i * 240
    const top = portrait ? 266 + i * (cardH + 14) : 266
    d.fill(WHITE, x, top, cardW, cardH, 0.06, 8)
    d.figure(v, u, x + 18, top + (portrait ? 42 : 50), { size: 30, color: WHITE })
    d.text(l, x + 18, top + (portrait ? 64 : 74), { weight: 'regular', size: 9, color: soft, maxWidth: cardW - 30 })
  })

  if (has(e.currentKg)) {
    const y = portrait ? 266 + cards.length * (cardH + 14) + 40 : 432
    d.text('Your electricity today produces ' + fmt(e.currentKg) + ' kg of CO2 a year.', M, y, { weight: 'regular', size: 9.5, color: WHITE })
    const parts = [
      has(e.solarKg) && 'Using your own solar saves ' + fmt(e.solarKg) + ' kg' + (has(e.solarPercent) ? ' (' + e.solarPercent + '% of your use)' : ''),
      has(e.exportedKg) && 'exporting the rest saves another ' + fmt(e.exportedKg) + ' kg',
    ].filter(Boolean)
    d.font('regular', 9.5)
    if (parts.length) d.text(doc.splitTextToSize(parts.join('; ') + '.', W - 2 * M), M, y + 15, { weight: 'regular', size: 9.5, color: soft })
  }
  d.font('regular', 7)
  d.text(doc.splitTextToSize('Car miles use UK government conversion factors for an average diesel car; trees absorb about 22 kg of CO2 a year each. Estimates only.', W - 2 * M),
    M, H - 52, { weight: 'regular', size: 7, color: [120, 123, 130] })
}

async function quotePage(doc, d, p, o) {
  const autoTable = (await import('jspdf-autotable')).default
  const q = p.quote
  d.eyebrow('Your quote', M, 58)
  d.text('Order summary', M, 86, { weight: 'medium', size: 24 })

  const logo = await loadImage('/logo-quote.png')
  if (logo) {
    const lh = 34
    doc.addImage(logo.dataUrl, 'PNG', W - M - (lh * logo.width) / logo.height, 52, (lh * logo.width) / logo.height, lh)
  }

  // Who it's for and the quote details.
  const name = o.customerName || p.customer.name
  const address = o.address ? [o.address] : p.customer.address
  d.eyebrow('Prepared for', M, 120)
  if (name) d.text(name, M, 136, { weight: 'medium', size: 10.5 })
  d.text(address, M, 150, { weight: 'regular', size: 9, color: GREY })
  const details = [
    q.reference && ['Reference', q.reference],
    q.date && ['Date', q.date],
    (o.preparedBy || q.by) && ['Prepared by', o.preparedBy || q.by],
    p.validDays && ['Valid for', p.validDays + ' days'],
  ].filter(Boolean)
  // Beside the customer in landscape; a row underneath in portrait.
  const detailsY = portrait ? 120 + 30 + address.length * 11 + 14 : 120
  details.forEach(([label, value], i) => {
    const x = portrait ? M + i * ((W - 2 * M) / 4) : 330 + i * 120
    d.eyebrow(label, x, detailsY)
    d.text(value, x, detailsY + 16, { weight: 'medium', size: 10 })
  })

  // Line items, grouped by section when the quote has more than one.
  const sections = new Set(q.items.map((item) => item.section).filter(Boolean))
  const body = []
  let lastSection = null
  for (const item of q.items) {
    if (sections.size > 1 && item.section !== lastSection) {
      body.push([{ content: (item.section || '').toUpperCase(), colSpan: 2, styles: { font: 'WP-medium', fontStyle: 'normal', fontSize: 7, textColor: MUTED, cellPadding: { top: 12, bottom: 4, left: 0, right: 0 } } }])
      lastSection = item.section
    }
    body.push([item.description, item.price == null ? '' : gbp(item.price, 2)])
  }
  const tableTop = portrait ? detailsY + 50 : 182
  autoTable(doc, {
    startY: tableTop,
    margin: { left: M, right: M, top: 60, bottom: 60 },
    head: [['DESCRIPTION', 'PRICE']],
    body,
    theme: 'plain',
    styles: { font: 'WP-regular', fontStyle: 'normal', fontSize: 9, textColor: INK, cellPadding: { top: 7, bottom: 7, left: 0, right: 0 }, lineColor: LINE, lineWidth: { bottom: 0.6 } },
    headStyles: { font: 'WP-medium', fontStyle: 'normal', fontSize: 7, textColor: MUTED, cellPadding: { top: 0, bottom: 6, left: 0, right: 0 } },
    columnStyles: { 1: { halign: 'right', cellWidth: 110, font: 'WP-medium', fontStyle: 'normal' } },
    didParseCell: (data) => { if (data.section === 'head' && data.column.index === 1) data.cell.styles.halign = 'right' },
  })

  // Totals.
  let y = (doc.lastAutoTable?.finalY || tableTop) + 24
  const rows = [
    ...(q.adjustments || []).map((a) => [a.label, gbp(a.amount, 2)]),
    has(q.net) && ['Total before VAT', gbp(q.net, 2)],
    has(q.vat) && ['VAT' + (has(q.vatRate) ? ' at ' + q.vatRate + '%' : ''), gbp(q.vat, 2)],
  ].filter(Boolean)
  if (y + rows.length * 18 + 140 > H - 50) { doc.addPage(); y = 70 }
  const blockY = y
  const tx = W - M - (portrait ? 230 : 260)
  rows.forEach(([label, value]) => {
    d.text(label, tx, y, { weight: 'regular', size: 9, color: GREY })
    d.text(value, W - M, y, { weight: 'medium', size: 9, align: 'right' })
    y += 18
  })
  if (has(q.total)) {
    d.hline(tx, W - M, y - 6, INK, 0.8)
    d.text('Total including VAT', tx, y + 16, { weight: 'medium', size: 11 })
    d.figure(gbp(q.total, 2), '', W - M, y + 18, { size: 22, weight: 'medium', align: 'right' })
  }

  // Payment and acceptance, on the left beside the totals.
  const ly = blockY
  const pay = p.payment
  if (pay?.option) {
    d.eyebrow('Payment', M, ly)
    d.text(pay.option, M, ly + 15, { weight: 'medium', size: 10 })
    d.font('regular', 8.5)
    let py = ly + 29
    pay.stages.slice(0, 3).forEach((s) => {
      const lines = doc.splitTextToSize(gbp(s.amount, 2) + (s.label ? '  ' + s.label.toLowerCase() : ''), tx - M - 24)
      d.text(lines, M, py, { weight: 'regular', size: 8.5, color: GREY })
      py += lines.length * 11 + 2
    })
  }

  // Signature lines.
  const sy = Math.max(y + 56, ly + 90)
  const sigY = sy > H - 90 ? (doc.addPage(), 120) : sy
  d.eyebrow('Accept your quote', M, sigY - 30)
  d.font('regular', 7.5)
  d.text(doc.splitTextToSize('By signing you accept the total and payment terms above and our terms and conditions. Generation and savings are estimates.', W - 2 * M),
    M, sigY - 16, { weight: 'regular', size: 7.5, color: GREY })
  // Signature, name and date share the width: 38%, 38%, 24%.
  const usable = Math.min(W - 2 * M, 600)
  const sigCols = [['Customer signature', 0.38], ['Customer name', 0.38], ['Date', 0.24]]
  let sx = M
  sigCols.forEach(([label, share]) => {
    const w = usable * share
    d.hline(sx, sx + w - 20, sigY + 26, INK, 0.6)
    d.text(label, sx, sigY + 38, { weight: 'regular', size: 7.5, color: GREY })
    sx += w
  })

  d.font('regular', 7)
  d.text(doc.splitTextToSize([COMPANY.name, ...COMPANY.addressLines].join('  ·  ') + '  ·  ' + [COMPANY.phone, COMPANY.email, COMPANY.website].filter(Boolean).join('  ·  '), W - 2 * M),
    M, H - 52, { weight: 'regular', size: 7, color: MUTED })
}

// --- Export ------------------------------------------------------------------------

/**
 * Builds and downloads the modern proposal.
 *   proposal:  readProposal() output
 *   images:    { aerial, layout, products } from parseEasyPvProposal()
 *   overrides: { customerName, address, preparedBy } typed in before export
 *   orientation: 'landscape' (default) or 'portrait'
 *   download:  false to just return the jsPDF document
 */
export async function exportModernProposal({ proposal: p, images = {}, overrides = {}, orientation = 'landscape', download = true }) {
  const [{ jsPDF }, fonts] = await Promise.all([import('jspdf'), loadFonts()])
  portrait = orientation === 'portrait'
  W = portrait ? A4_SHORT : A4_LONG
  H = portrait ? A4_LONG : A4_SHORT
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: portrait ? 'portrait' : 'landscape' })
  for (const [weight, file, data] of fonts) {
    doc.addFileToVFS(file + '.ttf', data)
    doc.addFont(file + '.ttf', 'WP-' + weight, 'normal')
  }
  const d = make(doc)
  const pics = { aerial: images.aerial || null, layout: images.layout || null, products: images.products || {}, cover: null }
  if (pics.aerial) pics.cover = await shadeCover(pics.aerial)
  const o = { ...overrides, customerName: overrides.customerName || p.customer.name }

  // Only the pages the PDF had figures for.
  const pages = [
    { draw: () => coverPage(doc, d, p, pics, o), cover: true },
    (has(p.system.kw) || p.system.components.length) && { draw: () => systemPage(doc, d, p, pics) },
    has(p.performance.generation ?? p.energy.generation) && { draw: () => energyPage(doc, d, p) },
    has(p.finance.saving) && { draw: () => savingsPage(doc, d, p) },
    has(p.environment.totalKg) && { draw: () => impactPage(doc, d, p, pics), dark: true },
    (has(p.quote.total) || p.quote.items.length) && { draw: () => quotePage(doc, d, p, o) },
  ].filter(Boolean)

  for (let i = 0; i < pages.length; i++) {
    if (i) doc.addPage()
    await pages[i].draw()
  }
  // Footers last, so pages added by a long quote get one too.
  const total = doc.getNumberOfPages()
  for (let n = 2; n <= total; n++) {
    doc.setPage(n)
    footer(doc, d, n, total, o.customerName, pages[n - 1]?.dark)
  }

  const who = (o.customerName || 'customer').replace(/[^\w\s-]/g, '').trim()
  if (download) doc.save('Solar proposal - ' + who + (portrait ? ' (portrait)' : '') + '.pdf')
  return doc
}
