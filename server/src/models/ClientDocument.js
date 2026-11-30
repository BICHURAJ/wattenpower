import mongoose from 'mongoose'

// A file kept against a client (Clients > Documents tab): contracts, ID, bills,
// proposals... Stored in the database like job photos, so there's nothing extra
// to back up or mount in Docker. Certificates for a job stay on the installation.
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
export const DOCUMENT_CATEGORIES = ['Contract', 'Proposal', 'ID / proof of address', 'Electricity bill', 'Certificate', 'Invoice', 'Photo', 'Other']

const ClientDocumentSchema = new mongoose.Schema({
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 200 }, // file name, shown and used on download
  category: { type: String, enum: DOCUMENT_CATEGORIES, default: 'Other' },
  notes: { type: String, trim: true, maxlength: 500 },
  contentType: { type: String, required: true },
  size: Number,
  data: { type: Buffer, required: true, select: false },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  uploadedByName: String,
}, { timestamps: true })

ClientDocumentSchema.index({ client: 1, createdAt: -1 })

export default mongoose.model('ClientDocument', ClientDocumentSchema)
