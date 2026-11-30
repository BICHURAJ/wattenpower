import express from 'express'
import mongoose from 'mongoose'
import Client from '../models/Client.js'
import Installation from '../models/Installation.js'
import { userCan } from '../permissions.js'

// A client's sites, contacts and notes (Clients > Sites / Contacts / Notes tabs):
//   POST   /clients/:id/:kind          add one
//   PUT    /clients/:id/:kind/:itemId  change one
//   DELETE /clients/:id/:kind/:itemId  remove one
// Mounted under /clients, so authorize('clients') has already checked the
// update right (actionFor treats all of these as changes to the client).
const router = express.Router({ mergeParams: true })

const isId = (id) => mongoose.isValidObjectId(id)
const text = (v, max) => String(v ?? '').trim().slice(0, max)
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Each kind: the fields it keeps (cleaned), and what makes one valid. */
const KINDS = {
  sites: {
    label: 'site',
    clean: (b) => ({ name: text(b.name, 120), address: text(b.address, 300), postcode: text(b.postcode, 12).toUpperCase() }),
    problem: (v) => (!v.name ? 'Enter a name for the site.' : !v.address && !v.postcode ? 'Enter the site’s address or postcode.' : null),
  },
  contacts: {
    label: 'contact',
    clean: (b) => ({ name: text(b.name, 120), role: text(b.role, 80), email: text(b.email, 200).toLowerCase(), phone: text(b.phone, 40) }),
    problem: (v) => (!v.name ? 'Enter the contact’s name.'
      : v.email && !EMAIL.test(v.email) ? 'That email address doesn’t look right.'
        : !v.email && !v.phone ? 'Enter an email address or phone number.' : null),
  },
  notes: {
    label: 'note',
    clean: (b) => ({ body: text(b.body, 4000) }),
    problem: (v) => (!v.body ? 'Write the note first.' : null),
  },
}

// Anything else under /clients/:id (e.g. /summary) is left to the other routes.
router.use('/:kind', (req, res, next) => next(KINDS[req.params.kind] ? undefined : 'router'))

async function load(req, res) {
  const kind = KINDS[req.params.kind]
  if (!isId(req.params.id)) { res.status(404).json({ error: 'Client not found' }); return null }
  const client = await Client.findById(req.params.id)
  if (!client) { res.status(404).json({ error: 'Client not found' }); return null }
  return { kind, client, list: client[req.params.kind] }
}

/** Notes belong to whoever wrote them: others need the clients delete right (admins). */
const canChangeNote = (req, note) =>
  (note.authorId && String(note.authorId) === String(req.user._id)) || userCan(req.user, 'clients', 'delete')

router.post('/:kind', async (req, res, next) => {
  try {
    const found = await load(req, res)
    if (!found) return
    const { kind, client, list } = found
    const values = kind.clean(req.body || {})
    const problem = kind.problem(values)
    if (problem) return res.status(400).json({ error: problem })
    if (req.params.kind === 'sites' && list.some((s) => s.name?.toLowerCase() === values.name.toLowerCase())) {
      return res.status(409).json({ error: client.name + ' already has a site called ' + values.name + '.' })
    }
    if (req.params.kind === 'notes') Object.assign(values, { author: req.user.name, authorId: req.user._id, createdAt: new Date() })
    list.push(values)
    await client.save()
    res.status(201).json(list[list.length - 1])
  } catch (err) { next(err) }
})

router.put('/:kind/:itemId', async (req, res, next) => {
  try {
    const found = await load(req, res)
    if (!found) return
    const { kind, client, list } = found
    const item = isId(req.params.itemId) && list.id(req.params.itemId)
    if (!item) return res.status(404).json({ error: 'That ' + kind.label + ' was not found.' })
    if (req.params.kind === 'notes' && !canChangeNote(req, item)) {
      return res.status(403).json({ error: 'Only the person who wrote this note (or an admin) can change it.' })
    }
    const values = kind.clean({ ...item.toObject(), ...(req.body || {}) })
    const problem = kind.problem(values)
    if (problem) return res.status(400).json({ error: problem })

    let renamedJobs = 0
    if (req.params.kind === 'sites') {
      if (list.some((s) => String(s._id) !== String(item._id) && s.name?.toLowerCase() === values.name.toLowerCase())) {
        return res.status(409).json({ error: client.name + ' already has a site called ' + values.name + '.' })
      }
      // Jobs name their site, so a renamed site keeps its jobs.
      if (item.name && item.name !== values.name) {
        renamedJobs = (await Installation.updateMany({ client: client._id, site: item.name }, { $set: { site: values.name } })).modifiedCount
      }
    }
    if (req.params.kind === 'notes' && values.body !== item.body) values.editedAt = new Date()
    item.set(values)
    await client.save()
    res.json({ ...item.toObject(), renamedJobs })
  } catch (err) { next(err) }
})

// A site that jobs use is only removed with ?force=1 (the jobs keep the site's name).
router.delete('/:kind/:itemId', async (req, res, next) => {
  try {
    const found = await load(req, res)
    if (!found) return
    const { kind, client, list } = found
    const item = isId(req.params.itemId) && list.id(req.params.itemId)
    if (!item) return res.status(404).json({ error: 'That ' + kind.label + ' was not found.' })
    if (req.params.kind === 'notes' && !canChangeNote(req, item)) {
      return res.status(403).json({ error: 'Only the person who wrote this note (or an admin) can remove it.' })
    }
    if (req.params.kind === 'sites' && req.query.force !== '1' && item.name) {
      const jobs = await Installation.countDocuments({ client: client._id, site: item.name })
      if (jobs) {
        return res.status(409).json({
          error: jobs + ' installation' + (jobs === 1 ? ' uses' : 's use') + ' the site ' + item.name + '.',
          jobs,
        })
      }
    }
    item.deleteOne()
    await client.save()
    res.json({ ok: true })
  } catch (err) { next(err) }
})

export default router
