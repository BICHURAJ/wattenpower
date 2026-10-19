import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, qs, shortDate, inputDate } from '../api'
import { useAuth } from '../auth'
import { PageHeader, Card, Badge, Table, Tabs, Modal, Field, Banner, Loading, SearchInput, useFetch } from '../components/ui'
import ModernProposalModal from '../components/ModernProposal'

/*
 * Easy-PV (solar PV design software): projects, their forms and files, and
 * Easy-PV's own leads. Everything goes through /api/easy-pv, which holds the
 * API key. Easy-PV's responses aren't fully documented, so the helpers below
 * read them defensively and the raw data is always one click away.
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
    _id: String(first(p.projectId, p.id, p.project_id, '')),
    name: first(meta.projectName, p.projectName, p.name),
    customer: first(meta.customerName, p.customerName),
    address: [first(meta.address, p.address), first(meta.postcode, p.postcode)].filter(Boolean).join(', '),
    status: first(meta.status, p.status),
    created: first(p.created, p.createdAt, p.dateCreated, p.created_at, meta.created),
    raw: p,
  }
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

/** Any JSON, as nested label / value lists (for forms and data whose shape we don't know). */
export function DataView({ value, depth = 0 }) {
  if (value === null || value === undefined || value === '') return <span className="text-slate-300">--</span>
  if (typeof value !== 'object') return <span className="break-words">{String(value)}</span>
  const entries = Array.isArray(value) ? value.map((v, i) => [i + 1, v]) : Object.entries(value)
  if (!entries.length) return <span className="text-slate-300">(empty)</span>
  if (depth > 4) return <code className="text-xs text-slate-500 break-all">{JSON.stringify(value).slice(0, 300)}</code>
  return (
    <dl className={'grid grid-cols-[minmax(90px,auto),1fr] gap-x-3 gap-y-1 text-sm ' + (depth ? 'pl-3 border-l border-slate-100' : '')}>
      {entries.map(([key, v]) => (
        <div key={key} className="contents">
          <dt className="text-xs text-slate-400 pt-0.5 break-words">{key}</dt>
          <dd className="min-w-0 text-slate-700"><DataView value={v} depth={depth + 1} /></dd>
        </div>
      ))}
    </dl>
  )
}

function RawJson({ data, label = 'Raw data from Easy-PV' }) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs text-slate-400 hover:text-slate-600">{label}</summary>
      <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{JSON.stringify(data, null, 2)}</pre>
    </details>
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
  const [raw, setRaw] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)

  const load = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await api.post('/easy-pv/projects/list', range)
      setRaw(data)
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
    { key: 'name', header: 'Project', render: (r) => (
      <span>
        <span className="font-medium text-slate-900">{r.name || r.customer || 'Project ' + r._id}</span>
        <span className="block text-xs text-slate-400">#{r._id}</span>
      </span>
    ) },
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
      {raw && <RawJson data={raw} />}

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
        <PageHeader title={'Easy-PV project #' + id}><Link to="/easy-pv" className="btn-secondary">Back</Link></PageHeader>
        <Banner>{error}</Banner>
      </>
    )
  }

  const projectData = data?.projectData || data || {}
  const meta = projectData.meta || projectData
  const components = data?.projectComponents
  const componentCount = components && typeof components === 'object' ? Object.keys(components).length : 0
  const orderLink = first(projectData.orderLink, projectData.order_link, projectData.cart?.orderLink)
  const title = first(meta.projectName, meta.customerName, 'Project #' + id)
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
      <PageHeader title={title} subtitle={'Easy-PV project #' + id + (meta.address ? ' · ' + meta.address : '')}>
        <Link to="/easy-pv" className="btn-secondary">Back</Link>
        {orderLink && <a href={orderLink} target="_blank" rel="noreferrer" className="btn-secondary">Order link</a>}
        {can('easyPv', 'update') && <button className="btn-secondary" onClick={archive}>Archive</button>}
        {can('easyPv', 'update') && <button className="btn-primary" onClick={() => setEditing(true)}>Edit details</button>}
      </PageHeader>
      <Banner onDismiss={() => setActionError('')}>{actionError}</Banner>
      <Banner kind="success" onDismiss={() => setNotice('')}>{notice}</Banner>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Details" subtitle={componentCount ? componentCount + ' design component' + (componentCount === 1 ? '' : 's') : undefined}>
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
            {[
              ['Customer', meta.customerName],
              ['Email', meta.customerEmail],
              ['Phone', meta.customerPhone],
              ['Address', [meta.address, meta.postcode].filter(Boolean).join(', ')],
              ['Status', meta.status && <Badge>{meta.status}</Badge>],
              ['Type', meta.projectType],
              ['Location', meta.lat && meta.lng ? meta.lat + ', ' + meta.lng : null],
            ].map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-slate-400">{label}</dt>
                <dd className="text-slate-800 min-w-0 break-words">{value || '--'}</dd>
              </div>
            ))}
          </dl>
          <RawJson data={data} label="All project data" />
        </Card>
        <div className="space-y-4 min-w-0">
          <ProposalCard projectId={id} projectData={projectData} />
          <FormsCard projectId={id} />
        </div>
      </div>
      <FilesCard objectId={id} className="mt-4" />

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

function FormsCard({ projectId }) {
  const { data, loading, error } = useFetch('/easy-pv/projects/' + projectId + '/forms')
  const [open, setOpen] = useState(null)
  const [form, setForm] = useState({ loading: false, data: null, error: '' })

  // The list may be an array of keys, of { key, name } objects, or an object keyed by form.
  const forms = Array.isArray(data)
    ? data.map((f) => (typeof f === 'string' ? { key: f, label: f } : { key: first(f.key, f.form, f.id), label: first(f.name, f.title, f.key, f.form), category: f.formCategory || f.category }))
    : data && typeof data === 'object'
      ? Object.entries(data.forms || data).map(([key, f]) => ({ key, label: first(f?.name, f?.title, key), category: f?.formCategory || f?.category }))
      : []

  const view = async (f) => {
    setOpen(f)
    setForm({ loading: true, data: null, error: '' })
    try {
      const result = await api.get('/easy-pv/projects/' + projectId + '/forms/' + encodeURIComponent(f.key) + qs({ formCategory: f.category }))
      setForm({ loading: false, data: result, error: '' })
    } catch (err) { setForm({ loading: false, data: null, error: err.message }) }
  }

  return (
    <Card title="Forms" subtitle="Surveys and paperwork filled in on Easy-PV">
      {loading ? <Loading /> : error ? <Banner>{error}</Banner> : !forms.length ? (
        <p className="text-sm text-slate-400">No forms on this project.</p>
      ) : (
        <ul className="divide-y divide-slate-100 -my-2">
          {forms.filter((f) => f.key).map((f) => (
            <li key={f.key} className="flex items-center justify-between gap-3 py-2">
              <span className="text-sm text-slate-700 break-words">{f.label}</span>
              <button className="text-brand-600 text-sm hover:underline shrink-0" onClick={() => view(f)}>View</button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={Boolean(open)} title={open?.label || 'Form'} onClose={() => setOpen(null)} width="max-w-3xl">
        {form.loading ? <Loading /> : form.error ? <Banner>{form.error}</Banner> : (
          <>
            <DataView value={form.data} />
            <RawJson data={form.data} />
          </>
        )}
      </Modal>
    </Card>
  )
}

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp)$/i

/** The files on an Easy-PV object (a project by default), grouped by category, with image previews. */
function FilesCard({ objectId, className = '' }) {
  const [type, setType] = useState('projects')
  const [applied, setApplied] = useState('projects')
  const { data, loading, error } = useFetch('/easy-pv/files' + qs({ type: applied, id: objectId }))

  // Usually { category: [file names] }; tolerate a flat array too.
  const groups = fileGroups(data)

  return (
    <Card
      className={className}
      title="Files"
      subtitle="Images and documents stored in Easy-PV"
      action={(
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setApplied(type.trim() || 'projects') }}>
          <input className="input w-36" value={type} onChange={(e) => setType(e.target.value)} title="Easy-PV object type" />
          <button className="btn-secondary">Show</button>
        </form>
      )}
    >
      {loading ? <Loading /> : error ? <Banner>{error}</Banner> : !groups.length ? (
        <p className="text-sm text-slate-400">No files.</p>
      ) : groups.map(([category, names]) => {
        return (
          <div key={category} className="mb-4 last:mb-0">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400 mb-2">{category} ({names.length})</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              {names.map((name) => (
                <EasyPvFile key={name} type={applied} id={objectId} category={category} name={name} />
              ))}
            </div>
          </div>
        )
      })}
      {data && <RawJson data={data} label="File list from Easy-PV" />}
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

function EasyPvFile({ type, id, category, name }) {
  const path = filePath(type, id, category, name)
  // Images in the "images" category are often referenced without an extension.
  const isImage = IMAGE_FILE.test(name) || (/image/i.test(category) && !/\.\w{2,4}$/.test(name))
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!isImage) return undefined
    let objectUrl = null
    let cancelled = false
    api.blob(path)
      .then((blob) => { if (!cancelled) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) } })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [path, isImage])

  const download = () => downloadEasyPvFile(type, id, category, name).catch(() => setFailed(true))

  return (
    <button type="button" onClick={download} className="text-left rounded-xl border border-slate-100 overflow-hidden hover:border-brand-200" title={'Download ' + name}>
      <div className="aspect-square bg-slate-50 grid place-items-center text-xs text-slate-400">
        {url ? <img src={url} alt={name} className="w-full h-full object-cover" /> : failed ? 'Unavailable' : isImage ? 'Loading...' : 'File'}
      </div>
      <p className="px-2 py-1.5 text-xs text-slate-600 truncate">{name}</p>
    </button>
  )
}

// --- Leads -----------------------------------------------------------------

function LeadsTab() {
  const { can } = useAuth()
  const [from, setFrom] = useState(daysAgo(30))
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState(null)
  const [raw, setRaw] = useState(null)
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
      setRaw(data)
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
      {raw && <RawJson data={raw} />}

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
