import mongoose from 'mongoose'
import { NoteSchema } from './NoteSchema.js'
import { TRADES, CERT_TYPES, STATUSES, APPROVALS, SCAFFOLD_SERVICES } from '../subcontractorRules.js'

// Operations > Subcontractors: the companies we bring in for electrical,
// installation, roofing, scaffolding and groundworks, with their contacts,
// certificates / insurance (subcontractorRules.js decides what each trade
// needs) and notes. Files live in SubcontractorFile.

const ContactSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  role: { type: String, trim: true, maxlength: 80 },
  phone: { type: String, trim: true, maxlength: 40 },
  email: { type: String, trim: true, lowercase: true, maxlength: 200 },
  primary: { type: Boolean, default: false },
}, { _id: true })

const CertificateSchema = new mongoose.Schema({
  type: { type: String, enum: Object.keys(CERT_TYPES), required: true },
  name: { type: String, trim: true, maxlength: 160 }, // for "other", or the scheme / insurer
  reference: { type: String, trim: true, maxlength: 120 }, // registration / policy number
  provider: { type: String, trim: true, maxlength: 160 }, // issuer or insurer
  coverAmount: { type: Number, min: 0 }, // insurance cover, £
  issuedAt: Date,
  expiresAt: Date,
  file: { type: mongoose.Schema.Types.ObjectId, ref: 'SubcontractorFile' },
  verifiedAt: Date, // checked against the original / the scheme's register
  verifiedBy: String,
  notes: { type: String, trim: true, maxlength: 1000 },
}, { _id: true, timestamps: true })

const SubcontractorSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  trades: { type: [{ type: String, enum: Object.keys(TRADES) }], default: [] },
  companyNumber: { type: String, trim: true, maxlength: 20 }, // Companies House
  vatNumber: { type: String, trim: true, maxlength: 20 },
  address: { type: String, trim: true, maxlength: 300 },
  postcode: { type: String, trim: true, uppercase: true, maxlength: 12 },
  website: { type: String, trim: true, maxlength: 200 },
  email: { type: String, trim: true, lowercase: true, maxlength: 200 },
  phone: { type: String, trim: true, maxlength: 40 },
  areas: { type: String, trim: true, maxlength: 300 }, // areas / postcodes covered
  hasEmployees: { type: Boolean, default: false }, // then employers' liability is required
  status: { type: String, enum: STATUSES, default: 'Active' },
  approval: { type: String, enum: APPROVALS, default: 'Pending' },
  approvedAt: Date,
  approvedBy: String,
  rating: { type: Number, min: 0, max: 5 },
  dayRate: { type: Number, min: 0 }, // £ ex VAT
  paymentTerms: { type: String, trim: true, maxlength: 200 },
  // Scaffolders only (the scaffolding trade): what they offer and their rates.
  // The rates fill in a scaffolding works order when they're chosen (worksOrder.js).
  scaffold: {
    services: { type: [{ type: String, enum: Object.keys(SCAFFOLD_SERVICES) }], default: undefined },
    nascMember: Boolean,
    tg20: Boolean, // provides TG20 compliance sheets
    bespokeDesign: Boolean, // can provide a bespoke design
    hireWeeks: { type: Number, min: 0 }, // standard hire period
    weeklyRate: { type: Number, min: 0 }, // hire extension, £ per week ex VAT
    alterationsRate: { type: String, trim: true, maxlength: 200 },
    noticeDays: { type: Number, min: 0 }, // working days' notice to put it up
    priceGuide: { type: String, trim: true, maxlength: 1000 }, // typical prices
  },
  contacts: [ContactSchema],
  certificates: [CertificateSchema],
  noteLog: [NoteSchema],
}, { timestamps: true })

SubcontractorSchema.index({ name: 1 })

export default mongoose.model('Subcontractor', SubcontractorSchema)
