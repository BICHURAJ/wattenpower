import { readFileSync } from 'node:fs'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'

// Works orders: what's on the form, how a draft is filled in from the job, and
// the Word document that goes to the subcontractor. The web app draws its form
// from SECTIONS (GET /api/works-orders/config), so fields are only listed here.
//
// The document is docs/Works_Order_Template_-_Watten_Power.docx with
// {{field}} markers in its empty cells and {{x:field=value}} for its tick boxes
// (server/src/templates/works-order.docx). To change the wording or layout,
// edit that file in Word and keep the markers.

const YES_NO = { yes: 'Yes', no: 'No' }
const BY = { wp: 'Watten Power', sub: 'Subcontractor' }

export const ITEMS = { panels: 'Solar PV panels', inverter: 'Inverter', battery: 'Battery', mounting: 'Mounting system', isolators: 'Isolators / protection', other: 'Other' }

/** type: text | textarea | date | money | tick | choice (with options). `people`: can be picked from a list. `auto` ones aren't on the form. */
export const SECTIONS = [
  {
    title: 'Works Order details',
    fields: [
      { key: 'orderNo', auto: true }, { key: 'dateIssued', type: 'date', auto: true },
      { key: 'subcontractorName', auto: true }, { key: 'issuedName', auto: true },
      { key: 'acceptedName', auto: true }, { key: 'acceptedDate', type: 'date', auto: true },
      { key: 'companyNo', label: 'Subcontractor company no.' },
      { key: 'contactName', label: 'Subcontractor contact' },
      { key: 'contactDetails', label: 'Their phone / email' },
      { key: 'wpContact', label: 'Watten Power contact', required: true },
      { key: 'wpDetails', label: 'Our phone / email' },
    ],
  },
  {
    title: 'Client and site',
    fields: [
      { key: 'clientName', label: 'Client name', required: true },
      { key: 'clientPhone', label: 'Client phone' },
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
      { key: 'workSolar', label: 'Solar PV roof installation', type: 'tick' },
      { key: 'workInverter', label: 'Inverter installation', type: 'tick' },
      { key: 'workBattery', label: 'Battery storage installation', type: 'tick' },
      { key: 'workOther', label: 'Other', type: 'tick' },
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
export const FIELDS = Object.fromEntries(SECTIONS.flatMap((s) => s.fields).map((f) => [f.key, f]))

const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v).getTime())

/** Only the form's own fields, tidied. Values are strings ('' = blank). */
export function cleanFields(given = {}) {
  const out = {}
  for (const f of Object.values(FIELDS)) {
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
export const missingFields = (fields = {}) => Object.values(FIELDS).filter((f) => f.required && !fields[f.key]).map((f) => f.label)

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

/** What the job, its client, quote and survey already tell us. Anything unknown is left out. */
export function fieldsFromJob({ job, client, quote, survey, user }) {
  const products = job.products || []
  const solar = products.includes('solar')
  const battery = products.includes('battery')
  const ev = products.includes('ev')
  const d = job.design || {}
  const a = survey?.answers || {}
  const s = job.scaffolding || {}
  const ownAddress = Boolean(job.address || job.postcode)
  const system = designFields(job)
  const pitch = String(d.pitch ?? a.pitch ?? '')
  const known = {
    wpContact: user?.name,
    wpDetails: user?.email,
    clientName: client?.name,
    clientPhone: client?.phone,
    siteAddress: ownAddress ? join([job.address, job.postcode], ', ') : join([client?.address, client?.postcode], ', '),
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

const TEMPLATE = new URL('./templates/works-order.docx', import.meta.url)
let template = null

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** A field as it's printed. */
function printed(key, fields) {
  const v = String(fields[key] ?? '')
  const type = FIELDS[key]?.type
  if (type === 'date') return v.split('-').reverse().join('/')
  if (type === 'money' && v) return '£' + Number(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return v
}

/** The filled-in works order as a .docx Buffer. `fields` includes the auto ones (orderNo, dateIssued...). */
export function worksOrderDocx(fields) {
  template = template || unzipSync(new Uint8Array(readFileSync(TEMPLATE)))
  const body = strFromU8(template['word/document.xml'])
    // One pass, so typed text that looks like a marker is printed as it is.
    .replace(/\{\{(?:x:(\w+)=(\w+)|(\w+))\}\}/g, (_, tickKey, tickValue, key) => {
      if (tickKey) return fields[tickKey] === tickValue ? '☒' : '☐'
      return xml(printed(key, fields)).replace(/\n/g, '</w:t><w:br/><w:t xml:space="preserve">')
    })
  return Buffer.from(zipSync({ ...template, 'word/document.xml': strToU8(body) }))
}
