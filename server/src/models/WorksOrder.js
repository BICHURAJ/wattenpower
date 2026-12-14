import mongoose from 'mongoose'

// A works order: the instruction to a subcontractor to do a job (Jobs > Works
// Orders). A draft is made when a quotation is accepted; it's issued by
// emailing it, after which its details are locked (revise it to change them).
//
//   Draft -> Issued (emailed) -> Accepted (the subcontractor signed it)
//   Issued / Accepted -> Draft, next revision (POST /:id/revise)
export const WORKS_ORDER_STATUSES = ['Draft', 'Issued', 'Accepted', 'Cancelled']

const EmailSchema = new mongoose.Schema({
  to: String,
  cc: String,
  subject: String,
  revision: Number,
  at: Date,
  by: String,
  messageId: String, // Gmail's id
}, { _id: false })

const WorksOrderSchema = new mongoose.Schema({
  orderNo: { type: String, unique: true },
  revision: { type: Number, default: 0 },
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
