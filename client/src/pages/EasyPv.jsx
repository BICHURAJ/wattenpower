import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, qs, shortDate, inputDate } from '../api'
import { useAuth } from '../auth'
import { PageHeader, Card, Badge, Table, Tabs, Modal, Field, Banner, Loading, SearchInput, useFetch } from '../components/ui'
import ModernProposalModal from '../components/ModernProposal'

/*
 * Easy-PV (solar PV design software): projects and
 * Easy-PV's own leads. Everything goes through /api/easy-pv, which holds the
 * API key. Easy-PV's responses aren't fully documented, so the helpers below
 * read them defensively.
 */

const PROJECT_STATUSES = ['Lead', 'Quoted', 'Sold', 'Installed', 'Lost']
const LEAD_STATUSES = ['new', 'contacted', 'quoted', 'won', 'lost']

const daysAgo = (n) => inputDate(new Date(Date.now() - n * 86400000))
const today = () => inputDate(new Date())

/** The list inside an Easy-PV answer: a plain array, an array under a known key, or an object keyed by id. */
function listFrom(data, keys = ['projects', 'leads', 'items', 'data', 'results']) {
  if (Array.isArray(data)) return data
  if (!data || typeof data !== 'object') return []
  for (const key of keys) if (Array.isArray(data[key])) return data[key]
  const firstArray = Object.values(data).find(Array.isArray)
  if (firstArray) return firstArray
  const values = Object.entries(data).filter(([, v]) => v && typeof v === 'object')
  return values.map(([id, v]) => ({ id, ...v }))
}

/** First value that is set, for fields Easy-PV may name differently. */
const first = (...values) => values.find((v) => v !== undefined && v !== null && v !== '')

function projectRow(p) {
  const meta = p.meta || p.projectMeta || p
  return {
    _id: String(first(p.ID, p.projectId, p.id, p.project_id) ?? ''),
    name: first(meta.projectName, p.projectName, p.name),
    customer: first(meta.customerName, p.customerName),
    address: [first(meta.address, p.address), first(meta.postcode, p.postcode)].filter(Boolean).join(', '),
    status: first(meta.status, p.status),
    created: first(p.created, p.createdAt, p.dateCreated, p.created_at, meta.created),
  }
}

/** Easy-PV projects created in the last `days` days, as list rows (newest first). */
export async function recentEasyPvProjects(days = 730) {
  const data = await api.post('/easy-pv/projects/list', { start: daysAgo(days), end: inputDate(new Date(Date.now() + 86400000)) })
  return listFrom(data).map(projectRow).filter((r) => r._id)
    .sort((a, b) => (Date.parse(b.created) || 0) - (Date.parse(a.created) || 0))
}

/** How well an Easy-PV project row matches a client: 0 = not at all. Postcode or email beats name. */
export function clientMatch(row, client) {
  if (!client) return 0
  const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const hay = squash([row.name, row.customer, row.address].join(' '))
  let score = 0
  const postcodes = [client.postcode, ...(client.sites || []).map((s) => s.postcode)].map(squash).filter(Boolean)
  if (postcodes.some((pc) => hay.includes(pc))) score += 2
  const words = String(client.name || client.contactPerson || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1)
  if (words.length && words.every((w) => hay.includes(w))) score += 2
  else if (words.some((w) => w.length > 2 && hay.includes(w))) score += 1
  return score
}

function leadRow(l) {
  return {
    _id: String(first(l.leadId, l.id, l.lead_id, '')),
    name: first(l.customerName, l.name),
    email: first(l.customerEmail, l.email),
    phone: first(l.customerPhone, l.phone),
    address: first(l.address),
    status: first(l.status),
    created: first(l.created, l.createdAt, l.dateCreated, l.created_at),
    history: l.history,
    raw: l,
  }
}

/** "customerEmail" / "roof_pitch" -> "Customer email" / "Roof pitch". */
export function labelFor(key) {
  const words = String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return words ? words[0].toUpperCase() + words.slice(1) : String(key)
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/

/** One plain value, made readable: Yes/No, dates, and clickable web links. */
function PlainValue({ value }) {
  if (typeof value === 'boolean') return <span>{value ? 'Yes' : 'No'}</span>
  const text = String(value)
  if (/^https?:\/\/\S+$/i.test(text)) return <a href={text} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline break-all">{text}</a>
  if (ISO_DATE.test(text) && !Number.isNaN(Date.parse(text))) {
    const d = new Date(text)
    return <span title={text}>{text.length > 10 ? d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : shortDate(text)}</span>
  }
  return <span className="break-words">{text}</span>
}

/** Any JSON, as nested label / value lists (for data whose shape we don't know). */
export function DataView({ value, depth = 0 }) {
  if (value === null || value === undefined || value === '') return <span className="text-slate-300">--</span>
  if (typeof value !== 'object') return <PlainValue value={value} />
  const entries = Array.isArray(value) ? value.map((v, i) => [i + 1, v]) : Object.entries(value)
  if (!entries.length) return <span className="text-slate-300">(empty)</span>
  if (depth > 4) return <code className="text-xs text-slate-500 break-all">{JSON.stringify(value).slice(0, 300)}</code>
  return (
    <dl className={'grid grid-cols-[minmax(90px,auto),1fr] gap-x-3 gap-y-1 text-sm ' + (depth ? 'pl-3 border-l border-slate-100' : '')}>
      {entries.map(([key, v]) => (
        <div key={key} className="contents">
          <dt className="text-xs text-slate-400 pt-0.5 break-words">{Array.isArray(value) ? key : labelFor(key)}</dt>
          <dd className="min-w-0 text-slate-700"><DataView value={v} depth={depth + 1} /></dd>
        </div>
      ))}
    </dl>
  )
}

function NotConfigured() {
  return (
    <Card className="max-w-xl">
      <h2 className="font-semibold text-slate-900">Easy-PV isn't connected yet</h2>
      <p className="text-sm text-slate-500 mt-1">
        An admin needs to add <code className="text-xs">EASYPV_API_KEY</code> and <code className="text-xs">EASYPV_USER_EMAIL</code> (the
        Easy-PV account the projects belong to) to the server settings, then restart the API.
      </p>
    </Card>
  )
}

// --- Page ----------------------------------------------------------------

export default function EasyPv() {
  const { data: status, loading } = useFetch('/easy-pv/status')
  const [tab, setTab] = useState(() => sessionStorage.getItem('wp.easyPvTab') || 'Projects')
  const changeTab = (t) => { setTab(t); try { sessionStorage.setItem('wp.easyPvTab', t) } catch { /* ignore */ } }
  // Converting a proposal PDF works on the PDF alone, so it's offered even before Easy-PV is connected.
  const [converting, setConverting] = useState(false)

  if (loading) return <Loading />
  return (
    <>
      <PageHeader title="Easy-PV" subtitle={'Solar PV designs and leads in Easy-PV' + (status?.account ? ' · ' + status.account : '')}>
        <a href="https://easy-pv.co.uk" target="_blank" rel="noreferrer" className="btn-secondary">Open Easy-PV</a>
        <button className="btn-primary" onClick={() => setConverting(true)}>Modern proposal</button>
      </PageHeader>
      <ModernProposalModal open={converting} onClose={() => setConverting(false)} />
      {!status?.configured ? <NotConfigured /> : (
        <>
          <Tabs tabs={['Projects', 'Leads']} active={tab} onChange={changeTab} />
          {tab === 'Projects' ? <ProjectsTab /> : <LeadsTab />}
        </>
      )}
    </>
  )
}

// --- Projects ------------------------------------------------------------

function ProjectsTab() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const [range, setRange] = useState({ start: daysAgo(90), end: today() })
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)

  const load = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await api.post('/easy-pv/projects/list', range)
      setRows(listFrom(data).map(projectRow))
    } catch (err) { setError(err.message); setRows([]) }
    finally { setBusy(false) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [])

  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (rows || []).filter((r) => {
    const hay = [r._id, r.name, r.customer, r.address, r.status].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })

  const columns = [
    { key: '_id', header: 'Project ID', render: (r) => (r._id ? <span className="font-mono text-slate-700">{r._id}</span> : '--') },
    { key: 'name', header: 'Project', render: (r) => <span className="font-medium text-slate-900">{r.name || r.customer || 'Project ' + r._id}</span> },
    { key: 'customer', header: 'Customer', render: (r) => r.customer || '--' },
    { key: 'address', header: 'Address', render: (r) => r.address || '--' },
    { key: 'created', header: 'Created', render: (r) => (r.created ? shortDate(r.created) : '--') },
    { key: 'status', header: 'Status', render: (r) => (r.status ? <Badge>{r.status}</Badge> : '--') },
  ]

  return (
    <>
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <Card bodyClass="">
        <form className="flex flex-wrap items-end gap-2 p-4 border-b border-slate-200" onSubmit={(e) => { e.preventDefault(); load() }}>
          <div>
            <label className="label">Created from</label>
            <input type="date" className="input w-auto" value={range.start} max={range.end} onChange={(e) => setRange({ ...range, start: e.target.value })} required />
          </div>
          <div>
            <label className="label">to</label>
            <input type="date" className="input w-auto" value={range.end} min={range.start} onChange={(e) => setRange({ ...range, end: e.target.value })} required />
          </div>
          <button className="btn-secondary" disabled={busy}>{busy ? 'Loading...' : 'Show'}</button>
          <SearchInput value={search} onChange={setSearch} placeholder="Filter projects..." />
          {can('easyPv', 'create') && <button type="button" className="btn-primary" onClick={() => setCreating(true)}>+ New project</button>}
        </form>
        {rows === null ? <Loading /> : (
          <Table
            columns={columns}
            rows={shown}
            empty={rows.length ? 'No projects match the filter.' : 'No Easy-PV projects were created in these dates.'}
            onRowClick={(r) => r._id && navigate('/easy-pv/projects/' + r._id)}
          />
        )}
      </Card>

      <ProjectModal
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(result) => {
          setCreating(false)
          const id = first(result?.projectId, result?.id, result?.project?.id)
          if (id) navigate('/easy-pv/projects/' + id)
          else load()
        }}
      />
    </>
  )
}

const EMPTY_PROJECT = { projectName: '', customerName: '', customerEmail: '', customerPhone: '', address: '', postcode: '', lat: '', lng: '', status: 'Lead' }

/** Create a project, or edit an existing one's details (`projectId` + `initial`). */
function ProjectModal({ open, onClose, onSaved, projectId, initial }) {
  const [form, setForm] = useState(EMPTY_PROJECT)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) { setForm({ ...EMPTY_PROJECT, ...(initial || {}) }); setError('') }
  }, [open, initial])

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = projectId
        ? await api.put('/easy-pv/projects/' + projectId, form)
        : await api.post('/easy-pv/projects', form)
      onSaved(result)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title={projectId ? 'Edit project details' : 'New Easy-PV project'}>
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <form className="space-y-3" onSubmit={submit}>
        <Field label="Project name"><input className="input" value={form.projectName} onChange={set('projectName')} /></Field>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Customer name"><input className="input" value={form.customerName} onChange={set('customerName')} /></Field>
          <Field label="Customer email"><input type="email" className="input" value={form.customerEmail} onChange={set('customerEmail')} /></Field>
        </div>
        <Field label="Address"><input className="input" value={form.address} onChange={set('address')} /></Field>
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="Postcode"><input className="input" value={form.postcode} onChange={set('postcode')} /></Field>
          <Field label="Latitude"><input className="input" inputMode="decimal" value={form.lat} onChange={set('lat')} /></Field>
          <Field label="Longitude"><input className="input" inputMode="decimal" value={form.lng} onChange={set('lng')} /></Field>
        </div>
        <Field label="Status">
          <input className="input" list="easypv-project-statuses" value={form.status} onChange={set('status')} />
          <datalist id="easypv-project-statuses">{PROJECT_STATUSES.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        {!projectId && <p className="text-xs text-slate-400">Creates a 3D model project. Latitude and longitude place the roof on Easy-PV's map.</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : projectId ? 'Save' : 'Create project'}</button>
        </div>
      </form>
    </Modal>
  )
}

// --- One project -----------------------------------------------------------

export function EasyPvProject() {
  const { id } = useParams()
  const { can } = useAuth()
  const navigate = useNavigate()
  const { data, loading, error, reload } = useFetch('/easy-pv/projects/' + id)
  const [editing, setEditing] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')

  if (loading) return <Loading />
  if (error) {
    return (
      <>
        <PageHeader title={'Easy-PV project ' + id}><Link to="/easy-pv" className="btn-secondary">Back</Link></PageHeader>
        <Banner>{error}</Banner>
      </>
    )
  }

  const projectData = data?.projectData || data || {}
  const meta = projectData.meta || projectData
  const components = data?.projectComponents
  const componentCount = components && typeof components === 'object' ? Object.keys(components).length : 0
  const orderLink = first(projectData.orderLink, projectData.order_link, projectData.cart?.orderLink)
  const title = first(meta.projectName, meta.customerName, 'Project ' + id)
  const editable = Object.fromEntries(Object.keys(EMPTY_PROJECT).map((k) => [k, meta[k] ?? EMPTY_PROJECT[k]]))

  const archive = async () => {
    if (!window.confirm('Archive this project in Easy-PV? It can be restored from Easy-PV.')) return
    try {
      await api.post('/easy-pv/projects/' + id + '/archive')
      navigate('/easy-pv')
    } catch (err) { setActionError(err.message) }
  }

  return (
    <>
      <PageHeader title={title} subtitle={'Easy-PV project ' + id + (meta.address ? ' · ' + meta.address : '')}>
        <Link to="/easy-pv" className="btn-secondary">Back</Link>
        {orderLink && <a href={orderLink} target="_blank" rel="noreferrer" className="btn-secondary">Order link</a>}
        {can('easyPv', 'update') && <button className="btn-secondary" onClick={archive}>Archive</button>}
        {can('easyPv', 'update') && <button className="btn-primary" onClick={() => setEditing(true)}>Edit details</button>}
      </PageHeader>
      <Banner onDismiss={() => setActionError('')}>{actionError}</Banner>
      <Banner kind="success" onDismiss={() => setNotice('')}>{notice}</Banner>

      <EmailStatus emails={projectData.emails} customerEmail={meta.customerEmail} className="mb-4" />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Details" subtitle={componentCount ? componentCount + ' design component' + (componentCount === 1 ? '' : 's') : undefined}>
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
            {[
              ['Project ID', <span className="font-mono">{id}</span>],
              ['Customer', meta.customerName],
              ['Email', meta.customerEmail && <a href={'mailto:' + meta.customerEmail} className="text-brand-600 hover:underline">{meta.customerEmail}</a>],
              ['Phone', meta.customerPhone && <a href={'tel:' + meta.customerPhone} className="text-brand-600 hover:underline">{meta.customerPhone}</a>],
              ['Address', [meta.address, meta.postcode].filter(Boolean).join(', ')],
              ['Status', meta.status && <Badge>{meta.status}</Badge>],
              ['Type', meta.projectType],
            ].map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-slate-400">{label}</dt>
                <dd className="text-slate-800 min-w-0 break-words">{value || '--'}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <div className="space-y-4 min-w-0">
          <LinkedInstallations projectId={id} />
          <ProposalCard projectId={id} projectData={projectData} />
        </div>
      </div>
      <SystemDesign data={data} className="mt-4" />

      <ProjectModal
        open={editing}
        projectId={id}
        initial={editable}
        onClose={() => setEditing(false)}
        onSaved={() => { setEditing(false); setNotice('Project updated in Easy-PV.'); reload() }}
      />
    </>
  )
}

/** The installation jobs linked to this Easy-PV project (Installation.easyPvProjectId), with link / unlink. */
function LinkedInstallations({ projectId }) {
  const { can } = useAuth()
  const canRead = can('installations')
  const canLink = can('installations', 'update')
  const linked = useFetch(canRead ? '/installations' + qs({ easyPvProjectId: projectId, limit: 50 }) : null)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  // Search jobs to link as the user types.
  useEffect(() => {
    const q = query.trim()
    if (!q) { setMatches([]); return undefined }
    let cancelled = false
    const timer = setTimeout(() => {
      api.get('/installations' + qs({ q, limit: 8 }))
        .then((r) => { if (!cancelled) setMatches(r.items || []) })
        .catch((err) => { if (!cancelled) setError(err.message) })
    }, 250)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [query])

  if (!canRead) return null
  const items = linked.data?.items || []

  const setLink = async (job, value) => {
    if (value && job.easyPvProjectId && job.easyPvProjectId !== projectId &&
        !window.confirm(job.installNo + ' is linked to Easy-PV project ' + job.easyPvProjectId + '. Link it to this project instead?')) return
    if (!value && !window.confirm('Unlink ' + job.installNo + ' from this Easy-PV project?')) return
    setBusy(job._id)
    setError('')
    try {
      await api.put('/installations/' + job._id, { easyPvProjectId: value })
      setQuery('')
      linked.reload()
    } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  return (
    <Card title="Linked installations" subtitle={items.length ? items.length + ' job' + (items.length === 1 ? '' : 's') + ' use this design' : 'Jobs in Operations that use this design'}>
      <Banner onDismiss={() => setError('')}>{error || linked.error}</Banner>
      {linked.loading && !linked.data ? <p className="text-sm text-slate-400">Loading...</p> : !items.length ? (
        <p className="text-sm text-slate-500">No installation is linked to this project yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((job) => (
            <li key={job._id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <Link to={'/installations/' + job._id} className="text-sm font-medium text-brand-600 hover:underline">{job.installNo}</Link>
                <p className="text-xs text-slate-500 truncate">{[job.client?.name, job.installDate && shortDate(job.installDate)].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Badge>{job.status}</Badge>
                {canLink && <button className="text-red-600 text-sm hover:underline" disabled={busy === job._id} onClick={() => setLink(job, '')}>Unlink</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canLink && (
        <div className="mt-3">
          <SearchInput value={query} onChange={setQuery} placeholder="Link a job: search by job no, client or postcode" />
          {matches.filter((m) => m.easyPvProjectId !== projectId).length > 0 && (
            <ul className="mt-1 rounded-lg border border-slate-200 divide-y divide-slate-100">
              {matches.filter((m) => m.easyPvProjectId !== projectId).map((job) => (
                <li key={job._id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm text-slate-800">{job.installNo} <span className="text-slate-500">· {job.client?.name}</span></p>
                    {job.easyPvProjectId && <p className="text-xs text-amber-700">Linked to project {job.easyPvProjectId}</p>}
                  </div>
                  <button className="btn-secondary text-sm" disabled={busy === job._id} onClick={() => setLink(job, projectId)}>Link</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  )
}

// Names for the documents Easy-PV emails out; anything else gets a label made from its key.
const EMAIL_DOCS = {
  g99_A1_2: 'G99 application (form A1-2)',
  g99: 'G99 application',
  g98: 'G98 notification',
  letterOfConsent: 'Letter of consent',
  proposal: 'Proposal',
  quote: 'Quote',
  contract: 'Contract',
}

// Easy-PV keys emails as "<purpose>-<document>", e.g. "sign-letterOfConsent".
const EMAIL_PURPOSES = { sign: 'Sent for signature', send: 'Sent to customer', share: 'Shared with customer' }

/** "16/10/2026 @ 10:33" (Easy-PV's format) or an ISO date -> Date, or null. */
function emailDate(text) {
  const m = String(text || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D+(\d{1,2}):(\d{2}))?/)
  const d = m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)) : new Date(text)
  return Number.isNaN(d.getTime()) ? null : d
}

function timeAgo(date) {
  const days = Math.floor((Date.now() - date.getTime()) / 86400000)
  if (days < 1) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return days + ' days ago'
  const months = Math.floor(days / 30)
  return months < 12 ? months + (months === 1 ? ' month ago' : ' months ago') : Math.floor(months / 12) + (months < 24 ? ' year ago' : ' years ago')
}

/** Which documents Easy-PV has emailed for this project, and when. */
function EmailStatus({ emails, customerEmail, className = '' }) {
  const rows = Object.entries(emails && typeof emails === 'object' ? emails : {}).map(([key, e]) => {
    const [purpose, ...rest] = key.includes('-') ? key.split('-') : ['', key]
    const doc = rest.join('-') || key
    const date = emailDate(e?.lastSent)
    return {
      key,
      name: EMAIL_DOCS[doc] || labelFor(doc),
      purpose: EMAIL_PURPOSES[purpose] || (purpose ? labelFor(purpose) : 'Email'),
      sent: Boolean(e?.sent),
      date,
      raw: e?.lastSent,
    }
  }).sort((a, b) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0))
  const sentCount = rows.filter((r) => r.sent).length

  return (
    <Card
      className={className}
      title="Email status"
      subtitle={rows.length ? sentCount + ' of ' + rows.length + ' document' + (rows.length === 1 ? '' : 's') + ' emailed from Easy-PV' : 'Documents emailed to the customer from Easy-PV'}
      action={rows.length > 0 && (
        <Badge tone={sentCount === rows.length ? 'green' : 'amber'}>{sentCount === rows.length ? 'All sent' : rows.length - sentCount + ' not sent'}</Badge>
      )}
    >
      {!rows.length ? (
        <p className="text-sm text-slate-500">
          Nothing has been emailed from Easy-PV for this project yet.
          {!customerEmail && ' Add the customer’s email in Edit details first.'}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <li key={r.key} className={'flex items-start gap-3 rounded-lg border px-3 py-3 ' + (r.sent ? 'border-emerald-100 bg-emerald-50/50' : 'border-amber-100 bg-amber-50/50')}>
              <span
                aria-hidden="true"
                className={'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ' + (r.sent ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700')}
              >
                {r.sent ? '✓' : '!'}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 break-words">{r.name}</p>
                <p className="text-xs text-slate-500">{r.purpose}</p>
                <p className={'text-xs mt-1 ' + (r.sent ? 'text-emerald-700' : 'text-amber-700')}>
                  {r.sent ? 'Sent' : 'Not sent'}
                  {r.date
                    ? <span title={r.raw}>{' · ' + r.date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) + ' (' + timeAgo(r.date) + ')'}</span>
                    : r.raw ? ' · ' + r.raw : ''}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// Easy-PV component types, in the order an installer reads a design. Brand "groups" are left out.
const COMPONENT_TYPES = [
  ['panels', 'Panels'], ['inverters', 'Inverters'], ['batteries', 'Batteries'], ['optimisers', 'Optimisers'],
  ['ACisolators', 'AC isolators'], ['DCisolators', 'DC isolators'], ['meters', 'Meters'], ['extras', 'Extras'],
]
const typeLabel = (type) => COMPONENT_TYPES.find(([t]) => t === type)?.[1] || labelFor(type)
const typeRank = (type) => { const i = COMPONENT_TYPES.findIndex(([t]) => t === type); return i < 0 ? COMPONENT_TYPES.length : i }

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const facing = (deg) => (Number.isFinite(deg) ? Math.round(deg) + '° ' + COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8] : '--')

/** Panel wattage from a name like "Aiko Neostar 485W". */
const wattsOf = (name) => Number(String(name || '').match(/(\d{3})\s?W\b/i)?.[1]) || 0

/** "Aiko Neostar 485W" -> ["Aiko", "Neostar 485W"], unless Easy-PV names the maker. */
function makeAndModel(c) {
  const name = String(c?.name || '').trim()
  const maker = first(c?.manufacturer, c?.brand, c?.make, c?.identifiers?.manufacturer)
  if (maker) {
    const rest = name.toLowerCase().startsWith(String(maker).toLowerCase()) ? name.slice(String(maker).length).trim() : name
    return [String(maker), rest || name]
  }
  const [make, ...model] = name.split(/\s+/)
  return [make || '', model.join(' ')]
}

const numberIn = (text, unit) => Number(String(text || '').match(new RegExp('(\\d+(?:\\.\\d+)?)\\s?' + unit + '\\b', 'i'))?.[1]) || undefined

/** Easy-PV mounting types -> the app's mounting options. */
function mountingOf(type) {
  const t = String(type || '').toLowerCase().replace(/[^a-z]/g, '')
  if (!t) return undefined
  if (t.includes('inroof') || t.includes('integrated')) return 'In-roof'
  if (t.includes('flat')) return 'Flat roof'
  if (t.includes('ground')) return 'Ground'
  return 'On-roof'
}

/**
 * An Easy-PV project (GET /easy-pv/projects/:id) as installation design fields
 * (Installation.design): main panel, count and watts, inverter, battery, and the
 * facing / pitch / mounting of the roof with the most panels. Only what was found.
 */
export function easyPvDesign(data) {
  const components = data?.projectComponents && typeof data.projectComponents === 'object' ? Object.values(data.projectComponents).filter(Boolean) : []
  const bom = data?.billOfMaterials && typeof data.billOfMaterials === 'object' ? data.billOfMaterials : {}
  const roofs = Array.isArray(data?.projectRoofs) ? data.projectRoofs : []
  const byUuid = Object.fromEntries(components.filter((c) => c.uuid).map((c) => [c.uuid, c]))
  const ofType = (type) => components.filter((c) => c.componentType === type)
  const biggest = (items) => [...(Array.isArray(items) ? items : [])].sort((a, b) => (Number(b.qty) || 0) - (Number(a.qty) || 0))[0]
  const out = {}

  const panelBom = Array.isArray(bom.panels) ? bom.panels : []
  const panelItem = biggest(panelBom)
  const panel = (panelItem && (byUuid[panelItem.uuid] || panelItem)) || ofType('panels')[0]
  if (panel) {
    ;[out.panelMake, out.panelModel] = makeAndModel(panel.name ? panel : panelItem)
    out.panelWatts = Number(first(panel.power, panel.watts, panel.wattage)) || wattsOf(panel.name || panelItem?.name) || undefined
    out.panelCount = panelBom.reduce((n, b) => n + (Number(b.qty) || 0), 0) || undefined
  }
  const inverterItem = biggest(bom.inverters)
  const inverter = (inverterItem && (byUuid[inverterItem.uuid] || inverterItem)) || ofType('inverters')[0]
  if (inverter) {
    ;[out.inverterMake, out.inverterModel] = makeAndModel(inverter)
    out.inverterKw = Number(first(inverter.ratedPowerKw, inverter.kw)) || numberIn(inverter.name, 'kW') || numberIn(inverter.description, 'kW')
  }
  const batteryItem = biggest(bom.batteries)
  const battery = (batteryItem && (byUuid[batteryItem.uuid] || batteryItem)) || ofType('batteries')[0]
  if (battery) {
    ;[out.batteryMake, out.batteryModel] = makeAndModel(battery)
    const each = Number(first(battery.capacityKwh, battery.kwh, battery.capacity)) || numberIn(battery.name, 'kWh') || numberIn(battery.description, 'kWh')
    const qty = Number(batteryItem?.qty) || 1
    out.batteryKwh = each ? Math.round(each * qty * 100) / 100 : undefined
  }
  if (roofs.length) {
    const panelUuids = new Set(ofType('panels').map((c) => c.uuid).filter(Boolean))
    const panelsOn = (r) => (r.billOfMaterials || []).filter((b) => panelUuids.has(b.uuid)).reduce((n, b) => n + (Number(b.qty) || 0), 0)
    const roof = [...roofs].sort((a, b) => panelsOn(b) - panelsOn(a))[0]
    const hasNumber = (v) => v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v))
    if (hasNumber(roof.orientation)) out.orientation = COMPASS[Math.round((((Number(roof.orientation) % 360) + 360) % 360) / 45) % 8]
    if (hasNumber(roof.pitch)) out.pitch = Math.round(Number(roof.pitch))
    out.mounting = mountingOf(roof.mountingType)
    if (roofs.length > 1) {
      out.notes = 'Easy-PV design has ' + roofs.length + ' roofs: ' + roofs.map((r, i) =>
        (r.label || 'Roof ' + (i + 1)) + ' ' + facing(Number(r.orientation)) + ', ' + (hasNumber(r.pitch) ? Math.round(r.pitch) + '°' : '?') + ', ' + panelsOn(r) + ' panels').join('; ')
    }
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined && v !== null && v !== ''))
}

/** The design in plain terms: a summary, the equipment, the bill of materials and the roofs. */
export function SystemDesign({ data, className = '', subtitle = 'The PV design from Easy-PV', action }) {
  const components = data?.projectComponents && typeof data.projectComponents === 'object' ? Object.values(data.projectComponents) : []
  const bom = data?.billOfMaterials && typeof data.billOfMaterials === 'object' ? data.billOfMaterials : {}
  const roofs = Array.isArray(data?.projectRoofs) ? data.projectRoofs : []
  const bomGroups = Object.entries(bom).filter(([, items]) => Array.isArray(items) && items.length)
  if (!components.length && !bomGroups.length && !roofs.length) return null

  // Quantities come from the bill of materials, matched to components by uuid.
  const qtyByUuid = {}
  for (const [, items] of bomGroups) for (const item of items) if (item?.uuid) qtyByUuid[item.uuid] = (qtyByUuid[item.uuid] || 0) + (Number(item.qty) || 0)

  const equipment = components
    .filter((c) => c && !/Groups$/.test(c.componentType || ''))
    .sort((a, b) => typeRank(a.componentType) - typeRank(b.componentType))
  const byType = []
  for (const c of equipment) {
    const last = byType[byType.length - 1]
    if (last && last.type === c.componentType) last.items.push(c)
    else byType.push({ type: c.componentType, items: [c] })
  }

  const panelItems = bom.panels || []
  const panelCount = panelItems.reduce((n, p) => n + (Number(p.qty) || 0), 0)
  const kwp = panelItems.reduce((n, p) => n + (Number(p.qty) || 0) * wattsOf(p.name), 0) / 1000
  const inverter = (bom.inverters || [])[0]?.name || equipment.find((c) => c.componentType === 'inverters')?.name
  const panelUuids = new Set(components.filter((c) => c?.componentType === 'panels').map((c) => c.uuid).filter(Boolean))

  const stats = [
    ['Panels', panelCount || '--'],
    ['System size', kwp ? kwp.toFixed(2) + ' kWp' : '--'],
    ['Inverter', inverter || '--'],
    ['Roofs', roofs.length || '--'],
  ]

  return (
    <Card className={className} title="System design" subtitle={subtitle} action={action}>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-slate-50 px-3 py-2.5 min-w-0">
            <p className="text-xs text-slate-400">{label}</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5 break-words">{value}</p>
          </div>
        ))}
      </div>

      {byType.length > 0 && (
        <section className="mt-6">
          <h3 className="text-xs font-medium uppercase tracking-wide text-slate-400 mb-2">Equipment</h3>
          <div className="space-y-4">
            {byType.map(({ type, items }) => (
              <div key={type}>
                <p className="text-sm font-medium text-slate-700 mb-1">{typeLabel(type)}</p>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
                  {items.map((c, i) => {
                    const ena = first(c.identifiers?.enaRef, c.enaRef)
                    const refs = [
                      c.identifiers?.manufacturerPartNumber && 'Part ' + c.identifiers.manufacturerPartNumber,
                      ena && 'ENA ' + ena,
                    ].filter(Boolean)
                    const qty = c.uuid && qtyByUuid[c.uuid]
                    return (
                      <li key={c.uuid || i} className="flex items-start justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm text-slate-900 break-words">{c.name || '--'}</p>
                          {c.description && <p className="text-xs text-slate-400 mt-0.5 line-clamp-2" title={c.description}>{c.description}</p>}
                          {refs.length > 0 && <p className="text-xs text-slate-500 mt-1 font-mono">{refs.join(' · ')}</p>}
                        </div>
                        {qty ? <span className="text-sm font-medium text-slate-700 shrink-0">× {qty}</span> : null}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {bomGroups.length > 0 && (
        <section className="mt-6">
          <h3 className="text-xs font-medium uppercase tracking-wide text-slate-400 mb-2">Bill of materials</h3>
          <div className="grid gap-4 md:grid-cols-2">
            {bomGroups.map(([group, items]) => (
              <div key={group} className="rounded-lg border border-slate-100 min-w-0">
                <p className="px-3 py-2 text-sm font-medium text-slate-700 border-b border-slate-100 bg-slate-50 rounded-t-lg">{labelFor(group)}</p>
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item, i) => (
                      <tr key={i}>
                        <td className="px-3 py-1.5 text-slate-700 break-words">{item.name || '--'}</td>
                        <td className="px-3 py-1.5 text-right font-medium text-slate-900 whitespace-nowrap w-16">{item.qty ?? '--'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>
      )}

      {roofs.length > 0 && (
        <section className="mt-6">
          <h3 className="text-xs font-medium uppercase tracking-wide text-slate-400 mb-2">Roofs</h3>
          <div className="overflow-x-auto rounded-lg border border-slate-100">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Roof</th>
                  <th className="px-3 py-2 text-left font-medium">Facing</th>
                  <th className="px-3 py-2 text-left font-medium">Pitch</th>
                  <th className="px-3 py-2 text-left font-medium">Mounting</th>
                  <th className="px-3 py-2 text-right font-medium">Panels</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roofs.map((r, i) => {
                  const panels = (r.billOfMaterials || []).filter((b) => panelUuids.has(b.uuid)).reduce((n, b) => n + (Number(b.qty) || 0), 0)
                  return (
                    <tr key={i}>
                      <td className="px-3 py-2 text-slate-900">{r.label || 'Roof ' + (i + 1)}</td>
                      <td className="px-3 py-2 text-slate-700 whitespace-nowrap">{facing(r.orientation)}</td>
                      <td className="px-3 py-2 text-slate-700 whitespace-nowrap">{Number.isFinite(r.pitch) ? Math.round(r.pitch) + '°' : '--'}</td>
                      <td className="px-3 py-2 text-slate-700">{r.mountingType ? labelFor(r.mountingType) : '--'}</td>
                      <td className="px-3 py-2 text-right font-medium text-slate-900">{panels || '--'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </Card>
  )
}

const filePath = (type, id, category, name) => '/easy-pv/files/file' + qs({ type, id, fileCategory: category, file: name })

/** Downloads one Easy-PV file to the user's computer (adds .pdf when a PDF comes without an extension). */
async function downloadEasyPvFile(type, id, category, name) {
  const blob = await api.blob(filePath(type, id, category, name))
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = /\.\w{2,4}$/.test(name) || blob.type !== 'application/pdf' ? name : name + '.pdf'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

/** { category: [names] } from a files/list answer, whatever its exact shape. */
function fileGroups(data) {
  const groups = Array.isArray(data)
    ? [['files', data]]
    : data && typeof data === 'object'
      ? Object.entries(data.files || data).filter(([, files]) => Array.isArray(files) || (files && typeof files === 'object'))
      : []
  return groups.map(([category, files]) => [
    category,
    (Array.isArray(files) ? files : Object.keys(files)).map((f) => (typeof f === 'string' ? f : first(f.name, f.file, f.id))).filter(Boolean),
  ])
}

const PROPOSAL_WORD = /proposal|quot(e|ation)/i

/** Files that look like the customer proposal: named so, or a PDF in a proposal/document/report category. */
function proposalFiles(groups) {
  const found = []
  for (const [category, names] of groups) {
    for (const name of names) {
      const named = PROPOSAL_WORD.test(name) || PROPOSAL_WORD.test(category)
      const pdfDoc = /\.pdf$/i.test(name) && /document|report|pdf/i.test(category)
      if (named || pdfDoc) found.push({ category, name, pdf: /\.pdf$/i.test(name) })
    }
  }
  // Proposal-named PDFs first.
  return found.sort((a, b) => (b.pdf + PROPOSAL_WORD.test(b.name)) - (a.pdf + PROPOSAL_WORD.test(a.name)))
}

/** Web links in the project data whose field name mentions a proposal (e.g. a customer proposal link). */
function proposalLinks(value, key = '', found = [], depth = 0) {
  if (depth > 6 || found.length > 5) return found
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value) && /proposal/i.test(key)) found.push({ key, url: value })
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) proposalLinks(v, k, found, depth + 1)
  }
  return found
}

// Easy-PV's object type for a project isn't documented; try the likely names.
const PROJECT_TYPES = ['projects', 'project']

/** The customer proposal made in Easy-PV, ready to download. */
function ProposalCard({ projectId, projectData }) {
  const [state, setState] = useState({ loading: true, files: [], type: null, error: '' })
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const links = proposalLinks(projectData)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let lastError = ''
      for (const type of PROJECT_TYPES) {
        try {
          const data = await api.get('/easy-pv/files' + qs({ type, id: projectId }))
          const groups = fileGroups(data)
          if (!groups.length) continue
          if (!cancelled) setState({ loading: false, files: proposalFiles(groups), type, error: '' })
          return
        } catch (err) { lastError = err.message }
      }
      if (!cancelled) setState({ loading: false, files: [], type: null, error: lastError })
    })()
    return () => { cancelled = true }
  }, [projectId])

  const download = async (file) => {
    setBusy(file.name)
    setError('')
    try { await downloadEasyPvFile(state.type, projectId, file.category, file.name) }
    catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  // The modern version: fetch the PDF from Easy-PV, then convert it in the browser.
  const [modern, setModern] = useState({ open: false, source: null })
  const modernise = async (file) => {
    setBusy('modern:' + file.name)
    setError('')
    try {
      const blob = await api.blob(filePath(state.type, projectId, file.category, file.name))
      setModern({ open: true, source: { buffer: await blob.arrayBuffer(), name: file.name } })
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }
  const isPdf = (file) => file.pdf || !/\.\w{2,4}$/.test(file.name)

  const [main, ...others] = state.files
  return (
    <Card title="Customer proposal" subtitle="The proposal made for this project in Easy-PV">
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <ModernProposalModal open={modern.open} source={modern.source} onClose={() => setModern({ open: false, source: null })} />
      {state.loading ? <Loading label="Looking for the proposal..." /> : (
        <>
          {main && (
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={Boolean(busy)} onClick={() => download(main)}>
                {busy === main.name ? 'Downloading...' : 'Download proposal'}
              </button>
              {isPdf(main) && (
                <button className="btn-secondary" disabled={Boolean(busy)} onClick={() => modernise(main)}>
                  {busy === 'modern:' + main.name ? 'Fetching...' : 'Modern version'}
                </button>
              )}
            </div>
          )}
          {main && <p className="text-xs text-slate-400 mt-2 break-words">{main.name} &middot; {main.category}</p>}
          {others.length > 0 && (
            <ul className="mt-3 space-y-1">
              {others.map((f) => (
                <li key={f.category + '/' + f.name} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-slate-600 break-words min-w-0">{f.name} <span className="text-xs text-slate-400">({f.category})</span></span>
                  <span className="flex gap-3 shrink-0">
                    {isPdf(f) && (
                      <button className="text-brand-600 hover:underline" disabled={Boolean(busy)} onClick={() => modernise(f)}>
                        {busy === 'modern:' + f.name ? 'Fetching...' : 'Modern version'}
                      </button>
                    )}
                    <button className="text-brand-600 hover:underline" disabled={Boolean(busy)} onClick={() => download(f)}>
                      {busy === f.name ? 'Downloading...' : 'Download'}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="btn-secondary mt-3 mr-2">Open proposal link ({l.key})</a>
          ))}
          {!main && !links.length && (
            <p className="text-sm text-slate-500">
              {state.error
                ? 'Could not read this project’s files: ' + state.error
                : 'No proposal found on this project. Generate the proposal in Easy-PV (it is then saved with the project), and it will appear here. Any other files are listed under Files below.'}
            </p>
          )}
          {!main && (
            <button className="btn-secondary mt-3" onClick={() => setModern({ open: true, source: null })}>
              Make a modern version from a PDF
            </button>
          )}
        </>
      )}
    </Card>
  )
}

// --- Leads -----------------------------------------------------------------

function LeadsTab() {
  const { can } = useAuth()
  const [from, setFrom] = useState(daysAgo(30))
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState(null)
  const [viewing, setViewing] = useState(null)

  const load = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await api.post('/easy-pv/leads/fetch', { furthestDate: from })
      setRows(listFrom(data, ['leads', 'items', 'data', 'results']).map(leadRow))
    } catch (err) { setError(err.message); setRows([]) }
    finally { setBusy(false) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [])

  const remove = async (lead) => {
    if (!window.confirm('Delete ' + (lead.name || 'this lead') + ' and its history from Easy-PV? This cannot be undone.')) return
    try {
      await api.del('/easy-pv/leads/' + encodeURIComponent(lead._id))
      load()
    } catch (err) { setError(err.message) }
  }

  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (rows || []).filter((r) => {
    const hay = [r.name, r.email, r.phone, r.address, r.status].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })

  const columns = [
    { key: 'name', header: 'Customer', render: (r) => <span className="font-medium text-slate-900">{r.name || '--'}</span> },
    { key: 'email', header: 'Email', render: (r) => r.email || '--' },
    { key: 'phone', header: 'Phone', render: (r) => r.phone || '--' },
    { key: 'address', header: 'Address', render: (r) => r.address || '--' },
    { key: 'created', header: 'Created', render: (r) => (r.created ? shortDate(r.created) : '--') },
    { key: 'status', header: 'Status', render: (r) => (r.status ? <Badge>{r.status}</Badge> : '--') },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <span className="flex flex-wrap gap-3" onClick={(e) => e.stopPropagation()}>
          {can('easyPv', 'update') && r._id && <button className="text-brand-600 text-sm hover:underline" onClick={() => setEditing(r)}>Update</button>}
          {can('easyPv', 'delete') && r._id && <button className="text-red-600 text-sm hover:underline" onClick={() => remove(r)}>Delete</button>}
        </span>
      ),
    },
  ]

  return (
    <>
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <Card bodyClass="">
        <form className="flex flex-wrap items-end gap-2 p-4 border-b border-slate-200" onSubmit={(e) => { e.preventDefault(); load() }}>
          <div>
            <label className="label">Created since</label>
            <input type="date" className="input w-auto" value={from} max={today()} onChange={(e) => setFrom(e.target.value)} required />
          </div>
          <button className="btn-secondary" disabled={busy}>{busy ? 'Loading...' : 'Show'}</button>
          <SearchInput value={search} onChange={setSearch} placeholder="Filter leads..." />
          {can('easyPv', 'create') && <button type="button" className="btn-primary" onClick={() => setCreating(true)}>+ New lead</button>}
        </form>
        {rows === null ? <Loading /> : (
          <Table
            columns={columns}
            rows={shown}
            empty={rows.length ? 'No leads match the filter.' : 'No Easy-PV leads since this date.'}
            onRowClick={setViewing}
          />
        )}
      </Card>

      <NewLeadModal open={creating} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load() }} />
      <UpdateLeadModal lead={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />
      <Modal open={Boolean(viewing)} title={viewing?.name || 'Lead'} onClose={() => setViewing(null)} width="max-w-2xl">
        {viewing && <DataView value={viewing.raw} />}
      </Modal>
    </>
  )
}

function NewLeadModal({ open, onClose, onSaved }) {
  const empty = { customerName: '', customerEmail: '', customerPhone: '', address: '' }
  const [form, setForm] = useState(empty)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setForm(empty); setError('') } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await api.post('/easy-pv/leads', form)
      onSaved()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return (
    <Modal open={open} title="New Easy-PV lead" onClose={onClose}>
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <form className="space-y-3" onSubmit={submit}>
        <Field label="Customer name" required><input className="input" value={form.customerName} onChange={set('customerName')} required /></Field>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Email"><input type="email" className="input" value={form.customerEmail} onChange={set('customerEmail')} /></Field>
          <Field label="Phone"><input className="input" value={form.customerPhone} onChange={set('customerPhone')} /></Field>
        </div>
        <Field label="Address (with postcode)" required><input className="input" value={form.address} onChange={set('address')} required /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Create lead'}</button>
        </div>
      </form>
    </Modal>
  )
}

function UpdateLeadModal({ lead, onClose, onSaved }) {
  const [form, setForm] = useState({ status: '', address: '', notes: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (lead) { setForm({ status: lead.status || '', address: lead.address || '', notes: '' }); setError('') }
  }, [lead])

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const fields = {}
      if (form.status !== (lead.status || '')) fields.status = form.status
      if (form.address !== (lead.address || '')) fields.address = form.address
      await api.put('/easy-pv/leads/' + encodeURIComponent(lead._id), { fields, historyNotes: form.notes })
      onSaved()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return (
    <Modal open={Boolean(lead)} title={'Update ' + (lead?.name || 'lead')} onClose={onClose}>
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <form className="space-y-3" onSubmit={submit}>
        <Field label="Status">
          <input className="input" list="easypv-lead-statuses" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} />
          <datalist id="easypv-lead-statuses">{LEAD_STATUSES.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Address"><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
        <Field label="Note for the lead's history">
          <textarea className="input" rows="3" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save to Easy-PV'}</button>
        </div>
      </form>
    </Modal>
  )
}
