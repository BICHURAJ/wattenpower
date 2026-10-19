// Talks to the Easy-PV API (https://easy-pv.co.uk/api/about/) with the API key
// from config. Only the X-API-KEY endpoints are used: unarchive, soft/hard
// delete and filesInternal need a signed-in Easy-PV browser session (cookie +
// CSRF token), so they are done in Easy-PV itself.

import { getConfig } from './config.js'

const TIMEOUT_MS = 20000

/** An error to show the user, with the HTTP status our API should answer with. */
export class EasyPvError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.name = 'EasyPvError'
    this.status = status
  }
}

/** The Easy-PV settings, or a 503 if they aren't configured. */
export function easyPvSettings() {
  const settings = getConfig().easyPv
  if (!settings) throw new EasyPvError('Easy-PV is not set up. Add EASYPV_API_KEY and EASYPV_USER_EMAIL to the server settings.', 503)
  return settings
}

/** Easy-PV's error message from a failed response, without echoing anything secret. */
function upstreamMessage(body, status) {
  const detail = body && typeof body === 'object' ? body.error || body.message || body.msg : null
  const text = typeof detail === 'string' ? detail : typeof body === 'string' && body.length < 300 ? body : ''
  return 'Easy-PV ' + (status === 401 || status === 403 ? 'refused the request (check the API key and account email)' : 'returned an error (' + status + ')') +
    (text ? ': ' + text : '')
}

async function send(method, path, { query, body, raw = false } = {}) {
  const { apiKey, baseUrl } = easyPvSettings()
  const url = new URL('/api/v1' + path, baseUrl)
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
  }
  const headers = { 'X-API-KEY': apiKey, Accept: raw ? '*/*' : 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let res
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError'
    throw new EasyPvError(timedOut ? 'Easy-PV did not respond in time. Try again.' : 'Could not reach Easy-PV: ' + err.message, 504)
  }

  if (raw && res.ok) return res

  const text = await res.text()
  let data = text
  try { data = text ? JSON.parse(text) : null } catch { /* not JSON: keep the text */ }
  if (!res.ok) {
    // A 404 from Easy-PV (no such project/lead) is a 404 here too; anything else is their problem, not the caller's.
    throw new EasyPvError(upstreamMessage(data, res.status), res.status === 404 ? 404 : res.status === 400 ? 400 : 502)
  }
  return data
}

const owner = () => easyPvSettings().userEmail

// --- Projects ---------------------------------------------------------------

/** Projects created between two YYYY-MM-DD dates (needs a CRM key). */
export const listProjects = (start, end) => send('POST', '/projects/list', { body: { userEmail: owner(), start, end } })

export const getProject = (projectId) => send('GET', '/projects/data', { query: { projectId, userEmail: owner() } })

/** meta: projectType, customerName, customerEmail, address, postcode, lat, lng, zoom, status, ... */
export const createProject = (meta) => send('POST', '/projects/create', { body: { owner: owner(), meta } })

/** Shallow-merges `meta` into the project's meta (values can't be removed, only set to null). */
export const updateProject = (projectId, meta) => send('PATCH', '/projects/update', { body: { projectId, userEmail: owner(), data: { meta } } })

export const archiveProject = (projectId) => send('POST', '/projects/archive', { body: { projectId, userEmail: owner() } })

export const listForms = (projectId) => send('GET', '/projects/forms/list', { query: { projectId, userEmail: owner() } })

export const getForm = (projectId, form, formCategory) =>
  send('GET', '/projects/forms/form', { query: { projectId, form, formCategory, userEmail: owner() } })

// --- Files ------------------------------------------------------------------

export const listFiles = (type, id) => send('GET', '/files/list', { query: { type, id, userEmail: owner() } })

/** The raw fetch Response for a file, to stream back to the browser. */
export const getFile = (type, id, fileCategory, file) =>
  send('GET', '/files/file', { query: { type, id, fileCategory, file, userEmail: owner(), responseFormat: 'raw' }, raw: true })

// --- Leads ------------------------------------------------------------------

/** Leads created since `furthestDate` (YYYY-MM-DD), with their history. */
export const fetchLeads = (furthestDate) => send('POST', '/leads/fetch', { body: { furthestDate, userEmail: owner() } })

/** { address, customerName, customerPhone, customerEmail } -> the new lead (its id is leadId or lead.id). */
export const createLead = (lead) => send('POST', '/leads/create', { body: { ...lead, userEmail: owner() } })

export const updateLead = (leadId, fields, historyNotes) =>
  send('POST', '/leads/update', { body: { leadId, userEmail: owner(), fields, historyNotes: historyNotes || '' } })

export const deleteLead = (leadId) => send('DELETE', '/leads/delete', { body: { leadId, userEmail: owner() } })

/** The new lead's id, whichever shape Easy-PV answered with. */
export const leadIdFrom = (result) => result?.leadId ?? result?.lead?.id ?? result?.id ?? null
