import crypto from 'node:crypto'
import { getConfig } from './config.js'
import { worksOrderDocx } from './worksOrder.js'

// Works order e-signatures. We sign when it's first sent (routes/worksOrders.js);
// the email carries a private link where the subcontractor reviews and signs it
// to accept the works (routes/publicWorksOrders.js). Both signatures are
// printed in section 9 of the Word document.

export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const SIGN_DAYS = 30

export const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '')
export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')
export const fileName = (order) => 'Works Order ' + order.displayNo + '.docx'

/** The fields for the document, with the ones the app fills in itself. */
export const allFields = (order, issued = {}) => ({
  ...Object.fromEntries(order.fields),
  orderNo: order.displayNo,
  subcontractorName: order.subcontractorName,
  dateIssued: day(issued.at || order.issuedAt),
  issuedName: issued.by || order.issuedBy,
  acceptedName: order.acceptedName,
  acceptedDate: day(order.acceptedAt),
})

/** The Word document as it stands, signatures included. `issued` overrides who issued it and with what signature (while sending). */
export function orderDocx(order, issued = {}) {
  const image = (sig) => (sig?.image?.length ? sig : null)
  return worksOrderDocx(allFields(order, issued), {
    issued: image(issued.signature || order.issueSignature),
    accepted: image(order.acceptSignature),
  })
}

/** Signing links are 32 random bytes, base64url. */
export const isSignToken = (token) => /^[A-Za-z0-9_-]{43}$/.test(String(token || ''))

/** A new signing link for an email to `to`. Only `record` (with its hash) is stored. */
export function newSignToken(to, now = new Date()) {
  const token = crypto.randomBytes(32).toString('base64url')
  return { token, record: { hash: sha256(token), expiresAt: new Date(now.getTime() + SIGN_DAYS * 86400000), to } }
}

/** The web app's address for links (config APP_URL), or null if it isn't known. */
export function appUrl() {
  try { return getConfig().appUrl || null } catch { return null }
}

export const signUrl = (base, token) => base + '/sign/works-order/' + token

/** What the web app may see of a signature: never the image, IP or browser. */
export const signatureSummary = (sig) => (sig?.at ? { name: sig.name, at: sig.at, online: true } : null)

/** The request's details for the record of who signed. */
export const signerDetails = (req) => ({
  ip: String(req.ip || req.socket?.remoteAddress || '').slice(0, 64),
  userAgent: String(req.get('user-agent') || '').slice(0, 300),
})
