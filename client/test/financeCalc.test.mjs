import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  loanQuote, grantAmount, dealTotals, paymentOptions, vatRateFor, eligibleSchemes, representativeExample, generationOf,
} from '../src/sales/financeCalc.js'

const VAT_RELIEF = { key: 'vat0', kind: 'vat', vatRate: 0, products: ['solar', 'battery'], customerTypes: [] }
const FLAT_GRANT = { key: 'evcg', kind: 'grant', amountType: 'perUnit', amount: 350, percent: 75, maxUnits: 1, products: ['ev'], customerTypes: ['flat', 'renter'] }
const WCS = { key: 'wcs', kind: 'grant', amountType: 'perUnit', amount: 350, percent: 75, maxUnits: 40, products: ['ev'], customerTypes: ['business'] }

test('a loan repays the textbook amount', () => {
  // £10,000 at 9.9% APR (9.48% fixed) over 120 months: £129.27 a month.
  const loan = loanQuote({ amount: 10000, apr: 9.9, termMonths: 120 })
  assert.equal(loan.monthly, 129.27)
  assert.equal(loan.totalRepayable, Math.round(loan.monthly * 120 * 100) / 100)
  assert.ok(loan.fixedRate < 9.9 && loan.fixedRate > 9)
})

test('0% APR splits evenly, and a deferral costs interest', () => {
  assert.equal(loanQuote({ amount: 1200, apr: 0, termMonths: 12 }).monthly, 100)
  const now = loanQuote({ amount: 5000, apr: 10, termMonths: 60 })
  const later = loanQuote({ amount: 5000, apr: 10, termMonths: 60, deferralMonths: 6 })
  assert.ok(later.monthly > now.monthly)
})

test('per-unit grants are capped by units and by the percentage of cost', () => {
  assert.equal(grantAmount(FLAT_GRANT, { cost: 1000, units: 1 }), 350)
  assert.equal(grantAmount(FLAT_GRANT, { cost: 400, units: 1 }), 300) // 75% of £400
  assert.equal(grantAmount(FLAT_GRANT, { cost: 5000, units: 3 }), 350) // one per flat
  assert.equal(grantAmount(WCS, { cost: 100000, units: 50 }), 14000) // 40 sockets max
  assert.equal(grantAmount({ kind: 'grant', amountType: 'manual' }, { cost: 5000, manual: 2500 }), 2500)
  assert.equal(grantAmount({ kind: 'info' }, { cost: 5000 }), 0)
})

test('VAT relief applies to residential solar, not EV or business', () => {
  assert.equal(vatRateFor('solar', 'homeowner', [VAT_RELIEF]), 0)
  assert.equal(vatRateFor('ev', 'homeowner', [VAT_RELIEF]), 20)
  assert.equal(vatRateFor('solar', 'business', [VAT_RELIEF]), 20)
})

test('schemes are matched to products and customer type', () => {
  const keys = (o) => eligibleSchemes([VAT_RELIEF, FLAT_GRANT, WCS], o).map((s) => s.key)
  assert.deepEqual(keys({ products: ['ev'], customerType: 'flat' }), ['evcg'])
  assert.deepEqual(keys({ products: ['ev', 'solar'], customerType: 'business' }), ['vat0', 'wcs'])
})

test('a deal adds VAT per line, then takes grants off the total', () => {
  const d = dealTotals({
    customerType: 'flat',
    schemes: [VAT_RELIEF, FLAT_GRANT],
    lines: [{ product: 'ev', qty: 1, unitPrice: 800 }, { product: 'solar', qty: 1, unitPrice: 6000 }],
    grants: [{ scheme: FLAT_GRANT, units: 1 }],
  })
  assert.equal(d.vat, 160) // EV at 20%, solar at 0%
  assert.equal(d.gross, 6960)
  assert.equal(d.grantTotal, 350)
  assert.equal(d.payable, 6610)
})

test('payment options include finance with its checks and example', () => {
  const provider = { name: 'Phoenix', minAmount: 1000, maxAmount: 5000, minDepositPercent: 10 }
  const opts = paymentOptions({ payable: 8000, depositPercent: 50, finance: { provider, apr: 9.9, termMonths: 60, deposit: 0 } })
  assert.deepEqual(opts.map((o) => o.key), ['full', 'deposit', 'finance'])
  assert.equal(opts[1].upfront, 4000)
  const fin = opts[2]
  assert.equal(fin.problems.length, 2) // over the maximum, and no deposit
  assert.match(fin.example, /Representative 9\.9% APR/)
  assert.match(representativeExample({ cashPrice: 100, deposit: 0, loan: fin.loan }), /^Representative example: cash price £100\.00/)
})

test('generation is size x yield', () => {
  assert.equal(generationOf(4.5, 850), 3825)
})
