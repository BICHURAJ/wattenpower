import express from 'express'
import WorksOrder from '../models/WorksOrder.js'
import Activity from '../models/Activity.js'
import { SECTIONS, printedSections, signatureImage } from '../worksOrder.js'
import { DOCX, allFields, fileName, isSignToken, orderDocx, sha256, signerDetails } from '../worksOrderSigning.js'
import { gmailReady, isEmail, sendMail } from '../gmail.js'
import { rateLimit } from '../middleware/rateLimit.js'

// The subcontractor's side of a works order (client/src/pages/SignWorksOrder.jsx):
// no account, just the private link from the email. They can read it, download
// it and sign it, which accepts it. Mounted at /api/public/works-orders.
const router = express.Router()

router.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 60, message: 'Too many requests. Please wait a few minutes and try again.' }))
// Nothing here should be kept by a browser or proxy.
router.use((req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); next() })

const GONE = 'This link no longer works. The works order may have been changed or cancelled: please ask Watten Power to send it again.'

/** The order the link is for, answering itself when there isn't one it can be used for. */
async function byToken(req, res) {
  const { token } = req.params
  const order = isSignToken(token) ? await WorksOrder.findOne({ 'signToken.hash': sha256(token) }) : null
  if (!order || !['Issued', 'Accepted'].includes(order.status)) {
    res.status(404).json({ error: GONE })
    return null
  }
  if (order.status === 'Issued' && !(order.signToken.expiresAt > new Date())) {
    res.status(410).json({ error: 'This link has expired. Please ask Watten Power to send the works order again.' })
    return null
  }
  return order
}

/** What the signing page shows. */
function summary(order) {
  const fields = allFields(order)
  const accepted = order.status === 'Accepted'
  return {
    displayNo: order.displayNo,
    status: order.status,
    subcontractorName: order.subcontractorName,
    contactName: fields.contactName || '',
    issuedBy: order.issuedBy,
    issuedAt: order.issuedAt,
    issuerSigned: Boolean(order.issueSignature?.at),
    expiresAt: accepted ? null : order.signToken.expiresAt,
    accepted: accepted ? { name: order.acceptedName, at: order.acceptedAt } : null,
    // Section 9, as on the document (signed* = there's a signature picture).
    issue: {
      section: SECTIONS.length + 1, // its number on the document
      issuedName: order.issuedBy, issuedAt: order.issuedAt, issuedSigned: Boolean(order.issueSignature?.image?.length),
      acceptedName: order.acceptedName || '', acceptedAt: order.acceptedAt || null, acceptedSigned: Boolean(order.acceptSignature?.image?.length),
    },
    sections: printedSections(fields),
  }
}

router.get('/:token', async (req, res, next) => {
  try {
    const order = await byToken(req, res)
    if (order) res.json(summary(order))
  } catch (err) { next(err) }
})

router.get('/:token/document', async (req, res, next) => {
  try {
    const order = await byToken(req, res)
    if (!order) return
    res.set('Content-Disposition', 'attachment; filename="' + fileName(order) + '"')
    res.type(DOCX).send(orderDocx(order))
  } catch (err) { next(err) }
})

// The signatures in section 9, for the page: kind = issued | accepted (PNG).
router.get('/:token/signatures/:kind', async (req, res, next) => {
  try {
    const order = await byToken(req, res)
    if (!order) return
    const sig = { issued: order.issueSignature, accepted: order.acceptSignature }[req.params.kind]
    if (!sig?.image?.length) return res.status(404).json({ error: 'Not signed' })
    res.type('png').send(sig.image)
  } catch (err) { next(err) }
})

// Sign to accept: { name, signature (PNG data URL), agree: true }
router.post('/:token/sign', async (req, res, next) => {
  try {
    const order = await byToken(req, res)
    if (!order) return
    if (order.status !== 'Issued') return res.status(409).json({ error: 'This works order has already been accepted.' })
    const b = req.body || {}
    const name = String(b.name || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) // eslint-disable-line no-control-regex
    if (name.length < 2) return res.status(400).json({ error: 'Enter your full name.' })
    if (b.agree !== true) return res.status(400).json({ error: 'Tick the box to confirm you accept the works order.' })
    const signature = signatureImage(b.signature)
    if (!signature) return res.status(400).json({ error: 'Sign in the box (or type your signature) first.' })

    const now = new Date()
    const acceptSignature = { name, at: now, ...signature, ...signerDetails(req), email: order.signToken.to, documentHash: order.issuedHash }
    // Only if it's still issued with this link: two clicks, or a revision meanwhile, can't both win.
    const signed = await WorksOrder.findOneAndUpdate(
      { _id: order._id, status: 'Issued', 'signToken.hash': order.signToken.hash },
      { $set: { status: 'Accepted', acceptedName: name, acceptedAt: now, acceptSignature } },
      { new: true },
    )
    if (!signed) return res.status(409).json({ error: 'This works order has just changed. Reload the page.' })
    await Activity.create({
      type: 'installation',
      text: 'Works order ' + signed.displayNo + ' accepted by ' + signed.subcontractorName + ' (signed online by ' + name + ')',
      refId: signed.installation,
      by: name,
    })

    // A signed copy for them and for whoever issued it. If this fails, it's still accepted.
    const to = signed.signToken?.to
    if (gmailReady() && isEmail(to)) {
      const cc = isEmail(signed.issueSignature?.email) ? signed.issueSignature.email : ''
      await sendMail({
        to,
        cc,
        replyTo: cc,
        subject: 'Signed: Works Order ' + signed.displayNo + ' – Watten Power',
        text: 'Thank you, ' + name + '.\n\nWorks Order ' + signed.displayNo + ' was signed online on ' + now.toLocaleString('en-GB', { timeZone: 'Europe/London' }) +
          '. The signed copy is attached for your records.\n\nKind regards,\nWatten Power',
        attachments: [{ name: fileName(signed), contentType: DOCX, data: orderDocx(signed) }],
      }).catch((err) => console.error('[works order] signed copy not emailed:', err.message))
    }
    res.json(summary(signed))
  } catch (err) { next(err) }
})

export default router
