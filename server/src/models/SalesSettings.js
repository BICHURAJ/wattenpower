import mongoose from 'mongoose'

// The Sales Portal's packages, funding schemes and finance products: one
// document, edited by admins (routes/sales.js). Lists are kept as plain data,
// checked and tidied by cleanSettings() in routes/sales.js.
const SalesSettingsSchema = new mongoose.Schema({
  _id: { type: String, default: 'default' },
  packages: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  schemes: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  financeProviders: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  solar: mongoose.Schema.Types.Mixed,
  depositPercent: Number,
  brokerStatement: String,
  updatedBy: String,
}, { timestamps: true, minimize: false })

export default mongoose.model('SalesSettings', SalesSettingsSchema)
