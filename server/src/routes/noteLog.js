import express from 'express'
import mongoose from 'mongoose'
import { userCan } from '../permissions.js'

// A running log of notes on a record (its `noteLog`), for installations and quotations:
//   POST   /:id/notes          add one
//   PUT    /:id/notes/:noteId  edit your own
//   DELETE /:id/notes/:noteId  delete your own, or any with the resource's delete right (admins)
// Each answers with the record's whole noteLog. Adding needs the resource's
// update right, which authorize() has already checked (see actionFor).

export function noteLogRoutes(Model, { resource, label }) {
  const router = express.Router()
  const ownNote = (req, note) => String(note.authorId) === String(req.user._id)

  async function find(req, res) {
    const record = mongoose.isValidObjectId(req.params.id) ? await Model.findById(req.params.id) : null
    if (!record) { res.status(404).json({ error: label + ' not found' }); return {} }
    const note = req.params.noteId ? record.noteLog.id(req.params.noteId) : null
    if (req.params.noteId && !note) { res.status(404).json({ error: 'Note not found' }); return {} }
    return { record, note }
  }

  router.post('/:id/notes', async (req, res, next) => {
    try {
      const { record } = await find(req, res)
      if (!record) return
      const body = String(req.body?.body || '').trim()
      if (!body) return res.status(400).json({ error: 'Write a note first.' })
      record.noteLog.push({ body: body.slice(0, 4000), author: req.user.name, authorId: req.user._id })
      await record.save()
      res.status(201).json(record.noteLog)
    } catch (err) { next(err) }
  })

  router.put('/:id/notes/:noteId', async (req, res, next) => {
    try {
      const { record, note } = await find(req, res)
      if (!note) return
      if (!ownNote(req, note)) return res.status(403).json({ error: 'You can only edit your own notes.' })
      const body = String(req.body?.body || '').trim()
      if (!body) return res.status(400).json({ error: 'A note cannot be empty. Delete it instead.' })
      note.body = body.slice(0, 4000)
      note.editedAt = new Date()
      await record.save()
      res.json(record.noteLog)
    } catch (err) { next(err) }
  })

  router.delete('/:id/notes/:noteId', async (req, res, next) => {
    try {
      const { record, note } = await find(req, res)
      if (!note) return
      if (!ownNote(req, note) && !userCan(req.user, resource, 'delete')) return res.status(403).json({ error: 'You can only delete your own notes.' })
      note.deleteOne()
      await record.save()
      res.json(record.noteLog)
    } catch (err) { next(err) }
  })

  return router
}
