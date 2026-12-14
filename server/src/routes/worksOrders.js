import express from 'express'
import mongoose from 'mongoose'
import WorksOrder, { WORKS_ORDER_STATUSES } from '../models/WorksOrder.js'
import Installation from '../models/Installation.js'
import Subcontractor from '../models/Subcontractor.js'
import Activity from '../models/Activity.js'
import { userCan } from '../permissions.js'
import { compliance } from '../subcontractorRules.js'
import { SECTIONS, cleanFields, contactOf, missingFields, subcontractorFields, supervisorFor, worksOrderDocx } from '../worksOrder.js'
import { createWorksOrder, jobFields, syncDesign } from '../worksOrderService.js'
import { gmailReady, isEmail, sendMail } from '../gmail.js'

// Jobs > Works Orders (client/src/pages/WorksOrders.jsx). Mounted behind
// authorize('worksOrders'): changing, sending and accepting need update.
const router = express.Router()

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const SENDING_MS = 2 * 60 * 1000 // a send that never finished stops blocking after this
const isId = (id) => mongoose.isValidObjectId(id)
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '')

/** Loads the order, answering 404 itself if there isn't one. */
async function load(req, res) {
  const order = isId(req.params.id) ? await WorksOrder.findById(req.params.id) : null
  if (!order) res.status(404).json({ error: 'Works order not found' })
  return order
}

const POPULATE = [
  { path: 'installation', select: 'installNo status' },
  { path: 'client', select: 'name' },
  { path: 'quotation', select: 'quoteNo' },
]

/** The fields for the document, with the ones the app fills in itself. */
const allFields = (order, issued = {}) => ({
  ...Object.fromEntries(order.fields),
  orderNo: order.displayNo,
  subcontractorName: order.subcontractorName,
  dateIssued: day(issued.at || order.issuedAt),
  issuedName: issued.by || order.issuedBy,
  acceptedName: order.acceptedName,
  acceptedDate: day(order.acceptedAt),
})
const fileName = (order) => 'Works Order ' + order.displayNo + '.docx'

/** One order as its page needs it: up to date with the system design, what's missing, and the email ready to check. */
async function view(order) {
  const design = await syncDesign(order)
  await order.populate(POPULATE)
  const sub = order.subcontractor ? await Subcontractor.findById(order.subcontractor).lean() : null
  const check = sub ? compliance(sub) : null
  const fields = Object.fromEntries(order.fields)
  const contact = contactOf(sub, order.contact)
  return {
    ...order.toObject({ flattenMaps: true }),
    displayNo: order.displayNo,
    missing: [...(order.subcontractor ? [] : ['Subcontractor']), ...missingFields(fields)],
    design,
    contact: contact?._id || null,
    contacts: (sub?.contacts || []).map(({ _id, name, role, phone, email, primary }) => ({ _id, name, role, phone, email, primary })),
    compliance: check && { status: check.status, problems: check.problems },
    email: {
      to: contact?.email || sub?.email || '',
      // No client name or address here: they're in the attachment.
      subject: 'Works Order ' + order.displayNo + ' – Watten Power',
      message: 'Hello' + (fields.contactName ? ' ' + fields.contactName.split(' ')[0] : '') + ',\n\n' +
        'Please find attached Works Order ' + order.displayNo + (fields.startDate ? ', starting ' + fields.startDate.split('-').reverse().join('/') : '') + '.\n\n' +
        'Please check the details, sign section 9 and return it to accept the works.\n\n' +
        'If anything needs changing, reply to this email.\n\nKind regards,\n' + (fields.wpContact ? fields.wpContact + '\n' : '') + 'Watten Power',
    },
  }
}

router.get('/config', (req, res) => res.json({
  sections: SECTIONS.map((s) => ({ ...s, fields: s.fields.filter((f) => !f.auto) })),
  statuses: WORKS_ORDER_STATUSES,
  emailReady: gmailReady(),
}))

// List: ?installation=, ?status=, ?q= (number, subcontractor, client, site)
router.get('/', async (req, res, next) => {
  try {
    const filter = {}
    if (req.query.installation) {
      if (!isId(req.query.installation)) return res.json({ items: [] })
      filter.installation = req.query.installation
    }
    if (WORKS_ORDER_STATUSES.includes(req.query.status)) filter.status = req.query.status
    const q = String(req.query.q || '').trim().slice(0, 100)
    if (q) {
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      filter.$or = ['orderNo', 'subcontractorName', 'fields.clientName', 'fields.siteAddress'].map((k) => ({ [k]: re }))
    }
    const items = await WorksOrder.find(filter).sort('-createdAt').limit(500).populate(POPULATE)
    res.json({
      items: items.map((o) => ({
        _id: o._id,
        displayNo: o.displayNo,
        status: o.status,
        installation: o.installation,
        client: o.client,
        subcontractor: o.subcontractor,
        subcontractorName: o.subcontractorName,
        startDate: o.fields.get('startDate') || '',
        price: o.fields.get('price') || '',
        issuedAt: o.issuedAt,
      })),
    })
  } catch (err) { next(err) }
})

router.get('/:id', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (order) res.json(await view(order))
  } catch (err) { next(err) }
})

// Another works order for a job: { installationId }. (The first is drafted when its quote is accepted.)
router.post('/', async (req, res, next) => {
  try {
    const order = isId(req.body?.installationId) ? await createWorksOrder(req.body.installationId, req.user) : null
    if (!order) return res.status(404).json({ error: 'Installation not found' })
    res.status(201).json(await view(order))
  } catch (err) { next(err) }
})

const draftOnly = (order, res) => {
  if (order.status === 'Draft') return true
  res.status(409).json({ error: order.displayNo + ' is ' + order.status.toLowerCase() + ', so its details are locked. Revise it to change them.' })
  return false
}

// Save a draft: { subcontractor (id or ''), contact (id), fields }. Choosing a
// different subcontractor, or person there, fills in their details.
router.put('/:id', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order || !draftOnly(order, res)) return
    const b = req.body || {}
    if (b.fields && typeof b.fields === 'object') for (const [k, v] of Object.entries(cleanFields(b.fields))) order.fields.set(k, v)
    if ('subcontractor' in b && String(b.subcontractor || '') !== String(order.subcontractor || '')) {
      const sub = isId(b.subcontractor) ? await Subcontractor.findById(b.subcontractor).lean() : null
      if (b.subcontractor && !sub) return res.status(404).json({ error: 'Subcontractor not found' })
      const [from, job] = await Promise.all([
        order.subcontractor ? Subcontractor.findById(order.subcontractor).select('contacts').lean() : null,
        Installation.findById(order.installation).select('engineer').populate('engineer', 'name').lean(),
      ])
      order.fields.set('supervisor', supervisorFor(order.fields.get('supervisor'), { from, to: sub, engineer: job?.engineer?.name }))
      order.subcontractor = sub?._id
      order.subcontractorName = sub?.name
      order.contact = contactOf(sub)?._id
      for (const [k, v] of Object.entries(cleanFields(subcontractorFields(sub)))) order.fields.set(k, v)
    }
    if (b.contact) {
      const sub = order.subcontractor ? await Subcontractor.findById(order.subcontractor).lean() : null
      if (!sub?.contacts?.some((c) => String(c._id) === String(b.contact))) return res.status(404).json({ error: 'That person isn’t one of the subcontractor’s contacts.' })
      order.contact = b.contact
      const { contactName, contactDetails } = cleanFields(subcontractorFields(sub, b.contact))
      order.fields.set('contactName', contactName)
      order.fields.set('contactDetails', contactDetails)
    }
    await order.save()
    res.json(await view(order))
  } catch (err) { next(err) }
})

// Fill the blanks from the job as it is now (design, survey, scaffolding, dates...). What's typed in stays.
router.post('/:id/fill', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order || !draftOnly(order, res)) return
    const found = await jobFields(order.installation, req.user)
    if (!found) return res.status(404).json({ error: 'Installation not found' })
    for (const [k, v] of Object.entries(found.fields)) if (!order.fields.get(k)) order.fields.set(k, v)
    await order.save()
    res.json(await view(order))
  } catch (err) { next(err) }
})

// Take "System and products" from the system design again, over anything typed in.
router.post('/:id/design', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order || !draftOnly(order, res)) return
    await syncDesign(order, { reset: true })
    res.json(await view(order))
  } catch (err) { next(err) }
})

router.get('/:id/document', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    await syncDesign(order)
    res.set('Content-Disposition', 'attachment; filename="' + fileName(order) + '"')
    res.type(DOCX).send(worksOrderDocx(allFields(order)))
  } catch (err) { next(err) }
})

// Email it through Gmail: { to, cc, subject, message }. Sending a draft issues
// it; an issued one can be sent again as it was. A subcontractor who isn't
// compliant is refused unless ?force=1 and the sender manages subcontractors.
router.post('/:id/send', async (req, res, next) => {
  let claimed = null
  try {
    const order = await load(req, res)
    if (!order) return
    if (order.status === 'Cancelled') return res.status(409).json({ error: order.displayNo + ' is cancelled.' })
    const b = req.body || {}
    const to = String(b.to || '').trim()
    const cc = String(b.cc || '').split(/[,;]/).map((e) => e.trim()).filter(Boolean)
    const subject = String(b.subject || '').trim().slice(0, 200)
    const message = String(b.message || '').trim().slice(0, 5000)
    if (!isEmail(to)) return res.status(400).json({ error: 'Enter the subcontractor’s email address.' })
    if (cc.length > 10 || !cc.every(isEmail)) return res.status(400).json({ error: 'Check the cc addresses (separate them with commas).' })
    if (!subject || !message) return res.status(400).json({ error: 'Enter a subject and a message.' })

    const first = order.status === 'Draft'
    // Never send details the sender hasn't seen.
    if ((await syncDesign(order)).updated) {
      return res.status(409).json({ error: 'The system design has just changed, so “System and products” has been updated. Check it, then send.', order: await view(order) })
    }
    let warning = ''
    if (first) {
      const missing = missingFields(Object.fromEntries(order.fields))
      const sub = order.subcontractor ? await Subcontractor.findById(order.subcontractor).lean() : null
      if (!sub) missing.unshift('Subcontractor')
      if (missing.length) return res.status(400).json({ error: 'Fill in before sending: ' + missing.join(', ') + '.' })
      if (sub.status !== 'Active') return res.status(409).json({ error: sub.name + ' is ' + sub.status.toLowerCase() + '.' })
      const check = compliance(sub)
      if (check.status === 'notCompliant') {
        if (req.query.force !== '1' || !userCan(req.user, 'subcontractors', 'update')) {
          return res.status(409).json({ error: sub.name + ' isn’t compliant: ' + check.problems.join('; ') + '.', problems: check.problems })
        }
        warning = ' (not compliant: ' + check.problems.join('; ') + ')'
      }
    }

    // Claim it, unchanged since it was checked, so two clicks can't send it twice.
    const now = new Date()
    claimed = await WorksOrder.findOneAndUpdate(
      { _id: order._id, updatedAt: order.updatedAt, $or: [{ sendingAt: null }, { sendingAt: { $lt: new Date(now - SENDING_MS) } }] },
      { $set: { sendingAt: now } },
      { new: true },
    )
    if (!claimed) return res.status(409).json({ error: 'This works order is being sent or has just changed. Reload it and check before trying again.' })

    const data = worksOrderDocx(allFields(claimed, first ? { at: now, by: req.user.name } : {}))
    const messageId = await sendMail({
      to,
      cc: cc.join(', '),
      replyTo: isEmail(req.user.email) ? req.user.email : '',
      subject,
      text: message,
      attachments: [{ name: fileName(claimed), contentType: DOCX, data }],
    })

    const sent = claimed
    claimed = null // it has gone: from here a failure mustn't free it to be sent again
    sent.emails.push({ to, cc: cc.join(', '), subject, revision: sent.revision, at: now, by: req.user.name, messageId })
    if (first) Object.assign(sent, { status: 'Issued', issuedAt: now, issuedBy: req.user.name })
    sent.sendingAt = undefined
    await sent.save()

    // They're now one of the job's subcontractors.
    if (first) {
      await Installation.updateOne(
        { _id: sent.installation, 'subcontractors.subcontractor': { $ne: sent.subcontractor } },
        { $push: { subcontractors: { subcontractor: sent.subcontractor, name: sent.subcontractorName, work: 'Works order ' + sent.orderNo, assignedAt: now, assignedBy: req.user.name } } },
      )
    }
    await Activity.create({
      type: 'installation',
      text: 'Works order ' + sent.displayNo + (first ? ' issued to ' : ' sent again to ') + sent.subcontractorName + warning,
      refId: sent.installation,
      by: req.user.name,
    })
    res.json(await view(sent))
  } catch (err) {
    if (claimed) await WorksOrder.updateOne({ _id: claimed._id }, { $unset: { sendingAt: 1 } }).catch(() => {})
    next(err)
  }
})

/** A change of status, logged on the job. */
async function moveTo(order, changes, text, req, res) {
  Object.assign(order, changes)
  await order.save()
  await Activity.create({ type: 'installation', text, refId: order.installation, by: req.user.name })
  res.json(await view(order))
}

// The subcontractor has signed and returned it: { name, date? }
router.post('/:id/accept', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    if (order.status !== 'Issued') return res.status(409).json({ error: 'Only an issued works order can be accepted.' })
    const name = String(req.body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 120)
    if (!name) return res.status(400).json({ error: 'Enter who signed it.' })
    const date = req.body.date ? new Date(req.body.date) : new Date()
    if (Number.isNaN(date.getTime()) || date > new Date()) return res.status(400).json({ error: 'Enter the date it was signed.' })
    await moveTo(order, { status: 'Accepted', acceptedName: name, acceptedAt: date }, 'Works order ' + order.displayNo + ' accepted by ' + order.subcontractorName, req, res)
  } catch (err) { next(err) }
})

// Back to a draft as the next revision, to be changed and sent again.
router.post('/:id/revise', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    if (!['Issued', 'Accepted'].includes(order.status)) return res.status(409).json({ error: 'Only an issued works order can be revised.' })
    const changes = { status: 'Draft', revision: order.revision + 1, issuedAt: undefined, issuedBy: undefined, acceptedAt: undefined, acceptedName: undefined }
    await moveTo(order, changes, 'Works order ' + order.orderNo + ' being revised', req, res)
  } catch (err) { next(err) }
})

router.post('/:id/cancel', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (order) await moveTo(order, { status: 'Cancelled' }, 'Works order ' + order.displayNo + ' cancelled', req, res)
  } catch (err) { next(err) }
})

// Only one that was never sent: the rest are records (cancel them instead).
router.delete('/:id', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    if (order.emails.length) return res.status(409).json({ error: order.displayNo + ' has been sent, so it can’t be deleted. Cancel it instead.' })
    await order.deleteOne()
    res.json({ ok: true })
  } catch (err) { next(err) }
})

export default router
