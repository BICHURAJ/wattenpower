import crypto from 'node:crypto'
import { getConfig } from './config.js'
import { typeOf, worksOrderDocx } from './worksOrder.js'
import { gmailReady, isEmail, sendMail } from './gmail.js'
import { docxToPdf } from './pdf.js'

// Works order e-signatures. We sign when it's first sent (routes/worksOrders.js);
// the email carries a private link where the subcontractor reviews and signs it
// to accept the works (routes/publicWorksOrders.js). Both signatures are
// printed in section 9 of the Word document.

export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const SIGN_DAYS = 30
export const SHARED_LINK_DAYS = 7 // a link staff pass on themselves: shorter, as we can't tell where it ends up

export const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '')
export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')
/** "Works Order WO-2026-01" or "Scaffolding Works Order WO-2026-02". */
export const titleOf = (order) => typeOf(order.type).title + ' ' + order.displayNo
export const fileName = (order, ext = 'docx') => titleOf(order) + '.' + ext

/** Our signature as it stands: given while sending, else on the order (on a draft, only while the details are as signed). */
const ourSignature = (order, issued = {}) => issued.signature || (order.status === 'Draft' ? draftSignature(order) : order.issueSignature)

/**
 * The fields for the document, with the ones the app fills in itself. The
 * issue date (section 1's "Date issued" and the last section's date for Watten
 * Power) is when Watten Power signed, else when it was sent; with the name, it
 * comes from the signature, so a draft that's been signed shows them before it's sent.
 */
export function allFields(order, issued = {}) {
  const sig = ourSignature(order, issued)
  const issuedAt = issued.at || order.issuedAt
  return {
    ...Object.fromEntries(order.fields),
    orderNo: order.displayNo,
    subcontractorName: order.subcontractorName,
    dateIssued: day(sig?.at || issuedAt),
    issuedName: issued.by || order.issuedBy || sig?.name || '',
    issueDate: day(sig?.at || issuedAt),
    acceptedName: order.acceptedName,
    acceptedDate: day(order.acceptedAt),
    acceptedBy: order.subcontractorName || 'the Subcontractor',
  }
}

/** The Word document as it stands, signatures included. `issued` overrides who issued it and with what signature (while sending). */
export function orderDocx(order, issued = {}) {
  const image = (sig) => (sig?.image?.length ? sig : null)
  return worksOrderDocx(allFields(order, issued), {
    issued: image(ourSignature(order, issued)),
    accepted: image(order.acceptSignature),
  }, order.type)
}

/** Answers with the document as it stands: Word, or a PDF (?format=pdf unless `format` says). */
export async function sendDocument(req, res, order, format = req.query.format) {
  const docx = orderDocx(order)
  if (format === 'pdf') {
    const pdf = await docxToPdf(docx)
    res.set('Content-Disposition', 'attachment; filename="' + fileName(order, 'pdf') + '"')
    return res.type('pdf').send(pdf)
  }
  res.set('Content-Disposition', 'attachment; filename="' + fileName(order) + '"')
  res.type(DOCX).send(docx)
}

/** Signing links are 32 random bytes, base64url. */
export const isSignToken = (token) => /^[A-Za-z0-9_-]{43}$/.test(String(token || ''))

/** A new signing link for an email to `to`. Only `record` (with its hash) is stored. */
export function newSignToken(to, now = new Date(), days = SIGN_DAYS) {
  const token = crypto.randomBytes(32).toString('base64url')
  return { token, record: { hash: sha256(token), expiresAt: new Date(now.getTime() + days * 86400000), to } }
}

/** A URL safe to log: a signing link's token is a key, so it's left out. */
export const redactUrl = (url) => String(url || '').replace(/(\/public\/works-orders\/)[^/?#]+/gi, '$1[token]')

/** The web app's address for links (config APP_URL), or null if it isn't known. */
export function appUrl() {
  try { return getConfig().appUrl || null } catch { return null }
}

export const signUrl = (base, token) => base + '/sign/works-order/' + token

/**
 * What a signature on a draft vouches for: the details, who it's for and the
 * revision. If any of them changes afterwards, the signature no longer counts.
 */
export function contentHash(order) {
  const fields = Object.fromEntries([...order.fields.entries()].filter(([, v]) => v).sort(([a], [b]) => a.localeCompare(b)))
  return sha256(JSON.stringify({ fields, subcontractor: String(order.subcontractor || ''), contact: String(order.contact || ''), revision: order.revision }))
}

/** Our signature on a draft, if it still counts: the details haven't changed since. */
export const draftSignature = (order) => {
  const sig = order.issueSignature
  return sig?.image?.length && sig.contentHash === contentHash(order) ? sig : null
}

/** What the web app may see of a signature: never the image, IP or browser. */
export const signatureSummary = (sig, order) => (sig?.at
  ? {
      name: sig.name,
      at: sig.at,
      online: true,
      ...(sig.userId ? { userId: String(sig.userId) } : {}),
      ...(sig.witnessedBy ? { witnessedBy: sig.witnessedBy } : {}),
      // On a draft: the details have changed since, so it must be signed again.
      ...(order?.status === 'Draft' ? { stale: !draftSignature(order) } : {}),
    }
  : null)

/** Emails the signed works order to the subcontractor, copied to whoever issued it. Never throws: it's accepted either way. Returns whether it was sent. */
export async function emailSignedCopy(order, { name, how }) {
  const to = order.signToken?.to || order.emails.at(-1)?.to
  if (!gmailReady() || !isEmail(to)) return false
  const cc = isEmail(order.issueSignature?.email) ? order.issueSignature.email : ''
  return sendMail({
    to,
    cc,
    replyTo: cc,
    subject: 'Signed: ' + titleOf(order) + ' – Watten Power',
    text: 'Thank you, ' + name + '.\n\n' + titleOf(order) + ' was signed ' + how + ' on ' + order.acceptedAt.toLocaleString('en-GB', { timeZone: 'Europe/London' }) +
      '. The signed copy is attached for your records.\n\nKind regards,\nWatten Power',
    attachments: [{ name: fileName(order), contentType: DOCX, data: orderDocx(order) }],
  }).then(() => true, (err) => { console.error('[works order] signed copy not emailed:', err.message); return false })
}

/** The request's details for the record of who signed. */
export const signerDetails = (req) => ({
  ip: String(req.ip || req.socket?.remoteAddress || '').slice(0, 64),
  userAgent: String(req.get('user-agent') || '').slice(0, 300),
})
