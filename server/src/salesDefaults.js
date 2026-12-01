// Starting values for the Sales Portal: packages, funding schemes and finance
// products. Admins change them on the portal's "Rates & schemes" tab (stored in
// SalesSettings); these are only used until then.
//
// Grant amounts, VAT relief and lender rates change. Check each one against
// gov.uk and your lender agreements before quoting -- every entry carries the
// note shown to the sales team.

export const SCHEME_KINDS = ['grant', 'vat', 'income', 'info']
export const AMOUNT_TYPES = ['perUnit', 'fixed', 'manual', 'none']
export const PACKAGE_PRODUCTS = ['ev', 'solar', 'battery', 'extra']

export const DEFAULT_SALES_SETTINGS = {
  // Ex-VAT prices. kWp / kWh let the portal estimate generation and savings.
  packages: [
    { key: 'ev-ohme-epod', product: 'ev', name: 'Ohme ePod 7.4 kW · standard install', price: 799, description: 'Untethered smart charger, up to 10 m cable run, protective device and commissioning.' },
    { key: 'ev-ohme-home-pro', product: 'ev', name: 'Ohme Home Pro 7.4 kW · standard install', price: 849, description: 'Tethered smart charger with in-unit display, up to 10 m cable run.' },
    { key: 'ev-zappi', product: 'ev', name: 'myenergi zappi 7 kW · standard install', price: 949, description: 'Solar-aware charger: can charge from surplus solar.' },
    { key: 'solar-4kw', product: 'solar', name: 'Solar PV 4.1 kWp (10 x 410 W)', price: 5200, kWp: 4.1, description: 'Panels, inverter, on-roof mounting, scaffolding, MCS certificate.' },
    { key: 'solar-6kw', product: 'solar', name: 'Solar PV 6.15 kWp (15 x 410 W)', price: 6900, kWp: 6.15, description: 'Panels, hybrid inverter, on-roof mounting, scaffolding, MCS certificate.' },
    { key: 'battery-5', product: 'battery', name: 'Home battery 5.2 kWh', price: 2900, kWh: 5.2, description: 'Added to a solar system or on its own for cheap-rate charging.' },
    { key: 'battery-10', product: 'battery', name: 'Home battery 10.4 kWh', price: 4600, kWh: 10.4, description: 'Two 5.2 kWh modules.' },
    { key: 'extra-cable', product: 'extra', name: 'Extra cable run (per metre over 10 m)', price: 18 },
    { key: 'extra-groundworks', product: 'extra', name: 'Groundworks / trenching (per metre)', price: 45 },
    { key: 'extra-cu', product: 'extra', name: 'Consumer unit upgrade', price: 450 },
    { key: 'extra-bird', product: 'extra', name: 'Bird mesh for panels', price: 350 },
  ],

  // kind: grant (comes off the price), vat (VAT relief on the product's lines),
  // income (e.g. export payments; shown with savings), info (worth mentioning).
  // amountType for grants: perUnit (amount per charger/socket up to maxUnits,
  // never over `percent` of the cost), fixed, manual (typed in per deal).
  // customerTypes: homeowner, flat, renter, landlord, business ([] = anyone).
  schemes: [
    {
      key: 'ozev-chargepoint', name: 'OZEV EV chargepoint grant (flats & renters)', kind: 'grant', products: ['ev'],
      customerTypes: ['flat', 'renter'], amountType: 'perUnit', amount: 350, percent: 75, maxUnits: 1, claimedBy: 'installer',
      note: 'Up to £350 or 75% of the cost, one charger per property, for flat owner-occupiers and renters with off-street parking. Installer claims it from OZEV after install.',
      url: 'https://www.gov.uk/government/collections/government-grants-for-low-emission-vehicles', active: true,
    },
    {
      key: 'ozev-landlord', name: 'OZEV EV chargepoint grant for landlords', kind: 'grant', products: ['ev'],
      customerTypes: ['landlord'], amountType: 'perUnit', amount: 350, percent: 75, maxUnits: 200, claimedBy: 'installer',
      note: 'Up to £350 per socket (75% cap) for residential landlords, up to 200 a year. Installer claims it.',
      url: 'https://www.gov.uk/government/collections/government-grants-for-low-emission-vehicles', active: true,
    },
    {
      key: 'ozev-workplace', name: 'OZEV Workplace Charging Scheme', kind: 'grant', products: ['ev'],
      customerTypes: ['business'], amountType: 'perUnit', amount: 350, percent: 75, maxUnits: 40, claimedBy: 'installer',
      note: 'Voucher of up to £350 per socket (75% cap), up to 40 sockets. The business applies for the voucher first.',
      url: 'https://www.gov.uk/government/collections/government-grants-for-low-emission-vehicles', active: true,
    },
    {
      key: 'vat-zero-esm', name: '0% VAT on energy-saving materials', kind: 'vat', vatRate: 0, products: ['solar', 'battery'],
      customerTypes: ['homeowner', 'flat', 'renter', 'landlord'], business: false,
      note: 'Residential solar PV and batteries are zero-rated until 31 March 2027. EV chargers stay at 20%.',
      url: 'https://www.gov.uk/guidance/vat-on-energy-saving-materials-and-heating-equipment-notice-7086', active: true,
    },
    {
      key: 'seg', name: 'Smart Export Guarantee (SEG)', kind: 'income', products: ['solar', 'battery'], customerTypes: [],
      note: 'The customer is paid for electricity they export. Rates vary by supplier: use the export tariff in the savings figures. Needs the MCS certificate.',
      url: 'https://www.ofgem.gov.uk/environmental-and-social-schemes/smart-export-guarantee-seg', active: true,
    },
    {
      key: 'warm-homes-local', name: 'Warm Homes: Local Grant', kind: 'grant', products: ['solar', 'battery'],
      customerTypes: ['homeowner', 'flat', 'renter', 'landlord'], amountType: 'manual', claimedBy: 'customer',
      note: 'Low-income households in eligible areas, through their council. Enter the amount awarded once confirmed.',
      url: 'https://www.gov.uk/apply-warm-homes-local-grant', active: true,
    },
  ],

  // Finance products. aprs / terms are the choices the sales team can quote.
  // Rates here are EXAMPLES: replace them with the rates agreed with each lender.
  financeProviders: [
    {
      key: 'phoenix', name: 'Phoenix Financial Consultants', lender: 'Phoenix Financial Consultants (credit broker)',
      products: ['ev', 'solar', 'battery'], aprs: [9.9, 11.9, 14.9], terms: [24, 36, 48, 60, 84, 120, 180],
      deferrals: [0, 3, 6], minAmount: 1000, maxAmount: 50000, minDepositPercent: 0,
      note: 'Example rates: set your agreed rates. Referral through Phoenix; the customer applies online and the lender decides.',
      url: '', active: true,
    },
    {
      key: 'interest-free', name: 'Interest-free (0% APR)', lender: '',
      products: ['ev', 'solar', 'battery'], aprs: [0], terms: [12, 24], deferrals: [0],
      minAmount: 500, maxAmount: 15000, minDepositPercent: 10,
      note: 'Only if a lender has agreed a 0% product with us (the subsidy is usually paid by the installer).', active: true,
    },
    {
      key: 'other', name: 'Other lender', lender: '',
      products: ['ev', 'solar', 'battery'], aprs: [7.9, 9.9, 12.9], terms: [12, 24, 36, 48, 60, 84, 120],
      deferrals: [0], minAmount: 0, maxAmount: 0, minDepositPercent: 0, note: '', active: true,
    },
  ],

  // Solar savings defaults for the deal calculator.
  solar: { yieldPerKwp: 850, consumptionKwh: 3500, importTariff: 26.11, exportTariff: 12 },
  depositPercent: 50,
  // Shown under every finance figure.
  brokerStatement: 'Watten Power acts as a credit broker, not a lender. Finance is subject to status and affordability; terms and conditions apply.',
}
