import mongoose from 'mongoose'

// A subcontractor's file: a certificate or insurance document, or anything
// else (agreement, RAMS, price list). Kept in the database like client
// documents, so there's nothing extra to back up.
export const MAX_FILE_BYTES = 10 * 1024 * 1024

const SubcontractorFileSchema = new mongoose.Schema({
  subcontractor: { type: mongoose.Schema.Types.ObjectId, ref: 'Subcontractor', required: true, index: true },
  certificate: { type: mongoose.Schema.Types.ObjectId }, // the certificate it belongs to, if any
  name: { type: String, required: true, trim: true, maxlength: 200 },
  category: { type: String, enum: ['Certificate', 'Insurance', 'Agreement', 'RAMS', 'Price list', 'Other'], default: 'Other' },
  contentType: { type: String, required: true },
  size: Number,
  data: { type: Buffer, required: true, select: false },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  uploadedByName: String,
}, { timestamps: true })

export default mongoose.model('SubcontractorFile', SubcontractorFileSchema)
