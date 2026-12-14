import Installation from './models/Installation.js'
import Client from './models/Client.js'
import Quotation from './models/Quotation.js'
import SiteSurvey from './models/SiteSurvey.js'
import WorksOrder from './models/WorksOrder.js'
import Activity from './models/Activity.js'
import { designChanges, designFields, fieldsFromJob } from './worksOrder.js'

/** Everything the job already tells us, as works order fields. */
export async function jobFields(installationId, user) {
  const job = await Installation.findById(installationId).populate('engineer', 'name').lean()
  if (!job) return null
  const [client, quote, survey] = await Promise.all([
    Client.findById(job.client).lean(),
    job.quotation ? Quotation.findById(job.quotation).select('items worksDescription').lean() : null,
    SiteSurvey.findOne({ installation: job._id }).select('answers').lean(),
  ])
  return { job, fields: fieldsFromJob({ job, client, quote, survey, user }) }
}

/**
 * Brings a draft's "System and products" up to date with the job's system
 * design, and saves it. Returns { applies, status, updated, edited, outdated }:
 *   updated   this call changed the draft
 *   edited    fields that differ from the design because they were typed in
 *   outdated  the design has changed since this works order was issued
 * `reset` takes the design's values over anything typed in.
 */
export async function syncDesign(order, { reset = false } = {}) {
  const job = await Installation.findById(order.installation?._id || order.installation).select('products design progress').lean()
  const design = designFields(job)
  const fields = Object.fromEntries(order.fields)
  const pulled = Object.fromEntries(order.designPulled || [])
  const differs = (from) => Object.keys(design).filter((k) => (from[k] || '') !== design[k])
  const draft = order.status === 'Draft'
  let updated = false
  if (draft) {
    const changes = reset ? design : designChanges(fields, pulled, design)
    updated = Object.keys(changes).length > 0
    if (updated || differs(pulled).length) {
      for (const [k, v] of Object.entries(changes)) order.fields.set(k, v)
      order.designPulled = design
      await order.save()
    }
  }
  return {
    applies: (job?.products || []).some((p) => p === 'solar' || p === 'battery'),
    status: job?.progress?.systemDesigned ? 'Designed' : Object.values(design).some(Boolean) ? 'In progress' : 'Not started',
    updated,
    edited: draft ? differs(Object.fromEntries(order.fields)) : [],
    outdated: ['Issued', 'Accepted'].includes(order.status) && differs(pulled).length > 0,
  }
}

/** A new draft works order for a job, filled in from it. */
export async function createWorksOrder(installationId, user) {
  const found = await jobFields(installationId, user)
  if (!found) return null
  const { job, fields } = found
  const order = await WorksOrder.create({ installation: job._id, client: job.client, quotation: job.quotation, fields, designPulled: designFields(job), createdByName: user?.name })
  await Activity.create({ type: 'installation', text: 'Works order ' + order.orderNo + ' drafted for ' + job.installNo, refId: job._id, by: user?.name })
  return order
}
