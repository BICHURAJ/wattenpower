import express from 'express'
import mongoose from 'mongoose'
import { Readable } from 'node:stream'

import { requirePermission } from '../middleware/auth.js'
import { getConfig } from '../config.js'
import Lead from '../models/Lead.js'
import Activity from '../models/Activity.js'
import * as easyPv from '../easyPv.js'
import { EasyPvError } from '../easyPv.js'

// Easy-PV (solar PV design) projects, forms, files and leads, proxied so the
// API key never reaches the browser. Mounted at /api/easy-pv behind a read
// check (routes/index.js); writes check their own permission below.
const router = express.Router()

const canCreate = requirePermission('easyPv', 'create')
const canUpdate = requirePermission('easyPv', 'update')
const canDelete = requirePermission('easyPv', 'delete')

const bad = (message) => new EasyPvError(message, 400)

const DATE = /^\d{4}-\d{2}-\d{2}$/
function date(value, name) {
  if (typeof value !== 'string' || !DATE.test(value) || Number.isNaN(Date.parse(value))) throw bad(name + ' must be a date like 2026-01-31.')
  return value
}

/** Easy-PV project ids are numbers. */
function projectId(value) {
  if (!/^\d{1,12}$/.test(String(value))) throw bad('Not a valid Easy-PV project id.')
  return Number(value)
}

function leadId(value) {
  if (!/^[\w-]{1,64}$/.test(String(value))) throw bad('Not a valid Easy-PV lead id.')
  return String(value)
}

/** A short required-or-optional text query value (form keys, file names...). */
function text(value, name, { required = true } = {}) {
  if (value === undefined || value === '') {
    if (required) throw bad(name + ' is required.')
    return undefined
  }
  if (typeof value !== 'string' || value.length > 200) throw bad(name + ' is not valid.')
  return value
}

const STRING_META = ['projectName', 'projectType', 'customerName', 'customerEmail', 'customerPhone', 'address', 'postcode', 'status']
const NUMBER_META = ['lat', 'lng', 'zoom']

/** Only the project fields this app edits, so a request can't set anything else on the project. */
function cleanMeta(input = {}) {
  const meta = {}
  for (const key of STRING_META) {
    if (input[key] === undefined) continue
    if (input[key] !== null && typeof input[key] !== 'string') throw bad(key + ' must be text.')
    meta[key] = input[key] === null ? null : input[key].trim().slice(0, 500)
  }
  for (const key of NUMBER_META) {
    if (input[key] === undefined || input[key] === '' || input[key] === null) continue
    const n = Number(input[key])
    if (!Number.isFinite(n)) throw bad(key + ' must be a number.')
    meta[key] = n
  }
  if (meta.lat !== undefined && Math.abs(meta.lat) > 90) throw bad('lat must be between -90 and 90.')
  if (meta.lng !== undefined && Math.abs(meta.lng) > 180) throw bad('lng must be between -180 and 180.')
  if (input.magicMode !== undefined) meta.magicMode = Boolean(input.magicMode)
  return meta
}

const LEAD_FIELDS = ['customerName', 'customerEmail', 'customerPhone', 'address', 'status']

function cleanLead(input = {}, { create = false } = {}) {
  const lead = {}
  for (const key of LEAD_FIELDS) {
    if (input[key] === undefined || input[key] === null) continue
    if (typeof input[key] !== 'string') throw bad(key + ' must be text.')
    lead[key] = input[key].trim().slice(0, 500)
  }
  if (create) {
    delete lead.status
    if (!lead.customerName) throw bad('Customer name is required.')
    if (!lead.address) throw bad('Address is required.')
  }
  return lead
}

// Express 4 doesn't catch rejected promises, so every handler goes through this.
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)

/** Whether the server has Easy-PV settings -- the page shows a set-up message if not. */
router.get('/status', (req, res) => {
  const settings = getConfig().easyPv
  res.json({ configured: Boolean(settings), account: settings?.userEmail || null })
})

// --- Projects ---------------------------------------------------------------

router.post('/projects/list', handle(async (req, res) => {
  const start = date(req.body?.start, 'Start date')
  const end = date(req.body?.end, 'End date')
  if (start > end) throw bad('The start date must be before the end date.')
  res.json(await easyPv.listProjects(start, end))
}))

router.post('/projects', canCreate, handle(async (req, res) => {
  const meta = { projectType: 'three-d-model', magicMode: false, zoom: 19, status: 'Lead', ...cleanMeta(req.body) }
  if (!meta.customerName && !meta.address) throw bad('Enter at least a customer name or an address.')
  const result = await easyPv.createProject(meta)
  await Activity.create({ type: 'lead', text: 'Easy-PV project created for ' + (meta.customerName || meta.address) })
  res.status(201).json(result)
}))

router.get('/projects/:projectId', handle(async (req, res) => {
  res.json(await easyPv.getProject(projectId(req.params.projectId)))
}))

router.put('/projects/:projectId', canUpdate, handle(async (req, res) => {
  const meta = cleanMeta(req.body)
  if (!Object.keys(meta).length) throw bad('Nothing to update.')
  res.json(await easyPv.updateProject(projectId(req.params.projectId), meta))
}))

router.post('/projects/:projectId/archive', canUpdate, handle(async (req, res) => {
  const id = projectId(req.params.projectId)
  const result = await easyPv.archiveProject(id)
  await Activity.create({ type: 'lead', text: 'Easy-PV project ' + id + ' archived' })
  res.json(result ?? { ok: true })
}))

router.get('/projects/:projectId/forms', handle(async (req, res) => {
  res.json(await easyPv.listForms(projectId(req.params.projectId)))
}))

router.get('/projects/:projectId/forms/:form', handle(async (req, res) => {
  const id = projectId(req.params.projectId)
  res.json(await easyPv.getForm(id, text(req.params.form, 'Form'), text(req.query.formCategory, 'Form category', { required: false })))
}))

// --- Files ------------------------------------------------------------------

router.get('/files', handle(async (req, res) => {
  res.json(await easyPv.listFiles(text(req.query.type, 'Type'), text(req.query.id, 'Id')))
}))

// Streams the file through. Never served as HTML on our site, whatever Easy-PV says it is.
router.get('/files/file', handle(async (req, res) => {
  const upstream = await easyPv.getFile(
    text(req.query.type, 'Type'),
    text(req.query.id, 'Id'),
    text(req.query.fileCategory, 'File category'),
    text(req.query.file, 'File'),
  )
  let type = upstream.headers.get('content-type') || 'application/octet-stream'
  if (/html|xml|javascript/i.test(type)) type = 'application/octet-stream'
  res.set({
    'Content-Type': type,
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
  })
  const length = upstream.headers.get('content-length')
  if (length) res.set('Content-Length', length)
  if (!upstream.body) return res.end()
  Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res)
}))

// --- Leads ------------------------------------------------------------------

router.post('/leads/fetch', handle(async (req, res) => {
  res.json(await easyPv.fetchLeads(date(req.body?.furthestDate, 'From date')))
}))

router.post('/leads', canCreate, handle(async (req, res) => {
  res.status(201).json(await easyPv.createLead(cleanLead(req.body, { create: true })))
}))

router.put('/leads/:leadId', canUpdate, handle(async (req, res) => {
  const fields = cleanLead(req.body?.fields)
  const notes = typeof req.body?.historyNotes === 'string' ? req.body.historyNotes.slice(0, 2000) : ''
  if (!Object.keys(fields).length && !notes) throw bad('Nothing to update.')
  res.json(await easyPv.updateLead(leadId(req.params.leadId), fields, notes))
}))

router.delete('/leads/:leadId', canDelete, handle(async (req, res) => {
  res.json((await easyPv.deleteLead(leadId(req.params.leadId))) ?? { ok: true })
}))

// Send one of our website leads to Easy-PV as a lead, so the design team can
// pick it up there. Remembers the Easy-PV id so it isn't sent twice.
router.post('/from-lead/:id', canCreate, requirePermission('leads', 'update'), handle(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw bad('Not a valid lead id.')
  const lead = await Lead.findById(req.params.id)
  if (!lead) throw new EasyPvError('Lead not found', 404)
  if (lead.easyPvLeadId) throw new EasyPvError(lead.fullName + ' has already been sent to Easy-PV (lead ' + lead.easyPvLeadId + ').', 409)

  const address = [lead.address, lead.postcode].filter(Boolean).join(', ')
  if (!address) throw bad(lead.fullName + ' has no address, which Easy-PV needs. Add one first.')
  const result = await easyPv.createLead({
    address,
    customerName: lead.fullName,
    customerPhone: lead.phone,
    customerEmail: lead.email,
  })
  const newId = easyPv.leadIdFrom(result)
  lead.easyPvLeadId = newId == null ? 'sent' : String(newId)
  await lead.save()
  await Activity.create({ type: 'lead', text: 'Website lead sent to Easy-PV: ' + lead.fullName, refId: lead._id })
  res.json({ lead, easyPv: result })
}))

export default router
