import mongoose from 'mongoose'
import { LocationSchema } from './Client.js'
import { PRODUCT_KEYS } from '../processes.js'

// Choices on the EV lead screening form (client/src/leads/ozevScreening.js
// OPTIONS, from the OZEV sales team guide and the EV finance sales guide).
const choice = (...keys) => ({ type: String, enum: ['', ...keys], default: '' })
const YES_NO = ['yes', 'no', 'unsure']

// The sales team's screening of an EV enquiry. Nothing here is an OZEV
// decision: `outcome` is the preliminary outcome sales record.
const ScreeningSchema = new mongoose.Schema({
  enquiryChannel: choice('inbound', 'referral', 'existing', 'coldCall'),
  establishedCustomer: choice(...YES_NO),
  // Property and occupancy
  tenure: choice('owner', 'tenant', 'landlord', 'lodger'),
  propertyType: choice('house', 'flat', 'convertedFlat', 'rental'),
  livesThere: choice(...YES_NO),
  planningToMove: choice(...YES_NO),
  // Parking
  parking: choice('driveway', 'allocatedBay', 'sharedCarPark', 'onStreet'),
  parkingRights: choice(...YES_NO),
  parkingAccessible: choice(...YES_NO),
  offStreetParking: choice(...YES_NO), // on-street cases: any exclusive private off-street parking?
  // The charger
  chargerSituation: choice('new', 'installed', 'replacement', 'relocation'),
  mandatoryInstall: choice(...YES_NO), // required by building regulations / planning
  chargerModel: String,
  chargerEligible: choice('yes', 'no', 'unchecked'),
  // Grant history and permissions
  previousGrant: choice(...YES_NO),
  declarationObtained: { type: Boolean, default: false },
  permissions: choice('have', 'needed', 'notNeeded', 'missing'),
  // Vehicle (renters / flats and on-street)
  vehicleMake: String,
  vehicleModel: String,
  vehicleVariant: String,
  vehicleArrangement: choice('owned', 'ordered', 'lease', 'workUse', 'shortLease', 'none'),
  vehicleEligible: choice('yes', 'no', 'unchecked'),
  vehicleProof: { type: Boolean, default: false },
  // Landlords
  landlordRegistration: choice('companiesHouse', 'vat', 'socialHousing', 'none'),
  landlordRegNumber: String,
  landlordOwnResidence: choice(...YES_NO),
  holidayLet: choice(...YES_NO),
  sockets: { type: Number, min: 0, max: 200 },
  socketAllowance: { type: Number, min: 0, max: 200 },
  // On-street (cross-pavement)
  highwayConsent: choice('yes', 'no', 'pending'),
  crossPavement: choice('arranged', 'toArrange'),
  // Quote and grant estimate (VAT-inclusive)
  eligiblePrice: { type: Number, min: 0 },
  extras: { type: Number, min: 0 },
  grantEstimate: { type: Number, min: 0 },
  // Result
  scheme: choice('standard', 'rentersFlats', 'landlord', 'onStreet', 'review'),
  outcome: choice('potentiallyEligible', 'furtherChecks', 'unlikely', 'notGrant'),
  notes: { type: String, maxlength: 4000 },
  screenedBy: String,
  screenedAt: Date,
}, { _id: false })

// Solar PV and battery screening (client/src/leads/solarScreening.js SOLAR_OPTIONS).
// Ownership (tenure) is shared with the EV screening above.
export const SOLAR_STAGES = ['New enquiry', 'Qualification', 'Survey booked', 'Design', 'Quote issued', 'Accepted', 'DNO application',
  'Installation scheduled', 'Installed', 'MCS registered', 'Closed', 'Lost']
const SolarScreeningSchema = new mongoose.Schema({
  // Property and planning
  buildingType: choice('detached', 'semi', 'terraced', 'bungalow', 'flat', 'commercial'),
  listed: choice(...YES_NO),
  conservationArea: choice(...YES_NO),
  // Roof (solar)
  roofType: choice('tile', 'slate', 'flat', 'metal', 'asbestos', 'thatch', 'other'),
  roofOrientation: choice('S', 'SE', 'SW', 'EW', 'E', 'W', 'N'),
  roofCondition: choice('good', 'fair', 'poor', 'unknown'),
  shading: choice('none', 'some', 'heavy'),
  roofPanels: { type: Number, min: 0, max: 500 }, // roughly how many panels fit
  // Energy use and supply
  annualKwh: { type: Number, min: 0, max: 1000000 },
  monthlyBill: { type: Number, min: 0, max: 100000 },
  occupancy: choice('home all day', 'in half the day', 'out all day'),
  tariff: choice('standard', 'timeOfUse', 'unknown'),
  supply: choice('single', 'three', 'unknown'),
  consumerUnit: choice('modern', 'old', 'unknown'),
  smartMeter: choice(...YES_NO),
  futureDemand: [{ type: String, enum: ['ev', 'heatPump', 'none'] }],
  goals: [{ type: String, enum: ['bills', 'export', 'backup', 'ev', 'green'] }],
  // Existing system and battery
  existingSolar: choice('none', 'yes'),
  existingKwp: { type: Number, min: 0, max: 1000 },
  existingMcs: choice(...YES_NO),
  existingInverter: choice('string', 'hybrid', 'micro', 'unknown'),
  batteryPurpose: [{ type: String, enum: ['storeSolar', 'cheapRate', 'backup'] }],
  batteryLocation: choice('garage', 'utility', 'outside', 'loft', 'indoors'),
  backup: choice(...YES_NO),
  // Rough sizing when screened (the MCS design sets the real system)
  estimatedKwp: Number,
  estimatedGeneration: Number,
  estimatedBatteryKwh: Number,
  dnoRoute: choice('G98', 'G99'),
  timescale: choice('asap', 'months3', 'months6', 'researching'),
  budget: { type: Number, min: 0 },
  outcome: choice('goodFit', 'surveyNeeded', 'unlikely'),
  stage: { type: String, enum: ['', ...SOLAR_STAGES], default: '' },
  surveyDate: Date,
  notes: { type: String, maxlength: 4000 },
}, { _id: false })

export const OZEV_STAGES = ['New enquiry', 'Screening', 'Further checks / survey', 'Quote issued', 'Customer application pending',
  'OZEV decision pending', 'Approved', 'Installation scheduled', 'Installed', 'Claim submitted', 'Claim approved',
  'Payment reconciled', 'Closed', 'Rejected', 'Withdrawn']

// Screen 5: Website Lead Capture -- the "Website (Lead Capture)" node on the workflow.
// Staff also add phone, email and referral enquiries with the EV screening form.
const LeadSchema = new mongoose.Schema({
  fullName: { type: String, required: true },
  email: String,
  phone: String,
  address: String,
  postcode: String,
  location: LocationSchema,
  leadType: {
    type: String,
    enum: ['Installation Enquiry', 'Survey Request', 'Support Request', 'General Enquiry'],
    default: 'Installation Enquiry',
  },
  preferredContactMethod: { type: String, enum: ['Email', 'Phone', 'SMS'], default: 'Email' },
  message: String,
  // What they're interested in (EV charger / solar PV / battery). Empty = not sure yet.
  products: { type: [{ type: String, enum: PRODUCT_KEYS }], default: [] },
  source: { type: String, default: 'Website' },
  status: { type: String, enum: ['New', 'Contacted', 'Survey Booked', 'Quoted', 'Closed'], default: 'New' },
  convertedClient: { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
  // Set once the lead has been sent to Easy-PV (routes/easyPv.js), so it isn't sent twice.
  easyPvLeadId: String,
  // EV screening (OZEV grants and Phoenix finance) and who is looking after it.
  screening: ScreeningSchema,
  solar: SolarScreeningSchema,
  ozev: {
    stage: { type: String, enum: ['', ...OZEV_STAGES], default: '' },
    reference: String, // government application reference
    approvalReceivedAt: Date, // written OZEV confirmation saved
    installDeadline: Date,
    claimDeadline: Date,
  },
  // Phoenix finance: quoted and applied for in the Phoenix portal, not here.
  finance: {
    interested: { type: Boolean, default: false },
    quoteSentInPhoenix: { type: Boolean, default: false },
    phoenixReference: String,
    decision: { type: String, enum: ['', 'Pending', 'Approved', 'Declined'], default: '' },
  },
  // Who raised the lead, and who looks after it; both can follow its progress (leadProgress.js).
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  createdByName: String,
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  assignedToName: String,
}, { timestamps: true })

// Sales never mark a lead approved: "Approved" and every stage after it need
// the written OZEV confirmation (date received) and the government reference.
const AFTER_APPROVAL = OZEV_STAGES.slice(OZEV_STAGES.indexOf('Approved'), OZEV_STAGES.indexOf('Closed'))
LeadSchema.pre('validate', function (next) {
  if (AFTER_APPROVAL.includes(this.ozev?.stage) && (!this.ozev.reference || !this.ozev.approvalReceivedAt)) {
    this.invalidate('ozev.stage', 'Save the OZEV reference and the date written approval was received before moving to "' + this.ozev.stage + '".')
  }
  next()
})

// Something to reach them on: the website form asks for both.
LeadSchema.pre('validate', function (next) {
  if (!this.email && !this.phone) this.invalidate('phone', 'Enter a phone number or email address.')
  next()
})

export default mongoose.model('Lead', LeadSchema)
