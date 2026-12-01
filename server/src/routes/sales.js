import express from 'express'
import mongoose from 'mongoose'
import Quotation, { FINANCE_STATUSES, FINANCE_OPEN } from '../models/Quotation.js'
import SalesSettings from '../models/SalesSettings.js'
import Activity from '../models/Activity.js'
import { userCan } from '../permissions.js'
import { DEFAULT_SALES_SETTINGS, SCHEME_KINDS, AMOUNT_TYPES, PACKAGE_PRODUCTS } from '../salesDefaults.js'

// Sales Portal (client/src/pages/SalesPortal.jsx): the team's pipeline,
// finance applications, and the packages / funding schemes / finance rates
// the deal calculator uses. Mounted behind quotations read (routes/index.js).
const router = express.Router()

const CUSTOMER_TYPES = ['homeowner', 'flat', 'renter', 'landlord', 'business']
const PRODUCTS = ['ev', 'solar', 'battery']

// --- Settings ------------------------------------------------------------------

const text = (v, max = 200) => String(v ?? '').trim().slice(0, max)
const money = (v, max = 1e7) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0 }
const optional = (v, max) => (v === '' || v == null ? undefined : money(v, max))
const pick = (list, allowed) => (Array.isArray(list) ? [...new Set(list.filter((x) => allowed.includes(x)))] : [])
const numbers = (list, max) => (Array.isArray(list) ? [...new Set(list.map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n <= max))].sort((a, b) => a - b) : [])
const keyOf = (item, i, prefix) => text(item.key, 60).replace(/[^a-z0-9-]/gi, '-').toLowerCase() || prefix + '-' + (i + 1)
const url = (v) => { const u = text(v, 300); return /^https:\/\//i.test(u) ? u : '' }

/** Tidy what an admin saved: known fields only, sensible ranges, unique keys. */
export function cleanSettings(body = {}) {
  const unique = (list) => { const seen = new Set(); return list.filter((x) => (seen.has(x.key) ? false : seen.add(x.key))) }
  const packages = unique((Array.isArray(body.packages) ? body.packages : []).slice(0, 200).map((p, i) => ({
    key: keyOf(p, i, 'pkg'),
    product: PACKAGE_PRODUCTS.includes(p.product) ? p.product : 'extra',
    name: text(p.name, 120),
    price: money(p.price, 1e6),
    kWp: optional(p.kWp, 1000),
    kWh: optional(p.kWh, 1000),
    description: text(p.description, 400),
    active: p.active !== false,
  })).filter((p) => p.name))
  const schemes = unique((Array.isArray(body.schemes) ? body.schemes : []).slice(0, 100).map((s, i) => ({
    key: keyOf(s, i, 'scheme'),
    name: text(s.name, 120),
    kind: SCHEME_KINDS.includes(s.kind) ? s.kind : 'info',
    products: pick(s.products, PRODUCTS),
    customerTypes: pick(s.customerTypes, CUSTOMER_TYPES),
    amountType: AMOUNT_TYPES.includes(s.amountType) ? s.amountType : 'none',
    amount: money(s.amount, 1e6),
    percent: optional(s.percent, 100),
    maxUnits: optional(s.maxUnits, 10000),
    vatRate: optional(s.vatRate, 20),
    business: Boolean(s.business),
    claimedBy: ['installer', 'customer'].includes(s.claimedBy) ? s.claimedBy : 'installer',
    note: text(s.note, 600),
    url: url(s.url),
    active: s.active !== false,
  })).filter((s) => s.name))
  const financeProviders = unique((Array.isArray(body.financeProviders) ? body.financeProviders : []).slice(0, 30).map((f, i) => ({
    key: keyOf(f, i, 'lender'),
    name: text(f.name, 120),
    lender: text(f.lender, 160),
    products: pick(f.products, PRODUCTS),
    aprs: numbers(f.aprs, 100),
    terms: numbers(f.terms, 360).filter((n) => n >= 1).map(Math.round),
    deferrals: numbers(f.deferrals, 24).map(Math.round),
    minAmount: money(f.minAmount, 1e6),
    maxAmount: money(f.maxAmount, 1e6),
    minDepositPercent: money(f.minDepositPercent, 100),
    note: text(f.note, 600),
    url: url(f.url),
    active: f.active !== false,
  })).filter((f) => f.name && f.aprs.length && f.terms.length))
  const s = body.solar || {}
  return {
    packages,
    schemes,
    financeProviders,
    solar: {
      yieldPerKwp: money(s.yieldPerKwp, 2000) || DEFAULT_SALES_SETTINGS.solar.yieldPerKwp,
      consumptionKwh: money(s.consumptionKwh, 1e6) || DEFAULT_SALES_SETTINGS.solar.consumptionKwh,
      importTariff: money(s.importTariff, 500) || DEFAULT_SALES_SETTINGS.solar.importTariff,
      exportTariff: money(s.exportTariff, 500),
    },
    depositPercent: Math.min(100, money(body.depositPercent ?? DEFAULT_SALES_SETTINGS.depositPercent, 100)),
    brokerStatement: text(body.brokerStatement ?? DEFAULT_SALES_SETTINGS.brokerStatement, 1000),
  }
}

async function currentSettings() {
  const saved = await SalesSettings.findById('default').lean()
  const d = DEFAULT_SALES_SETTINGS
  return {
    packages: saved?.packages ?? d.packages,
    schemes: saved?.schemes ?? d.schemes,
    financeProviders: saved?.financeProviders ?? d.financeProviders,
    solar: { ...d.solar, ...(saved?.solar || {}) },
    depositPercent: saved?.depositPercent ?? d.depositPercent,
    brokerStatement: saved?.brokerStatement ?? d.brokerStatement,
    customised: Boolean(saved),
    updatedAt: saved?.updatedAt || null,
    updatedBy: saved?.updatedBy || null,
  }
}

const canManage = (req, res, next) => (userCan(req.user, 'salesSettings', 'update')
  ? next()
  : res.status(403).json({ error: 'Only admins can change the Sales Portal rates and schemes.' }))

router.get('/settings', async (req, res, next) => {
  try { res.json({ ...(await currentSettings()), financeStatuses: FINANCE_STATUSES }) } catch (err) { next(err) }
})

router.put('/settings', canManage, async (req, res, next) => {
  try {
    const clean = cleanSettings(req.body)
    await SalesSettings.findByIdAndUpdate('default', { ...clean, updatedBy: req.user.name }, { upsert: true, new: true, setDefaultsOnInsert: true })
    await Activity.create({ type: 'quotation', text: 'Sales Portal rates and schemes updated', by: req.user.name })
    res.json({ ...(await currentSettings()), financeStatuses: FINANCE_STATUSES })
  } catch (err) { next(err) }
})

// Back to the built-in packages, schemes and rates.
router.delete('/settings', canManage, async (req, res, next) => {
  try {
    await SalesSettings.deleteOne({ _id: 'default' })
    res.json({ ...(await currentSettings()), financeStatuses: FINANCE_STATUSES })
  } catch (err) { next(err) }
})

// --- Pipeline --------------------------------------------------------------------

const DAY = 86400000

// The portal's overview: quotes by stage, this month's wins, follow-ups and
// finance applications. ?mine=1 for the signed-in user's own quotes.
router.get('/summary', async (req, res, next) => {
  try {
    const filter = req.query.mine === '1' ? { createdBy: req.user._id } : {}
    const quotes = await Quotation.find(filter)
      .select('quoteNo client status total products quoteDate validUntil financeOption finance funding createdByName updatedAt history')
      .populate('client', 'name')
      .sort('-updatedAt')
      .limit(2000)
      .lean()

    const now = Date.now()
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    const stage = {}
    for (const s of ['Draft', 'Sent', 'Accepted', 'Declined', 'Expired']) stage[s] = { count: 0, value: 0 }
    const product = { ev: { count: 0, value: 0 }, solar: { count: 0, value: 0 }, battery: { count: 0, value: 0 } }
    let wonThisMonth = { count: 0, value: 0 }
    const acceptedAt = (q) => [...(q.history || [])].reverse().find((h) => /accepted/i.test(h.action || ''))?.at

    for (const q of quotes) {
      const s = stage[q.status]
      if (s) { s.count += 1; s.value += q.total || 0 }
      if (q.status !== 'Declined' && q.status !== 'Expired') {
        for (const p of q.products || []) if (product[p]) { product[p].count += 1; product[p].value += q.total || 0 }
      }
      if (q.status === 'Accepted' && new Date(acceptedAt(q) || q.updatedAt) >= monthStart) {
        wonThisMonth = { count: wonThisMonth.count + 1, value: wonThisMonth.value + (q.total || 0) }
      }
    }
    const decided = stage.Accepted.count + stage.Declined.count
    const brief = (q) => ({
      _id: q._id, quoteNo: q.quoteNo, client: q.client?.name || '', status: q.status, total: q.total || 0,
      products: q.products, quoteDate: q.quoteDate, validUntil: q.validUntil, createdByName: q.createdByName || '',
      financeOption: q.financeOption, finance: q.finance || null,
      sentDaysAgo: q.status === 'Sent' ? Math.floor((now - new Date(([...(q.history || [])].reverse().find((h) => /sent/i.test(h.action || ''))?.at) || q.updatedAt)) / DAY) : null,
    })

    res.json({
      stage,
      product,
      wonThisMonth,
      conversion: decided ? Math.round((stage.Accepted.count / decided) * 100) : null,
      openValue: stage.Draft.value + stage.Sent.value,
      // Sent a week ago or more with no answer, or running out within a week.
      followUps: quotes.filter((q) => q.status === 'Sent' && (
        now - new Date(q.updatedAt) > 7 * DAY || (q.validUntil && new Date(q.validUntil) - now < 7 * DAY)
      )).slice(0, 25).map(brief),
      recent: quotes.slice(0, 12).map(brief),
      finance: quotes.filter((q) => q.finance?.provider).map(brief),
      financeOpen: quotes.filter((q) => FINANCE_OPEN.includes(q.finance?.status)).length,
    })
  } catch (err) { next(err) }
})

// Move a finance application along: { status, reference?, notes? }
router.put('/finance/:id', async (req, res, next) => {
  try {
    if (!userCan(req.user, 'quotations', 'update')) return res.status(403).json({ error: "Your account doesn't allow you to update quotations." })
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Quotation not found' })
    const quote = await Quotation.findById(req.params.id)
    if (!quote) return res.status(404).json({ error: 'Quotation not found' })
    if (!quote.finance?.provider) return res.status(400).json({ error: 'This quotation has no finance on it.' })
    const b = req.body || {}
    if (b.status !== undefined) {
      if (!FINANCE_STATUSES.includes(b.status)) return res.status(400).json({ error: 'Choose a finance status.' })
      if (b.status !== quote.finance.status) {
        quote.finance.status = b.status
        quote.finance.statusAt = new Date()
        quote.history.push({ action: 'Finance: ' + b.status + (quote.finance.providerName ? ' (' + quote.finance.providerName + ')' : ''), by: req.user.name })
      }
    }
    if (b.reference !== undefined) quote.finance.reference = text(b.reference, 80)
    if (b.notes !== undefined) quote.finance.notes = text(b.notes, 1000)
    await quote.save()
    res.json(quote.finance)
  } catch (err) { next(err) }
})

export default router
