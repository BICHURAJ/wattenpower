// Solar PV and battery (BESS) lead screening: the questions to ask, what they
// flag, and rough sizing to steer the conversation. Plain functions so they can
// be unit-tested (client/test/solarScreening.test.mjs).
//
// Everything here is a first look. The site survey and the MCS design (Easy-PV
// / System Design) set the real system, generation and DNO route.

export const PANEL_KW = 0.43 // a typical panel today, kWp
export const YIELD = 850 // kWh per kWp a year, south-facing, unshaded (UK rough average)
export const IMPORT_PENCE = 26.11 // p/kWh, for turning a bill into kWh
export const STANDING_CHARGE_YEAR = 200 // £ a year, roughly, taken off a bill before converting
export const G98_SINGLE_KW = 3.68 // 16 A per phase
export const G98_THREE_KW = 11.04
export const VAT_RELIEF_ENDS = '31 March 2027'

const yn = { yes: 'Yes', no: 'No', unsure: 'Not sure' }

/** The choices on the form. Keys are stored (server/src/models/Lead.js); labels are shown. */
export const SOLAR_OPTIONS = {
  buildingType: { detached: 'Detached', semi: 'Semi-detached', terraced: 'Terraced', bungalow: 'Bungalow', flat: 'Flat', commercial: 'Commercial' },
  listed: yn,
  conservationArea: yn,
  roofType: { tile: 'Pitched: tiles', slate: 'Pitched: slate', flat: 'Flat roof', metal: 'Metal / profiled', asbestos: 'Asbestos', thatch: 'Thatch', other: 'Other' },
  roofOrientation: { S: 'South', SE: 'South-east', SW: 'South-west', EW: 'East + west', E: 'East', W: 'West', N: 'North' },
  roofCondition: { good: 'Good', fair: 'Fair', poor: 'Needs work', unknown: 'Not sure' },
  shading: { none: 'None', some: 'Some (trees, chimneys)', heavy: 'Heavy' },
  supply: { single: 'Single phase', three: 'Three phase', unknown: 'Not sure' },
  consumerUnit: { modern: 'Modern (RCBO / split-load)', old: 'Old (fuses / no RCD)', unknown: 'Not sure' },
  smartMeter: yn,
  occupancy: { 'home all day': 'Home all day', 'in half the day': 'In half the day', 'out all day': 'Out during the day' },
  tariff: { standard: 'Standard / fixed', timeOfUse: 'Time-of-use (cheap overnight)', unknown: 'Not sure' },
  existingSolar: { none: 'No', yes: 'Yes' },
  existingMcs: yn,
  existingInverter: { string: 'String inverter', hybrid: 'Hybrid inverter', micro: 'Micro-inverters', unknown: 'Not sure' },
  batteryLocation: { garage: 'Garage', utility: 'Utility room', outside: 'Outside wall', loft: 'Loft', indoors: 'Elsewhere indoors' },
  backup: yn,
  timescale: { asap: 'As soon as possible', months3: 'Within 3 months', months6: '3 to 6 months', researching: 'Just researching' },
  outcome: { goodFit: 'Good fit', surveyNeeded: 'Survey / checks needed', unlikely: 'Unlikely suitable' },
}

/** Multi-select answers. */
export const GOALS = { bills: 'Lower bills', export: 'Export income (SEG)', backup: 'Backup power', ev: 'Charge an EV', green: 'Lower carbon' }
export const FUTURE_DEMAND = { ev: 'EV', heatPump: 'Heat pump', none: 'Nothing planned' }
export const BATTERY_PURPOSE = { storeSolar: 'Store solar for the evening', cheapRate: 'Charge on a cheap overnight rate', backup: 'Backup in a power cut' }

/** Solar / battery pipeline. */
export const SOLAR_STAGES = ['New enquiry', 'Qualification', 'Survey booked', 'Design', 'Quote issued', 'Accepted', 'DNO application',
  'Installation scheduled', 'Installed', 'MCS registered', 'Closed', 'Lost']

const ORIENTATION_FACTOR = { S: 1, SE: 0.95, SW: 0.95, EW: 0.82, E: 0.8, W: 0.8, N: 0.6 }
const SHADE_FACTOR = { none: 1, some: 0.85, heavy: 0.6 }
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))
const round1 = (v) => Math.round(v * 10) / 10

/** A year's electricity use: as given, or worked back from the monthly bill. */
export function annualUse(s = {}) {
  const kwh = num(s.annualKwh)
  if (kwh) return { kwh, from: 'given' }
  const bill = num(s.monthlyBill)
  if (!bill) return null
  return { kwh: Math.max(0, Math.round(((bill * 12 - STANDING_CHARGE_YEAR) / IMPORT_PENCE) * 100)), from: 'bill' }
}

/**
 * Rough sizing for the conversation.
 *   kWp: from the panels the roof takes, else sized to the home's use
 *   generation: kWh a year after orientation and shading
 *   batteryKwh: about half a day's use, rounded to a common size
 *   dno: 'G98' (notify after) or 'G99' (apply and wait before installing)
 */
export function sizing(s = {}, products = ['solar']) {
  const use = annualUse(s)
  const panels = num(s.roofPanels)
  const solar = products.includes('solar')
  let kWp = null
  if (solar) {
    if (panels) kWp = round1(panels * PANEL_KW)
    else if (use) kWp = round1(Math.min(use.kwh / YIELD, 8))
  }
  const orient = ORIENTATION_FACTOR[s.roofOrientation] ?? 1
  const shade = SHADE_FACTOR[s.shading] ?? 1
  const generation = kWp ? Math.round(kWp * YIELD * orient * shade) : null
  let batteryKwh = null
  if (products.includes('battery') && use) {
    const half = (use.kwh / 365) * 0.5
    batteryKwh = [5, 7.5, 10, 13.5, 15, 20].find((b) => b >= half) || 20
  }
  // Generation capacity on the supply: the solar inverter (about the array size) plus a battery inverter (~3.6 kW).
  const existingKw = s.existingSolar === 'yes' ? num(s.existingKwp) || 0 : 0
  const capacity = (kWp || 0) + existingKw + (products.includes('battery') ? 3.6 : 0)
  const limit = s.supply === 'three' ? G98_THREE_KW : G98_SINGLE_KW
  const dno = capacity ? (capacity > limit ? 'G99' : 'G98') : null
  return { use, kWp, generation, batteryKwh, capacity: round1(capacity), dno }
}

/** What stands out: `stop` makes it unlikely, `check` needs the survey or a referral. */
export function solarFlags(s = {}, products = ['solar']) {
  const flags = []
  const stop = (text) => flags.push({ level: 'stop', text })
  const check = (text) => flags.push({ level: 'check', text })
  const solar = products.includes('solar')
  const battery = products.includes('battery')

  if (s.tenure === 'tenant') check('Tenants need the landlord’s written permission.')
  if (s.buildingType === 'flat') check('Flats need the freeholder’s permission and a roof they have rights to.')
  if (s.buildingType === 'commercial') check('Commercial installs: refer to management.')
  if (solar) {
    if (s.listed === 'yes') check('Listed building: listed building consent is needed.')
    if (s.listed === 'unsure') check('Check whether the building is listed.')
    if (s.conservationArea === 'yes') check('Conservation area: panels visible from the road may need planning permission.')
    if (s.roofType === 'asbestos' || s.roofType === 'thatch') stop('Asbestos and thatched roofs aren’t suitable for panels: refer to the technical team.')
    if (s.roofType === 'flat') check('Flat roof: needs a framed or ballasted mounting design.')
    if (s.roofOrientation === 'N') stop('North-facing roof: generation is poor, so usually not worth it.')
    if (s.shading === 'heavy') check('Heavy shading: the survey needs a shade assessment; optimisers may be needed.')
    if (s.roofCondition === 'poor') check('Roof needs work first: repairs before panels go on.')
    if (!s.roofOrientation) check('Ask which way the roof faces.')
  }
  if (s.consumerUnit === 'old') check('Old consumer unit: an upgrade may be needed (quoted separately).')
  if (s.existingSolar === 'yes' && s.existingMcs === 'no') check('Existing system without an MCS certificate: no SEG export payments for it.')
  if (battery) {
    if (s.batteryLocation === 'loft') stop('Lofts aren’t a suitable battery location (PAS 63100): find another place.')
    if (s.backup === 'yes') check('Backup power needs a compatible inverter and changeover switch: it adds cost.')
    if (s.existingSolar === 'yes' && s.existingInverter === 'string') check('Existing string inverter: an AC-coupled battery is the usual fit.')
    if (!s.batteryLocation) check('Agree where the battery would go (garage, utility, outside wall; not lofts, bedrooms or escape routes).')
  }
  const size = sizing(s, products)
  if (size.dno === 'G99') check('About ' + size.capacity + ' kW of generation: a G99 application to the DNO, and approval before installing (can take weeks), unless export is limited.')
  if (!annualUse(s)) check('Ask for their yearly kWh (bill or app) or monthly bill.')
  return flags
}

/** The preliminary outcome the answers point to; sales choose the final one. */
export function suggestedSolarOutcome(s = {}, products = ['solar']) {
  const flags = solarFlags(s, products)
  if (flags.some((f) => f.level === 'stop')) return 'unlikely'
  if (flags.some((f) => f.level === 'check')) return 'surveyNeeded'
  return 'goodFit'
}

export const SOLAR_SAY_THIS = [
  ['Our survey and MCS design will confirm the system and what it can generate.', 'You’ll definitely make £X a year.'],
  ['Residential solar and batteries are currently zero-rated for VAT until 31 March 2027.', 'There’s no VAT on solar, forever.'],
  ['Export payments depend on your energy supplier’s SEG tariff.', 'The government pays you for every unit.'],
  ['We don’t offer solar or battery finance yet.', 'You can spread the cost with Phoenix.'],
]
