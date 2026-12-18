import { readFileSync } from 'node:fs'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'

// Works orders: what's on the form, how a draft is filled in from the job, and
// the Word document that goes to the subcontractor. The web app draws its form
// from SECTIONS (GET /api/works-orders/config), so fields are only listed here.
//
// There are two kinds (TYPES): an installation works order, to a subcontractor
// doing the installation, and a scaffolding one, to a scaffolder. Each document
// is its template in docs/ with {{field}} markers in its empty cells and
// {{x:field=value}} for its tick boxes (server/src/templates/works-order.docx and
// scaffolding-works-order.docx). To change the wording or layout, edit those
// files in Word and keep the markers.

const YES_NO = { yes: 'Yes', no: 'No' }
const BY = { wp: 'Watten Power', sub: 'Subcontractor' }

export const ITEMS = { panels: 'Solar PV panels', inverter: 'Inverter', battery: 'Battery', mounting: 'Mounting system', isolators: 'Isolators / protection', other: 'Other' }

/** Section 1, the same on every kind of works order. */
const DETAILS = {
  title: 'Works Order details',
  fields: [
    // `shown`: set by the app, but printed on the signing page too (printedSections).
    { key: 'orderNo', label: 'Works Order No.', auto: true, shown: true }, { key: 'dateIssued', label: 'Date issued', type: 'date', auto: true, shown: true },
    { key: 'subcontractorName', auto: true }, { key: 'issuedName', auto: true },
    { key: 'acceptedName', auto: true }, { key: 'acceptedDate', type: 'date', auto: true },
    { key: 'acceptedBy', auto: true }, // "Accepted by ..." over the last section: the subcontractor's name
    { key: 'issueDate', type: 'date', auto: true }, // last section: when Watten Power signed (else issued)
    { key: 'companyNo', label: 'Subcontractor company no.' },
    { key: 'contactName', label: 'Subcontractor contact' },
    { key: 'contactDetails', label: 'Their phone / email' },
    { key: 'wpContact', label: 'Watten Power contact', required: true },
    { key: 'wpDetails', label: 'Our phone / email' },
  ],
}

const tick = (key, label, group) => ({ key, label, type: 'tick', group })

/**
 * The installation works order (Works_Order_Template).
 * type: text | textarea | date | money | tick | choice (with options). `people`:
 * can be picked from a list. `auto` ones aren't on the form. Ticks with the same
 * `group` are one row of tick boxes.
 */
export const SECTIONS = [
  DETAILS,
  {
    title: 'Client and site',
    fields: [
      { key: 'clientName', label: 'Client name', required: true },
      { key: 'siteAddress', label: 'Site address and postcode', type: 'textarea', required: true },
      { key: 'propertyType', label: 'Property type' },
      { key: 'storeys', label: 'Storeys' },
      { key: 'roofType', label: 'Roof type and covering' },
      { key: 'roofPitch', label: 'Roof pitch / orientation' },
    ],
  },
  {
    title: 'Scope of Works',
    fields: [
      tick('workSolar', 'Solar PV roof installation', 'Type of work'),
      tick('workInverter', 'Inverter installation', 'Type of work'),
      tick('workBattery', 'Battery storage installation', 'Type of work'),
      tick('workOther', 'Other', 'Type of work'),
      { key: 'description', label: 'Description of Works', type: 'textarea', required: true },
    ],
  },
  {
    title: 'System and products',
    items: ITEMS,
    fields: [
      ...Object.keys(ITEMS).flatMap((k) => [
        { key: k + 'Model', label: 'Make and model' }, { key: k + 'Qty', label: 'Qty' }, { key: k + 'By', label: 'Supplied by', type: 'choice', options: BY },
      ]),
      { key: 'kwp', label: 'System size (kWp)' },
      { key: 'kwh', label: 'Battery capacity (kWh)' },
    ],
  },
  {
    title: 'Programme and access',
    fields: [
      { key: 'startDate', label: 'Start date', type: 'date', required: true },
      { key: 'completionDate', label: 'Expected completion', type: 'date' },
      { key: 'arrivalTime', label: 'Arrival time on site' },
      { key: 'scaffoldDate', label: 'Scaffold date', type: 'date' },
      { key: 'scaffoldBy', label: 'Scaffolding arranged by', type: 'choice', options: { ...BY, none: 'Not required' } },
      { key: 'materials', label: 'Materials', type: 'choice', options: { delivered: 'Delivered to site', collect: 'Collect from supplier', sub: 'Supplied by Subcontractor' } },
      { key: 'dno', label: 'DNO connection', type: 'choice', options: { g98: 'G98 (notify after install)', g99: 'G99 approval received' } },
      { key: 'dnoRef', label: 'DNO reference' },
    ],
  },
  {
    title: 'Price',
    fields: [
      { key: 'price', label: 'Agreed price £ (excl. VAT)', type: 'money', required: true },
      { key: 'vat', label: 'VAT treatment', suggestions: ['Standard rated (20%)', 'Domestic reverse charge applies', 'Zero rated', 'Subcontractor not VAT registered'] },
      { key: 'included', label: 'Price includes labour, tools, transport and waste disposal, except', type: 'textarea' },
    ],
  },
  {
    title: 'Site notes',
    fields: [
      { key: 'access', label: 'Access and parking', type: 'textarea' },
      { key: 'vulnerable', label: 'Vulnerable occupant', type: 'choice', options: YES_NO },
      { key: 'vulnerableDetails', label: 'Details (only what they need to know)' },
      { key: 'pets', label: 'Pets on site', type: 'choice', options: YES_NO },
      { key: 'asbestos', label: 'Asbestos information', type: 'choice', options: { survey: 'Survey available', none: 'None known', suspected: 'Suspected' } },
      { key: 'issues', label: 'Known roof / electrical issues', type: 'textarea' },
      { key: 'instructions', label: 'Other instructions', type: 'textarea' },
    ],
  },
  {
    title: 'Technical supervision and handover',
    fields: [
      { key: 'supervisor', label: 'Technical supervisor', people: true },
      { key: 'signOffDate', label: 'Inspection / sign-off date', type: 'date' },
    ],
  },
]

/** The scaffolding works order (Scaffolding_Works_Order_Template), sent to a scaffolder. */
export const SCAFFOLD_SECTIONS = [
  DETAILS,
  {
    title: 'Client and site',
    fields: [
      { key: 'clientName', label: 'Client name', required: true },
      { key: 'siteAddress', label: 'Site address and postcode', type: 'textarea', required: true },
      { key: 'propertyType', label: 'Property type' },
      { key: 'storeys', label: 'Storeys' },
      { key: 'roofType', label: 'Roof type and covering' },
      { key: 'eavesHeight', label: 'Height to eaves' },
    ],
  },
  {
    title: 'Scaffold requirements',
    fields: [
      tick('elevFront', 'Front', 'Elevations'), tick('elevRear', 'Rear', 'Elevations'),
      tick('elevLeft', 'Left side', 'Elevations'), tick('elevRight', 'Right side', 'Elevations'),
      tick('typeTied', 'Independent tied scaffold', 'Scaffold type'), tick('typeEdge', 'Roof edge protection', 'Scaffold type'),
      tick('typeLoadingBay', 'Loading bay', 'Scaffold type'), tick('typeTower', 'Tower', 'Scaffold type'),
      tick('accessLadder', 'Ladder', 'Access'), tick('accessStair', 'Stair tower', 'Access'), tick('accessOther', 'Other', 'Access'),
      { key: 'lifts', label: 'No. of lifts' },
      { key: 'platformHeight', label: 'Working platform height' },
      { key: 'roofStorage', label: 'Panels stored at roof level', type: 'choice', options: YES_NO },
      { key: 'roofStorageDetails', label: 'Approx. number / weight' },
      { key: 'design', label: 'Design (clause 4)', type: 'choice', options: { tg20: 'TG20 compliance sheet', bespoke: 'Bespoke design required' } },
      { key: 'description', label: 'Description / drawing ref.', type: 'textarea', required: true },
    ],
  },
  {
    title: 'Programme and hire',
    fields: [
      { key: 'erectBy', label: 'Erect and hand over by', type: 'date', required: true },
      { key: 'startDate', label: 'Installation start date', type: 'date' },
      { key: 'hireWeeks', label: 'Hire period (weeks)' },
      { key: 'strikeDate', label: 'Expected strike date', type: 'date' },
    ],
  },
  {
    title: 'Site and permissions',
    fields: [
      tick('protectLawn', 'Lawn', 'Surfaces to protect'), tick('protectPaving', 'Paving / driveway', 'Surfaces to protect'),
      tick('protectConservatory', 'Conservatory', 'Surfaces to protect'), tick('protectGutters', 'Gutters', 'Surfaces to protect'),
      tick('protectOther', 'Other', 'Surfaces to protect'),
      { key: 'highway', label: 'On public highway / footpath', type: 'choice', options: YES_NO },
      { key: 'licenceRef', label: 'Licence ref. (clause 5)' },
      { key: 'cables', label: 'Overhead cables near scaffold', type: 'choice', options: YES_NO },
      { key: 'shrouding', label: 'Shrouding / DNO needed' },
      { key: 'ties', label: 'Tie positions agreed', type: 'choice', options: { yes: 'Yes', site: 'To be agreed on site' } },
      { key: 'access', label: 'Access and parking', type: 'textarea' },
      { key: 'vulnerable', label: 'Vulnerable occupant', type: 'choice', options: YES_NO },
      { key: 'vulnerableDetails', label: 'Details (only what they need to know)' },
      { key: 'pets', label: 'Pets on site', type: 'choice', options: YES_NO },
      { key: 'instructions', label: 'Other instructions', type: 'textarea' },
    ],
  },
  {
    title: 'Price',
    fields: [
      { key: 'price', label: 'Agreed price £ (excl. VAT)', type: 'money', required: true },
      { key: 'vat', label: 'VAT treatment', suggestions: ['Standard rated (20%)', 'Domestic reverse charge applies', 'Zero rated', 'Subcontractor not VAT registered'] },
      { key: 'extensionRate', label: 'Hire extension rate £ (per week)', type: 'money' },
      { key: 'alterationsRate', label: 'Alterations rate (if any)' },
    ],
  },
  {
    title: 'Handover and inspection',
    fields: [
      { key: 'handoverDate', label: 'Handover certificate date', type: 'date' },
      { key: 'taggedSafe', label: 'Scaffold tagged safe', suggestions: ['Yes', 'No'] },
      { key: 'inspectionReports', label: 'Inspection reports received', suggestions: ['Yes', 'No'] },
      { key: 'struckDate', label: 'Date struck and site clear', type: 'date' },
    ],
  },
]

/** The kinds of works order: each has its own form and Word template (server/src/templates). */
export const TYPES = {
  installation: { label: 'Installation', title: 'Works Order', sections: SECTIONS, template: 'works-order.docx' },
  scaffolding: { label: 'Scaffolding', title: 'Scaffolding Works Order', sections: SCAFFOLD_SECTIONS, template: 'scaffolding-works-order.docx' },
}
export const isType = (type) => Object.hasOwn(TYPES, String(type))
export const typeOf = (type) => (isType(type) ? TYPES[type] : TYPES.installation)

const FIELDS_OF = Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, Object.fromEntries(t.sections.flatMap((s) => s.fields).map((f) => [f.key, f]))]))
/** A kind of works order's fields, by key. */
export const fieldsOf = (type) => (isType(type) ? FIELDS_OF[type] : FIELDS_OF.installation)
export const FIELDS = FIELDS_OF.installation

const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v).getTime())

/** Only the form's own fields, tidied. Values are strings ('' = blank). */
export function cleanFields(given = {}, type = 'installation') {
  const out = {}
  for (const f of Object.values(fieldsOf(type))) {
    if (f.auto || given[f.key] === undefined) continue
    // Control characters would make the Word document unreadable.
    let v = String(given[f.key] ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f￾￿]/g, ' ').trim() // eslint-disable-line no-control-regex
    if (f.type === 'date') v = isDay(v) ? v : ''
    else if (f.type === 'tick') v = v === 'yes' ? 'yes' : ''
    else if (f.type === 'choice') v = Object.hasOwn(f.options, v) ? v : ''
    else if (f.type === 'money') {
      const n = Number(v.replace(/[£,\s]/g, ''))
      v = v && Number.isFinite(n) && n >= 0 && n < 1e8 ? n.toFixed(2) : ''
    } else v = v.slice(0, f.type === 'textarea' ? 3000 : 200)
    out[f.key] = v
  }
  return out
}

/** Labels of the required fields that are still blank. */
export const missingFields = (fields = {}, type = 'installation') => Object.values(fieldsOf(type)).filter((f) => f.required && !fields[f.key]).map((f) => f.label)

const join = (parts, by = ' ') => parts.filter((p) => p !== undefined && p !== null && p !== '').join(by)
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '')

/** The person a works order is for: the one chosen, else the company's primary contact. */
export const contactOf = (sub, contactId) => {
  const contacts = sub?.contacts || []
  return contacts.find((c) => contactId && String(c._id) === String(contactId)) || contacts.find((c) => c.primary) || contacts[0] || null
}

/**
 * The technical supervisor once the subcontractor changes: theirs, if one of
 * their people has "supervisor" as their role, else our engineer. Someone typed
 * in by hand stays.
 */
export function supervisorFor(current, { from, to, engineer }) {
  const automatic = !current || current === engineer || (from?.contacts || []).some((c) => c.name === current)
  if (!automatic) return current
  const people = to?.contacts || []
  const theirs = people.find((c) => /technical supervisor/i.test(c.role || '')) || people.find((c) => /supervisor/i.test(c.role || ''))
  return theirs?.name || engineer || ''
}

/** The subcontractor's own details, for section 1. */
export function subcontractorFields(sub, contactId) {
  const contact = contactOf(sub, contactId)
  return {
    companyNo: sub?.companyNumber || '',
    contactName: contact?.name || '',
    contactDetails: join([contact?.phone || sub?.phone, contact?.email || sub?.email], ' / '),
  }
}

/**
 * A scaffolder's rates (Operations > Scaffolders > Scaffolding details), for a
 * scaffolding works order. Their rates replace the last scaffolder's; their
 * standard hire period (`hireWeeks`) only fills a blank (applyScaffolder).
 */
export function scaffolderFields(sub) {
  const s = sub?.scaffold || {}
  return {
    extensionRate: s.weeklyRate ?? '',
    alterationsRate: s.alterationsRate || '',
    hireWeeks: s.hireWeeks || '',
  }
}

/** Puts a scaffolder's rates on a works order's fields (a Map). */
export function applyScaffolder(fields, sub) {
  const { hireWeeks, ...rates } = cleanFields(scaffolderFields(sub), 'scaffolding')
  for (const [k, v] of Object.entries(rates)) fields.set(k, v)
  if (hireWeeks && !fields.get('hireWeeks')) fields.set('hireWeeks', hireWeeks)
}

/**
 * "System and products" as the job's system design has it (Operations > System
 * Design). Every key is there, '' where the design doesn't say.
 */
export function designFields(job) {
  const d = job?.design || {}
  const solar = (job?.products || []).includes('solar')
  const battery = (job?.products || []).includes('battery')
  const panel = join([d.panelMake, d.panelModel, d.panelWatts && d.panelWatts + ' W'])
  const inverter = join([d.inverterMake, d.inverterModel, d.inverterKw && d.inverterKw + ' kW'])
  const cell = join([d.batteryMake, d.batteryModel])
  return cleanFields({
    panelsModel: solar ? panel : '',
    panelsQty: solar ? d.panelCount || '' : '',
    inverterModel: inverter,
    inverterQty: inverter ? 1 : '',
    batteryModel: battery ? cell : '',
    batteryQty: battery && cell ? 1 : '',
    mountingModel: solar ? d.mounting || '' : '',
    kwp: solar && d.panelCount && d.panelWatts ? Math.round(d.panelCount * d.panelWatts) / 1000 : '',
    kwh: battery ? d.batteryKwh || '' : '',
  })
}

/**
 * A draft keeps up with the design: the fields to change, given what's on the
 * form, what was last taken from the design (`pulled`) and the design now. One
 * that was changed by hand no longer matches `pulled`, so it's left alone.
 */
export function designChanges(fields, pulled, design) {
  const same = (a, b) => (a || '') === (b || '')
  return Object.fromEntries(Object.entries(design).filter(([k, v]) => same(fields[k], pulled[k]) && !same(fields[k], v)))
}

/** Who we are and where the job is: the same on every kind of works order. */
function commonFields({ job, client, user }) {
  const ownAddress = Boolean(job.address || job.postcode)
  return {
    wpContact: user?.name,
    wpDetails: user?.email,
    clientName: client?.name,
    siteAddress: ownAddress ? join([job.address, job.postcode], ', ') : join([client?.address, client?.postcode], ', '),
  }
}

/** A scaffolding works order from the job's scaffolding (Installation > Scaffolding) and survey. */
function scaffoldingFromJob({ job, client, survey, user }) {
  const a = survey?.answers || {}
  const s = job.scaffolding || {}
  const weeks = s.upDate && s.downDate ? Math.max(1, Math.ceil((new Date(s.downDate) - new Date(s.upDate)) / (7 * 86400000))) : ''
  return {
    ...commonFields({ job, client, user }),
    propertyType: a.propertyType,
    roofType: a.roofType,
    description: s.notes,
    erectBy: dayOf(s.upDate),
    startDate: dayOf(job.installDate),
    strikeDate: dayOf(s.downDate),
    hireWeeks: weeks,
    access: join([job.accessNotes, a.siteAccess], '\n'),
    instructions: a.scaffold ? 'From the site survey: ' + a.scaffold : '',
  }
}

/** What the job, its client, quote and survey already tell us. Anything unknown is left out. */
export function fieldsFromJob({ job, client, quote, survey, user, type = 'installation' }) {
  if (type === 'scaffolding') return Object.fromEntries(Object.entries(cleanFields(scaffoldingFromJob({ job, client, survey, user }), type)).filter(([, v]) => v))
  const products = job.products || []
  const solar = products.includes('solar')
  const battery = products.includes('battery')
  const ev = products.includes('ev')
  const d = job.design || {}
  const a = survey?.answers || {}
  const s = job.scaffolding || {}
  const system = designFields(job)
  const pitch = String(d.pitch ?? a.pitch ?? '')
  const known = {
    ...commonFields({ job, client, user }),
    propertyType: a.propertyType,
    roofType: solar ? a.roofType : '',
    roofPitch: solar ? join([pitch && pitch + '°', d.orientation || a.orientation], ' / ') : '',
    workSolar: solar ? 'yes' : '',
    workInverter: solar || system.inverterModel ? 'yes' : '',
    workBattery: battery ? 'yes' : '',
    workOther: ev ? 'yes' : '',
    description: quote?.worksDescription || (quote?.items || []).map((i) => (i.qty > 1 ? i.qty + ' x ' : '') + i.description).join('\n'),
    ...system,
    otherModel: ev ? job.chargerModel : '',
    otherQty: ev && job.chargerModel ? 1 : '',
    startDate: dayOf(job.installDate),
    scaffoldDate: dayOf(s.upDate),
    scaffoldBy: s.status === 'Not required' ? 'none' : s.scaffolder ? 'wp' : '',
    dno: job.dno?.route === 'G98' ? 'g98' : job.dno?.route === 'G99' && job.dno.status === 'Approved' ? 'g99' : '',
    dnoRef: job.dno?.reference,
    access: join([job.accessNotes, a.siteAccess], '\n'),
    asbestos: a.noAsbestos === 'no' ? 'suspected' : a.noAsbestos === 'yes' ? 'none' : '',
    issues: join([a.defects, a.structure && a.structure !== 'Good' ? 'Roof structure: ' + a.structure : ''], '\n'),
    supervisor: job.engineer?.name,
  }
  return Object.fromEntries(Object.entries(cleanFields(known)).filter(([, v]) => v))
}

// --- The Word document -----------------------------------------------------------------

const templates = {} // by kind, read once

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** A field as it's printed. */
function printed(key, fields, kind = 'installation') {
  const v = String(fields[key] ?? '')
  const type = fieldsOf(kind)[key]?.type
  if (type === 'date') return v.split('-').reverse().join('/')
  if (type === 'money' && v) return '£' + Number(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return v
}

// --- Signatures --------------------------------------------------------------------

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
export const SIGNATURE_MAX_BYTES = 150 * 1024

/**
 * A signature drawn (or typed) on screen, sent as a PNG data URL. Returns
 * { image, width, height }, or null if it isn't a small, sane PNG.
 */
export function signatureImage(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''))
  if (!m || m[1].length > Math.ceil(SIGNATURE_MAX_BYTES / 3) * 4) return null
  const image = Buffer.from(m[1], 'base64')
  if (image.length < 33 || image.length > SIGNATURE_MAX_BYTES || !image.subarray(0, 8).equals(PNG_MAGIC)) return null
  if (image.toString('latin1', 12, 16) !== 'IHDR') return null
  const width = image.readUInt32BE(16)
  const height = image.readUInt32BE(20)
  if (width < 10 || height < 10 || width > 2000 || height > 2000) return null
  return { image, width, height }
}

/** When it was signed, as printed (UK time). */
export const signedAt = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'Europe/London', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

const EMU = 914400 // per inch
const SIG_KINDS = { issued: 1, accepted: 2 }

/** Word's markup for a picture in the text (the image is word/media/signature-<kind>.png). */
function drawing(kind, { width, height }) {
  let cy = Math.round(0.5 * EMU)
  let cx = Math.round((cy * width) / height)
  const max = Math.round(2.2 * EMU) // the cell is about 2.5in wide
  if (cx > max) { cy = Math.round((cy * max) / cx); cx = max }
  const id = 900 + SIG_KINDS[kind]
  const a = 'http://schemas.openxmlformats.org/drawingml/2006/main'
  return '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/>' +
    '<wp:docPr id="' + id + '" name="Signature ' + kind + '" descr="Signature"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="' + a + '" noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    '<a:graphic xmlns:a="' + a + '"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:nvPicPr><pic:cNvPr id="' + id + '" name="signature-' + kind + '.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rIdSig' + SIG_KINDS[kind] + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>'
}

/**
 * The filled-in works order as a .docx Buffer. `fields` includes the auto ones
 * (orderNo, dateIssued...). `signatures`: { issued, accepted }, each
 * { image (PNG Buffer), width, height, at, name } -- printed in the "Signed" boxes,
 * with "Signed electronically by <name>, <date and time>" under each.
 * `type`: the kind of works order (TYPES), which picks the template.
 */
export function worksOrderDocx(fields, signatures = {}, type = 'installation') {
  const kind = isType(type) ? type : 'installation'
  templates[kind] = templates[kind] || unzipSync(new Uint8Array(readFileSync(new URL('./templates/' + TYPES[kind].template, import.meta.url))))
  const template = templates[kind]
  const files = { ...template }
  const rels = []
  const body = strFromU8(template['word/document.xml'])
    // One pass, so typed text that looks like a marker is printed as it is.
    .replace(/\{\{(?:x:(\w+)=(\w+)|sig:(\w+)|(\w+))\}\}/g, (_, tickKey, tickValue, sigKind, key) => {
      if (tickKey) return fields[tickKey] === tickValue ? '☒' : '☐'
      if (sigKind) {
        const sig = signatures[sigKind]
        if (!sig?.image || !SIG_KINDS[sigKind]) return ''
        files['word/media/signature-' + sigKind + '.png'] = new Uint8Array(sig.image)
        rels.push('<Relationship Id="rIdSig' + SIG_KINDS[sigKind] + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/signature-' + sigKind + '.png"/>')
        // The marker's run holds the picture; the note goes in a smaller run after it.
        return '</w:t>' + drawing(sigKind, sig) + '</w:r><w:r><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/><w:color w:val="555555"/><w:sz w:val="14"/></w:rPr>' +
          '<w:br/><w:t xml:space="preserve">' + xml('Signed electronically ' + (sig.name ? 'by ' + sig.name + ', ' : '') + signedAt(sig.at))
      }
      return xml(printed(key, fields, kind)).replace(/\n/g, '</w:t><w:br/><w:t xml:space="preserve">')
    })
  files['word/document.xml'] = strToU8(body)
  if (rels.length) {
    const r = strFromU8(template['word/_rels/document.xml.rels'])
    files['word/_rels/document.xml.rels'] = strToU8(r.replace('</Relationships>', rels.join('') + '</Relationships>'))
    const types = strFromU8(template['[Content_Types].xml'])
    if (!types.includes('Extension="png"')) files['[Content_Types].xml'] = strToU8(types.replace('<Default ', '<Default Extension="png" ContentType="image/png"/><Default '))
  }
  return Buffer.from(zipSync(files))
}

/** The form as it reads on paper, for the subcontractor's signing page: [{ title, rows: [{ label, value }] }]. */
export function printedSections(fields, type = 'installation') {
  return typeOf(type).sections.map((s) => {
    const rows = []
    for (const f of s.fields.filter((f) => (!f.auto || f.shown) && fields[f.key])) {
      // Ticked boxes: one row per group, listing what's ticked.
      if (f.type === 'tick') {
        const label = f.group || f.label
        const row = rows.find((r) => r.label === label && r.ticks)
        if (row) row.value += ', ' + f.label
        else rows.push({ label, value: f.group ? f.label : 'Yes', ticks: true })
        continue
      }
      let value = printed(f.key, fields, type)
      if (f.type === 'choice') value = f.options[value] || value
      const item = s.items && Object.keys(s.items).find((k) => f.key.startsWith(k) && f.key.length > k.length && /^[A-Z]/.test(f.key.slice(k.length)))
      rows.push({ label: item ? s.items[item] + ' – ' + f.label.toLowerCase() : f.label, value })
    }
    return { title: s.title, rows: rows.map(({ label, value }) => ({ label, value })) }
  }).filter((s) => s.rows.length)
}
