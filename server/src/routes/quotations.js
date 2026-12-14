import express from 'express'
import Quotation from '../models/Quotation.js'
import Installation from '../models/Installation.js'
import Activity from '../models/Activity.js'
import WorksOrder from '../models/WorksOrder.js'
import { createWorksOrder } from '../worksOrderService.js'
import { crudRouter } from '../middleware/crud.js'
import { syncAfterQuotationChange } from '../quoteProgress.js'
import { quotationSearch } from '../installationSearch.js'
import { noteLogRoutes } from './noteLog.js'

const router = express.Router()

// --- Workflow actions ------------------------------------------------------
// These are the arrows on the diagram between "Quotations" and the rest of the
// process, so they live as explicit endpoints rather than plain field updates.

router.post('/:id/send', async (req, res, next) => {
  try {
    const quote = await Quotation.findById(req.params.id).populate('client', 'name')
    if (!quote) return res.status(404).json({ error: 'Quotation not found' })

    quote.status = 'Sent'
    quote.history.push({ action: 'Quotation sent to client', by: req.user?.name })
    await quote.save()
    await syncAfterQuotationChange(quote)

    await Activity.create({
      type: 'quotation',
      text: 'Quotation ' + quote.quoteNo + ' sent to ' + (quote.client?.name || 'client'),
      refId: quote._id,
    })
    res.json(quote)
  } catch (err) { next(err) }
})

// Accepting a quote is the hand-off from the sales side of the workflow to the
// technical side -- it creates the installation job automatically.
router.post('/:id/accept', async (req, res, next) => {
  try {
    const quote = await Quotation.findById(req.params.id).populate('client', 'name')
    if (!quote) return res.status(404).json({ error: 'Quotation not found' })

    quote.status = 'Accepted'
    quote.history.push({ action: 'Quotation accepted by client', by: req.user?.name })
    await quote.save()
    await syncAfterQuotationChange(quote)

    let installation = await Installation.findOne({ quotation: quote._id })
    if (!installation) {
      installation = new Installation({
        client: quote.client?._id || quote.client,
        site: quote.site,
        quotation: quote._id,
        // The job installs what was quoted. The system design is done on the
        // job by the engineer (MCS), not on the quote.
        products: quote.products,
        status: 'Scheduled',
        progress: { siteSurveyCompleted: true, quotationAccepted: true },
      })
      await installation.save()
      await Activity.create({
        type: 'installation',
        text: 'Installation ' + installation.installNo + ' created from quotation ' + quote.quoteNo,
        refId: installation._id,
      })
    }

    // The job's works order, drafted ready for a subcontractor and a price
    // (Jobs > Works Orders). The quote is accepted whether or not this works.
    let worksOrder = null
    try {
      if (!(await WorksOrder.exists({ installation: installation._id }))) worksOrder = await createWorksOrder(installation._id, req.user)
    } catch (err) { console.error('[works order] not drafted for ' + installation.installNo + ':', err.message) }

    res.json({ quotation: quote, installation, worksOrder: worksOrder && { _id: worksOrder._id, orderNo: worksOrder.orderNo } })
  } catch (err) { next(err) }
})

router.post('/:id/decline', async (req, res, next) => {
  try {
    const quote = await Quotation.findById(req.params.id)
    if (!quote) return res.status(404).json({ error: 'Quotation not found' })
    quote.status = 'Declined'
    quote.history.push({ action: 'Quotation declined by client', by: req.user?.name })
    await quote.save()
    await syncAfterQuotationChange(quote)
    res.json(quote)
  } catch (err) { next(err) }
})

// --- Standard list / read / create / update / delete ------------------------
// Address and contact come along so the quotation PDF has a proper "Quote for" block.
const POPULATE = [{ path: 'client', select: 'name email phone contactPerson address postcode' }]

// Quotation Details, plus the installation jobs linked to it.
router.get('/:id', async (req, res, next) => {
  try {
    let query = Quotation.findById(req.params.id)
    for (const p of POPULATE) query = query.populate(p)
    const quote = await query.lean()
    if (!quote) return res.status(404).json({ error: 'Not found' })
    quote.installations = await Installation.find({ quotation: quote._id })
      .select('installNo status installDate').sort('-createdAt').lean()
    res.json(quote)
  } catch (err) { next(err) }
})

// Delete a quotation. An installation job linked to it keeps its quote as a
// record, so a quote with a job is refused -- unlink it on the job, or mark the
// quote Declined or Expired instead. Needs the delete right on quotations
// (admins, or users given full access to the Quotations tab).
router.delete('/:id', async (req, res, next) => {
  try {
    const quote = await Quotation.findById(req.params.id).populate('client', 'name')
    if (!quote) return res.status(404).json({ error: 'Quotation not found' })
    const jobs = await Installation.find({ quotation: quote._id }).select('installNo').lean()
    if (jobs.length) {
      return res.status(409).json({
        error: quote.quoteNo + ' is linked to installation ' + jobs.map((j) => j.installNo).join(', ') +
          ', so it cannot be deleted. Unlink it on the job first, or set the quote to Declined or Expired instead.',
      })
    }
    await quote.deleteOne()
    await Activity.create({ type: 'quotation', text: 'Quotation ' + quote.quoteNo + ' deleted' + (quote.client?.name ? ' (' + quote.client.name + ')' : ''), by: req.user?.name })
    res.json({ ok: true })
  } catch (err) { next(err) }
})

// New quotes remember who raised them (Sales Portal > My deals).
router.post('/', (req, res, next) => {
  if (req.body) { req.body.createdBy = req.user._id; req.body.createdByName = req.user.name }
  next()
})

// Notes tab: add, edit and delete notes one at a time.
router.use('/', noteLogRoutes(Quotation, { resource: 'quotations', label: 'Quotation' }))

router.use('/', crudRouter(Quotation, {
  // Every word must match the quote, its items, products, client or linked jobs (installationSearch.js).
  search: quotationSearch,
  populate: POPULATE,
  afterCreate: async (doc) => {
    await doc.populate('client', 'name')
    await Activity.create({
      type: 'quotation',
      text: 'Quotation ' + doc.quoteNo + ' created for client ' + (doc.client?.name || ''),
      refId: doc._id,
    })
  },
  // Status set directly from the edit form (Draft / Expired).
  afterUpdate: syncAfterQuotationChange,
}))

export default router
