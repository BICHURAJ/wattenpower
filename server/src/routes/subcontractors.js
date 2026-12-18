import express from 'express'
import mongoose from 'mongoose'
import Subcontractor from '../models/Subcontractor.js'
import SubcontractorFile from '../models/SubcontractorFile.js'
import Installation from '../models/Installation.js'
import Activity from '../models/Activity.js'
import { userCan } from '../permissions.js'
import { compliance, certState, configForClient, TRADES, CERT_TYPES, STATUSES, APPROVALS, SCAFFOLD_SERVICES } from '../subcontractorRules.js'
import { scaffoldStatus, isOnSite } from '../scaffolding.js'
import { noteLogRoutes } from './noteLog.js'

// Operations > Subcontractors (client/src/pages/Subcontractors.jsx). Mounted
// behind authorize('subcontractors'), so reading needs read and every change
// needs update (create / delete for adding and removing companies). Approving
// one is admins' only (subcontractorApproval). Files: subcontractorFiles.js.
const router = express.Router()

const isId = (id) => mongoose.isValidObjectId(id)
const text = (v, max) => String(v ?? '').trim().slice(0, max)
const num = (v, max) => (v === '' || v == null || Number.isNaN(Number(v)) ? undefined : Math.min(Math.max(Number(v), 0), max))
const date = (v) => { if (!v) return undefined; const d = new Date(v); return Number.isNaN(d.getTime()) ? undefined : d }
const OPEN_JOB = { status: { $nin: ['Completed', 'Cancelled'] } }

/** A subcontractor as the app shows it: with compliance and its primary contact. */
function view(sub, extra = {}) {
  const s = typeof sub.toObject === 'function' ? sub.toObject() : sub
  return { ...s, compliance: compliance(s), primaryContact: (s.contacts || []).find((c) => c.primary) || (s.contacts || [])[0] || null, ...extra }
}

/** Company fields from a request (only the ones staff may set here). */
function companyFields(b = {}) {
  const out = {}
  const set = (key, value) => { if (b[key] !== undefined) out[key] = value }
  set('name', text(b.name, 160))
  set('trades', Array.isArray(b.trades) ? [...new Set(b.trades.filter((t) => TRADES[t]))] : [])
  for (const [key, max] of [['companyNumber', 20], ['vatNumber', 20], ['address', 300], ['postcode', 12], ['website', 200], ['email', 200], ['phone', 40], ['areas', 300], ['paymentTerms', 200]]) {
    set(key, text(b[key], max))
  }
  set('hasEmployees', Boolean(b.hasEmployees))
  set('status', STATUSES.includes(b.status) ? b.status : 'Active')
  set('rating', num(b.rating, 5))
  set('dayRate', num(b.dayRate, 100000))
  // Scaffolding details: { services, nascMember, tg20, bespokeDesign, hireWeeks, weeklyRate, alterationsRate, noticeDays, priceGuide }
  if (b.scaffold && typeof b.scaffold === 'object') {
    const s = b.scaffold
    out.scaffold = {
      services: Array.isArray(s.services) ? [...new Set(s.services.filter((k) => SCAFFOLD_SERVICES[k]))] : [],
      nascMember: Boolean(s.nascMember),
      tg20: Boolean(s.tg20),
      bespokeDesign: Boolean(s.bespokeDesign),
      hireWeeks: num(s.hireWeeks, 520),
      weeklyRate: num(s.weeklyRate, 100000),
      alterationsRate: text(s.alterationsRate, 200),
      noticeDays: num(s.noticeDays, 365),
      priceGuide: text(s.priceGuide, 1000),
    }
  }
  return out
}

async function load(req, res) {
  const sub = isId(req.params.id) ? await Subcontractor.findById(req.params.id) : null
  if (!sub) res.status(404).json({ error: 'Subcontractor not found' })
  return sub
}

router.get('/config', (req, res) => res.json(configForClient()))

// List: ?q= (name, contact, trade, area), ?trade=, ?status=, ?approval=, ?compliance=compliant|expiring|notCompliant
router.get('/', async (req, res, next) => {
  try {
    const filter = {}
    if (TRADES[req.query.trade]) filter.trades = req.query.trade
    if (STATUSES.includes(req.query.status)) filter.status = req.query.status
    if (APPROVALS.includes(req.query.approval)) filter.approval = req.query.approval
    const q = text(req.query.q, 100)
    if (q) {
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      const trades = Object.entries(TRADES).filter(([, label]) => re.test(label)).map(([k]) => k)
      filter.$or = [{ name: re }, { postcode: re }, { areas: re }, { 'contacts.name': re }, { 'contacts.email': re }, { email: re }, ...(trades.length ? [{ trades: { $in: trades } }] : [])]
    }
    const subs = await Subcontractor.find(filter).select('-noteLog').sort('name').limit(500).lean()
    const jobs = await Installation.aggregate([
      { $match: { 'subcontractors.subcontractor': { $in: subs.map((s) => s._id) }, ...OPEN_JOB } },
      { $unwind: '$subcontractors' },
      { $group: { _id: '$subcontractors.subcontractor', n: { $sum: 1 } } },
    ])
    const open = Object.fromEntries(jobs.map((j) => [String(j._id), j.n]))
    let items = subs.map((s) => view(s, { openJobs: open[String(s._id)] || 0 }))
    if (['compliant', 'expiring', 'notCompliant'].includes(req.query.compliance)) items = items.filter((s) => s.compliance.status === req.query.compliance)
    const counts = { total: items.length, compliant: 0, expiring: 0, notCompliant: 0 }
    for (const s of subs.map((x) => compliance(x))) counts[s.status]++
    res.json({ items, counts })
  } catch (err) { next(err) }
})

// Certificates that have expired or expire within `days` (default 60), for active subcontractors (?trade= for one trade).
router.get('/expiring', async (req, res, next) => {
  try {
    const days = Math.min(Number(req.query.days) || 60, 365)
    const until = new Date(Date.now() + days * 86400000)
    const subs = await Subcontractor.find({ status: { $ne: 'Inactive' }, 'certificates.expiresAt': { $lte: until }, ...(TRADES[req.query.trade] ? { trades: req.query.trade } : {}) }).select('name certificates').lean()
    const items = subs.flatMap((s) => s.certificates
      .filter((c) => c.expiresAt && new Date(c.expiresAt) <= until)
      .map((c) => ({ subcontractor: { _id: s._id, name: s.name }, certificate: c._id, type: c.type, label: c.type === 'other' && c.name ? c.name : CERT_TYPES[c.type], expiresAt: c.expiresAt, state: certState(c) })))
      .sort((a, b) => new Date(a.expiresAt) - new Date(b.expiresAt))
    res.json({ items })
  } catch (err) { next(err) }
})

router.get('/:id', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const [jobs, files] = await Promise.all([
      Installation.find({ 'subcontractors.subcontractor': sub._id })
        .select('installNo status installDate products client subcontractors scaffolding progress')
        .populate('client', 'name')
        .sort('-installDate')
        .lean(),
      SubcontractorFile.find({ subcontractor: sub._id }).sort('-createdAt').lean(),
    ])
    res.json(view(sub, {
      jobs: jobs.map((j) => ({
        _id: j._id, installNo: j.installNo, status: j.status, installDate: j.installDate, products: j.products, client: j.client?.name || '',
        work: j.subcontractors.find((x) => String(x.subcontractor) === String(sub._id))?.work || '',
        // Set when they're the job's scaffolder.
        scaffolding: String(j.scaffolding?.scaffolder) === String(sub._id)
          ? { status: scaffoldStatus(j), upDate: j.scaffolding.upDate, downDate: j.scaffolding.downDate } : null,
      })),
      files: files.map(({ data, ...f }) => f), // eslint-disable-line no-unused-vars
    }))
  } catch (err) { next(err) }
})

// Add one: the company's fields, and optionally contact: { name, role, phone, email }, its first person.
router.post('/', async (req, res, next) => {
  try {
    const fields = companyFields(req.body)
    if (!fields.name) return res.status(400).json({ error: 'Enter the company name.' })
    const contact = contactFields(req.body?.contact || {})
    const withContact = Boolean(contact.name || contact.role || contact.phone || contact.email)
    const problem = withContact && contactProblem(contact)
    if (problem) return res.status(400).json({ error: problem })
    const sub = await Subcontractor.create({ ...fields, approval: 'Pending', contacts: withContact ? [{ ...contact, primary: true }] : [] })
    await Activity.create({ type: 'engineer', text: 'Subcontractor added: ' + sub.name, refId: sub._id, by: req.user.name })
    res.status(201).json(view(sub))
  } catch (err) { next(err) }
})

router.put('/:id', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const fields = companyFields(req.body)
    if ('name' in fields && !fields.name) return res.status(400).json({ error: 'Enter the company name.' })
    sub.set(fields)
    await sub.save()
    res.json(view(sub))
  } catch (err) { next(err) }
})

// Approve (or refuse) a subcontractor: admins only. { approval: 'Approved' | 'Pending' | 'Not approved' }
router.post('/:id/approval', async (req, res, next) => {
  try {
    if (!userCan(req.user, 'subcontractorApproval', 'update')) return res.status(403).json({ error: 'Only admins can approve subcontractors.' })
    const sub = await load(req, res)
    if (!sub) return
    if (!APPROVALS.includes(req.body?.approval)) return res.status(400).json({ error: 'Choose an approval.' })
    sub.approval = req.body.approval
    sub.approvedAt = sub.approval === 'Approved' ? new Date() : undefined
    sub.approvedBy = sub.approval === 'Approved' ? req.user.name : undefined
    await sub.save()
    await Activity.create({ type: 'engineer', text: 'Subcontractor ' + sub.name + ': ' + sub.approval, refId: sub._id, by: req.user.name })
    res.json(view(sub))
  } catch (err) { next(err) }
})

// Delete: not while they're on an open job (remove them from it, or mark them Inactive).
router.delete('/:id', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const open = await Installation.countDocuments({ 'subcontractors.subcontractor': sub._id, ...OPEN_JOB })
    if (open) return res.status(409).json({ error: sub.name + ' is on ' + open + ' open job' + (open === 1 ? '' : 's') + '. Take them off first, or set them to Inactive.' })
    await SubcontractorFile.deleteMany({ subcontractor: sub._id })
    await sub.deleteOne()
    await Activity.create({ type: 'engineer', text: 'Subcontractor deleted: ' + sub.name, by: req.user.name })
    res.json({ ok: true })
  } catch (err) { next(err) }
})

// --- Contacts ------------------------------------------------------------------------

function contactFields(b = {}) {
  return { name: text(b.name, 120), role: text(b.role, 80), phone: text(b.phone, 40), email: text(b.email, 200).toLowerCase(), primary: Boolean(b.primary) }
}
const contactProblem = (c) => (!c.name ? 'Enter the contact’s name.'
  : c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email) ? 'That email address doesn’t look right.'
    : !c.email && !c.phone ? 'Enter a phone number or email address.' : null)
/** One primary contact: the one just marked, else the first. */
function tidyPrimary(sub, chosenId) {
  if (chosenId) for (const c of sub.contacts) c.primary = String(c._id) === String(chosenId)
  if (sub.contacts.length && !sub.contacts.some((c) => c.primary)) sub.contacts[0].primary = true
}

router.post('/:id/contacts', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const c = contactFields(req.body)
    const problem = contactProblem(c)
    if (problem) return res.status(400).json({ error: problem })
    sub.contacts.push(c)
    const added = sub.contacts[sub.contacts.length - 1]
    tidyPrimary(sub, c.primary ? added._id : null)
    await sub.save()
    res.status(201).json(view(sub))
  } catch (err) { next(err) }
})

router.put('/:id/contacts/:contactId', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const contact = isId(req.params.contactId) && sub.contacts.id(req.params.contactId)
    if (!contact) return res.status(404).json({ error: 'Contact not found' })
    const c = contactFields({ ...contact.toObject(), ...req.body })
    const problem = contactProblem(c)
    if (problem) return res.status(400).json({ error: problem })
    contact.set(c)
    tidyPrimary(sub, c.primary ? contact._id : null)
    await sub.save()
    res.json(view(sub))
  } catch (err) { next(err) }
})

router.delete('/:id/contacts/:contactId', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const contact = isId(req.params.contactId) && sub.contacts.id(req.params.contactId)
    if (!contact) return res.status(404).json({ error: 'Contact not found' })
    contact.deleteOne()
    tidyPrimary(sub)
    await sub.save()
    res.json(view(sub))
  } catch (err) { next(err) }
})

// --- Certificates -----------------------------------------------------------------------

function certFields(b = {}) {
  return {
    type: CERT_TYPES[b.type] ? b.type : undefined,
    name: text(b.name, 160), reference: text(b.reference, 120), provider: text(b.provider, 160),
    coverAmount: num(b.coverAmount, 1e9), issuedAt: date(b.issuedAt) ?? null, expiresAt: date(b.expiresAt) ?? null,
    notes: text(b.notes, 1000),
  }
}

router.post('/:id/certificates', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const c = certFields(req.body)
    if (!c.type) return res.status(400).json({ error: 'Choose the certificate type.' })
    if (c.type === 'other' && !c.name) return res.status(400).json({ error: 'Name the certificate.' })
    if (c.issuedAt && c.expiresAt && c.expiresAt < c.issuedAt) return res.status(400).json({ error: 'The expiry date is before the issue date.' })
    sub.certificates.push(c)
    await sub.save()
    res.status(201).json(view(sub, { certificateId: sub.certificates[sub.certificates.length - 1]._id }))
  } catch (err) { next(err) }
})

router.put('/:id/certificates/:certId', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const cert = isId(req.params.certId) && sub.certificates.id(req.params.certId)
    if (!cert) return res.status(404).json({ error: 'Certificate not found' })
    const c = certFields({ ...cert.toObject(), ...req.body })
    if (!c.type) return res.status(400).json({ error: 'Choose the certificate type.' })
    if (c.issuedAt && c.expiresAt && c.expiresAt < c.issuedAt) return res.status(400).json({ error: 'The expiry date is before the issue date.' })
    // Changed details need checking again.
    const changed = ['type', 'reference', 'expiresAt'].some((k) => String(c[k] ?? '') !== String(cert[k] ?? ''))
    cert.set(c)
    if (changed) { cert.verifiedAt = undefined; cert.verifiedBy = undefined }
    await sub.save()
    res.json(view(sub))
  } catch (err) { next(err) }
})

// Mark a certificate checked against the original / the scheme's register (or undo).
router.post('/:id/certificates/:certId/verify', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const cert = isId(req.params.certId) && sub.certificates.id(req.params.certId)
    if (!cert) return res.status(404).json({ error: 'Certificate not found' })
    const on = req.body?.verified !== false
    cert.verifiedAt = on ? new Date() : undefined
    cert.verifiedBy = on ? req.user.name : undefined
    await sub.save()
    res.json(view(sub))
  } catch (err) { next(err) }
})

router.delete('/:id/certificates/:certId', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    const cert = isId(req.params.certId) && sub.certificates.id(req.params.certId)
    if (!cert) return res.status(404).json({ error: 'Certificate not found' })
    if (cert.file) await SubcontractorFile.deleteOne({ _id: cert.file })
    cert.deleteOne()
    await sub.save()
    res.json(view(sub))
  } catch (err) { next(err) }
})

// --- Jobs -----------------------------------------------------------------------------------

// Put them on a job: { installationId, work }. A subcontractor who isn't
// compliant (approval, required certificates) is refused unless ?force=1.
router.post('/:id/jobs', async (req, res, next) => {
  try {
    const sub = await load(req, res)
    if (!sub) return
    if (!isId(req.body?.installationId)) return res.status(400).json({ error: 'Choose a job.' })
    const job = await Installation.findById(req.body.installationId)
    if (!job) return res.status(404).json({ error: 'Installation not found' })
    if (sub.status !== 'Active') return res.status(409).json({ error: sub.name + ' is ' + sub.status.toLowerCase() + '.' })
    const check = compliance(sub.toObject())
    if (check.status === 'notCompliant' && req.query.force !== '1') {
      return res.status(409).json({ error: sub.name + ' isn’t compliant: ' + check.problems.join('; ') + '.', problems: check.problems })
    }
    if (job.subcontractors.some((x) => String(x.subcontractor) === String(sub._id))) return res.status(409).json({ error: sub.name + ' is already on ' + job.installNo + '.' })
    job.subcontractors.push({ subcontractor: sub._id, name: sub.name, work: text(req.body.work, 200), assignedBy: req.user.name })
    await job.save()
    await Activity.create({
      type: 'installation',
      text: sub.name + ' assigned to ' + job.installNo + (check.status === 'notCompliant' ? ' (not compliant: ' + check.problems.join('; ') + ')' : ''),
      refId: job._id,
      by: req.user.name,
    })
    res.status(201).json({ ok: true })
  } catch (err) { next(err) }
})

router.delete('/:id/jobs/:installationId', async (req, res, next) => {
  try {
    if (!isId(req.params.id) || !isId(req.params.installationId)) return res.status(404).json({ error: 'Not found' })
    const job = await Installation.findById(req.params.installationId)
    if (!job) return res.status(404).json({ error: 'Installation not found' })
    job.subcontractors = job.subcontractors.filter((x) => String(x.subcontractor) !== String(req.params.id))
    // If they're its scaffolder, the job needs another (unless the scaffolding has been up already).
    if (String(job.scaffolding?.scaffolder) === String(req.params.id)) {
      if (isOnSite(scaffoldStatus(job))) return res.status(409).json({ error: 'Their scaffolding on ' + job.installNo + ' is recorded as ' + scaffoldStatus(job).toLowerCase() + '. Change it on the job’s Scaffolding tab first.' })
      job.scaffolding.scaffolder = undefined
      job.scaffolding.name = undefined
      if (['Requested', 'Booked'].includes(job.scaffolding.status)) job.scaffolding.status = 'Not arranged'
    }
    await job.save()
    res.json({ ok: true })
  } catch (err) { next(err) }
})

// Notes: add, edit and delete one at a time (noteLog.js).
router.use('/', noteLogRoutes(Subcontractor, { resource: 'subcontractors', label: 'Subcontractor' }))

export default router
