import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, qs, money, shortDate } from '../api'
import {
  PageHeader, Card, Table, Badge, SearchInput, Select, Pagination, Modal, Field,
  Tabs, Banner, Loading, StatCard, useFetch,
} from '../components/ui'
import { useAuth } from '../auth'
import LocationPicker from '../components/LocationPicker'
import { LocationPanel, LocationModal } from '../components/LocationPanel'

const TrashIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
    <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6m4 5v6m4-6v6" />
  </svg>
)

const EyeIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

const EditIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
    <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
)

/**
 * Asks for confirmation, then deletes. The server refuses clients that have
 * quotations, installations or tickets, and its message explains why.
 * Resolves to true when the client was deleted.
 */
async function confirmAndDelete(client) {
  const message = 'Delete client ' + client.name + '?\n\n' +
    'Their sites, contacts and notes are deleted too. This cannot be undone.'
  if (!window.confirm(message)) return false
  await api.del('/clients/' + client._id)
  return true
}

// Screen 3: Clients
export function ClientsList() {
  const [search, setSearch] = useState('')
  // Searched a moment after typing stops, not on every key.
  const [query, setQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
  const [status, setStatus] = useState('All')
  const [page, setPage] = useState(1)
  const [showAdd, setShowAdd] = useState(false)
  const navigate = useNavigate()

  const { data, loading, error, reload } = useFetch('/clients' + qs({ q: query, status, page }))
  const [deletingId, setDeletingId] = useState(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const { can } = useAuth()

  const remove = async (row) => {
    setActionError('')
    setNotice('')
    setDeletingId(row._id)
    try {
      if (await confirmAndDelete(row)) {
        setNotice('Client ' + row.name + ' deleted.')
        reload()
      }
    } catch (err) {
      setActionError(err.message)
    } finally {
      setDeletingId(null)
    }
  }

  const columns = [
    { key: 'name', header: 'Client Name', render: (row) => <span className="font-medium text-slate-900">{row.name}</span> },
    { key: 'contactPerson', header: 'Contact Person' },
    { key: 'email', header: 'Email' },
    { key: 'phone', header: 'Phone' },
    { key: 'status', header: 'Status', render: (row) => <Badge>{row.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <span className="flex items-center gap-3">
          <Link to={'/clients/' + row._id} className="inline-flex items-center gap-1 text-brand-600 text-sm hover:underline" onClick={(e) => e.stopPropagation()}>
            <EyeIcon /> View
          </Link>
          {can('clients', 'delete') && (
            <button
              className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-red-600 disabled:opacity-50"
              title={'Delete ' + row.name}
              disabled={deletingId === row._id}
              onClick={(e) => { e.stopPropagation(); remove(row) }}
            >
              <TrashIcon /> {deletingId === row._id ? 'Deleting...' : 'Delete'}
            </button>
          )}
        </span>
      ),
    },
  ]

  return (
    <>
      <PageHeader title="Clients" subtitle="Every account on the books, from first enquiry onwards">
        {can('clients', 'create') && <button className="btn-primary" onClick={() => setShowAdd(true)}>+ Add Client</button>}
      </PageHeader>

      <Banner>{error}</Banner>
      <Banner onDismiss={() => setActionError('')}>{actionError}</Banner>
      <Banner kind="success" onDismiss={() => setNotice('')}>{notice}</Banner>

      <Card bodyClass="">
        <div className="flex flex-wrap gap-2 p-4 border-b border-slate-200">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Search name, contact, address, postcode, phone, email, EV, solar, battery..." />
          <Select value={status} onChange={(v) => { setStatus(v); setPage(1) }} options={['All', 'Active', 'Inactive']} />
        </div>
        {loading ? <Loading /> : (
          <>
            <Table columns={columns} rows={data?.items || []} onRowClick={(row) => navigate('/clients/' + row._id)} empty="No clients match that search." />
            <Pagination page={data?.page} pages={data?.pages} total={data?.total} onChange={setPage} />
          </>
        )}
      </Card>

      <ClientFormModal open={showAdd} onClose={() => setShowAdd(false)} onSaved={() => { setShowAdd(false); reload() }} />
    </>
  )
}

const emptyClient = () => ({ name: '', contactPerson: '', email: '', phone: '', address: '', postcode: '', location: null, status: 'Active' })

const clientForm = (client) => ({
  name: client.name || '',
  contactPerson: client.contactPerson || '',
  email: client.email || '',
  phone: client.phone || '',
  address: client.address || '',
  postcode: client.postcode || '',
  location: client.location || null,
  status: client.status || 'Active',
})

/** Adds a new client, or edits `client` when one is passed. */
function ClientFormModal({ open, client, onClose, onSaved }) {
  const editing = Boolean(client)
  const [form, setForm] = useState(() => (editing ? clientForm(client) : emptyClient()))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  // Functional update: map lookups finish asynchronously and must not overwrite newer typing.
  const setLocation = (patch) => setForm((f) => ({ ...f, ...patch }))

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      if (editing) {
        // null (not undefined) so a removed pin is actually cleared on the server.
        await api.put('/clients/' + client._id, { ...form, location: form.location || null })
      } else {
        await api.post('/clients', { ...form, location: form.location || undefined })
        setForm(emptyClient())
      }
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open={open} title={editing ? 'Edit Client' : 'Add Client'} onClose={onClose} width="max-w-2xl">
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <form onSubmit={save} className="space-y-4">
        <div className={editing ? 'grid sm:grid-cols-[2fr_1fr] gap-4' : ''}>
          <Field label="Client Name" required><input className="input" value={form.name} onChange={set('name')} required /></Field>
          {editing && (
            <Field label="Status">
              <select className="input" value={form.status} onChange={set('status')}>
                <option>Active</option>
                <option>Inactive</option>
              </select>
            </Field>
          )}
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Contact Person"><input className="input" value={form.contactPerson} onChange={set('contactPerson')} /></Field>
          <Field label="Phone"><input className="input" value={form.phone} onChange={set('phone')} /></Field>
        </div>
        <Field label="Email"><input className="input" type="email" value={form.email} onChange={set('email')} /></Field>
        <Field label="Location">
          <LocationPicker value={form} onChange={setLocation} height={220} />
        </Field>
        <div className="grid sm:grid-cols-[2fr_1fr] gap-4">
          <Field label="Address"><input className="input" value={form.address} onChange={set('address')} /></Field>
          <Field label="Postcode"><input className="input" value={form.postcode} onChange={set('postcode')} /></Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save Changes' : 'Save Client'}</button>
        </div>
      </form>
    </Modal>
  )
}

// Screen 4: Client Details
export function ClientDetails() {
  const { id } = useParams()
  const [tab, setTab] = useState('Overview')
  const [editingLocation, setEditingLocation] = useState(false)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const client = useFetch('/clients/' + id)
  const summary = useFetch('/clients/' + id + '/summary')
  const { can } = useAuth()
  const canEdit = can('clients', 'update')

  if (client.loading || summary.loading) return <Loading />
  if (client.error) return <Banner>{client.error}</Banner>

  const c = client.data
  const s = summary.data

  const remove = async () => {
    setError('')
    setDeleting(true)
    try {
      if (await confirmAndDelete(c)) navigate('/clients')
      else setDeleting(false)
    } catch (err) {
      setError(err.message)
      setDeleting(false)
    }
  }

  return (
    <>
      <PageHeader title="Client Details" subtitle={c.name}>
        <Link to="/clients" className="btn-secondary">Back to list</Link>
        {canEdit && (
          <button className="btn-secondary" onClick={() => setEditing(true)}>
            <EditIcon /> Edit
          </button>
        )}
        {can('clients', 'delete') && (
          <button className="btn-secondary text-red-600 hover:bg-red-50 hover:border-red-200" onClick={remove} disabled={deleting}>
            <TrashIcon /> {deleting ? 'Deleting...' : 'Delete'}
          </button>
        )}
      </PageHeader>

      <Banner onDismiss={() => setError('')}>{error}</Banner>

      {/* Mounted only while open so the form starts from the latest saved values. */}
      {editing && (
        <ClientFormModal
          open
          client={c}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); client.reload() }}
        />
      )}

      {editingLocation && (
        <LocationModal
          title={'Location · ' + c.name}
          initial={{ address: c.address, postcode: c.postcode, location: c.location || editingLocation.start }}
          onClose={() => setEditingLocation(false)}
          onSave={async (values) => { await api.put('/clients/' + c._id, values); setEditingLocation(false); client.reload() }}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <div className="flex items-center gap-3 mb-4">
            <span className="grid place-items-center w-11 h-11 rounded-full bg-brand-50 text-brand-600 font-semibold">
              {c.name.slice(0, 2).toUpperCase()}
            </span>
            <div>
              <p className="font-semibold text-slate-900">{c.name}</p>
              <Badge>{c.status}</Badge>
            </div>
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Contact">{c.contactPerson || '--'}</Row>
            <Row label="Email">{c.email || '--'}</Row>
            <Row label="Phone">{c.phone || '--'}</Row>
            <Row label="Address">{[c.address, c.postcode].filter(Boolean).join(', ') || '--'}</Row>
          </dl>

          <div className="mt-4 pt-4 border-t border-slate-100">
            <LocationPanel
              address={c.address}
              postcode={c.postcode}
              location={c.location}
              onEdit={(start) => setEditingLocation({ start })}
              onKeepApprox={async (point) => { await api.put('/clients/' + c._id, { location: point }); client.reload() }}
              readOnly={!canEdit}
            />
          </div>
        </Card>

        <div className="lg:col-span-2 space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Total Quotations" value={s.counts.quotations} />
            <StatCard label="Total Installations" value={s.counts.installations} />
            <StatCard label="Open Tickets" value={s.counts.openTickets} />
          </div>

          <Card bodyClass="p-4">
            <Tabs tabs={['Overview', 'Sites', 'Contacts', 'Notes', 'Documents']} active={tab} onChange={setTab} />

            {tab === 'Overview' && (
              <div className="space-y-4">
                <Section title="Quotations">
                  {s.quotations.length === 0 && <Empty>No quotations raised yet.</Empty>}
                  {s.quotations.map((q) => (
                    <Link key={q._id} to={'/quotations/' + q._id} className="flex items-center justify-between py-2 text-sm hover:bg-slate-50 px-2 -mx-2 rounded">
                      <span className="font-medium text-slate-700">{q.quoteNo}</span>
                      <span className="flex items-center gap-3">
                        <span className="text-slate-500">{money(q.total)}</span>
                        <Badge>{q.status}</Badge>
                      </span>
                    </Link>
                  ))}
                </Section>
                <Section title="Installations">
                  {s.installations.length === 0 && <Empty>No installations booked yet.</Empty>}
                  {s.installations.map((i) => (
                    <Link key={i._id} to={'/installations/' + i._id} className="flex items-center justify-between py-2 text-sm hover:bg-slate-50 px-2 -mx-2 rounded">
                      <span className="font-medium text-slate-700">{i.installNo}</span>
                      <span className="flex items-center gap-3">
                        <span className="text-slate-500">{shortDate(i.installDate)}</span>
                        <Badge>{i.status}</Badge>
                      </span>
                    </Link>
                  ))}
                </Section>
                <Section title="Support Tickets">
                  {s.tickets.length === 0 && <Empty>No support tickets raised.</Empty>}
                  {s.tickets.map((t) => (
                    <div key={t._id} className="flex items-center justify-between py-2 text-sm">
                      <span className="text-slate-700">{t.ticketNo} &middot; {t.issue}</span>
                      <Badge>{t.status}</Badge>
                    </div>
                  ))}
                </Section>
              </div>
            )}

            {tab === 'Sites' && <ClientItems kind="sites" client={c} installations={s.installations} onSaved={client.reload} />}

            {tab === 'Contacts' && <ClientItems kind="contacts" client={c} onSaved={client.reload} />}

            {tab === 'Notes' && <ClientNotes client={c} onSaved={client.reload} />}

            {tab === 'Documents' && <ClientDocuments client={c} />}
          </Card>
        </div>
      </div>
    </>
  )
}

// --- Documents -----------------------------------------------------------

// Must match DOCUMENT_CATEGORIES in server/src/models/ClientDocument.js.
const DOC_CATEGORIES = ['Contract', 'Proposal', 'ID / proof of address', 'Electricity bill', 'Certificate', 'Invoice', 'Photo', 'Other']
const MAX_DOC_BYTES = 10 * 1024 * 1024
const DOC_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.heic,.doc,.docx,.xls,.xlsx,.csv,.txt'
// PDFs and pictures open in a new tab; other files download.
const VIEWABLE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])

const fileSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB')

/** "Proposal 2.PDF" -> "PDF", for the file badge. */
const extOf = (name) => (String(name).match(/\.([a-z0-9]+)$/i)?.[1] || 'file').toUpperCase()

const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.onerror = () => reject(new Error('Could not read ' + file.name))
  reader.readAsDataURL(file)
})

/** Best guess at a category from the file name, so most uploads need no choice. */
function guessCategory(name) {
  const n = name.toLowerCase()
  if (/contract|agreement|terms/.test(n)) return 'Contract'
  if (/proposal|quote|quotation/.test(n)) return 'Proposal'
  if (/passport|licen[cs]e|\bid\b|proof/.test(n)) return 'ID / proof of address'
  if (/bill|tariff|energy|electric/.test(n)) return 'Electricity bill'
  if (/cert|mcs|eicr|g98|g99|warranty/.test(n)) return 'Certificate'
  if (/invoice|receipt/.test(n)) return 'Invoice'
  if (/\.(jpe?g|png|webp|heic)$/.test(n)) return 'Photo'
  return 'Other'
}

/** Clients > Documents: the client's files, with upload, view/download, edit and remove. */
function ClientDocuments({ client }) {
  const { can, user } = useAuth()
  const canAdd = can('clients', 'update')
  const canRemoveAny = can('clients', 'delete')
  const docs = useFetch('/client-documents' + qs({ client: client._id }))
  const [category, setCategory] = useState('All')
  const [uploads, setUploads] = useState([]) // files picked, waiting for Upload
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null)
  const [dragging, setDragging] = useState(false)

  const items = docs.data?.items || []
  const counts = items.reduce((acc, d) => ({ ...acc, [d.category]: (acc[d.category] || 0) + 1 }), {})
  const shown = category === 'All' ? items : items.filter((d) => d.category === category)

  const pick = (fileList) => {
    setError('')
    setNotice('')
    const files = [...(fileList || [])]
    const tooBig = files.filter((f) => f.size > MAX_DOC_BYTES)
    if (tooBig.length) setError(tooBig.map((f) => f.name).join(', ') + (tooBig.length === 1 ? ' is' : ' are') + ' over 10 MB.')
    const ok = files.filter((f) => f.size <= MAX_DOC_BYTES)
    setUploads((u) => [...u, ...ok.map((file) => ({ key: file.name + file.size + Math.random(), file, category: guessCategory(file.name), notes: '' }))])
  }

  const upload = async () => {
    setBusy(true)
    setError('')
    let done = 0
    try {
      for (const u of uploads) {
        await api.post('/client-documents', { client: client._id, name: u.file.name, category: u.category, notes: u.notes, file: await readAsDataUrl(u.file) })
        done += 1
        setUploads((list) => list.filter((x) => x.key !== u.key))
      }
      setNotice(done + ' document' + (done === 1 ? '' : 's') + ' uploaded.')
    } catch (err) {
      setError((done ? done + ' uploaded, then: ' : '') + err.message)
    } finally {
      setBusy(false)
      docs.reload()
    }
  }

  const open = async (doc, view) => {
    setError('')
    try {
      const blob = await api.blob('/client-documents/' + doc.id + '/file' + (view ? '?inline=1' : ''))
      const url = URL.createObjectURL(blob)
      if (view) {
        window.open(url, '_blank', 'noopener')
      } else {
        const a = document.createElement('a')
        a.href = url
        a.download = doc.name
        document.body.appendChild(a)
        a.click()
        a.remove()
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) { setError(err.message) }
  }

  const remove = async (doc) => {
    if (!window.confirm('Remove ' + doc.name + '? This cannot be undone.')) return
    setError('')
    try {
      await api.del('/client-documents/' + doc.id)
      setNotice(doc.name + ' removed.')
      docs.reload()
    } catch (err) { setError(err.message) }
  }

  return (
    <div className="py-2 space-y-4">
      <Banner onDismiss={() => setError('')}>{error || docs.error}</Banner>
      <Banner kind="success" onDismiss={() => setNotice('')}>{notice}</Banner>

      {canAdd && (
        <div>
          <label
            className={'flex flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-4 py-6 text-center cursor-pointer transition-colors '
              + (dragging ? 'border-brand-400 bg-brand-50' : 'border-slate-300 hover:border-brand-300 hover:bg-slate-50')}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files) }}
          >
            <svg className="w-7 h-7 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
            <span className="text-sm font-medium text-slate-700">Drop files here or <span className="text-brand-600">browse</span></span>
            <span className="text-xs text-slate-400">PDF, pictures, Word, Excel, CSV or text · up to 10 MB each</span>
            <input type="file" multiple accept={DOC_ACCEPT} className="sr-only" onChange={(e) => { pick(e.target.files); e.target.value = '' }} />
          </label>

          {uploads.length > 0 && (
            <div className="mt-3 rounded-lg border border-slate-200">
              <ul className="divide-y divide-slate-100">
                {uploads.map((u) => (
                  <li key={u.key} className="grid gap-2 px-3 py-2 sm:grid-cols-[1fr,180px,1fr,auto] sm:items-center">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-800 truncate">{u.file.name}</p>
                      <p className="text-xs text-slate-400">{fileSize(u.file.size)}</p>
                    </div>
                    <select className="input" value={u.category} aria-label="Category"
                      onChange={(e) => setUploads((list) => list.map((x) => (x.key === u.key ? { ...x, category: e.target.value } : x)))}>
                      {DOC_CATEGORIES.map((cat) => <option key={cat}>{cat}</option>)}
                    </select>
                    <input className="input" value={u.notes} placeholder="Note (optional)" maxLength={500}
                      onChange={(e) => setUploads((list) => list.map((x) => (x.key === u.key ? { ...x, notes: e.target.value } : x)))} />
                    <button type="button" className="text-sm text-slate-500 hover:text-red-600" disabled={busy}
                      onClick={() => setUploads((list) => list.filter((x) => x.key !== u.key))}>Remove</button>
                  </li>
                ))}
              </ul>
              <div className="flex justify-end gap-2 border-t border-slate-100 px-3 py-2">
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => setUploads([])}>Cancel</button>
                <button type="button" className="btn-primary" disabled={busy} onClick={upload}>
                  {busy ? 'Uploading...' : 'Upload ' + uploads.length + ' file' + (uploads.length === 1 ? '' : 's')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {['All', ...DOC_CATEGORIES.filter((cat) => counts[cat])].map((cat) => (
            <button key={cat} type="button" onClick={() => setCategory(cat)}
              className={'rounded-full px-3 py-1 text-xs font-medium ' + (category === cat ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
              {cat} <span className="opacity-70">{cat === 'All' ? items.length : counts[cat]}</span>
            </button>
          ))}
        </div>
      )}

      {docs.loading && !docs.data ? <Loading /> : !items.length ? (
        <Empty>No documents yet.{canAdd ? ' Upload contracts, bills, ID or anything else for this client.' : ''} Job certificates live on each installation.</Empty>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
          {shown.map((d) => {
            const removable = canAdd && (canRemoveAny || String(d.uploadedBy) === String(user?.id))
            return (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <span className="flex h-9 w-11 shrink-0 items-center justify-center rounded bg-slate-100 text-[10px] font-bold text-slate-500">{extOf(d.name)}</span>
                <div className="min-w-0 flex-1">
                  <button type="button" className="text-sm font-medium text-slate-900 hover:text-brand-600 hover:underline text-left break-all"
                    onClick={() => open(d, VIEWABLE.has(d.contentType))}>
                    {d.name}
                  </button>
                  <p className="text-xs text-slate-500">
                    <Badge>{d.category}</Badge>
                    <span className="ml-1.5">{fileSize(d.size)} · {shortDate(d.createdAt)}{d.uploadedByName ? ' · ' + d.uploadedByName : ''}</span>
                  </p>
                  {d.notes && <p className="text-xs text-slate-600 mt-0.5">{d.notes}</p>}
                </div>
                <div className="flex items-center gap-3 text-sm">
                  {VIEWABLE.has(d.contentType) && <button type="button" className="text-brand-600 hover:underline" onClick={() => open(d, true)}>View</button>}
                  <button type="button" className="text-brand-600 hover:underline" onClick={() => open(d, false)}>Download</button>
                  {canAdd && <button type="button" className="text-slate-600 hover:underline" onClick={() => setEditing(d)}>Edit</button>}
                  {removable && <button type="button" className="text-red-600 hover:underline" onClick={() => remove(d)}>Remove</button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <DocumentEditModal doc={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); docs.reload() }} />
    </div>
  )
}

function DocumentEditModal({ doc, onClose, onSaved }) {
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (doc) { setForm({ name: doc.name, category: doc.category, notes: doc.notes || '' }); setError('') } }, [doc])
  if (!doc || !form) return null

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.put('/client-documents/' + doc.id, form)
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open={Boolean(doc)} onClose={onClose} title="Edit document">
      <form onSubmit={save} className="space-y-4">
        <Banner onDismiss={() => setError('')}>{error}</Banner>
        <Field label="File name" required><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={200} /></Field>
        <Field label="Category">
          <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {DOC_CATEGORIES.map((cat) => <option key={cat}>{cat}</option>)}
          </select>
        </Field>
        <Field label="Notes"><textarea className="input" rows={3} value={form.notes} maxLength={500} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

// --- Sites and contacts ----------------------------------------------------

/** What each list keeps (matches KINDS in server/src/routes/clientItems.js). */
const ITEM_KINDS = {
  sites: {
    one: 'site',
    empty: 'No other sites. Add one when this client has more than one property or address.',
    fields: [
      { key: 'name', label: 'Site name', required: true, placeholder: 'e.g. Holiday let, Warehouse' },
      { key: 'address', label: 'Address' },
      { key: 'postcode', label: 'Postcode' },
    ],
  },
  contacts: {
    one: 'contact',
    empty: 'No extra contacts. Add a partner, tenant, landlord or site manager.',
    fields: [
      { key: 'name', label: 'Name', required: true },
      { key: 'role', label: 'Role', placeholder: 'e.g. Tenant, Landlord, Site manager' },
      { key: 'email', label: 'Email', type: 'email' },
      { key: 'phone', label: 'Phone', type: 'tel' },
    ],
  },
}

/** Clients > Sites / Contacts: list with add, edit and remove. */
function ClientItems({ kind, client, installations = [], onSaved }) {
  const { can } = useAuth()
  const canEdit = can('clients', 'update')
  const config = ITEM_KINDS[kind]
  const items = client[kind] || []
  const [editing, setEditing] = useState(null) // {} = new, item = edit
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const jobsAt = (site) => installations.filter((j) => j.site && j.site === site.name)

  const remove = async (item) => {
    setError('')
    setNotice('')
    if (!window.confirm('Remove ' + config.one + ' ' + (item.name || '') + '?')) return
    const path = '/clients/' + client._id + '/' + kind + '/' + item._id
    try {
      await api.del(path)
    } catch (err) {
      // A site that jobs use: ask again, then remove it anyway (the jobs keep its name).
      if (kind === 'sites' && /installation/.test(err.message)) {
        if (!window.confirm(err.message + ' Remove the site anyway? Those jobs keep the site name.')) return
        try { await api.del(path + '?force=1') } catch (err2) { setError(err2.message); return }
      } else { setError(err.message); return }
    }
    setNotice(item.name + ' removed.')
    onSaved()
  }

  return (
    <div className="py-2">
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <Banner kind="success" onDismiss={() => setNotice('')}>{notice}</Banner>
      {canEdit && (
        <div className="flex justify-end mb-2">
          <button type="button" className="btn-primary" onClick={() => { setError(''); setNotice(''); setEditing({}) }}>+ Add {config.one}</button>
        </div>
      )}
      {!items.length ? <Empty>{config.empty}</Empty> : (
        <ul className="divide-y divide-slate-100">
          {items.map((item) => {
            const jobs = kind === 'sites' ? jobsAt(item) : []
            return (
              <li key={item._id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  {kind === 'sites' ? (
                    <>
                      <p className="text-sm font-medium text-slate-800">{item.name}</p>
                      <p className="text-sm text-slate-500">{[item.address, item.postcode].filter(Boolean).join(', ') || '--'}</p>
                      {jobs.length > 0 && (
                        <p className="text-xs text-slate-500 mt-1">
                          {jobs.length} job{jobs.length === 1 ? '' : 's'}:{' '}
                          {jobs.map((j, n) => (
                            <span key={j._id}>{n > 0 && ', '}<Link to={'/installations/' + j._id} className="text-brand-600 hover:underline">{j.installNo}</Link></span>
                          ))}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-medium text-slate-800">
                        {item.name}{item.role && <span className="text-slate-400 font-normal"> &middot; {item.role}</span>}
                      </p>
                      <p className="text-sm text-slate-500 flex flex-wrap gap-x-3">
                        {item.email && <a href={'mailto:' + item.email} className="text-brand-600 hover:underline break-all">{item.email}</a>}
                        {item.phone && <a href={'tel:' + item.phone} className="text-brand-600 hover:underline">{item.phone}</a>}
                        {!item.email && !item.phone && '--'}
                      </p>
                    </>
                  )}
                </div>
                {canEdit && (
                  <div className="flex items-center gap-3 text-sm shrink-0">
                    <button type="button" className="text-brand-600 hover:underline" onClick={() => { setError(''); setNotice(''); setEditing(item) }}>Edit</button>
                    <button type="button" className="text-red-600 hover:underline" onClick={() => remove(item)}>Remove</button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {editing && (
        <ClientItemModal
          kind={kind}
          client={client}
          item={editing._id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={(message) => { setEditing(null); setNotice(message); onSaved() }}
        />
      )}
    </div>
  )
}

function ClientItemModal({ kind, client, item, onClose, onSaved }) {
  const config = ITEM_KINDS[kind]
  const [form, setForm] = useState(() => Object.fromEntries(config.fields.map((f) => [f.key, item?.[f.key] || ''])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (item) {
        const result = await api.put('/clients/' + client._id + '/' + kind + '/' + item._id, form)
        const moved = result?.renamedJobs ? ' ' + result.renamedJobs + ' job' + (result.renamedJobs === 1 ? '' : 's') + ' moved to the new name.' : ''
        onSaved(form.name + ' updated.' + moved)
      } else {
        await api.post('/clients/' + client._id + '/' + kind, form)
        onSaved(form.name + ' added.')
      }
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={(item ? 'Edit ' : 'Add ') + config.one + ' · ' + client.name}>
      <form onSubmit={save} className="space-y-4">
        <Banner onDismiss={() => setError('')}>{error}</Banner>
        {config.fields.map((f) => (
          <Field key={f.key} label={f.label} required={f.required}>
            <input
              className="input"
              type={f.type || 'text'}
              value={form[f.key]}
              placeholder={f.placeholder}
              required={f.required}
              onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
            />
          </Field>
        ))}
        {kind === 'sites' && (
          <button
            type="button"
            className="text-xs text-brand-600 hover:underline"
            onClick={() => setForm({ ...form, address: client.address || '', postcode: client.postcode || '' })}
          >
            Use the client's main address
          </button>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : item ? 'Save' : 'Add ' + config.one}</button>
        </div>
      </form>
    </Modal>
  )
}

// --- Notes -----------------------------------------------------------------

/** Clients > Notes: newest first. Anyone with edit rights adds; writers (or admins) edit and remove theirs. */
function ClientNotes({ client, onSaved }) {
  const { can, user } = useAuth()
  const canAdd = can('clients', 'update')
  const isAdmin = can('clients', 'delete')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // { id, body }

  const notes = [...(client.notes || [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  const base = '/clients/' + client._id + '/notes'
  const mine = (note) => canAdd && (isAdmin || (note.authorId && String(note.authorId) === String(user?.id)))

  const run = async (fn) => {
    setBusy(true)
    setError('')
    try { await fn(); onSaved() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const add = (e) => {
    e?.preventDefault()
    if (!body.trim()) return
    run(async () => { await api.post(base, { body }); setBody('') })
  }
  const saveEdit = () => run(async () => { await api.put(base + '/' + editing.id, { body: editing.body }); setEditing(null) })
  const remove = (note) => {
    if (!window.confirm('Remove this note?')) return
    run(() => api.del(base + '/' + note._id))
  }

  return (
    <div className="py-2">
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      {canAdd && (
        <form onSubmit={add} className="mb-4">
          <textarea
            className="input"
            rows={3}
            placeholder="Add a note... (Ctrl+Enter to save)"
            value={body}
            maxLength={4000}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add(e) }}
          />
          <div className="flex justify-end mt-2">
            <button className="btn-primary" disabled={busy || !body.trim()}>{busy && !editing ? 'Saving...' : 'Add note'}</button>
          </div>
        </form>
      )}
      <ul className="divide-y divide-slate-100">
        {notes.length === 0 && <Empty>No notes yet.</Empty>}
        {notes.map((note) => (
          <li key={note._id} className="py-3">
            {editing?.id === note._id ? (
              <div>
                <textarea className="input" rows={3} value={editing.body} maxLength={4000} autoFocus
                  onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
                <div className="flex justify-end gap-2 mt-2">
                  <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                  <button type="button" className="btn-primary" disabled={busy || !editing.body.trim()} onClick={saveEdit}>{busy ? 'Saving...' : 'Save'}</button>
                </div>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm text-slate-700 whitespace-pre-wrap break-words">{note.body}</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {note.author || 'Unknown'} &middot; {shortDate(note.createdAt)}
                    {note.editedAt && <span title={new Date(note.editedAt).toLocaleString('en-GB')}> &middot; edited</span>}
                  </p>
                </div>
                {mine(note) && (
                  <div className="flex items-center gap-3 text-sm shrink-0">
                    <button type="button" className="text-brand-600 hover:underline" onClick={() => setEditing({ id: note._id, body: note.body })}>Edit</button>
                    <button type="button" className="text-red-600 hover:underline" onClick={() => remove(note)}>Remove</button>
                  </div>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

const Row = ({ label, children }) => (
  <div className="flex justify-between gap-3">
    <dt className="text-slate-500 shrink-0">{label}</dt>
    <dd className="min-w-0 text-slate-800 text-right break-words">{children}</dd>
  </div>
)

const Section = ({ title, children }) => (
  <div>
    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">{title}</h3>
    <div className="divide-y divide-slate-100">{children}</div>
  </div>
)

const Empty = ({ children }) => <p className="py-6 text-sm text-slate-400 text-center">{children}</p>
