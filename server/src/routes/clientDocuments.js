import express from 'express'
import mongoose from 'mongoose'
import path from 'node:path'
import Client from '../models/Client.js'
import ClientDocument, { MAX_DOCUMENT_BYTES, DOCUMENT_CATEGORIES } from '../models/ClientDocument.js'
import Activity from '../models/Activity.js'
import { userCan } from '../permissions.js'

// Client documents (Clients > Documents tab). Seeing them needs clients read;
// adding needs clients update. Anyone who can add may remove their own upload;
// removing other people's needs clients delete.
const router = express.Router()

// Files arrive as base64 JSON (10 MB file ~ 13.4 MB of base64).
router.use(express.json({ limit: '15mb' }))

const isId = (id) => mongoose.isValidObjectId(id)
const need = (action) => (req, res, next) => (userCan(req.user, 'clients', action)
  ? next()
  : res.status(403).json({ error: "Your account doesn't allow you to " + (action === 'read' ? 'see' : 'change') + ' client documents.' }))

// The file types the app takes, by extension. Anything else is refused.
const TYPES = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.heic': 'image/heic',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv', '.txt': 'text/plain',
}
// Safe to show in the browser (everything else always downloads).
const INLINE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])

const meta = (d) => ({
  id: d._id,
  client: d.client,
  name: d.name,
  category: d.category,
  notes: d.notes || '',
  contentType: d.contentType,
  size: d.size,
  uploadedBy: d.uploadedBy,
  uploadedByName: d.uploadedByName,
  createdAt: d.createdAt,
})

/** "../evil/<x>.pdf" -> "x.pdf": no paths, no control characters, a sensible length. */
function cleanName(name) {
  const base = path.basename(String(name || '').replace(/\\/g, '/'))
  return base.replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 200)
}

// A client's documents (no file data): ?client=ID
router.get('/', need('read'), async (req, res, next) => {
  try {
    if (!isId(req.query.client)) return res.status(400).json({ error: 'Choose a client.' })
    const docs = await ClientDocument.find({ client: req.query.client }).sort({ createdAt: -1 }).lean()
    res.json({ items: docs.map(meta) })
  } catch (err) { next(err) }
})

// The file itself. ?inline=1 shows PDFs and pictures in the browser; anything else downloads.
router.get('/:id/file', need('read'), async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Document not found' })
    const doc = await ClientDocument.findById(req.params.id).select('+data name contentType')
    if (!doc) return res.status(404).json({ error: 'Document not found' })
    const inline = req.query.inline === '1' && INLINE.has(doc.contentType)
    res.set('Cache-Control', 'private, max-age=3600')
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Content-Disposition', (inline ? 'inline' : 'attachment') + '; filename*=UTF-8\'\'' + encodeURIComponent(doc.name))
    res.type(doc.contentType).send(doc.data)
  } catch (err) { next(err) }
})

// Add a document: { client, name, category?, notes?, file (data URL or base64) }
router.post('/', need('update'), async (req, res, next) => {
  try {
    const b = req.body || {}
    if (!isId(b.client)) return res.status(400).json({ error: 'Choose a client.' })
    const client = await Client.findById(b.client).select('name').lean()
    if (!client) return res.status(404).json({ error: 'Client not found' })

    const name = cleanName(b.name)
    const contentType = TYPES[path.extname(name).toLowerCase()]
    if (!name || !contentType) {
      return res.status(400).json({ error: 'Upload a PDF, picture (JPG, PNG, WebP, HEIC), Word, Excel, CSV or text file.' })
    }
    if (typeof b.file !== 'string' || !b.file) return res.status(400).json({ error: 'Choose a file to upload.' })
    const base64 = b.file.includes(',') ? b.file.slice(b.file.indexOf(',') + 1) : b.file
    const data = Buffer.from(base64, 'base64')
    if (!data.length) return res.status(400).json({ error: 'That file is empty.' })
    if (data.length > MAX_DOCUMENT_BYTES) return res.status(413).json({ error: 'That file is too large (10 MB max).' })

    const doc = await ClientDocument.create({
      client: client._id,
      name,
      category: DOCUMENT_CATEGORIES.includes(b.category) ? b.category : 'Other',
      notes: String(b.notes || '').slice(0, 500),
      contentType,
      size: data.length,
      data,
      uploadedBy: req.user._id,
      uploadedByName: req.user.name,
    })
    await Activity.create({ type: 'client', text: 'Document added for ' + client.name + ': ' + name, refId: client._id, by: req.user.name })
    res.status(201).json(meta(doc))
  } catch (err) { next(err) }
})

// Change a document's name, category or notes: { name?, category?, notes? }
router.put('/:id', need('update'), async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Document not found' })
    const doc = await ClientDocument.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: 'Document not found' })
    const b = req.body || {}
    if (b.name !== undefined) {
      const name = cleanName(b.name)
      if (!name) return res.status(400).json({ error: 'Enter a file name.' })
      // Keep the extension, so the download still opens in the right program.
      const ext = path.extname(doc.name)
      doc.name = path.extname(name).toLowerCase() === ext.toLowerCase() ? name : name + ext
    }
    if (b.category !== undefined) doc.category = DOCUMENT_CATEGORIES.includes(b.category) ? b.category : 'Other'
    if (b.notes !== undefined) doc.notes = String(b.notes || '').slice(0, 500)
    await doc.save()
    res.json(meta(doc))
  } catch (err) { next(err) }
})

router.delete('/:id', need('update'), async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Document not found' })
    const doc = await ClientDocument.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: 'Document not found' })
    const own = String(doc.uploadedBy) === String(req.user._id)
    if (!own && !userCan(req.user, 'clients', 'delete')) {
      return res.status(403).json({ error: 'Only the person who uploaded this document (or an admin) can remove it.' })
    }
    await doc.deleteOne()
    res.json({ ok: true })
  } catch (err) { next(err) }
})

export default router
