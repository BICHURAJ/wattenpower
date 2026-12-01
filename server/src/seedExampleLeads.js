import 'dotenv/config'
import mongoose from 'mongoose'
import { connectDB } from './db.js'
import Lead from './models/Lead.js'
import Client from './models/Client.js'
import Quotation from './models/Quotation.js'
import Installation from './models/Installation.js'
import SiteSurvey from './models/SiteSurvey.js'
import User from './models/User.js'
import { ensureSurvey } from './surveyService.js'

// Two worked examples for the sales team, one EV and one solar + battery,
// each followed from lead to client, quotation and (for EV) the booked job, so
// the lead screening form and its Work progress card have something to show.
//
//   npm run seed:examples          add them (replaces earlier examples)
//   npm run seed:examples:clear    remove them
//
// Only touches records marked as examples: leads with source "Example" and the
// clients, quotes, jobs and surveys made for them. Customer details are made up.

const SOURCE = 'Example'
const day = (n) => new Date(Date.now() + n * 86400000)

async function clearExamples() {
  const leads = await Lead.find({ source: SOURCE }).select('convertedClient').lean()
  const clientIds = leads.map((l) => l.convertedClient).filter(Boolean)
  const jobs = await Installation.find({ client: { $in: clientIds } }).select('_id').lean()
  const [s, i, q, c, l] = await Promise.all([
    SiteSurvey.deleteMany({ installation: { $in: jobs.map((j) => j._id) } }),
    Installation.deleteMany({ client: { $in: clientIds } }),
    Quotation.deleteMany({ client: { $in: clientIds } }),
    Client.deleteMany({ _id: { $in: clientIds } }),
    Lead.deleteMany({ source: SOURCE }),
  ])
  console.log('[examples] removed ' + l.deletedCount + ' leads, ' + c.deletedCount + ' clients, ' + q.deletedCount + ' quotes, '
    + i.deletedCount + ' jobs, ' + s.deletedCount + ' surveys')
}

/** The person the examples belong to: --user=email, else the first active sales user, else an admin. */
async function owner() {
  const arg = process.argv.find((a) => a.startsWith('--user='))
  if (arg) return User.findOne({ email: arg.slice(7).toLowerCase() })
  return (await User.findOne({ role: 'sales', status: 'active' }).sort('createdAt'))
    || User.findOne({ role: 'admin', status: 'active' }).sort('createdAt')
}

async function clientFor(lead, extra = {}) {
  const client = await Client.create({
    name: lead.fullName, contactPerson: lead.fullName, email: lead.email, phone: lead.phone,
    address: lead.address, postcode: lead.postcode, status: 'Active',
    sites: [{ name: 'Main Site', address: lead.address, postcode: lead.postcode }],
    notes: [{ body: 'Example customer for sales training -- remove with "npm run seed:examples:clear".', author: 'Watten Power' }],
    ...extra,
  })
  lead.convertedClient = client._id
  return client
}

async function evExample(user) {
  const lead = new Lead({
    fullName: 'Example – Priya Shah (EV, renter)',
    phone: '07700 900123',
    email: 'priya.shah@example.com',
    address: 'Flat 4, 12 Example Court',
    postcode: 'AB1 2CD',
    source: SOURCE,
    status: 'Quoted',
    leadType: 'Installation Enquiry',
    products: ['ev'],
    message: 'Rents a flat with an allocated bay; new Kia EV3. Asked about the OZEV grant.',
    createdBy: user?._id, createdByName: user?.name,
    assignedTo: user?._id, assignedToName: user?.name,
    screening: {
      enquiryChannel: 'inbound',
      tenure: 'tenant', propertyType: 'flat', livesThere: 'yes', planningToMove: 'no',
      parking: 'allocatedBay', parkingRights: 'yes', parkingAccessible: 'yes',
      chargerSituation: 'new', mandatoryInstall: 'no', chargerModel: 'Ohme ePod', chargerEligible: 'yes',
      previousGrant: 'no', permissions: 'have',
      vehicleMake: 'Kia', vehicleModel: 'EV3', vehicleVariant: 'Long Range', vehicleArrangement: 'owned', vehicleEligible: 'yes', vehicleProof: true,
      eligiblePrice: 999, extras: 0, grantEstimate: 500,
      // Renters & flat owners scheme; nothing rules it out -> potentially eligible (leads/ozevScreening.js).
      scheme: 'rentersFlats', outcome: 'potentiallyEligible',
      notes: 'V5C seen. Landlord’s written permission and tenancy agreement on file. Customer applied through the official link; OZEV approval received. No deposit taken (OZEV job). Finance not offered: grant job.',
      screenedBy: user?.name, screenedAt: day(-14),
    },
    ozev: { stage: 'Installation scheduled', reference: 'EXAMPLE-OZEV-0001', approvalReceivedAt: day(-3), installDeadline: day(40), claimDeadline: day(70) },
    finance: { interested: false },
  })
  const client = await clientFor(lead)
  await lead.save()

  // £999 inc VAT (£832.50 + 20%), less the estimated £500 grant (no VAT on the grant line).
  const quote = await Quotation.create({
    client: client._id, site: 'Main Site', products: ['ev'], status: 'Accepted',
    quoteDate: day(-10), validUntil: day(20), reference: 'EXAMPLE-EV',
    title: 'Ohme EV Charger Installation',
    items: [
      { description: 'Ohme ePod 7.4 kW smart charger: supply, installation, testing and commissioning (OZEV-eligible model)', qty: 1, unitPrice: 832.5, vat: 20 },
      { description: 'Less: estimated OZEV EV chargepoint grant (renters & flat owners), subject to OZEV approval', qty: 1, unitPrice: -500, vat: 0 },
    ],
    financeOption: 'Grant Funded',
    customerType: 'renter',
    funding: [{ scheme: 'ozev-renters-flats', name: 'OZEV EV chargepoint grant (renters & flat owners)', amount: 500, units: 1, claimedBy: 'installer' }],
    paymentTerms: 'No deposit or advance payment. Balance of £499.00 on completion; the grant is paid to Watten Power after the claim is approved.',
    notes: 'Example quotation -- the grant is an estimate until OZEV approves the claim.',
    createdBy: user?._id, createdByName: user?.name,
    history: [
      { action: 'Quotation created', by: user?.name, at: day(-10) },
      { action: 'Quotation sent to client', by: user?.name, at: day(-10) },
      { action: 'Quotation accepted by client', by: user?.name, at: day(-2) },
    ],
  })

  // The booked job: survey done, quote accepted, installing next week.
  const job = await Installation.create({
    client: client._id, site: 'Main Site', quotation: quote._id, products: ['ev'], status: 'Scheduled',
    installDate: day(7), chargerModel: 'Ohme ePod', supplyType: 'Single Phase', location: 'Allocated bay, rear car park',
    address: lead.address, postcode: lead.postcode,
    progress: { siteSurveyCompleted: true, quotationAccepted: true },
    notes: 'Example job. OZEV approval EXAMPLE-OZEV-0001 saved. Claim evidence: invoice, serial number and four photos (charger, label, bay, wider setting).',
  })
  await ensureSurvey(job)
  await SiteSurvey.updateOne({ installation: job._id }, { $set: { status: 'Completed', scheduledAt: day(-6) } })
  return { lead, quote, job }
}

async function solarExample(user) {
  const lead = new Lead({
    fullName: 'Example – Tom Bennett (Solar + battery)',
    phone: '07700 900456',
    email: 'tom.bennett@example.com',
    address: '27 Sample Road',
    postcode: 'AB3 4EF',
    source: SOURCE,
    status: 'Quoted',
    leadType: 'Installation Enquiry',
    products: ['solar', 'battery'],
    message: 'Semi-detached, south-facing roof. Wants lower bills and to store solar for the evening; getting an EV next year.',
    createdBy: user?._id, createdByName: user?.name,
    assignedTo: user?._id, assignedToName: user?.name,
    screening: { enquiryChannel: 'inbound', tenure: 'owner' },
    solar: {
      buildingType: 'semi', listed: 'no', conservationArea: 'no',
      roofType: 'tile', roofOrientation: 'S', roofCondition: 'good', shading: 'none', roofPanels: 10,
      annualKwh: 3800, occupancy: 'in half the day', tariff: 'timeOfUse', supply: 'single', consumerUnit: 'modern', smartMeter: 'yes',
      futureDemand: ['ev'], goals: ['bills', 'export'],
      existingSolar: 'none', batteryPurpose: ['storeSolar', 'cheapRate'], batteryLocation: 'garage', backup: 'no',
      // leads/solarScreening.js: 10 x 0.43 = 4.3 kWp, ~3,655 kWh/yr, ~7.5 kWh battery; 4.3 + 3.6 kW > 3.68 kW single phase -> G99.
      estimatedKwp: 4.3, estimatedGeneration: 3655, estimatedBatteryKwh: 7.5, dnoRoute: 'G99',
      timescale: 'months3', budget: 10000,
      outcome: 'surveyNeeded', // only the G99 lead time to flag
      stage: 'Quote issued', surveyDate: day(-5),
      notes: 'Survey done: roof in good order, scaffold access from the driveway. G99 application needed before install (battery + solar over 3.68 kW). No solar / battery finance offered.',
    },
  })
  const client = await clientFor(lead)
  await lead.save()

  // Residential solar and batteries: 0% VAT (until 31 March 2027).
  await Quotation.create({
    client: client._id, site: 'Main Site', products: ['solar', 'battery'], status: 'Sent',
    quoteDate: day(-3), validUntil: day(27), reference: 'EXAMPLE-SOLAR',
    title: 'Solar PV and Battery Storage Installation',
    items: [
      { description: 'Solar PV 4.3 kWp (10 x 430 W panels), hybrid inverter, on-roof mounting, scaffolding, MCS certificate', qty: 1, unitPrice: 6400, vat: 0 },
      { description: 'Home battery 7.5 kWh, installed in the garage', qty: 1, unitPrice: 3600, vat: 0 },
      { description: 'G99 application to the network operator (DNO)', qty: 1, unitPrice: 0, vat: 0 },
    ],
    financeOption: 'Deposit & Balance',
    customerType: 'homeowner',
    paymentTerms: 'Deposit: 25% on acceptance & Balance: 75% on completion',
    notes: 'Example quotation. Installation booked once the DNO approves the G99 application.',
    deal: { solar: { kWp: 4.3, batteryKwh: 7.5, generationKwh: 3655, yieldPerKwp: 850 } },
    createdBy: user?._id, createdByName: user?.name,
    history: [
      { action: 'Quotation created', by: user?.name, at: day(-3) },
      { action: 'Quotation sent to client', by: user?.name, at: day(-3) },
    ],
  })
  return { lead }
}

async function main() {
  await connectDB()
  await clearExamples()
  if (process.argv.includes('--clear')) return
  const user = await owner()
  const ev = await evExample(user)
  const solar = await solarExample(user)
  console.log('[examples] EV:    ' + ev.lead.fullName + ' -> ' + ev.quote.quoteNo + ' (accepted) -> ' + ev.job.installNo + ' (scheduled)')
  console.log('[examples] Solar: ' + solar.lead.fullName + ' -> quote sent')
  console.log('[examples] owned by ' + (user ? user.name + ' (' + user.role + ')' : 'nobody: no active sales or admin user found'))
}

main()
  .catch((err) => { console.error('[examples]', err.message); process.exitCode = 1 })
  .finally(() => mongoose.disconnect())
