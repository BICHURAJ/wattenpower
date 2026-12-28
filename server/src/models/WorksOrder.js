import mongoose from 'mongoose'

// A works order: the instruction to a subcontractor to do a job (Jobs > Works
// Orders). A draft is made when a quotation is accepted; it's issued by
// emailing it, after which its details are locked (revise it to change them).
//
//   Draft -> Issued (emailed) -> Accepted (the subcontractor signed it)
//   Issued -> Accepted also happens when the subcontractor signs online.
//   Issued / Accepted -> Draft, next revision (POST /:id/revise)
//   Installation only, once accepted (POST /:id/work):
//   Accepted -> In Progress (they've started) -> Completed (their work is done)
//   Scaffolding only, once accepted (POST /:id/hire):
//   Accepted -> Hired (the scaffold is up) -> Pending removal (we've asked for it
//   to be struck) -> Removed. These follow the job's scaffolding status too.
export const HIRE_STATUSES = ['Hired', 'Pending removal', 'Removed']
export const WORK_STATUSES = ['In Progress', 'Completed']
export const WORKS_ORDER_STATUSES = ['Draft', 'Issued', 'Accepted', ...WORK_STATUSES, ...HIRE_STATUSES, 'Cancelled']
/** Accepted by the subcontractor, whatever has happened since. */
export const ACCEPTED_STATUSES = ['Accepted', ...WORK_STATUSES, ...HIRE_STATUSES]
export const isAccepted = (status) => ACCEPTED_STATUSES.includes(status)

/** It has gone out at some point (by email or a signing link), so it's a record to keep. */
export const wasIssued = (order) => Boolean(order.emails?.length || order.issuedAt || order.revision)
/** The same, as a query. */
export const WAS_ISSUED = { $or: [{ 'emails.0': { $exists: true } }, { issuedAt: { $ne: null } }, { revision: { $gt: 0 } }] }

const EmailSchema = new mongoose.Schema({
  to: String,
  cc: String,
  subject: String,
  revision: Number,
  at: Date,
  by: String,
  messageId: String, // Gmail's id
}, { _id: false })

// An electronic signature, with what's needed to show who signed and when.
const SignatureSchema = new mongoose.Schema({
  name: String, // typed by the signer
  at: Date,
  image: Buffer, // PNG, as drawn (or typed) on screen
  width: Number,
  height: Number,
  ip: String,
  userAgent: String,
  email: String, // the issuer's login email; for acceptance, the address the link was sent to
  documentHash: String, // acceptance: sha256 of the document they were sent
  userId: mongoose.Schema.Types.ObjectId, // issue: the signed-in user who signed
  contentHash: String, // issue, signed on a draft: the details signed (contentHash in worksOrderSigning.js)
  witnessedBy: String, // acceptance signed in person on a staff device: who handed it over
}, { _id: false })

const WorksOrderSchema = new mongoose.Schema({
  orderNo: { type: String, unique: true },
  revision: { type: Number, default: 0 },
  // installation: to the subcontractor doing the job; scaffolding: to the scaffolder (TYPES in worksOrder.js).
  type: { type: String, enum: ['installation', 'scaffolding'], default: 'installation', index: true },
  installation: { type: mongoose.Schema.Types.ObjectId, ref: 'Installation', required: true, index: true },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
  quotation: { type: mongoose.Schema.Types.ObjectId, ref: 'Quotation' },
  subcontractor: { type: mongoose.Schema.Types.ObjectId, ref: 'Subcontractor' },
  subcontractorName: String, // kept if the subcontractor is deleted
  contact: { type: mongoose.Schema.Types.ObjectId }, // the person there it's for (one of the subcontractor's contacts)
  status: { type: String, enum: WORKS_ORDER_STATUSES, default: 'Draft', index: true },
  // The form: field key -> text (worksOrder.js).
  fields: { type: Map, of: String, default: () => ({}) },
  // What was last taken from the job's system design (designChanges in worksOrder.js).
  designPulled: { type: Map, of: String, default: () => ({}) },
  issuedAt: Date,
  issuedBy: String,
  acceptedAt: Date,
  acceptedName: String, // who signed for the subcontractor
  issueSignature: SignatureSchema, // ours: given on the draft (section 9) or when it's first sent
  acceptSignature: SignatureSchema, // the subcontractor's, signed online (routes/publicWorksOrders.js)
  issuedHash: String, // sha256 of the document last emailed
  // The private "review and sign" link in the email. Only its hash is kept;
  // each email gets a new one, and it goes once signed, revised or cancelled.
  signToken: { hash: { type: String, index: true, sparse: true }, expiresAt: Date, to: String, shared: Boolean }, // shared: made by staff to pass on themselves, not emailed
  // Scaffolding hire, once accepted: when it went up, when removal was asked for, when it came down.
  hire: { hiredAt: Date, removalRequestedAt: Date, removedAt: Date },
  // Installation work, once accepted: when they started and when they finished.
  work: { startedAt: Date, completedAt: Date },
  emails: [EmailSchema], // every one sent, newest last
  sendingAt: Date, // set while an email is going out, so two clicks can't send two
  createdByName: String,
}, { timestamps: true })

/** "WO-2026-01", or "WO-2026-01 rev 1" once revised. */
WorksOrderSchema.virtual('displayNo').get(function () { return this.orderNo + (this.revision ? ' rev ' + this.revision : '') })

// WO-<year>-<number>, handed out by the same counters as quote numbers (Quotation.js).
const Counter = mongoose.models.Counter || mongoose.model('Counter', new mongoose.Schema({ _id: String, seq: Number }, { versionKey: false }))
WorksOrderSchema.pre('save', async function (next) {
  if (!this.orderNo) {
    const year = new Date().getFullYear()
    const { seq } = await Counter.findOneAndUpdate({ _id: 'works-order-' + year }, { $inc: { seq: 1 } }, { new: true, upsert: true }).lean()
    this.orderNo = 'WO-' + year + '-' + String(seq).padStart(2, '0')
  }
  next()
})

export default mongoose.model('WorksOrder', WorksOrderSchema)
