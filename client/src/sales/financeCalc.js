// The money behind the Sales Portal: grants and VAT relief on a deal, finance
// repayments with an FCA-style representative example, and the options side by
// side. Plain functions (no React) so they can be unit-tested
// (client/test/financeCalc.test.mjs).
//
// Rates, grant amounts and products come from the Sales Portal settings
// (server/src/salesDefaults.js), which admins keep up to date.

const round2 = (v) => Math.round(v * 100) / 100
const num = (v, fallback = 0) => (v === '' || v == null || Number.isNaN(Number(v)) ? fallback : Number(v))

/** Who the customer is: decides which grants apply and whether VAT relief does. */
export const CUSTOMER_TYPES = {
  homeowner: { label: 'Homeowner (house with driveway)', residential: true },
  flat: { label: 'Flat owner-occupier', residential: true },
  renter: { label: 'Renting (tenant)', residential: true },
  landlord: { label: 'Landlord (residential lets)', residential: true },
  business: { label: 'Business / workplace', residential: false },
}

/** Where a finance application has got to. */
export const FINANCE_STATUSES = ['Not started', 'Referred', 'Application sent', 'Approved', 'Referred back', 'Declined', 'Documents signed', 'Paid out', 'Cancelled']
export const FINANCE_OPEN = ['Referred', 'Application sent', 'Approved', 'Referred back', 'Documents signed']

/** The VAT rate for a product line: relief (e.g. 0% on residential solar) when a scheme gives it. */
export function vatRateFor(product, customerType, schemes = []) {
  const residential = CUSTOMER_TYPES[customerType]?.residential ?? true
  const relief = schemes.find((s) => s.active !== false && s.kind === 'vat' && (s.products || []).includes(product)
    && (!s.customerTypes?.length || s.customerTypes.includes(customerType)) && (residential || s.business))
  return relief ? num(relief.vatRate, 0) : 20
}

/** The schemes that apply to this deal, by product and customer type. */
export function eligibleSchemes(schemes = [], { products = [], customerType }) {
  return schemes.filter((s) => s.active !== false
    && (s.products || []).some((p) => products.includes(p))
    && (!s.customerTypes?.length || s.customerTypes.includes(customerType)))
}

/**
 * What a grant is worth on a deal.
 *   cost:  the eligible cost inc VAT (for a percentage cap)
 *   units: chargers / sockets being fitted
 *   manual: the amount typed in, for schemes the customer applies to themselves
 * amountType: 'perUnit' (amount per unit, up to maxUnits, never over percent of cost),
 *             'fixed', 'manual' (typed in), or 'none' (information only).
 */
export function grantAmount(scheme, { cost = 0, units = 1, manual = 0 } = {}) {
  if (!scheme || scheme.kind !== 'grant') return 0
  const percentCap = scheme.percent ? (num(cost) * num(scheme.percent)) / 100 : Infinity
  let amount = 0
  if (scheme.amountType === 'perUnit') {
    const n = Math.max(0, Math.min(num(units, 1), num(scheme.maxUnits, Infinity) || Infinity))
    amount = num(scheme.amount) * n
  } else if (scheme.amountType === 'fixed') {
    amount = num(scheme.amount)
  } else if (scheme.amountType === 'manual') {
    amount = num(manual)
  }
  return round2(Math.max(0, Math.min(amount, percentCap, num(cost) || Infinity)))
}

/** Monthly rate from an APR (annual, compound). */
export const monthlyRate = (apr) => (1 + num(apr) / 100) ** (1 / 12) - 1

/**
 * A loan, repaid monthly.
 *   amount: credit (cash price less deposit)
 *   apr: representative APR %
 *   termMonths: number of repayments
 *   deferralMonths: months before the first repayment (interest still builds up)
 */
export function loanQuote({ amount, apr, termMonths, deferralMonths = 0 }) {
  const credit = round2(Math.max(0, num(amount)))
  const n = Math.max(1, Math.round(num(termMonths, 1)))
  const r = monthlyRate(apr)
  const owed = credit * (1 + r) ** Math.max(0, num(deferralMonths))
  const monthly = r === 0 ? owed / n : (owed * r) / (1 - (1 + r) ** -n)
  const m = round2(monthly)
  const totalRepayable = round2(m * n)
  return {
    credit,
    apr: num(apr),
    // The fixed yearly rate a lender quotes alongside the APR.
    fixedRate: round2(r * 12 * 100),
    termMonths: n,
    deferralMonths: Math.max(0, num(deferralMonths)),
    monthly: m,
    totalRepayable,
    interest: round2(totalRepayable - credit),
  }
}

/** The representative example the FCA asks for wherever a finance cost is shown. */
export function representativeExample({ cashPrice, deposit, loan, providerName }) {
  const gbp = (v) => '£' + num(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return 'Representative example: cash price ' + gbp(cashPrice) + ', deposit ' + gbp(deposit)
    + ', total amount of credit ' + gbp(loan.credit) + '. Repayable by ' + loan.termMonths + ' monthly payments of ' + gbp(loan.monthly)
    + (loan.deferralMonths ? ' starting after ' + loan.deferralMonths + ' months' : '')
    + '. Total amount payable ' + gbp(round2(num(deposit) + loan.totalRepayable)) + '. Interest rate ' + loan.fixedRate + '% fixed. '
    + 'Representative ' + loan.apr + '% APR.' + (providerName ? ' Finance provided by ' + providerName + ', subject to status.' : '')
}

/**
 * A whole deal: lines, VAT, grants and what the customer pays.
 *   lines: [{ description, product, qty, unitPrice (ex VAT) }]
 *   grants: [{ scheme, units?, manual? }] (chosen schemes)
 * Grants come off after VAT: VAT is due on the full price (a grant is third-party payment).
 */
export function dealTotals({ lines = [], customerType = 'homeowner', schemes = [], grants = [] }) {
  const priced = lines.map((l) => {
    const net = round2(num(l.qty, 1) * num(l.unitPrice))
    const vatRate = l.vat != null && l.vat !== '' ? num(l.vat) : vatRateFor(l.product, customerType, schemes)
    const vat = round2(net * vatRate / 100)
    return { ...l, net, vatRate, vat, total: round2(net + vat) }
  })
  const net = round2(priced.reduce((a, l) => a + l.net, 0))
  const vat = round2(priced.reduce((a, l) => a + l.vat, 0))
  const gross = round2(net + vat)
  const costOf = (scheme) => round2(priced.filter((l) => (scheme.products || []).includes(l.product)).reduce((a, l) => a + l.total, 0))
  const funding = grants.map((g) => ({ ...g, amount: grantAmount(g.scheme, { cost: costOf(g.scheme), units: g.units, manual: g.manual }) }))
    .filter((g) => g.amount > 0)
  const grantTotal = round2(Math.min(gross, funding.reduce((a, g) => a + g.amount, 0)))
  return { lines: priced, net, vat, gross, funding, grantTotal, payable: round2(gross - grantTotal) }
}

/**
 * The ways to pay, side by side.
 *   payable: what the customer owes after grants
 *   depositPercent: for "deposit & balance"
 *   finance: { provider, apr, termMonths, deferralMonths, deposit }
 */
export function paymentOptions({ payable, depositPercent = 50, finance }) {
  const options = [
    { key: 'full', label: 'Pay in full', upfront: payable, total: payable },
    {
      key: 'deposit',
      label: 'Deposit & balance',
      upfront: round2(payable * depositPercent / 100),
      later: round2(payable - round2(payable * depositPercent / 100)),
      total: payable,
    },
  ]
  if (finance?.provider) {
    const deposit = round2(Math.min(payable, Math.max(0, num(finance.deposit))))
    const loan = loanQuote({ amount: payable - deposit, apr: finance.apr, termMonths: finance.termMonths, deferralMonths: finance.deferralMonths })
    const p = finance.provider
    const problems = []
    if (p.minAmount && loan.credit < p.minAmount) problems.push('The least ' + p.name + ' lends is £' + p.minAmount.toLocaleString('en-GB') + '.')
    if (p.maxAmount && loan.credit > p.maxAmount) problems.push('The most ' + p.name + ' lends is £' + p.maxAmount.toLocaleString('en-GB') + '.')
    if (p.minDepositPercent && deposit < payable * p.minDepositPercent / 100) problems.push(p.name + ' needs at least a ' + p.minDepositPercent + '% deposit.')
    options.push({
      key: 'finance',
      label: 'Finance · ' + p.name,
      upfront: deposit,
      monthly: loan.monthly,
      total: round2(deposit + loan.totalRepayable),
      loan,
      problems,
      example: representativeExample({ cashPrice: payable, deposit, loan, providerName: p.lender || p.name }),
    })
  }
  return options
}

/** Solar: a year's generation from size and the site's yield (kWh per kWp). */
export const generationOf = (kWp, yieldPerKwp) => Math.round(num(kWp) * num(yieldPerKwp, 850))
