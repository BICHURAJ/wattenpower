// Reads a customer proposal PDF made by Easy-PV: its figures (customer,
// system, generation, savings, quote, cash flow...) and its pictures (the
// satellite view with the panel layout, and the product photos), so
// modernProposal.js can lay it out again in our own style.
//
// Easy-PV has used two layouts (a 10-page one with a cover letter, and a
// 9-page one), so fields are found by their wording, not their page. Every
// field is optional: whatever isn't found is simply left out of the new PDF.

// --- Text -------------------------------------------------------------------

/** pdf.js text items -> lines, each a list of its non-blank text runs ("cells"). */
export function linesFromItems(items) {
  const lines = []
  let cells = []
  for (const item of items) {
    const text = (item.str || '').trim()
    if (text) cells.push(text)
    if (item.hasEOL) { if (cells.length) lines.push(cells); cells = [] }
  }
  if (cells.length) lines.push(cells)
  return lines
}

/** The first number in some text ("£1,549.80", "6000 watts", "-£688"), or null. */
const num = (value) => {
  if (value == null) return null
  const m = String(value).replace(/,/g, '').match(/(-)?£?\s*(\d*\.?\d+)/)
  return m ? Number((m[1] || '') + m[2]) : null
}

/** Group 1 (or the groups listed) of the first match, as numbers or text. */
function grab(text, regex, ...groups) {
  const m = text.match(regex)
  if (!m) return null
  if (!groups.length) return m[1]
  return groups.map((g) => m[g])
}

const lineText = (cells) => cells.join(' ')

/** The line index whose first cell is `label` (exactly, or by regex), from `start`. */
const findLine = (lines, label, start = 0) => {
  for (let i = start; i < lines.length; i++) {
    const first = lines[i][0]
    if (label instanceof RegExp ? label.test(lineText(lines[i])) : first === label) return i
  }
  return -1
}

const COMPONENT_HEADING = /^([A-Z][A-Za-z ]{2,30}): (.+)$/

/** The page (its lines) that has `title` as a line of its own. */
const pageWith = (pages, title) => pages.find((lines) => lines.some((cells) => cells[0] === title)) || []

/**
 * The products on the System Overview page: { type, name, count, description,
 * specs: [[label, value]] }. Each starts with a heading such as "Inverter: ...",
 * sometimes with its quantity ("× 14") beside it or on the next line.
 */
function readComponents(lines) {
  const components = []
  let current = null
  for (const cells of lines) {
    const text = lineText(cells)
    const heading = cells[0].match(COMPONENT_HEADING)
    const qtyBeside = cells.length === 2 && /^× \d+$/.test(cells[1])
    if (heading && (cells.length === 1 || qtyBeside)) {
      current = { type: heading[1], name: heading[2], count: qtyBeside ? num(cells[1]) : null, description: '', specs: [] }
      components.push(current)
      continue
    }
    if (!current) continue
    // The name wraps onto a second line ending "× 14" (the quantity).
    const qty = text.match(/^(.*?)\s*× (\d+)$/)
    if (!current.description && !current.specs.length && (qty || /^\(/.test(text))) {
      if (qty) { current.name += qty[1] ? ' ' + qty[1] : ''; current.count = Number(qty[2]) } else current.name += ' ' + text
      continue
    }
    if (cells.length === 2) { current.specs.push([cells[0], cells[1]]); continue }
    // A lone short label (e.g. "Model") has no value -- skip it.
    if (cells.length === 1 && text.split(' ').length <= 2 && !/[.,%]/.test(text)) continue
    current.description = (current.description ? current.description + ' ' : '') + text
  }
  for (const c of components) {
    c.name = c.name.replace(/\s+/g, ' ').trim()
    c.description = c.description.replace(/(\w)- (\w)/g, '$1-$2').trim()
  }
  return components
}

/** Quote lines between the table header and "System cost". */
function readQuoteItems(lines) {
  const start = findLine(lines, /Description of goods and services/)
  if (start < 0) return []
  const items = []
  let section = null
  let sectionItems = 0
  let pending = []
  for (let i = start + 1; i < lines.length; i++) {
    const cells = lines[i]
    if (/^(System cost|Total before VAT|Total including VAT)$/.test(cells[0])) break
    const price = /^-?£[\d,.]+$/.test(cells[0]) && cells.length >= 2 ? num(cells[0].replace('-£', '-')) : null
    if (price !== null) {
      // Easy-PV names inverters "... Inverter inverter".
      const description = cells.slice(1).join(' ').replace(/\b(inverter) inverter\b/i, '$1')
      if (/total$/i.test(description)) {
        // A section with one summary description: the description has no price of its own.
        if (pending.length && !sectionItems) items.push({ section, description: pending.join(' '), price })
        pending = []
        section = null
        sectionItems = 0
      } else {
        items.push({ section, description, price })
        sectionItems++
        pending = []
      }
      continue
    }
    const text = lineText(cells)
    if (section === null && !pending.length && /^[A-Z][A-Za-z &]{1,24}$/.test(text)) { section = text; continue }
    pending.push(text)
  }
  if (pending.length && !items.length) items.push({ section, description: pending.join(' '), price: null })
  return items
}

/** "Payment Stages": amount lines, each followed by what it is for. */
function readPayment(lines) {
  const order = findLine(lines, 'Order form')
  if (order < 0) return null
  const option = lines[order + 1] ? lineText(lines[order + 1]) : null
  const stages = []
  const start = findLine(lines, 'Payment Stages', order)
  if (start >= 0) {
    for (let i = start + 1; i < lines.length; i++) {
      const text = lineText(lines[i])
      if (/^\d+\. /.test(text) || /Read and sign/i.test(text)) break
      if (/^£[\d,.]+$/.test(text)) stages.push({ amount: num(text), label: '' })
      else if (stages.length) stages[stages.length - 1].label = (stages[stages.length - 1].label + ' ' + text).trim()
    }
  }
  return { option, stages }
}

/** The 25-year cash-flow table: rows of year + six money columns. */
function readCashflow(lines) {
  const rows = []
  for (const cells of lines) {
    if (cells.length !== 7 || !/^\d{1,2}$/.test(cells[0])) continue
    if (!cells.slice(1).every((c) => /^-?£[\d,]+$/.test(c))) continue
    const v = cells.slice(1).map((c) => num(c.replace('-£', '-')))
    rows.push({ year: Number(cells[0]), running: v[0], yearlyCost: v[1], cumCost: v[2], yearlyBenefit: v[3], cumBenefit: v[4], cashflow: v[5] })
  }
  return rows
}

/** The customer and address, from "This proposal is for:" or else the quote header. */
function readCustomer(lines) {
  const forAt = findLine(lines, 'This proposal is for:')
  if (forAt >= 0) {
    const name = lines[forAt + 1] ? lineText(lines[forAt + 1]) : null
    const address = []
    for (let i = forAt + 2; i < lines.length && lines[i][0] !== 'Prepared' && address.length < 6; i++) address.push(lineText(lines[i]))
    return { name, address: joinAddress(address) }
  }
  const refAt = lines.findIndex((cells) => cells.includes('Quote reference:'))
  if (refAt >= 0) {
    const name = lines[refAt][0] === 'Quote reference:' ? null : lines[refAt][0]
    const address = []
    for (let i = refAt + 1; i < lines.length && /^Quote (date|by):$/.test(lines[i][1] || ''); i++) address.push(lines[i][0])
    return { name, address: joinAddress(address) }
  }
  return { name: null, address: [] }
}

/** Address lines as printed, with the postcode on its own line. */
function joinAddress(parts) {
  const text = parts.join(' ').replace(/\s+/g, ' ').trim()
  const postcode = text.match(/\b([A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2})$/)
  if (!postcode) return text ? [text] : []
  const street = text.slice(0, postcode.index).trim().replace(/,$/, '')
  return [street, postcode[1]].filter(Boolean)
}

/**
 * Every figure the proposal states, from its text. `pages` is a list of pages,
 * each a list of lines (see linesFromItems). Missing fields are null/empty.
 */
export function readProposal(pages) {
  const lines = pages.flat()
  const flat = lines.map(lineText).join(' ').replace(/\s+/g, ' ').replace(/CO ?[₂2]/g, 'CO2')
  const n = (regex) => num(grab(flat, regex))

  const components = readComponents(pageWith(pages, 'System Overview'))
  const component = (type) => components.find((c) => new RegExp(type, 'i').test(c.type))
  const spec = (c, label) => c?.specs.find(([l]) => l.toLowerCase() === label.toLowerCase())?.[1] ?? null

  const panelsSentence = grab(flat, /comprises (\d+) (.+?) solar panels/, 1, 2)
  const inverterSentence = grab(flat, /connected to (\d+) (.+?) inverter[ ,]/, 1, 2)
  const panels = component('panel')
  const inverter = component('inverter')
  const battery = component('batter')
  const roofs = [...flat.matchAll(/Roof (\d+) Orientation: (-?\d+)° Pitch: (\d+)°/g)].map((m) => ({ name: 'Roof ' + m[1], orientation: Number(m[2]), pitch: Number(m[3]) }))
  const sunpaths = [...flat.matchAll(/Shade factor: ([\d.]+) Kk: (\d+)/g)]
  roofs.forEach((roof, i) => { if (sunpaths[i]) { roof.shade = Number(sunpaths[i][1]); roof.kk = Number(sunpaths[i][2]) } })

  const firstYear = grab(flat, /Your first year £([\d,]+) Before .+? £([\d,]+) With .+? save £([\d,]+)/, 1, 2, 3)
  const tariff = (label) => {
    const m = grab(flat, new RegExp(label + ' tariff: (.+?) ([\\d.]+) p/kWh'), 1, 2)
    return m ? { name: m[0], rate: Number(m[1]) } : null
  }
  const vat = grab(flat, /VAT at ([\d.]+)% £([\d,.]+)/, 1, 2)
  const solarShare = grab(flat, /(\d+)% will be supplied by solar, saving ([\d,]+) kg/, 1, 2)
  const exported = grab(flat, /([\d,]+) kWh will be exported, saving ([\d,]+) kg/, 1, 2)
  const quoteByLine = lines.find((cells) => cells.includes('Quote by:'))

  // Extra lines between "System cost" and "Total before VAT" (discounts, fees).
  const adjustments = []
  const costAt = findLine(lines, 'System cost')
  if (costAt >= 0) {
    for (let i = costAt + 1; i < lines.length && lines[i][0] !== 'Total before VAT'; i++) {
      const [label, value] = lines[i]
      if (value && /£/.test(value)) adjustments.push({ label, amount: num(value.replace('-£', '-')) })
    }
  }

  const cashflow = readCashflow(lines)

  return {
    customer: readCustomer(lines),
    preparedOn: grab(flat, /Prepared (\w+ \d{1,2}, \d{4})/),
    validDays: n(/Valid for (\d+) days/) ?? n(/Quote validity: (\d+) days/),
    system: {
      kw: n(/([\d.]+) ?kW PV System/) ?? n(/capacity of PV system – kWp \(stc\) ([\d.]+)/),
      panelCount: num(panelsSentence?.[0]) ?? panels?.count ?? null,
      panelModel: panelsSentence?.[1] ?? panels?.name ?? null,
      panelWatts: num(spec(panels, 'Power')) ?? n(/(\d{3}) ?W(?:att)? panels/),
      inverterCount: num(inverterSentence?.[0]),
      inverterModel: inverterSentence?.[1] ?? inverter?.name ?? null,
      inverterWatts: num(spec(inverter, 'AC Power')),
      batteryKwh: n(/([\d.]+) kWh battery storage/) ?? (battery ? num(spec(battery, 'Capacity')) : null),
      components,
    },
    performance: {
      generation: n(/generate ([\d,]+) kWh per year/) ?? n(/([\d,]+) kWh\/yr/),
      zone: grab(flat, /Postcode region (Zone \w+)/),
      roofs,
      occupancy: grab(flat, /Assumed occupancy archetype (.+?) Assumed annual/),
      mcsConsumption: n(/Assumed annual electricity consumption ([\d,]+) ?kWh/),
      mcsSelfConsumption: n(/self-consumption \(PV only\) ([\d,]+) ?kWh/),
      mcsIndependence: n(/self-sufficiency \(PV only\) (\d+)%/),
    },
    energy: {
      generation: n(/Annual Generation ([\d,]+) kWh/),
      directUse: n(/Direct use ([\d,]+) kWh/),
      toGrid: n(/To grid ([\d,]+) kWh/),
      consumption: n(/Annual Consumption ([\d,]+) kWh/) ?? n(/electricity usage of ([\d,]+) kWh/),
      fromSolar: n(/From solar ([\d,]+) kWh/),
      fromBattery: n(/From battery ([\d,]+) kWh/),
      fromGrid: n(/From grid ([\d,]+) kWh/),
    },
    finance: {
      before: num(firstYear?.[0]),
      after: num(firstYear?.[1]),
      saving: num(firstYear?.[2]) ?? n(/first year savings £([\d,]+)/),
      billBefore: n(/bill to fall from £([\d,]+)/),
      billAfter: n(/bill to fall from £[\d,]+ to £([\d,]+)/),
      exportIncome: n(/earn £([\d,]+) from exported/),
      paybackYears: n(/Estimated payback ([\d.]+) years?/) ?? n(/payback ([\d.]+) years?/),
      previousTariff: tariff('Previous import'),
      futureTariff: tariff('Future import'),
      exportTariff: tariff('Future export'),
      years: n(/Projection length (\d+) years/),
      degradation: n(/Degradation Rate ([\d.]+)%/),
      inflation: n(/Inflation rate ([\d.]+)%/),
      discount: n(/Discount Rate ([\d.]+)%/),
    },
    environment: {
      currentKg: n(/supply produces ([\d,]+) kg/),
      solarPercent: num(solarShare?.[0]),
      solarKg: num(solarShare?.[1]),
      exportedKwh: num(exported?.[0]),
      exportedKg: num(exported?.[1]),
      totalKg: n(/Total savings ([\d,]+) kg/) ?? n(/Annual CO2 savings of ([\d,]+) kg/) ?? n(/save ([\d,]+) kg CO2/),
      carMiles: n(/car ride of ([\d,]+) miles/),
      trees: n(/absorbed by ([\d,]+) trees/),
    },
    quote: {
      reference: grab(flat, /Quote reference: (\S+)/),
      date: grab(flat, /Quote date: (\S+)/),
      by: quoteByLine ? quoteByLine[quoteByLine.indexOf('Quote by:') + 1] || null : null,
      items: readQuoteItems(lines),
      systemCost: n(/System cost £([\d,.]+)/),
      adjustments,
      net: n(/Total before VAT £([\d,.]+)/),
      vatRate: num(vat?.[0]),
      vat: num(vat?.[1]),
      total: n(/Total including VAT £([\d,.]+)/) ?? n(/£([\d,.]+) inc VAT/),
    },
    payment: readPayment(lines),
    cashflow,
  }
}

/** What's missing that the customer would notice, for a warning before downloading. */
export function missingSections(p) {
  const missing = []
  if (!p.customer.name) missing.push('customer name')
  if (!p.system.kw) missing.push('system size')
  if (!p.performance.generation) missing.push('generation estimate')
  if (p.finance.saving == null) missing.push('savings')
  if (p.quote.total == null) missing.push('quote total')
  return missing
}

// --- PDF (browser) -------------------------------------------------------------

let pdfjsPromise = null
/** pdf.js, with its worker bundled by Vite (as a .js file, so any web server serves it correctly). */
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?worker')])
      .then(([pdfjs, { default: PdfWorker }]) => {
        pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker()
        return pdfjs
      })
      .catch((err) => { pdfjsPromise = null; throw err })
  }
  return pdfjsPromise
}

const multiply = (a, b) => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
]
/** [x0, y0, x1, y1] of a rectangle after a transform. */
function transformBox(m, x0, y0, x1, y1) {
  const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]])
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
const intersect = (a, b) => (!a ? b : !b ? a : [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])])

/**
 * Each image drawn on the page: its name and the part of the page where it
 * actually shows (the satellite photo is drawn larger than its frame and
 * clipped), in PDF points with y going up.
 */
function placedImages(ops, OPS) {
  let state = { ctm: [1, 0, 0, 1, 0, 0], clip: null }
  const stack = []
  let lastPath = null
  const found = []
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i]
    if (fn === OPS.save) stack.push({ ...state })
    else if (fn === OPS.restore) state = stack.pop() || state
    else if (fn === OPS.transform) state.ctm = multiply(state.ctm, args)
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push({ ...state })
      if (args?.[0]) state.ctm = multiply(state.ctm, args[0])
      if (args?.[1]) state.clip = intersect(state.clip, transformBox(state.ctm, ...args[1]))
    } else if (fn === OPS.paintFormXObjectEnd) state = stack.pop() || state
    else if (fn === OPS.constructPath) lastPath = args?.[2] ? transformBox(state.ctm, ...args[2]) : null
    else if (fn === OPS.clip || fn === OPS.eoClip) { if (lastPath) state.clip = intersect(state.clip, lastPath) }
    else if (fn === OPS.paintImageXObject) {
      const drawn = transformBox(state.ctm, 0, 0, 1, 1)
      const visible = intersect(drawn, state.clip)
      if (visible[2] - visible[0] > 4 && visible[3] - visible[1] > 4) found.push({ name: args[0], drawn, visible })
    }
  })
  return found
}

/** A pdf.js image object as a JPEG data URL (white behind any transparency). */
function imageObjectToDataUrl(img, quality = 0.9) {
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0)
  else if (img.data) {
    const rgba = new Uint8ClampedArray(img.width * img.height * 4)
    if (img.kind === 3) rgba.set(img.data)
    else if (img.kind === 2) {
      for (let p = 0, q = 0; p < img.width * img.height; p++, q += 3) {
        rgba[p * 4] = img.data[q]; rgba[p * 4 + 1] = img.data[q + 1]; rgba[p * 4 + 2] = img.data[q + 2]; rgba[p * 4 + 3] = 255
      }
    } else return null
    const tmp = document.createElement('canvas')
    tmp.width = img.width
    tmp.height = img.height
    tmp.getContext('2d').putImageData(new ImageData(rgba, img.width, img.height), 0, 0)
    ctx.drawImage(tmp, 0, 0)
  } else return null
  return { dataUrl: canvas.toDataURL('image/jpeg', quality), width: img.width, height: img.height }
}

const getObject = (page, name) => new Promise((resolve) => {
  try { page.objs.get(name, resolve) } catch { resolve(null) }
})

/** The page drawn at `scale`, cropped to a PDF-point box: what the reader actually sees there. */
async function renderCrop(page, box, scale = 4) {
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
  const [x0, y0, x1, y1] = viewport.convertToViewportRectangle(box)
  const left = Math.max(0, Math.round(Math.min(x0, x1)))
  const top = Math.max(0, Math.round(Math.min(y0, y1)))
  const width = Math.min(canvas.width - left, Math.round(Math.abs(x1 - x0)))
  const height = Math.min(canvas.height - top, Math.round(Math.abs(y1 - y0)))
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  out.getContext('2d').drawImage(canvas, left, top, width, height, 0, 0, width, height)
  return { dataUrl: out.toDataURL('image/jpeg', 0.92), width, height }
}

/**
 * Reads an Easy-PV proposal PDF (ArrayBuffer). Resolves to
 * { proposal, images: { aerial, layout, products: { [type]: image } }, missing }.
 */
export async function parseEasyPvProposal(buffer) {
  const pdfjs = await loadPdfjs()
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise
  const pages = []
  const images = { aerial: null, layout: null, products: {} }

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p)
    const content = await page.getTextContent()
    const lines = linesFromItems(content.items)
    pages.push(lines)

    if (images.layout || !lines.some((cells) => cells[0] === 'System Overview')) continue
    // The System Overview page: the satellite photo (biggest image) and a photo beside each product.
    const ops = await page.getOperatorList()
    const placed = placedImages(ops, pdfjs.OPS)
    if (!placed.length) continue
    const area = (b) => (b[2] - b[0]) * (b[3] - b[1])
    const [satellite, ...others] = [...placed].sort((a, b) => area(b.drawn) - area(a.drawn))
    try {
      images.layout = await renderCrop(page, satellite.visible)
      const raw = await getObject(page, satellite.name)
      if (raw) images.aerial = imageObjectToDataUrl(raw, 0.88)
    } catch { /* pictures are a bonus: carry on without */ }

    // Match each product photo to the heading on the same row ("Inverter: ...").
    const headings = content.items
      .map((item) => ({ text: item.str.trim(), y: item.transform[5] }))
      .filter((h) => /^[A-Z][A-Za-z ]{2,30}: \S/.test(h.text))
    for (const image of others) {
      const [, y0, , y1] = image.visible
      const heading = headings.find((h) => h.y >= y0 - 4 && h.y <= y1 + 4)
      if (!heading) continue
      const type = heading.text.split(':')[0]
      if (images.products[type]) continue
      const raw = await getObject(page, image.name)
      const picture = raw && imageObjectToDataUrl(raw)
      if (picture) images.products[type] = picture
    }
  }

  const proposal = readProposal(pages)
  return { proposal, images, missing: missingSections(proposal) }
}
