import Installation from './models/Installation.js'
import Client from './models/Client.js'
import Quotation from './models/Quotation.js'
import SiteSurvey from './models/SiteSurvey.js'
import Subcontractor from './models/Subcontractor.js'
import WorksOrder, { ACCEPTED_STATUSES, isAccepted } from './models/WorksOrder.js'
import Activity from './models/Activity.js'
import { applyScaffolder, cleanFields, contactOf, designChanges, designFields, fieldsFromJob, subcontractorFields, typeOf } from './worksOrder.js'
import { isOnSite, scaffoldStatus, syncSteps } from './scaffolding.js'

/** Everything the job already tells us, as works order fields of that kind. */
export async function jobFields(installationId, user, type = 'installation') {
  const job = await Installation.findById(installationId).populate('engineer', 'name').lean()
  if (!job) return null
  const [client, quote, survey] = await Promise.all([
    Client.findById(job.client).lean(),
    job.quotation ? Quotation.findById(job.quotation).select('items worksDescription').lean() : null,
    SiteSurvey.findOne({ installation: job._id }).select('answers').lean(),
  ])
  return { job, fields: fieldsFromJob({ job, client, quote, survey, user, type }) }
}

/**
 * Brings a draft's "System and products" up to date with the job's system
 * design, and saves it. Returns { applies, status, updated, edited, outdated }:
 *   updated   this call changed the draft
 *   edited    fields that differ from the design because they were typed in
 *   outdated  the design has changed since this works order was issued
 * `reset` takes the design's values over anything typed in. A scaffolding
 * works order has no system design.
 */
export async function syncDesign(order, { reset = false } = {}) {
  if (order.type === 'scaffolding') return { applies: false, status: '', updated: false, edited: [], outdated: false }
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
    outdated: (order.status === 'Issued' || isAccepted(order.status)) && differs(pulled).length > 0,
  }
}

/**
 * A new draft works order for a job, filled in from it. type: installation
 * (to the subcontractor doing the job) or scaffolding (to the scaffolder: the
 * job's own, if one has been chosen under Scaffolding).
 */
export async function createWorksOrder(installationId, user, type = 'installation') {
  const found = await jobFields(installationId, user, type)
  if (!found) return null
  const { job, fields } = found
  const order = new WorksOrder({ type, installation: job._id, client: job.client, quotation: job.quotation, fields, createdByName: user?.name })
  if (type === 'scaffolding') {
    const sub = job.scaffolding?.scaffolder ? await Subcontractor.findById(job.scaffolding.scaffolder).lean() : null
    if (sub) {
      order.subcontractor = sub._id
      order.subcontractorName = sub.name
      order.contact = contactOf(sub)?._id
      for (const [k, v] of Object.entries(cleanFields(subcontractorFields(sub), type))) if (v) order.fields.set(k, v)
      applyScaffolder(order.fields, sub)
    }
  } else order.designPulled = designFields(job)
  await order.save()
  await Activity.create({ type: 'installation', text: typeOf(type).title + ' ' + order.orderNo + ' drafted for ' + job.installNo, refId: job._id, by: user?.name })
  return order
}

/**
 * A scaffolding works order has been issued: the job's scaffolding is booked
 * with that scaffolder, with its dates if none were set. Left alone if the job
 * already has a different scaffolder, or it's further on than booked.
 */
export async function bookScaffolder(order, user) {
  const job = await Installation.findById(order.installation)
  if (!job) return
  const record = { ...(job.toObject().scaffolding || {}) }
  const status = scaffoldStatus(job)
  if (record.scaffolder && String(record.scaffolder) !== String(order.subcontractor)) return
  if (status === 'Not required') return
  const changed = []
  if (!record.scaffolder) {
    record.scaffolder = order.subcontractor
    record.name = order.subcontractorName
    if (!job.subcontractors.some((x) => String(x.subcontractor) === String(order.subcontractor))) {
      job.subcontractors.push({ subcontractor: order.subcontractor, name: order.subcontractorName, work: 'Scaffolding', assignedBy: user?.name })
    }
    changed.push('scaffolder')
  }
  if (['Not arranged', 'Requested'].includes(status)) {
    Object.assign(record, { status: 'Booked', statusAt: new Date(), statusBy: user?.name })
    changed.push('status')
  } else record.status = status
  const date = (v) => (v ? new Date(v) : undefined)
  if (!record.upDate && order.fields.get('erectBy')) { record.upDate = date(order.fields.get('erectBy')); changed.push('date') }
  if (!record.downDate && order.fields.get('strikeDate')) { record.downDate = date(order.fields.get('strikeDate')); changed.push('date') }
  if (!changed.length) return
  job.scaffolding = record
  job.$locals.fromScaffolding = true // booked isn't on site, so no progress steps move
  await job.save()
  await Activity.create({
    type: 'installation',
    text: 'Scaffolding for ' + job.installNo + ': ' + record.status.toLowerCase() + ', ' + order.subcontractorName + ' (works order ' + order.displayNo + ')',
    refId: job._id,
    by: user?.name,
  })
}

// --- Scaffolding hire -----------------------------------------------------------------

/** The job's scaffolding status for each stage of an accepted scaffolding works order. */
const JOB_STATUS = { Accepted: 'Booked', Hired: 'Up', 'Pending removal': 'Up', Removed: 'Removed' }

/**
 * The job's scaffolding follows a scaffolding works order that's moved on
 * (Accepted / Hired / Pending removal / Removed). `date`: when it went up or
 * came down. `onSite`: the user may record scaffolding going up or coming down
 * (installationProgress). Returns a note when the job couldn't follow, else ''.
 */
export async function jobFollowsHire(order, user, { date, onSite }) {
  const job = await Installation.findById(order.installation)
  if (!job) return ''
  const before = scaffoldStatus(job)
  const record = { ...(job.toObject().scaffolding || {}), status: before }
  if (before === 'Not required') return 'The job’s scaffolding is marked “Not required”, so it hasn’t changed.'
  if (record.scaffolder && String(record.scaffolder) !== String(order.subcontractor)) return 'The job has a different scaffolder (' + record.name + '), so its scaffolding hasn’t changed.'
  const want = JOB_STATUS[order.status]
  if (want !== before && (isOnSite(before) || isOnSite(want)) && !onSite) return 'Only engineers can record scaffolding going up or coming down, so the job’s scaffolding hasn’t changed.'
  if (!record.scaffolder) {
    record.scaffolder = order.subcontractor
    record.name = order.subcontractorName
    if (!job.subcontractors.some((x) => String(x.subcontractor) === String(order.subcontractor))) {
      job.subcontractors.push({ subcontractor: order.subcontractor, name: order.subcontractorName, work: 'Scaffolding', assignedBy: user?.name })
    }
  }
  if (order.status === 'Hired' && date) record.upDate = date
  if (order.status === 'Removed' && date) record.downDate = date
  let note = ''
  if (want !== before) {
    Object.assign(record, { status: want, statusAt: new Date(), statusBy: user?.name })
    const current = Object.fromEntries(job.progress || [])
    const synced = syncSteps(job.products, current, want)
    note = synced.problem ? 'The job’s progress steps couldn’t follow: ' + synced.problem : ''
    const changed = ['scaffoldingUp', 'scaffoldingDown'].filter((k) => Boolean(synced.progress[k]) !== Boolean(current[k]))
    if (changed.length && job.status === 'On Hold') note = 'The job is on hold, so its progress steps haven’t changed.'
    else for (const key of changed) job.progress.set(key, synced.progress[key])
  }
  job.scaffolding = record
  job.$locals.fromScaffolding = true
  await job.save()
  if (want !== before) {
    await Activity.create({ type: 'installation', text: 'Scaffolding for ' + job.installNo + ': ' + want.toLowerCase() + ', ' + order.subcontractorName + ' (works order ' + order.displayNo + ')', refId: job._id, by: user?.name })
  }
  return note
}

/**
 * The other way round: the job's scaffolding status was changed (Installation >
 * Scaffolding), so its accepted scaffolding works order with that scaffolder
 * follows. Up: on hire. Removed: removed. Taken back down from Up: accepted again.
 */
export async function hireFollowsJob(job, status, user) {
  const scaffolder = job.scaffolding?.scaffolder
  if (!scaffolder) return
  const orders = await WorksOrder.find({ installation: job._id, type: 'scaffolding', subcontractor: scaffolder, status: { $in: ACCEPTED_STATUSES } })
  const now = new Date()
  for (const order of orders) {
    let to = null
    if (status === 'Up' && order.status === 'Accepted') to = 'Hired'
    else if (status === 'Removed' && order.status !== 'Removed') to = 'Removed'
    else if (!isOnSite(status) && order.status !== 'Accepted') to = 'Accepted'
    if (!to) continue
    order.status = to
    order.hire = hireDates(order.hire, to, now)
    await order.save()
    await Activity.create({ type: 'installation', text: 'Scaffolding works order ' + order.displayNo + ': ' + to.toLowerCase() + ' (from the job’s scaffolding)', refId: job._id, by: user?.name })
  }
}

/** An installation works order's dates once it's at `status`: the stage's date set if it's new, later ones cleared. */
export function workDates(work = {}, status, date) {
  return {
    startedAt: status === 'Accepted' ? undefined : work?.startedAt || date,
    completedAt: status === 'Completed' ? date : undefined,
  }
}

/** The hire dates once it's at `status`: the stage's date set if it's new, later ones cleared. */
export function hireDates(hire = {}, status, date) {
  const h = { hiredAt: hire?.hiredAt, removalRequestedAt: hire?.removalRequestedAt, removedAt: hire?.removedAt }
  const order = ['Accepted', 'Hired', 'Pending removal', 'Removed']
  const at = order.indexOf(status)
  const keys = ['hiredAt', 'removalRequestedAt', 'removedAt']
  keys.forEach((k, n) => {
    if (n + 1 > at) h[k] = undefined
    else if (n + 1 === at) h[k] = h[k] || date // kept when coming back to it
  })
  return h
}
