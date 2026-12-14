import { stepsFor, stepDone, progressOrderProblem } from './processes.js'

// Scaffolding on a job (Installation > Scaffolding): who puts it up, when, and
// where it's got to. Scaffolders are subcontractors with the "scaffolding"
// trade (Operations > Scaffolders), so their certificates are checked the same way.
//
// The status and the job's "Scaffolding up" / "Scaffolding removed" steps
// follow each other: see syncSteps (status -> steps) and statusAfterSteps
// (steps -> status).

export const SCAFFOLD_STATUSES = ['Not arranged', 'Requested', 'Booked', 'Up', 'Removed', 'Not required']

/** On-site statuses: they move the job's progress, so they're the engineers' to set. */
export const isOnSite = (status) => status === 'Up' || status === 'Removed'

/** A job's scaffolding status. Jobs from before it was recorded take it from their steps. */
export function scaffoldStatus(install) {
  if (install?.scaffolding?.status) return install.scaffolding.status
  if (stepDone(install?.progress, 'scaffoldingDown')) return 'Removed'
  return stepDone(install?.progress, 'scaffoldingUp') ? 'Up' : 'Not arranged'
}

/** The status once the steps have been ticked or unticked by hand. */
export function statusAfterSteps(status, before, after, hasScaffolder) {
  if (status === 'Not required') return status
  const changed = (key, to) => stepDone(before, key) !== to && stepDone(after, key) === to
  if (changed('scaffoldingDown', true)) return 'Removed'
  if (changed('scaffoldingUp', true) && status !== 'Removed') return 'Up'
  if (changed('scaffoldingUp', false) && isOnSite(status)) return hasScaffolder ? 'Booked' : 'Not arranged'
  if (changed('scaffoldingDown', false) && status === 'Removed') return 'Up'
  return status
}

/**
 * The job's progress once its steps match `status`, as { progress, problem }.
 * Steps still go in order: one that can't change yet is left as it is, and
 * `problem` says why.
 */
export function syncSteps(products, progress, status) {
  const result = { ...progress }
  if (status === 'Not required') return { progress: result, problem: null }
  const want = { scaffoldingUp: isOnSite(status), scaffoldingDown: status === 'Removed' }
  const steps = stepsFor(products).map((s) => s.key)
  // Ticked going up the list, unticked coming back down it.
  const order = want.scaffoldingUp ? ['scaffoldingUp', 'scaffoldingDown'] : ['scaffoldingDown', 'scaffoldingUp']
  let problem = null
  for (const key of order) {
    if (!steps.includes(key) || stepDone(result, key) === want[key]) continue
    const wrong = progressOrderProblem(products, result, { ...result, [key]: want[key] })
    if (wrong) problem = problem || wrong.message
    else result[key] = want[key]
  }
  return { progress: result, problem }
}
