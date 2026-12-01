// EV lead screening, from the Watten Power OZEV sales team guide (v1.0,
// 27 Nov 2026) and the EV finance sales guide (Phoenix). Plain functions so
// they can be unit-tested (client/test/ozevScreening.test.mjs).
//
// Nothing here decides eligibility: OZEV does. The form suggests the scheme
// to check, flags what rules a customer out or needs checking, and estimates
// the grant. Sales record a *preliminary* outcome only.

export const GRANT_RATE = 0.75 // of VAT-inclusive eligible costs
export const GRANT_CAP = 500 // per eligible socket
export const LANDLORD_MAX_SOCKETS = 200
export const FUNDING_ENDS = '31 March 2027'
export const PHOENIX_APR = 10.9 // fixed; the customer can't choose another

/** The choices on the form. Keys are stored; labels are shown. Mirrored in server/src/models/Lead.js. */
export const OPTIONS = {
  enquiryChannel: {
    inbound: 'Customer contacted us (phone, email, website)',
    referral: 'Referral',
    existing: 'Existing customer',
    coldCall: 'Cold call / canvassing / lead generation',
  },
  tenure: { owner: 'Owner-occupier', tenant: 'Tenant (renting)', landlord: 'Landlord / property manager', lodger: 'Lodger living with the owner' },
  propertyType: { house: 'House', flat: 'Flat', convertedFlat: 'Converted flat (one of several in a house)', rental: 'Residential rental property' },
  parking: {
    driveway: 'Private driveway',
    allocatedBay: 'Allocated private bay',
    sharedCarPark: 'Shared car park',
    onStreet: 'On-street parking only',
  },
  chargerSituation: { new: 'New installation', installed: 'Already installed', replacement: 'Replacement', relocation: 'Relocation' },
  vehicleArrangement: {
    owned: 'Owned (registered keeper)',
    ordered: 'On order',
    lease: 'Lease of 6 months or more',
    workUse: 'Work use of 6 months or more',
    shortLease: 'Lease / work use under 6 months',
    none: 'No vehicle yet',
  },
  landlordRegistration: { companiesHouse: 'Companies House', vat: 'VAT registered', socialHousing: 'Social housing register', none: 'None of these' },
  outcome: { potentiallyEligible: 'Potentially eligible', furtherChecks: 'Further checks required', unlikely: 'Unlikely to qualify', notGrant: 'Standard installation (no grant)' },
}

export const YES_NO = { yes: 'Yes', no: 'No', unsure: 'Not sure' }

/** OZEV pipeline (guide section 6). Rejected / withdrawn are recorded separately. */
export const OZEV_STAGES = [
  'New enquiry', 'Screening', 'Further checks / survey', 'Quote issued', 'Customer application pending',
  'OZEV decision pending', 'Approved', 'Installation scheduled', 'Installed', 'Claim submitted',
  'Claim approved', 'Payment reconciled', 'Closed',
]
export const OZEV_CLOSED_STAGES = ['Rejected', 'Withdrawn']

export const SCHEMES = {
  standard: { label: 'Standard installation (no grant)', short: 'No grant' },
  rentersFlats: { label: 'Renters & flat owners scheme', short: 'Renters / flats' },
  landlord: { label: 'Residential landlord scheme', short: 'Landlord' },
  onStreet: { label: 'On-street parking (cross-pavement) scheme', short: 'On-street' },
  review: { label: 'Hold for technical / compliance review', short: 'Review' },
}

/** Official links (guide section 7). gov.uk pages; check they are current. */
export const LINKS = [
  { key: 'overview', label: 'OZEV grants overview (gov.uk)', url: 'https://www.gov.uk/government/collections/government-grants-for-low-emission-vehicles' },
]

const privateParking = (p) => p === 'driveway' || p === 'allocatedBay'

/**
 * Which scheme to check (guide section 2, "Route the enquiry").
 * s: the screening answers.
 */
export function routeScheme(s = {}) {
  if (s.tenure === 'landlord') return 'landlord'
  if (s.parking === 'onStreet') return 'onStreet'
  if (!s.tenure || !s.parking) return null
  if (s.parking === 'sharedCarPark' || s.parkingRights === 'no' || s.parkingRights === 'unsure' || s.permissions === 'missing') return 'review'
  if (s.tenure === 'owner' && s.propertyType === 'house') return 'standard'
  if ((s.tenure === 'tenant' || s.tenure === 'owner') && privateParking(s.parking)) return 'rentersFlats'
  return 'review'
}

/**
 * What stands out on the answers: `stop` rules the grant out, `check` needs
 * evidence or a referral before going further.
 */
export function screeningFlags(s = {}) {
  const scheme = routeScheme(s)
  const flags = []
  const stop = (text) => flags.push({ level: 'stop', text })
  const check = (text) => flags.push({ level: 'check', text })
  const grant = scheme && scheme !== 'standard'

  if (grant) {
    if (s.tenure === 'lodger') stop('Lodgers living with the owner are excluded.')
    if (s.livesThere === 'no' && scheme !== 'landlord') stop('The customer must live at the property.')
    if (s.landlordOwnResidence === 'yes') stop('A landlord can’t claim for their own residence.')
    if (s.planningToMove === 'yes' && scheme !== 'landlord') stop('Planned moves are excluded.')
    if (s.chargerSituation === 'installed') stop('Already installed chargers are excluded.')
    if (s.mandatoryInstall === 'yes') stop('Installations required by building regulations or planning (new builds) are excluded.')
    if (s.previousGrant === 'yes') stop('A previous relevant home chargepoint grant rules this out.')
    if (s.previousGrant === 'unsure') check('Grant history unclear: get a signed declaration and refer for clarification. Sales can’t search a government grant-history database.')
    if (s.chargerSituation === 'replacement' || s.chargerSituation === 'relocation') check('Replacements and relocations: check with compliance before quoting a grant.')
    if (s.permissions === 'needed') check('Landlord, freeholder or other written permissions are still needed.')
    if (s.propertyType === 'house' && s.tenure === 'owner' && scheme === 'rentersFlats') stop('Owner-occupied houses are excluded (unless one converted flat).')
  }
  if (scheme === 'rentersFlats' || scheme === 'onStreet') {
    if (s.vehicleArrangement === 'none') stop('An eligible vehicle (owned, ordered, or leased / work use for 6+ months) is needed.')
    if (s.vehicleArrangement === 'shortLease') stop('Leases and work use must run for at least 6 months.')
    if (s.vehicleEligible === 'no') stop('The vehicle is not on the OZEV eligible list.')
    if (s.vehicleEligible === 'unchecked' || !s.vehicleEligible) check('Check the vehicle against the OZEV eligible vehicles list and ask for proof (V5C, order, lease or employer letter).')
  }
  if (scheme === 'rentersFlats' && s.parkingAccessible === 'no') stop('Parking must be private, defined and accessible at all times.')
  if (scheme === 'landlord') {
    if (s.landlordRegistration === 'none') stop('Landlords must be registered at Companies House, for VAT or on the social housing register.')
    if (s.holidayLet === 'yes') stop('Holiday-only accommodation is excluded.')
    if (Number(s.sockets) > Number(s.socketAllowance || LANDLORD_MAX_SOCKETS)) check('More sockets than the remaining allowance.')
    if (!s.socketAllowance) check('Check the landlord’s remaining socket allowance (200 across sites).')
    check('Refer maintenance, accessibility, supply, running costs and fire risk arrangements to the technical team.')
  }
  if (scheme === 'onStreet') {
    if (s.offStreetParking === 'yes') stop('On-street scheme: the customer must have no exclusive private off-street parking.')
    if (s.highwayConsent !== 'yes') check('The customer must get highway authority consent and arrange a permanent cross-pavement solution. Don’t promise a reserved bay or funding for pavement works.')
  }
  if (scheme === 'review') check('Unclear or shared parking, or missing rights / permission: hold for technical or compliance review.')
  return flags
}

/** The preliminary outcome the answers point to. Sales choose the final one. */
export function suggestedOutcome(s = {}) {
  const scheme = routeScheme(s)
  if (!scheme) return null
  if (scheme === 'standard') return 'notGrant'
  const flags = screeningFlags(s)
  if (flags.some((f) => f.level === 'stop')) return 'unlikely'
  if (scheme === 'review' || flags.some((f) => f.level === 'check')) return 'furtherChecks'
  return 'potentiallyEligible'
}

const round2 = (v) => Math.round(v * 100) / 100

/**
 * Grant estimate (guide section 4): 75% of VAT-inclusive eligible costs,
 * capped at £500 per eligible socket. Non-eligible extras are separate.
 *   eligiblePrice: inc VAT, for all sockets; sockets: number of eligible sockets
 */
export function grantEstimate({ eligiblePrice, sockets = 1, extras = 0, scheme }) {
  const price = Math.max(0, Number(eligiblePrice) || 0)
  const maxSockets = scheme === 'landlord' ? LANDLORD_MAX_SOCKETS : 1
  const n = Math.max(1, Math.min(Math.round(Number(sockets) || 1), maxSockets))
  const grant = round2(Math.min(price * GRANT_RATE, GRANT_CAP * n))
  const extrasTotal = Math.max(0, Number(extras) || 0)
  return { sockets: n, grant, eligibleBalance: round2(price - grant), extras: extrasTotal, customerPays: round2(price - grant + extrasTotal) }
}

/**
 * Whether finance may be introduced (EV finance sales guide + OZEV guide):
 * never on a cold call / canvassing, never combined with an OZEV grant,
 * EV only (solar / battery finance isn't live), and only for an established customer.
 */
export function financeRules(s = {}, products = ['ev']) {
  const scheme = products.includes('ev') ? routeScheme(s) : null
  const blocks = []
  const cautions = []
  if (s.enquiryChannel === 'coldCall') blocks.push('Don’t bring up finance during cold calls, canvassing or initial lead generation.')
  if (scheme && scheme !== 'standard' && scheme !== 'review') blocks.push('Don’t offer combined OZEV and Phoenix finance (unless management has written confirmation from OZEV and Phoenix).')
  // Solar PV / battery finance isn't live with Phoenix yet: finance covers EV chargers only.
  if (!products.includes('ev')) blocks.push('Solar PV and battery finance isn’t offered until the relevant certification is in place and Phoenix confirms those products are live.')
  else if (products.some((p) => p !== 'ev')) cautions.push('Finance covers the EV charger only: solar PV and battery finance isn’t offered until certification is in place and Phoenix confirms those products are live.')
  if (s.establishedCustomer !== 'yes') cautions.push('Only for an established customer under Phoenix’s instructions. Not sure? Check with your manager first.')
  return { allowed: blocks.length === 0, blocks, cautions }
}

/** Phoenix-approved training wording (check with Phoenix before customer use). */
export const FINANCE_SCRIPTS = [
  { when: 'Introducing finance', say: 'If you’d like to explore finance for your EV charger installation, I can send you a link through Phoenix Financial Consultants. Phoenix is a credit broker, not a lender. Finance is subject to status and credit checks.' },
  { when: 'If asked about the APR', say: 'The APR is fixed at 10.9%. You can choose how long to repay from the terms shown in your Phoenix quote, but you can’t choose a different APR.' },
  { when: 'If asked about 0%', say: 'We don’t offer 0% finance for EV charger installations.' },
  { when: 'Repayments or which term', say: 'I can send you the Phoenix loan calculator link, or show you the estimated monthly payment and total amount payable for the terms you’d like to compare. I can’t recommend a term or choose one for you.' },
  { when: 'Approval or application help', say: 'The lender decides whether to approve the application. You’ll need to complete it yourself through Phoenix. Please contact Phoenix if you need help with the form.' },
]

export const OPENING_SCRIPT = 'Watten Power is an OZEV authorised residential chargepoint installer. You may qualify for up to £500 towards your installation. I can ask a few questions to identify the relevant scheme, then arrange a quotation. Final approval is subject to the government’s eligibility and funding rules.'

/** "Say this -- not that" (guide section 6, plus finance guide). */
export const SAY_THIS = [
  ['You may qualify for up to £500.', 'Everyone gets £500.'],
  ['OZEV will assess your application.', 'We have approved your grant.'],
  ['We are authorised for residential schemes.', 'We are approved for all government EV grants.'],
  ['We will wait for written confirmation.', 'Install now and apply later.'],
  ['The grant is deducted from the eligible invoice.', 'Pay everything now and get a government refund.'],
  ['Funding is currently scheduled until 31 March 2027.', 'Your funding is guaranteed until March.'],
  ['The lender decides whether to approve the application.', 'You’ll definitely be approved.'],
  ['I can’t recommend a term or choose one for you.', 'This is the best finance option for you.'],
]
