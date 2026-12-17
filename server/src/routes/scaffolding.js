import express from 'express'
import mongoose from 'mongoose'
import Installation from '../models/Installation.js'
import Subcontractor from '../models/Subcontractor.js'
import Activity from '../models/Activity.js'
import { userCan } from '../permissions.js'
import { compliance } from '../subcontractorRules.js'
import { SCAFFOLD_STATUSES, scaffoldStatus, isOnSite, syncSteps } from '../scaffolding.js'
import { hireFollowsJob } from '../worksOrderService.js'

// A job's scaffolding (client/src/components/ScaffoldingPanel.jsx). Mounted by
// routes/installations.js; authorize() has checked installations/update.
const router = express.Router()

const day = (v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : undefined }

// Save it: { scaffolder (subcontractor id or ''), status, upDate, downDate, notes }.
// Only the fields sent are changed. A scaffolder who isn't compliant is refused
// unless ?force=1, which needs the right to manage subcontractors.
// Answers { status, stepNote }: stepNote says why a progress step couldn't follow.
router.put('/:id/scaffolding', async (req, res, next) => {
  try {
    const job = mongoose.isValidObjectId(req.params.id) ? await Installation.findById(req.params.id) : null
    if (!job) return res.status(404).json({ error: 'Installation not found' })
    const b = req.body || {}
    const before = scaffoldStatus(job)
    const record = { ...job.toObject().scaffolding, status: before }

    if ('status' in b) {
      if (!SCAFFOLD_STATUSES.includes(b.status)) return res.status(400).json({ error: 'Choose a scaffolding status.' })
      record.status = b.status
    }
    if (record.status !== before && (isOnSite(before) || isOnSite(record.status)) && !userCan(req.user, 'installationProgress', 'update')) {
      return res.status(403).json({ error: 'Only engineers can record scaffolding going up or coming down.' })
    }
    if ('upDate' in b) record.upDate = day(b.upDate)
    if ('downDate' in b) record.downDate = day(b.downDate)
    if (record.upDate && record.downDate && record.downDate < record.upDate) return res.status(400).json({ error: 'The removal date is before the date it goes up.' })
    if ('notes' in b) record.notes = String(b.notes ?? '').trim().slice(0, 1000)

    // Who puts it up. They're listed with the job's other subcontractors too.
    const oldId = record.scaffolder ? String(record.scaffolder) : ''
    const newId = 'scaffolder' in b ? String(b.scaffolder || '') : oldId
    let forced = ''
    if (newId !== oldId) {
      if (newId) {
        const sub = mongoose.isValidObjectId(newId) ? await Subcontractor.findById(newId) : null
        if (!sub || !sub.trades.includes('scaffolding')) return res.status(400).json({ error: 'Choose a scaffolder.' })
        if (sub.status !== 'Active') return res.status(409).json({ error: sub.name + ' is ' + sub.status.toLowerCase() + '.' })
        const check = compliance(sub.toObject())
        if (check.status === 'notCompliant') {
          if (req.query.force !== '1' || !userCan(req.user, 'subcontractors', 'update')) {
            return res.status(409).json({ error: sub.name + ' isn’t compliant: ' + check.problems.join('; ') + '.', problems: check.problems })
          }
          forced = ' (not compliant: ' + check.problems.join('; ') + ')'
        }
        record.scaffolder = sub._id
        record.name = sub.name
      } else {
        record.scaffolder = undefined
        record.name = undefined
      }
      job.subcontractors = job.subcontractors.filter((x) => !(String(x.subcontractor) === oldId && x.work === 'Scaffolding'))
      if (newId && !job.subcontractors.some((x) => String(x.subcontractor) === newId)) {
        job.subcontractors.push({ subcontractor: newId, name: record.name, work: 'Scaffolding', assignedBy: req.user.name })
      }
    }
    if (record.status === 'Booked' && !record.scaffolder) return res.status(400).json({ error: 'Choose the scaffolder before marking it booked.' })

    // The progress steps follow the status, as far as the order of steps allows.
    let stepNote = null
    if (record.status !== before) {
      record.statusAt = new Date()
      record.statusBy = req.user.name
      const current = Object.fromEntries(job.progress || [])
      const synced = syncSteps(job.products, current, record.status)
      stepNote = synced.problem
      const changed = ['scaffoldingUp', 'scaffoldingDown'].filter((k) => Boolean(synced.progress[k]) !== Boolean(current[k]))
      if (changed.length && job.status === 'On Hold') stepNote = 'The job is on hold, so its progress steps haven’t changed.'
      else for (const key of changed) job.progress.set(key, synced.progress[key])
    }
    job.scaffolding = record
    job.$locals.fromScaffolding = true
    await job.save()

    // Its scaffolding works order follows: up = on hire, removed = removed.
    if (record.status !== before) await hireFollowsJob(job, record.status, req.user)
    if (record.status !== before || newId !== oldId) {
      await Activity.create({
        type: 'installation',
        text: 'Scaffolding for ' + job.installNo + ': ' + record.status.toLowerCase() + (record.name ? ', ' + record.name : '') + forced,
        refId: job._id,
        by: req.user.name,
      })
    }
    res.json({ status: record.status, stepNote })
  } catch (err) { next(err) }
})

export default router
