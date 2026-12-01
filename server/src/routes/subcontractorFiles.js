import express from 'express'
import mongoose from 'mongoose'
import path from 'node:path'
import Subcontractor from '../models/Subcontractor.js'
import SubcontractorFile, { MAX_FILE_BYTES } from '../models/SubcontractorFile.js'
import { userCan } from '../permissions.js'

// Subcontractor files: certificates, insurance documents, agreements, RAMS.
// Seeing them needs subcontractors read; adding and removing needs update.
// Its own mount (not under /subcontractors) for the bigger upload limit.
const router = express.Router()
router.use(express.json({ limit: '15mb' }))

const isId = (id) => mongoose.isValidObjectId(id)
const need = (action) => (req, res, next) => (userCan(req.user, 'subcontractors', action)
  ? next()
  : res.status(403).json({ error: "Your account doesn't allow you to " + (action === 'read' ? 'see' : 'change') + ' subcontractor files.' }))

const TYPES = {
  '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const INLINE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
const CATEGORIES = ['Certificate', 'Insurance', 'Agreement', 'RAMS', 'Price list', 'Other']
const cleanName = (name) => path.basename(String(name || '').replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 200)
const meta = ({ data, ...f }) => f // eslint-disable-line no-unused-vars

router.get('/:id/file', need('read'), async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'File not found' })
    const file = await SubcontractorFile.findById(req.params.id).select('+data name contentType')
    if (!file) return res.status(404).json({ error: 'File not found' })
    const inline = req.query.inline === '1' && INLINE.has(file.contentType)
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Content-Disposition', (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(file.name))
    res.type(file.contentType).send(file.data)
  } catch (err) { next(err) }
})

// Upload: { subcontractor, certificate?, name, category?, file (data URL / base64) }
router.post('/', need('update'), async (req, res, next) => {
  try {
    const b = req.body || {}
    const sub = isId(b.subcontractor) ? await Subcontractor.findById(b.subcontractor) : null
    if (!sub) return res.status(404).json({ error: 'Subcontractor not found' })
    const cert = b.certificate ? (isId(b.certificate) && sub.certificates.id(b.certificate)) : null
    if (b.certificate && !cert) return res.status(404).json({ error: 'Certificate not found' })
    const name = cleanName(b.name)
    const contentType = TYPES[path.extname(name).toLowerCase()]
    if (!name || !contentType) return res.status(400).json({ error: 'Upload a PDF, picture, Word or Excel file.' })
    const base64 = typeof b.file === 'string' ? (b.file.includes(',') ? b.file.slice(b.file.indexOf(',') + 1) : b.file) : ''
    const data = Buffer.from(base64, 'base64')
    if (!data.length) return res.status(400).json({ error: 'Choose a file to upload.' })
    if (data.length > MAX_FILE_BYTES) return res.status(413).json({ error: 'That file is too large (10 MB max).' })

    const file = await SubcontractorFile.create({
      subcontractor: sub._id, certificate: cert?._id, name, contentType, size: data.length, data,
      category: cert ? (/liability|indemnity/i.test(cert.type) ? 'Insurance' : 'Certificate') : CATEGORIES.includes(b.category) ? b.category : 'Other',
      uploadedBy: req.user._id, uploadedByName: req.user.name,
    })
    // A certificate keeps one file: the new one replaces the old.
    if (cert) {
      if (cert.file) await SubcontractorFile.deleteOne({ _id: cert.file })
      cert.file = file._id
      await sub.save()
    }
    res.status(201).json(meta(file.toObject()))
  } catch (err) { next(err) }
})

router.delete('/:id', need('update'), async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'File not found' })
    const file = await SubcontractorFile.findByIdAndDelete(req.params.id)
    if (!file) return res.status(404).json({ error: 'File not found' })
    if (file.certificate) await Subcontractor.updateOne({ _id: file.subcontractor, 'certificates._id': file.certificate }, { $unset: { 'certificates.$.file': 1 } })
    res.json({ ok: true })
  } catch (err) { next(err) }
})

export default router
