import Quotation from './models/Quotation.js'
import Installation from './models/Installation.js'
import SiteSurvey from './models/SiteSurvey.js'
import { stepsFor, stepDone } from './processes.js'

// How far the work from a lead has got, so whoever raised or looks after the
// lead can follow it: lead -> client -> quotation -> accepted -> installation
// -> completed. A lead is linked to its client when it's converted
// (convertedClient); the client's quotes and jobs follow from there.

export const JOURNEY = ['Lead', 'Client', 'Quote', 'Accepted', 'Installation', 'Completed']

const pct = (done, total) => (total ? Math.round((done / total) * 100) : 0)

/** One installation's steps, ticked from its progress (and its quote, for "Quotation accepted"). */
function jobSteps(job, quoteStatus) {
  const steps = stepsFor(job.products).map((s) => ({
    key: s.key,
    label: s.label,
    done: s.fromQuote ? quoteStatus === 'Accepted' : stepDone(job.progress, s.key),
  }))
  steps.push({ key: 'completed', label: 'Completed', done: job.status === 'Completed' })
  const done = steps.filter((s) => s.done).length
  const next = steps.find((s) => !s.done)
  return { steps, done, total: steps.length, percent: pct(done, steps.length), next: next?.label || null }
}

/** The short summary for a list row. */
function summarise(lead, quotes, jobs) {
  const lost = lead.status === 'Closed' && !jobs.length
  if (!lead.convertedClient) return { stage: 0, label: lost ? 'Closed' : 'Lead · ' + (lead.status || 'New'), lost }
  if (jobs.length) {
    const job = jobs.find((j) => j.status !== 'Completed' && j.status !== 'Cancelled') || jobs[0]
    if (job.status === 'Completed') return { stage: 5, label: 'Completed · ' + job.installNo, percent: 100 }
    if (job.status === 'Cancelled') return { stage: 4, label: 'Cancelled · ' + job.installNo, lost: true }
    return {
      stage: 4,
      label: job.installNo + ' · ' + job.status + (job.next ? ' · next: ' + job.next : ''),
      percent: job.percent,
      hold: job.status === 'On Hold',
    }
  }
  const accepted = quotes.find((q) => q.status === 'Accepted')
  if (accepted) return { stage: 3, label: 'Accepted · ' + accepted.quoteNo }
  if (quotes.length) {
    const latest = quotes[0]
    const allLost = quotes.every((q) => q.status === 'Declined' || q.status === 'Expired')
    return { stage: 2, label: latest.quoteNo + ' · ' + latest.status, lost: allLost }
  }
  return { stage: 1, label: 'Client · no quote yet' }
}

/**
 * Progress for several leads at once: { [leadId]: summary }. With `detail`,
 * each also carries its quotes and jobs (with steps, survey, DNO and handover).
 * `showValues`: whether to include quote totals.
 */
export async function leadProgress(leads, { detail = false, showValues = true } = {}) {
  const clientIds = [...new Set(leads.map((l) => l.convertedClient && String(l.convertedClient)).filter(Boolean))]
  const [quotes, jobs] = clientIds.length
    ? await Promise.all([
      Quotation.find({ client: { $in: clientIds } }).select('quoteNo client status total products quoteDate financeOption finance.status finance.providerName createdAt').sort('-createdAt').lean(),
      Installation.find({ client: { $in: clientIds } })
        .select('installNo client quotation status products progress installDate engineer engineerName dno.status dno.route handover.completedAt completedAt hold createdAt')
        .populate('engineer', 'name')
        .sort('-createdAt')
        .lean(),
    ])
    : [[], []]
  const surveys = detail && jobs.length
    ? await SiteSurvey.find({ installation: { $in: jobs.map((j) => j._id) } }).select('installation status scheduledAt').lean()
    : []
  const quoteStatus = Object.fromEntries(quotes.map((q) => [String(q._id), q.status]))
  const surveyOf = Object.fromEntries(surveys.map((s) => [String(s.installation), s]))

  const out = {}
  for (const lead of leads) {
    const client = lead.convertedClient && String(lead.convertedClient)
    const theirQuotes = client ? quotes.filter((q) => String(q.client) === client) : []
    const theirJobs = client
      ? jobs.filter((j) => String(j.client) === client).map((j) => ({ ...j, ...jobSteps(j, quoteStatus[String(j.quotation)]) }))
      : []
    const summary = summarise(lead, theirQuotes, theirJobs)
    out[String(lead._id)] = { ...summary, journey: JOURNEY }
    if (detail) {
      out[String(lead._id)].quotes = theirQuotes.map((q) => ({
        _id: q._id, quoteNo: q.quoteNo, status: q.status, products: q.products, quoteDate: q.quoteDate,
        financeOption: q.financeOption, finance: q.finance?.status ? { status: q.finance.status, providerName: q.finance.providerName } : null,
        ...(showValues && { total: q.total }),
      }))
      out[String(lead._id)].installations = theirJobs.map((j) => ({
        _id: j._id, installNo: j.installNo, status: j.status, products: j.products, installDate: j.installDate,
        engineer: j.engineer?.name || j.engineerName || '', quotation: j.quotation,
        steps: j.steps, done: j.done, total: j.total, percent: j.percent, next: j.next,
        survey: surveyOf[String(j._id)] ? { status: surveyOf[String(j._id)].status, scheduledAt: surveyOf[String(j._id)].scheduledAt } : null,
        dno: j.dno?.route ? { route: j.dno.route, status: j.dno.status } : null,
        handoverCompletedAt: j.handover?.completedAt || null,
        completedAt: j.completedAt || null,
        hold: j.status === 'On Hold' ? j.hold?.reason || '' : null,
      }))
    }
  }
  return out
}
