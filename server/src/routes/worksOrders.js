import express from 'express'
import mongoose from 'mongoose'
import WorksOrder, { HIRE_STATUSES, WORK_STATUSES, WORKS_ORDER_STATUSES, isAccepted, wasIssued } from '../models/WorksOrder.js'
import Installation from '../models/Installation.js'
import Subcontractor from '../models/Subcontractor.js'
import Activity from '../models/Activity.js'
import { userCan } from '../permissions.js'
import { compliance } from '../subcontractorRules.js'
import { SECTIONS, TYPES, applyScaffolder, cleanFields, contactOf, isType, missingFields, signatureImage, subcontractorFields, supervisorFor, typeOf } from '../worksOrder.js'
import { DOCX, allFields, appUrl, sendDocument, contentHash, draftSignature, emailSignedCopy, fileName, newSignToken, orderDocx, sha256, signUrl, signatureSummary, signerDetails, titleOf, SHARED_LINK_DAYS, SIGN_DAYS } from '../worksOrderSigning.js'
import { bookScaffolder, createWorksOrder, hireDates, jobFields, jobFollowsHire, syncDesign, workDates } from '../worksOrderService.js'
import { gmailReady, isEmail, sendMail } from '../gmail.js'

// Jobs > Works Orders (client/src/pages/WorksOrders.jsx). Mounted behind
// authorize('worksOrders'): changing, sending and accepting need update.
const router = express.Router()

const SENDING_MS = 2 * 60 * 1000 // a send that never finished stops blocking after this
const isId = (id) => mongoose.isValidObjectId(id)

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

/** One order as its page needs it: up to date with the system design, what's missing, and the email ready to check. */
async function view(order) {
  const design = await syncDesign(order)
  await order.populate(POPULATE)
  const sub = order.subcontractor ? await Subcontractor.findById(order.subcontractor).lean() : null
  const check = sub ? compliance(sub) : null
  const fields = Object.fromEntries(order.fields)
  const contact = contactOf(sub, order.contact)
  // Signature images, the signing link's hash and who-signed-from-where stay on the server.
  const { issueSignature, acceptSignature, signToken, issuedHash, ...plain } = order.toObject({ flattenMaps: true })
  const online = Boolean(appUrl())
  const kind = typeOf(order.type)
  return {
    ...plain,
    type: isType(order.type) ? order.type : 'installation',
    title: titleOf(order),
    displayNo: order.displayNo,
    // As printed in section 1: when we signed, else when it was sent ('' until then).
    dateIssued: allFields(order).dateIssued,
    signatures: { issued: signatureSummary(issueSignature, order), accepted: signatureSummary(acceptSignature, order) },
    // The link in the last email, while it can still be used.
    signLink: order.status === 'Issued' && signToken?.expiresAt > new Date() ? { to: signToken.to, expiresAt: signToken.expiresAt, shared: Boolean(signToken.shared) } : null,
    eSign: online,
    wasIssued: wasIssued(order),
    missing: [...(order.subcontractor ? [] : [order.type === 'scaffolding' ? 'Scaffolder' : 'Subcontractor']), ...missingFields(fields, order.type)],
    design,
    contact: contact?._id || null,
    contacts: (sub?.contacts || []).map(({ _id, name, role, phone, email, primary }) => ({ _id, name, role, phone, email, primary })),
    compliance: check && { status: check.status, problems: check.problems },
    email: {
      to: contact?.email || sub?.email || '',
      // No client name or address here: they're in the attachment.
      subject: titleOf(order) + ' – Watten Power',
      message: 'Hello' + (fields.contactName ? ' ' + fields.contactName.split(' ')[0] : '') + ',\n\n' +
        'Please find attached ' + titleOf(order) + (order.type === 'scaffolding'
          ? (fields.erectBy ? ', with the scaffold to be up by ' + fields.erectBy.split('-').reverse().join('/') : '')
          : (fields.startDate ? ', starting ' + fields.startDate.split('-').reverse().join('/') : '')) + '.\n\n' +
        (online ? 'Please check the details and accept the works by signing it online, using the link at the end of this email.\n\n' : 'Please check the details, sign section ' + (kind.sections.length + 1) + ' and return it to accept the works.\n\n') +
        'If anything needs changing, reply to this email.\n\nKind regards,\n' + (fields.wpContact ? fields.wpContact + '\n' : '') + 'Watten Power',
    },
  }
}

const formOf = (sections) => sections.map((s) => ({ ...s, fields: s.fields.filter((f) => !f.auto) }))
router.get('/config', (req, res) => res.json({
  sections: formOf(SECTIONS), // the installation form, as before
  types: Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, { label: t.label, title: t.title, sections: formOf(t.sections) }])),
  statuses: WORKS_ORDER_STATUSES,
  emailReady: gmailReady(),
}))

// List: ?installation=, ?status=, ?type=, ?q= (number, subcontractor, client, site)
router.get('/', async (req, res, next) => {
  try {
    const filter = {}
    if (req.query.installation) {
      if (!isId(req.query.installation)) return res.json({ items: [] })
      filter.installation = req.query.installation
    }
    if (WORKS_ORDER_STATUSES.includes(req.query.status)) filter.status = req.query.status
    // Orders from before there were kinds have no type: they're installation ones.
    if (req.query.type === 'scaffolding') filter.type = 'scaffolding'
    else if (req.query.type === 'installation') filter.type = { $ne: 'scaffolding' }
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
        type: o.type === 'scaffolding' ? 'scaffolding' : 'installation',
        status: o.status,
        installation: o.installation,
        client: o.client,
        subcontractor: o.subcontractor,
        subcontractorName: o.subcontractorName,
        startDate: o.fields.get(o.type === 'scaffolding' ? 'erectBy' : 'startDate') || '',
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

// Another works order for a job: { installationId, type: installation | scaffolding }.
// (The first installation one is drafted when its quote is accepted.)
router.post('/', async (req, res, next) => {
  try {
    const type = req.body?.type || 'installation'
    if (!isType(type)) return res.status(400).json({ error: 'Choose the kind of works order.' })
    const order = isId(req.body?.installationId) ? await createWorksOrder(req.body.installationId, req.user, type) : null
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
    if (b.fields && typeof b.fields === 'object') for (const [k, v] of Object.entries(cleanFields(b.fields, order.type))) order.fields.set(k, v)
    if ('subcontractor' in b && String(b.subcontractor || '') !== String(order.subcontractor || '')) {
      const sub = isId(b.subcontractor) ? await Subcontractor.findById(b.subcontractor).lean() : null
      if (b.subcontractor && !sub) return res.status(404).json({ error: 'Subcontractor not found' })
      if (order.type === 'scaffolding') {
        if (sub && !sub.trades?.includes('scaffolding')) return res.status(400).json({ error: sub.name + ' isn’t listed as a scaffolder. Add the Scaffolding trade to them first.' })
      } else {
        const [from, job] = await Promise.all([
          order.subcontractor ? Subcontractor.findById(order.subcontractor).select('contacts').lean() : null,
          Installation.findById(order.installation).select('engineer').populate('engineer', 'name').lean(),
        ])
        order.fields.set('supervisor', supervisorFor(order.fields.get('supervisor'), { from, to: sub, engineer: job?.engineer?.name }))
      }
      order.subcontractor = sub?._id
      order.subcontractorName = sub?.name
      order.contact = contactOf(sub)?._id
      for (const [k, v] of Object.entries(cleanFields(subcontractorFields(sub), order.type))) order.fields.set(k, v)
      if (order.type === 'scaffolding') applyScaffolder(order.fields, sub) // their rates
    }
    if (b.contact) {
      const sub = order.subcontractor ? await Subcontractor.findById(order.subcontractor).lean() : null
      if (!sub?.contacts?.some((c) => String(c._id) === String(b.contact))) return res.status(404).json({ error: 'That person isn’t one of the subcontractor’s contacts.' })
      order.contact = b.contact
      const { contactName, contactDetails } = cleanFields(subcontractorFields(sub, b.contact), order.type)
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
    const found = await jobFields(order.installation, req.user, order.type)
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

// The works order as it stands: Word, or ?format=pdf.
router.get('/:id/document', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    await syncDesign(order)
    await sendDocument(req, res, order)
  } catch (err) { next(err) }
})

// A signature as it's printed in section 9: kind = issued | accepted (PNG).
router.get('/:id/signatures/:kind', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    const sig = { issued: order.issueSignature, accepted: order.acceptSignature }[req.params.kind]
    if (!sig?.image?.length) return res.status(404).json({ error: 'Not signed' })
    res.set('Cache-Control', 'private, no-store').type('png').send(sig.image)
  } catch (err) { next(err) }
})

const readName = (v) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) // eslint-disable-line no-control-regex

// Sign a draft for Watten Power (section 9): { signature }. It goes out with
// the works order when it's sent, if the details are still as signed and the
// same person sends it.
router.post('/:id/sign', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order || !draftOnly(order, res)) return
    const signature = signatureImage(req.body?.signature)
    if (!signature) return res.status(400).json({ error: 'Sign in the box (or type your signature) first.' })
    await syncDesign(order)
    order.issueSignature = { name: req.user.name, at: new Date(), ...signature, ...signerDetails(req), email: req.user.email, userId: req.user._id, contentHash: contentHash(order) }
    await order.save()
    res.json(await view(order))
  } catch (err) { next(err) }
})

router.delete('/:id/sign', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order || !draftOnly(order, res)) return
    order.issueSignature = undefined
    await order.save()
    res.json(await view(order))
  } catch (err) { next(err) }
})

// The subcontractor signs on this device, in front of us (section 9): { name, signature, agree: true }. That accepts it.
router.post('/:id/sign-in-person', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    if (order.status !== 'Issued') return res.status(409).json({ error: 'Only an issued works order can be accepted.' })
    const name = readName(req.body?.name)
    if (name.length < 2) return res.status(400).json({ error: 'Enter the full name of the person signing.' })
    if (req.body.agree !== true) return res.status(400).json({ error: 'They need to tick the box to confirm they accept the works order.' })
    const signature = signatureImage(req.body.signature)
    if (!signature) return res.status(400).json({ error: 'Sign in the box (or type the signature) first.' })
    const now = new Date()
    const acceptSignature = { name, at: now, ...signature, ...signerDetails(req), documentHash: order.issuedHash, witnessedBy: req.user.name }
    const signed = await WorksOrder.findOneAndUpdate(
      { _id: order._id, status: 'Issued', updatedAt: order.updatedAt },
      { $set: { status: 'Accepted', acceptedName: name, acceptedAt: now, acceptSignature }, $unset: { signToken: 1 } },
      { new: true },
    )
    if (!signed) return res.status(409).json({ error: 'This works order has just changed. Reload it.' })
    await Activity.create({
      type: 'installation',
      text: 'Works order ' + signed.displayNo + ' accepted by ' + signed.subcontractorName + ' (signed in person by ' + name + ')',
      refId: signed.installation,
      by: req.user.name,
    })
    await emailSignedCopy(signed, { name, how: 'in person' })
    res.json(await view(signed))
  } catch (err) { next(err) }
})

/**
 * Whether a draft can be issued, by email or by signing link: signed by this
 * user, complete, and to an active, compliant subcontractor (or ?force=1).
 * Returns { signature, warning }, or null having answered with what's wrong.
 */
async function checkIssue(order, req, res) {
  const b = req.body || {}
  const refuse = (code, body) => { res.status(code).json(body); return null }
  let signature = null
  let warning = ''
  if (b.signature) {
    signature = signatureImage(b.signature)
    if (!signature) return refuse(400, { error: 'Sign the works order before sending it.' })
  } else {
    // Signed on the draft: by the sender, on these details.
    const own = draftSignature(order)
    if (!own || String(own.userId) !== String(req.user._id)) return refuse(400, { error: 'Sign the works order before sending it.' })
    signature = own
  }
  const missing = missingFields(Object.fromEntries(order.fields), order.type)
  const sub = order.subcontractor ? await Subcontractor.findById(order.subcontractor).lean() : null
  if (!sub) missing.unshift(order.type === 'scaffolding' ? 'Scaffolder' : 'Subcontractor')
  if (missing.length) return refuse(400, { error: 'Fill in before sending: ' + missing.join(', ') + '.' })
  if (sub.status !== 'Active') return refuse(409, { error: sub.name + ' is ' + sub.status.toLowerCase() + '.' })
  const check = compliance(sub)
  if (check.status === 'notCompliant') {
    if (req.query.force !== '1' || !userCan(req.user, 'subcontractors', 'update')) {
      return refuse(409, { error: sub.name + ' isn’t compliant: ' + check.problems.join('; ') + '.', problems: check.problems })
    }
    warning = ' (not compliant: ' + check.problems.join('; ') + ')'
  }
  return { signature, warning }
}

/** Who signed for us, as kept on the order: what's on the draft, or a new signature from this user. */
const issuerSignature = (order, signature, req, now) => (signature === order.issueSignature ? order.issueSignature.toObject()
  : signature && { name: req.user.name, at: now, ...signature, ...signerDetails(req), email: req.user.email, userId: req.user._id })

/** Just issued: a scaffolder is booked on the job's scaffolding; anyone else is now one of the job's subcontractors. */
async function joinJob(order, req, now) {
  if (order.type === 'scaffolding') return bookScaffolder(order, req.user)
  await Installation.updateOne(
    { _id: order.installation, 'subcontractors.subcontractor': { $ne: order.subcontractor } },
    { $push: { subcontractors: { subcontractor: order.subcontractor, name: order.subcontractorName, work: 'Works order ' + order.orderNo, assignedAt: now, assignedBy: req.user.name } } },
  )
}

// Email it through Gmail: { to, cc, subject, message, signature }. Sending a
// draft issues it, signed by the sender (signature: a PNG data URL, or their
// signature already on the draft from POST /:id/sign); an issued
// one can be sent again as it was. Until it's accepted, the email ends with a
// new private link to review and sign it online (the last email's link
// replaces any before). A subcontractor who isn't compliant is refused unless
// ?force=1 and the sender manages subcontractors.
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
    let signature = null
    if (first) {
      const ok = await checkIssue(order, req, res)
      if (!ok) return
      signature = ok.signature
      warning = ok.warning
    }

    // Claim it, unchanged since it was checked, so two clicks can't send it twice.
    const now = new Date()
    claimed = await WorksOrder.findOneAndUpdate(
      { _id: order._id, updatedAt: order.updatedAt, $or: [{ sendingAt: null }, { sendingAt: { $lt: new Date(now - SENDING_MS) } }] },
      { $set: { sendingAt: now } },
      { new: true },
    )
    if (!claimed) return res.status(409).json({ error: 'This works order is being sent or has just changed. Reload it and check before trying again.' })

    const issueSignature = issuerSignature(order, signature, req, now)
    const data = orderDocx(claimed, first ? { at: now, by: req.user.name, signature: issueSignature } : {})
    // Until it's accepted, a link to review and sign it online.
    const base = !isAccepted(claimed.status) && appUrl()
    const link = base ? newSignToken(to, now) : null
    const text = link
      ? message + '\n\n——\nReview and sign ' + titleOf(claimed) + ' online:\n' + signUrl(base, link.token) +
        '\nThis link is for you only and works for ' + SIGN_DAYS + ' days.' + (first ? '' : ' Links in earlier emails no longer work.')
      : message
    const messageId = await sendMail({
      to,
      cc: cc.join(', '),
      replyTo: isEmail(req.user.email) ? req.user.email : '',
      subject,
      text,
      attachments: [{ name: fileName(claimed), contentType: DOCX, data }],
    })

    const sent = claimed
    claimed = null // it has gone: from here a failure mustn't free it to be sent again
    sent.emails.push({ to, cc: cc.join(', '), subject, revision: sent.revision, at: now, by: req.user.name, messageId })
    if (first) Object.assign(sent, { status: 'Issued', issuedAt: now, issuedBy: req.user.name, issueSignature })
    sent.issuedHash = sha256(data)
    if (link) sent.signToken = link.record
    sent.sendingAt = undefined
    await sent.save()

    if (first) await joinJob(sent, req, now)
    await Activity.create({
      type: 'installation',
      text: (sent.type === 'scaffolding' ? 'Scaffolding works order ' : 'Works order ') + sent.displayNo + (first ? ' issued to ' : ' sent again to ') + sent.subcontractorName + warning,
      refId: sent.installation,
      by: req.user.name,
    })
    res.json(await view(sent))
  } catch (err) {
    if (claimed) await WorksOrder.updateOne({ _id: claimed._id }, { $unset: { sendingAt: 1 } }).catch(() => {})
    next(err)
  }
})

// A private link to review and sign it, for staff to pass on themselves
// (WhatsApp, text...): { signature } to issue a draft, as when it's emailed
// (same checks). Works for SHARED_LINK_DAYS and replaces any link before it.
// The link is in this answer only: just its hash is kept.
router.post('/:id/link', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    if (!['Draft', 'Issued'].includes(order.status)) return res.status(409).json({ error: order.displayNo + ' is ' + order.status.toLowerCase() + ', so it can’t be signed.' })
    const base = appUrl()
    if (!base) return res.status(409).json({ error: 'The server doesn’t know the web app’s address (set APP_URL), so it can’t make a link.' })
    if ((await syncDesign(order)).updated) {
      return res.status(409).json({ error: 'The system design has just changed, so “System and products” has been updated. Check it, then create the link.', order: await view(order) })
    }
    const first = order.status === 'Draft'
    const ok = first ? await checkIssue(order, req, res) : { signature: null, warning: '' }
    if (!ok) return

    const now = new Date()
    const issueSignature = issuerSignature(order, ok.signature, req, now)
    const link = newSignToken('', now, SHARED_LINK_DAYS)
    const issuedHash = sha256(orderDocx(order, first ? { at: now, by: req.user.name, signature: issueSignature } : {}))
    // Only if it's unchanged since it was checked, and isn't being emailed.
    const changed = await WorksOrder.findOneAndUpdate(
      { _id: order._id, status: order.status, updatedAt: order.updatedAt, $or: [{ sendingAt: null }, { sendingAt: { $lt: new Date(now - SENDING_MS) } }] },
      { $set: { signToken: { ...link.record, shared: true }, issuedHash, ...(first ? { status: 'Issued', issuedAt: now, issuedBy: req.user.name, issueSignature } : {}) } },
      { new: true },
    )
    if (!changed) return res.status(409).json({ error: 'This works order is being sent or has just changed. Reload it.' })
    if (first) await joinJob(changed, req, now)
    await Activity.create({
      type: 'installation',
      text: titleOf(changed) + (first ? ' issued to ' + changed.subcontractorName + ' with a signing link' : ': new signing link made for ' + changed.subcontractorName) + ok.warning,
      refId: changed.installation,
      by: req.user.name,
    })
    res.set('Cache-Control', 'no-store')
    res.json({ order: await view(changed), url: signUrl(base, link.token), expiresAt: link.record.expiresAt })
  } catch (err) { next(err) }
})

// Turn off the signing link, emailed or shared, before it's used.
router.delete('/:id/link', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    const changed = await WorksOrder.findOneAndUpdate({ _id: order._id, status: 'Issued' }, { $unset: { signToken: 1 } }, { new: true })
    if (!changed) return res.status(409).json({ error: order.displayNo + ' isn’t waiting to be signed.' })
    await Activity.create({ type: 'installation', text: titleOf(changed) + ': signing link turned off', refId: changed.installation, by: req.user.name })
    res.json(await view(changed))
  } catch (err) { next(err) }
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
    // Signed on paper: the online link is no longer needed.
    await moveTo(order, { status: 'Accepted', acceptedName: name, acceptedAt: date, signToken: undefined }, 'Works order ' + order.displayNo + ' accepted by ' + order.subcontractorName + ' (signed copy received)', req, res)
  } catch (err) { next(err) }
})

// An installation works order's work, once accepted: { status: Accepted |
// In Progress | Completed, date? (when, default now) }. Going back a stage
// undoes it. The job's own status and progress steps are left to the engineers.
router.post('/:id/work', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    if (order.type === 'scaffolding') return res.status(400).json({ error: 'A scaffolding works order moves on through its hire.' })
    if (!isAccepted(order.status)) return res.status(409).json({ error: order.displayNo + ' has to be accepted by the subcontractor first.' })
    const b = req.body || {}
    if (!['Accepted', ...WORK_STATUSES].includes(b.status)) return res.status(400).json({ error: 'Choose the status of the work.' })
    if (b.status === order.status) return res.status(409).json({ error: order.displayNo + ' is already ' + order.status.toLowerCase() + '.' })
    const date = b.date ? new Date(b.date) : new Date()
    if (Number.isNaN(date.getTime()) || date > new Date(Date.now() + 60000)) return res.status(400).json({ error: 'Enter a date that isn’t in the future.' })
    const started = order.work?.startedAt
    if (b.status === 'Completed' && started && date.toISOString().slice(0, 10) < started.toISOString().slice(0, 10)) {
      return res.status(400).json({ error: 'The work can’t be completed before it started.' })
    }
    const changed = await WorksOrder.findOneAndUpdate(
      { _id: order._id, status: order.status, updatedAt: order.updatedAt },
      { $set: { status: b.status, work: workDates(order.work, b.status, date) } },
      { new: true },
    )
    if (!changed) return res.status(409).json({ error: 'This works order has just changed. Reload it.' })
    await Activity.create({
      type: 'installation',
      text: 'Works order ' + changed.displayNo + ': ' + b.status.toLowerCase() + ' (' + changed.subcontractorName + ')',
      refId: changed.installation,
      by: req.user.name,
    })
    res.json(await view(changed))
  } catch (err) { next(err) }
})

// A scaffolding works order's hire, once accepted: { status: Accepted | Hired |
// Pending removal | Removed, date? (when, default now), email? (Pending removal:
// email the scaffolder asking for it to be struck) }. Going back a stage undoes
// it. The job's scaffolding status follows (jobFollowsHire): the answer's
// `jobNote` says if it couldn't.
router.post('/:id/hire', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    if (order.type !== 'scaffolding') return res.status(400).json({ error: 'Only a scaffolding works order is hired.' })
    if (!isAccepted(order.status)) return res.status(409).json({ error: order.displayNo + ' has to be accepted by the scaffolder first.' })
    const b = req.body || {}
    if (!['Accepted', ...HIRE_STATUSES].includes(b.status)) return res.status(400).json({ error: 'Choose the hire status.' })
    if (b.status === order.status) return res.status(409).json({ error: order.displayNo + ' is already ' + order.status.toLowerCase() + '.' })
    const date = b.date ? new Date(b.date) : new Date()
    if (Number.isNaN(date.getTime()) || date > new Date(Date.now() + 60000)) return res.status(400).json({ error: 'Enter a date that isn’t in the future.' })

    let emailed = ''
    if (b.status === 'Pending removal' && b.email === true) {
      const sub = order.subcontractor ? await Subcontractor.findById(order.subcontractor).lean() : null
      const to = contactOf(sub, order.contact)?.email || sub?.email || order.emails.at(-1)?.to
      if (!gmailReady()) return res.status(409).json({ error: 'Gmail isn’t connected, so the removal request can’t be emailed. Untick the email and tell them yourself.' })
      if (!isEmail(to)) return res.status(400).json({ error: 'There’s no email address for ' + (order.subcontractorName || 'the scaffolder') + '. Untick the email and tell them yourself.' })
      const fields = Object.fromEntries(order.fields)
      await sendMail({
        to,
        replyTo: isEmail(req.user.email) ? req.user.email : '',
        subject: 'Removal request: ' + titleOf(order) + ' – Watten Power',
        text: 'Hello' + (fields.contactName ? ' ' + fields.contactName.split(' ')[0] : '') + ',\n\n' +
          'Please dismantle and remove the scaffold under ' + titleOf(order) + (fields.siteAddress ? ' at ' + fields.siteAddress.replace(/\n/g, ', ') : '') +
          '. Under clause 9 it should be removed, and the site left clear, within 3 working days of this request.\n\n' +
          'Please reply to confirm the date it will come down.\n\nKind regards,\n' + req.user.name + '\nWatten Power',
      })
      emailed = to
    }

    const changed = await WorksOrder.findOneAndUpdate(
      { _id: order._id, status: order.status, updatedAt: order.updatedAt },
      { $set: { status: b.status, hire: hireDates(order.hire, b.status, date) } },
      { new: true },
    )
    if (!changed) return res.status(409).json({ error: 'This works order has just changed. Reload it.' })
    await Activity.create({
      type: 'installation',
      text: 'Scaffolding works order ' + changed.displayNo + ': ' + b.status.toLowerCase() + (emailed ? ' (removal requested from ' + emailed + ')' : ''),
      refId: changed.installation,
      by: req.user.name,
    })
    const jobNote = await jobFollowsHire(changed, req.user, { date, onSite: userCan(req.user, 'installationProgress', 'update') })
    res.json({ ...(await view(changed)), jobNote, emailed })
  } catch (err) { next(err) }
})

// Back to a draft as the next revision, to be changed and sent again.
router.post('/:id/revise', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    if (!['Issued', 'Accepted'].includes(order.status)) return res.status(409).json({ error: 'Only an issued works order can be revised.' })
    // Both sign again: what was signed was the old revision.
    const changes = {
      status: 'Draft', revision: order.revision + 1, issuedAt: undefined, issuedBy: undefined, acceptedAt: undefined, acceptedName: undefined,
      issueSignature: undefined, acceptSignature: undefined, issuedHash: undefined, signToken: undefined,
    }
    await moveTo(order, changes, 'Works order ' + order.orderNo + ' being revised', req, res)
  } catch (err) { next(err) }
})

router.post('/:id/cancel', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (order) await moveTo(order, { status: 'Cancelled', signToken: undefined }, 'Works order ' + order.displayNo + ' cancelled', req, res)
  } catch (err) { next(err) }
})

// Only one that was never sent: the rest are records (cancel them instead).
router.delete('/:id', async (req, res, next) => {
  try {
    const order = await load(req, res)
    if (!order) return
    if (wasIssued(order)) return res.status(409).json({ error: order.displayNo + ' has been sent, so it can’t be deleted. Cancel it instead.' })
    await order.deleteOne()
    res.json({ ok: true })
  } catch (err) { next(err) }
})

export default router
