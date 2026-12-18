import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, qs, shortDate, money } from '../api'
import { PageHeader, Card, Badge, Tabs, Modal, Field, Banner, Loading, StatCard, Table, SearchInput, Select, useFetch } from '../components/ui'
import { useAuth } from '../auth'
import { NoteLog } from '../components/JobNotes'
import { ProductChips } from '../processes'
import { ScaffoldBadge } from '../components/ScaffoldingPanel'

// Operations > Subcontractors: the companies we bring in, their contacts,
// certificates and insurance (with files), the jobs they're on, and notes.
// What each trade needs and the compliance check are on the server
// (server/src/subcontractorRules.js; lists from /subcontractors/config).
//
// Operations > Scaffolders is the same pages for the ones with the scaffolding
// trade (the `scaffolders` prop): one record each, whichever page it's opened from.

const SECTIONS = {
  subcontractors: { base: '/subcontractors', title: 'Subcontractors', one: 'subcontractor', subtitle: "Companies we bring in, their certificates and insurance, and the jobs they're on" },
  scaffolders: { base: '/scaffolders', title: 'Scaffolders', one: 'scaffolder', subtitle: 'Scaffolding companies, their certificates and insurance, and the jobs they\'re on' },
}

const COMPLIANCE = {
  compliant: { label: 'Compliant', tone: 'green' },
  expiring: { label: 'Expiring soon', tone: 'amber' },
  notCompliant: { label: 'Not compliant', tone: 'red' },
}
const STATE = {
  valid: { label: 'Valid', tone: 'green' },
  expiring: { label: 'Expiring', tone: 'amber' },
  expired: { label: 'Expired', tone: 'red' },
  missing: { label: 'Missing', tone: 'red' },
}
const APPROVAL_TONE = { Approved: 'green', Pending: 'amber', 'Not approved': 'red' }
const FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx'
const VIEWABLE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
const MAX_BYTES = 10 * 1024 * 1024

const useConfig = () => useFetch('/subcontractors/config')
const fileSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB')
const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(r.result)
  r.onerror = () => reject(new Error('Could not read ' + file.name))
  r.readAsDataURL(file)
})
const inputDate = (v) => (v ? new Date(v).toISOString().slice(0, 10) : '')
const certState = (c, days = 30) => {
  if (!c?.expiresAt) return 'valid'
  const left = new Date(c.expiresAt) - Date.now()
  return left < 0 ? 'expired' : left <= days * 86400000 ? 'expiring' : 'valid'
}

async function openFile(file, view) {
  const blob = await api.blob('/subcontractor-files/' + file._id + '/file' + (view ? '?inline=1' : ''))
  const url = URL.createObjectURL(blob)
  if (view) window.open(url, '_blank', 'noopener')
  else { const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove() }
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

/** Upload one file for a subcontractor (optionally for one certificate). */
async function uploadFile(subId, file, extra = {}) {
  if (file.size > MAX_BYTES) throw new Error(file.name + ' is over 10 MB.')
  return api.post('/subcontractor-files', { subcontractor: subId, name: file.name, file: await readAsDataUrl(file), ...extra })
}

// --- List ----------------------------------------------------------------------------------

export function SubcontractorsList({ scaffolders = false }) {
  const section = SECTIONS[scaffolders ? 'scaffolders' : 'subcontractors']
  const { can } = useAuth()
  const navigate = useNavigate()
  const config = useConfig()
  const [q, setQ] = useState('')
  const [trade, setTrade] = useState(scaffolders ? 'scaffolding' : 'All')
  const [compliance, setCompliance] = useState('All')
  const [status, setStatus] = useState('Active')
  const [creating, setCreating] = useState(false)
  const { data, loading, error, reload } = useFetch('/subcontractors' + qs({ q, trade, compliance, status }))
  const expiring = useFetch('/subcontractors/expiring' + qs({ days: 60, trade: scaffolders ? 'scaffolding' : '' }))

  const trades = config.data?.trades || {}
  const columns = [
    {
      key: 'name', header: scaffolders ? 'Scaffolder' : 'Subcontractor', render: (s) => (
        <span>
          <span className="font-medium text-slate-900">{s.name}</span>
          <span className="block text-xs text-slate-500">{(s.trades || []).map((t) => trades[t] || t).join(', ') || 'No trade set'}</span>
        </span>
      ),
    },
    {
      key: 'contact', header: 'Contact', render: (s) => (s.primaryContact
        ? <span className="text-sm">{s.primaryContact.name}<span className="block text-xs text-slate-500">{s.primaryContact.phone || s.primaryContact.email}</span></span>
        : <span className="text-xs text-slate-400">{s.phone || s.email || '--'}</span>),
    },
    {
      key: 'compliance', header: 'Compliance', render: (s) => (
        <span>
          <Badge tone={COMPLIANCE[s.compliance.status].tone}>{COMPLIANCE[s.compliance.status].label}</Badge>
          {s.compliance.problems[0] && <span className="block text-xs text-red-600 mt-0.5">{s.compliance.problems[0]}{s.compliance.problems.length > 1 ? ' +' + (s.compliance.problems.length - 1) : ''}</span>}
          {!s.compliance.problems.length && s.compliance.nextExpiry && <span className="block text-xs text-slate-500 mt-0.5">Next expiry {shortDate(s.compliance.nextExpiry)}</span>}
        </span>
      ),
    },
    { key: 'approval', header: 'Approval', render: (s) => <Badge tone={APPROVAL_TONE[s.approval]}>{s.approval}</Badge> },
    { key: 'openJobs', header: 'Open jobs', render: (s) => s.openJobs || '--' },
    { key: 'status', header: 'Status', render: (s) => <Badge>{s.status}</Badge> },
  ]

  return (
    <>
      <PageHeader title={section.title} subtitle={section.subtitle}>
        {can('subcontractors', 'create') && <button className="btn-primary" onClick={() => setCreating(true)}>+ Add {section.one}</button>}
      </PageHeader>
      <Banner>{error}</Banner>

      {data && (
        <div className="grid gap-4 sm:grid-cols-3 mb-4">
          <StatCard label="Compliant" value={data.counts.compliant} hint="Approved, required certificates in date" />
          <StatCard label="Expiring within 30 days" value={data.counts.expiring} hint="Ask for renewals now" />
          <StatCard label="Not compliant" value={data.counts.notCompliant} hint="Don't send to jobs" />
        </div>
      )}

      {expiring.data?.items?.length > 0 && (
        <Card title="Certificates expiring or expired" subtitle="Next 60 days" className="mb-4">
          <ul className="divide-y divide-slate-100">
            {expiring.data.items.slice(0, 8).map((c) => (
              <li key={c.certificate} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span><Link to={section.base + '/' + c.subcontractor._id} className="font-medium text-brand-600 hover:underline">{c.subcontractor.name}</Link> · {c.label}</span>
                <span className="flex items-center gap-2"><span className="text-slate-500">{shortDate(c.expiresAt)}</span><Badge tone={STATE[c.state].tone}>{STATE[c.state].label}</Badge></span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card bodyClass="">
        <div className="flex flex-wrap gap-2 p-4 border-b border-slate-200">
          <SearchInput value={q} onChange={setQ} placeholder="Search name, contact, trade, area..." />
          {!scaffolders && <Select value={trade} onChange={setTrade} options={[{ value: 'All', label: 'All trades' }, ...Object.entries(trades).map(([value, label]) => ({ value, label }))]} />}
          <Select value={compliance} onChange={setCompliance} options={[{ value: 'All', label: 'Any compliance' }, ...Object.entries(COMPLIANCE).map(([value, c]) => ({ value, label: c.label }))]} />
          <Select value={status} onChange={setStatus} options={[{ value: 'All', label: 'Any status' }, 'Active', 'On hold', 'Inactive']} />
        </div>
        {loading && !data ? <Loading /> : (
          <Table columns={columns} rows={data?.items || []} empty={'No ' + section.one + 's to show.'} onRowClick={(s) => navigate(section.base + '/' + s._id)} />
        )}
      </Card>

      {creating && config.data && (
        <CompanyModal config={config.data} one={section.one} trades={scaffolders ? ['scaffolding'] : []} onClose={() => setCreating(false)}
          onSaved={(sub) => { setCreating(false); reload(); navigate(section.base + '/' + sub._id) }} />
      )}
    </>
  )
}

// --- Company form ------------------------------------------------------------------------------

function CompanyModal({ config, sub, one = 'subcontractor', trades = [], onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    name: '', trades, companyNumber: '', vatNumber: '', address: '', postcode: '', website: '', email: '', phone: '',
    areas: '', hasEmployees: false, status: 'Active', rating: '', dayRate: '', paymentTerms: '',
    ...(sub || {}),
    scaffold: { ...EMPTY_SCAFFOLD, ...(sub?.scaffold || {}) },
  }))
  const setScaffold = (k, v) => setForm((f) => ({ ...f, scaffold: { ...f.scaffold, [k]: v } }))
  const scaffolder = form.trades.includes('scaffolding')
  const [person, setPerson] = useState({ name: '', role: '', phone: '', email: '' }) // a new company's first contact
  const setPersonField = (k) => (e) => setPerson({ ...person, [k]: e.target.value })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const toggleTrade = (t) => setForm({ ...form, trades: form.trades.includes(t) ? form.trades.filter((x) => x !== t) : [...form.trades, t] })

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      // Scaffolding details only for scaffolders.
      const body = scaffolder ? form : { ...form, scaffold: undefined }
      const saved = sub ? await api.put('/subcontractors/' + sub._id, body) : await api.post('/subcontractors', { ...body, contact: person })
      onSaved(saved)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={sub ? 'Edit ' + sub.name : 'Add ' + one} width="max-w-2xl">
      <form onSubmit={save} className="space-y-4">
        <Banner onDismiss={() => setError('')}>{error}</Banner>
        <Field label="Company name" required><input className="input" value={form.name} onChange={set('name')} required /></Field>
        <div>
          <p className="label">Trades</p>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(config.trades).map(([k, label]) => (
              <button key={k} type="button" onClick={() => toggleTrade(k)}
                className={'rounded-full border px-3 py-1 text-sm ' + (form.trades.includes(k) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 text-slate-700 hover:border-slate-300')}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone"><input className="input" value={form.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input className="input" type="email" value={form.email} onChange={set('email')} /></Field>
          <Field label="Address"><input className="input" value={form.address} onChange={set('address')} /></Field>
          <Field label="Postcode"><input className="input" value={form.postcode} onChange={set('postcode')} /></Field>
          <Field label="Company number"><input className="input" value={form.companyNumber} onChange={set('companyNumber')} /></Field>
          <Field label="VAT number"><input className="input" value={form.vatNumber} onChange={set('vatNumber')} /></Field>
          <Field label="Website"><input className="input" value={form.website} onChange={set('website')} /></Field>
          <Field label="Areas covered"><input className="input" value={form.areas} onChange={set('areas')} placeholder="e.g. Northampton, NN1-NN7, Milton Keynes" /></Field>
          <Field label="Day rate £ (ex VAT)"><input className="input" type="number" min="0" value={form.dayRate ?? ''} onChange={set('dayRate')} /></Field>
          <Field label="Payment terms"><input className="input" value={form.paymentTerms} onChange={set('paymentTerms')} placeholder="e.g. 30 days from invoice" /></Field>
          <Field label="Rating (0-5)"><input className="input" type="number" min="0" max="5" step="0.5" value={form.rating ?? ''} onChange={set('rating')} /></Field>
          <Field label="Status">
            <select className="input" value={form.status} onChange={set('status')}>{config.statuses.map((s) => <option key={s}>{s}</option>)}</select>
          </Field>
        </div>
        {scaffolder && <ScaffoldFields value={form.scaffold} set={setScaffold} services={config.scaffoldServices || {}} />}
        {!sub && (
          <fieldset className="rounded-lg bg-slate-50 p-3">
            <legend className="sr-only">Contact person</legend>
            <p className="text-sm font-medium text-slate-800">Contact person</p>
            <p className="mb-3 text-xs text-slate-500">Who you deal with there. Works orders are addressed to them. You can add more people later.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name"><input className="input" value={person.name} onChange={setPersonField('name')} maxLength={120} /></Field>
              <Field label="Role"><input className="input" value={person.role} onChange={setPersonField('role')} maxLength={80} placeholder="e.g. Director, Site supervisor" /></Field>
              <Field label="Their phone"><input className="input" type="tel" value={person.phone} onChange={setPersonField('phone')} /></Field>
              <Field label="Their email"><input className="input" type="email" value={person.email} onChange={setPersonField('email')} /></Field>
            </div>
          </fieldset>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={form.hasEmployees} onChange={(e) => setForm({ ...form, hasEmployees: e.target.checked })} />
          They have employees (employers’ liability insurance is then required)
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : sub ? 'Save' : 'Add ' + one}</button>
        </div>
      </form>
    </Modal>
  )
}

const EMPTY_SCAFFOLD = { services: [], nascMember: false, tg20: false, bespokeDesign: false, hireWeeks: '', weeklyRate: '', alterationsRate: '', noticeDays: '', priceGuide: '' }

/** Scaffolding details: what they put up and their rates. The rates fill in scaffolding works orders. */
function ScaffoldFields({ value, set, services }) {
  const toggle = (k) => set('services', value.services.includes(k) ? value.services.filter((x) => x !== k) : [...value.services, k])
  const tick = (k, label) => (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" checked={Boolean(value[k])} onChange={(e) => set(k, e.target.checked)} /> {label}
    </label>
  )
  return (
    <fieldset className="space-y-4 rounded-lg bg-slate-50 p-3">
      <legend className="sr-only">Scaffolding details</legend>
      <div>
        <p className="text-sm font-medium text-slate-800">Scaffolding details</p>
        <p className="text-xs text-slate-500">Their rates and standard hire period fill in a scaffolding works order when you choose them.</p>
      </div>
      <div>
        <p className="label">What they put up</p>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(services).map(([k, label]) => (
            <button key={k} type="button" onClick={() => toggle(k)}
              className={'rounded-full border px-3 py-1 text-sm ' + (value.services.includes(k) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300')}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {tick('nascMember', 'NASC member')}
        {tick('tg20', 'Provides TG20 compliance sheets')}
        {tick('bespokeDesign', 'Can provide a bespoke design')}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Standard hire period (weeks)"><input className="input" type="number" min="0" value={value.hireWeeks ?? ''} onChange={(e) => set('hireWeeks', e.target.value)} /></Field>
        <Field label="Hire extension rate £ per week (ex VAT)"><input className="input" type="number" min="0" step="0.01" value={value.weeklyRate ?? ''} onChange={(e) => set('weeklyRate', e.target.value)} /></Field>
        <Field label="Alterations rate"><input className="input" maxLength={200} value={value.alterationsRate || ''} onChange={(e) => set('alterationsRate', e.target.value)} placeholder="e.g. £45 per hour, or quoted" /></Field>
        <Field label="Notice needed (working days)"><input className="input" type="number" min="0" value={value.noticeDays ?? ''} onChange={(e) => set('noticeDays', e.target.value)} /></Field>
      </div>
      <Field label="Price guide">
        <textarea className="input" rows={3} maxLength={1000} value={value.priceGuide || ''} onChange={(e) => set('priceGuide', e.target.value)} placeholder="e.g. 2-storey front elevation, 4 weeks: £650; loading bay: £150" />
      </Field>
    </fieldset>
  )
}

/** A scaffolder's details on their Overview. */
function ScaffoldOverview({ sub, cfg }) {
  const s = sub.scaffold || {}
  const offers = [s.nascMember && 'NASC member', s.tg20 && 'TG20 compliance sheets', s.bespokeDesign && 'Bespoke design'].filter(Boolean)
  return (
    <div className="mt-4 border-t border-slate-100 pt-3">
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Scaffolding details</p>
      <dl className="grid gap-x-8 sm:grid-cols-2 text-sm divide-y divide-slate-50">
        <Row label="Puts up">{(s.services || []).map((k) => cfg.scaffoldServices?.[k] || k).join(', ')}</Row>
        <Row label="Offers">{offers.join(', ')}</Row>
        <Row label="Standard hire">{s.hireWeeks != null ? s.hireWeeks + ' week' + (s.hireWeeks === 1 ? '' : 's') : ''}</Row>
        <Row label="Hire extension">{s.weeklyRate != null ? money(s.weeklyRate) + ' per week ex VAT' : ''}</Row>
        <Row label="Alterations">{s.alterationsRate}</Row>
        <Row label="Notice needed">{s.noticeDays != null ? s.noticeDays + ' working day' + (s.noticeDays === 1 ? '' : 's') : ''}</Row>
      </dl>
      {s.priceGuide && <p className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"><span className="font-medium">Price guide: </span>{s.priceGuide}</p>}
    </div>
  )
}

// --- Details -------------------------------------------------------------------------------------

export function SubcontractorDetails({ scaffolders = false }) {
  const section = SECTIONS[scaffolders ? 'scaffolders' : 'subcontractors']
  const { id } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const config = useConfig()
  const { data: sub, loading, error, reload } = useFetch('/subcontractors/' + id)
  const [tab, setTab] = useState('Overview')
  const [editing, setEditing] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const canEdit = can('subcontractors', 'update')

  if ((loading && !sub) || !config.data) return <Loading />
  if (error) return <Banner>{error}</Banner>
  const cfg = config.data
  const c = sub.compliance

  const run = async (fn, message) => {
    setActionError('')
    setNotice('')
    try { await fn(); if (message) setNotice(message); reload() } catch (err) { setActionError(err.message) }
  }
  const approve = (approval) => run(() => api.post('/subcontractors/' + id + '/approval', { approval }), sub.name + ': ' + approval + '.')
  const remove = async () => {
    if (!window.confirm('Delete ' + sub.name + ' with their contacts, certificates and files?' + (scaffolders ? ' They’re removed from Subcontractors too.' : '') + ' This cannot be undone.')) return
    try { await api.del('/subcontractors/' + id); navigate(section.base) } catch (err) { setActionError(err.message) }
  }

  return (
    <>
      <PageHeader title={sub.name} subtitle={(sub.trades || []).map((t) => cfg.trades[t]).join(' · ') || 'Subcontractor'}>
        <Link to={section.base} className="btn-secondary">Back</Link>
        {canEdit && <button className="btn-secondary" onClick={() => setEditing(true)}>Edit</button>}
        {can('subcontractorApproval', 'update') && sub.approval !== 'Approved' && <button className="btn-primary" onClick={() => approve('Approved')}>Approve</button>}
        {can('subcontractorApproval', 'update') && sub.approval === 'Approved' && <button className="btn-secondary" onClick={() => approve('Pending')}>Withdraw approval</button>}
        {can('subcontractors', 'delete') && <button className="btn-secondary text-red-600 hover:bg-red-50" onClick={remove}>Delete</button>}
      </PageHeader>
      <Banner onDismiss={() => setActionError('')}>{actionError}</Banner>
      <Banner kind="success" onDismiss={() => setNotice('')}>{notice}</Banner>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Compliance" className="lg:col-span-1"
          action={<Badge tone={COMPLIANCE[c.status].tone}>{COMPLIANCE[c.status].label}</Badge>}>
          <p className="text-sm text-slate-600">
            Approval: <Badge tone={APPROVAL_TONE[sub.approval]}>{sub.approval}</Badge>
            {sub.approvedBy && <span className="text-xs text-slate-500"> by {sub.approvedBy} {shortDate(sub.approvedAt)}</span>}
          </p>
          <ul className="mt-3 space-y-1.5">
            {c.checks.map((ch) => (
              <li key={ch.type} className="flex items-start justify-between gap-2 text-sm">
                <span className="min-w-0">
                  <span className={ch.state === 'valid' ? 'text-slate-700' : ch.level === 'required' ? 'text-red-700' : 'text-amber-800'}>{ch.label}</span>
                  <span className="block text-[11px] text-slate-400">{ch.level === 'required' ? 'Required' : 'Recommended'}{ch.cert?.expiresAt ? ' · expires ' + shortDate(ch.cert.expiresAt) : ''}{ch.cert && !ch.cert.verified ? ' · not verified' : ''}</span>
                </span>
                <Badge tone={STATE[ch.state].tone}>{STATE[ch.state].label}</Badge>
              </li>
            ))}
          </ul>
          {c.problems.length > 0 && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">Don’t send to jobs until fixed: {c.problems.join('; ')}.</p>}
          {c.warnings.length > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{c.warnings.join('; ')}.</p>}
        </Card>

        <Card className="lg:col-span-2" bodyClass="p-4">
          <Tabs tabs={['Overview', 'Contacts', 'Certificates', 'Jobs', 'Files', 'Notes']} active={tab} onChange={setTab} />
          {tab === 'Overview' && <Overview sub={sub} cfg={cfg} />}
          {tab === 'Contacts' && <Contacts sub={sub} canEdit={canEdit} onChanged={reload} />}
          {tab === 'Certificates' && <Certificates sub={sub} cfg={cfg} canEdit={canEdit} onChanged={reload} />}
          {tab === 'Jobs' && <Jobs sub={sub} canEdit={canEdit} onChanged={reload} />}
          {tab === 'Files' && <Files sub={sub} canEdit={canEdit} onChanged={reload} />}
          {tab === 'Notes' && <NoteLog notes={sub.noteLog} base={'/subcontractors/' + id + '/notes'} resource="subcontractors" canEdit={canEdit}
            placeholder="Add a note -- quality of work, a price agreed, a problem on site..." audience="this subcontractor" />}
        </Card>
      </div>

      {editing && <CompanyModal config={cfg} sub={sub} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload() }} />}
    </>
  )
}

const Row = ({ label, children }) => (
  <div className="flex justify-between gap-3 py-1.5">
    <dt className="text-slate-500 shrink-0">{label}</dt>
    <dd className="min-w-0 text-slate-800 text-right break-words">{children || '--'}</dd>
  </div>
)

function Overview({ sub, cfg }) {
  return (
    <>
    <dl className="grid gap-x-8 sm:grid-cols-2 text-sm divide-y divide-slate-50 py-2">
      <Row label="Trades">{(sub.trades || []).map((t) => cfg.trades[t]).join(', ')}</Row>
      <Row label="Status"><Badge>{sub.status}</Badge></Row>
      <Row label="Phone">{sub.phone && <a href={'tel:' + sub.phone} className="text-brand-600 hover:underline">{sub.phone}</a>}</Row>
      <Row label="Email">{sub.email && <a href={'mailto:' + sub.email} className="text-brand-600 hover:underline">{sub.email}</a>}</Row>
      <Row label="Address">{[sub.address, sub.postcode].filter(Boolean).join(', ')}</Row>
      <Row label="Areas covered">{sub.areas}</Row>
      <Row label="Company number">{sub.companyNumber}</Row>
      <Row label="VAT number">{sub.vatNumber}</Row>
      <Row label="Website">{sub.website && <a href={/^https?:/.test(sub.website) ? sub.website : 'https://' + sub.website} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">{sub.website}</a>}</Row>
      <Row label="Employees">{sub.hasEmployees ? 'Yes' : 'No'}</Row>
      <Row label="Day rate">{sub.dayRate != null ? money(sub.dayRate) + ' ex VAT' : ''}</Row>
      <Row label="Payment terms">{sub.paymentTerms}</Row>
      <Row label="Rating">{sub.rating != null ? '★'.repeat(Math.round(sub.rating)) + ' ' + sub.rating + '/5' : ''}</Row>
      <Row label="Primary contact">{sub.primaryContact ? sub.primaryContact.name + (sub.primaryContact.phone ? ' · ' + sub.primaryContact.phone : '') : ''}</Row>
    </dl>
    {(sub.trades || []).includes('scaffolding') && <ScaffoldOverview sub={sub} cfg={cfg} />}
    </>
  )
}

// --- Contacts ---------------------------------------------------------------------------------------

function Contacts({ sub, canEdit, onChanged }) {
  const [editing, setEditing] = useState(null) // {} new, contact = edit
  const [error, setError] = useState('')
  const remove = async (c) => {
    if (!window.confirm('Remove ' + c.name + '?')) return
    try { await api.del('/subcontractors/' + sub._id + '/contacts/' + c._id); onChanged() } catch (err) { setError(err.message) }
  }
  const makePrimary = async (c) => {
    try { await api.put('/subcontractors/' + sub._id + '/contacts/' + c._id, { primary: true }); onChanged() } catch (err) { setError(err.message) }
  }
  return (
    <div className="py-2">
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      {canEdit && <div className="flex justify-end mb-2"><button className="btn-primary" onClick={() => setEditing({})}>+ Add contact</button></div>}
      {!sub.contacts.length ? <p className="py-6 text-center text-sm text-slate-400">No contacts yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {sub.contacts.map((c) => (
            <li key={c._id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-800">{c.name}{c.role && <span className="font-normal text-slate-400"> · {c.role}</span>}{c.primary && <span className="ml-2"><Badge tone="blue">Primary</Badge></span>}</p>
                <p className="text-sm flex flex-wrap gap-x-3">
                  {c.phone && <a href={'tel:' + c.phone} className="text-brand-600 hover:underline">{c.phone}</a>}
                  {c.email && <a href={'mailto:' + c.email} className="text-brand-600 hover:underline break-all">{c.email}</a>}
                </p>
              </div>
              {canEdit && (
                <div className="flex gap-3 text-sm">
                  {!c.primary && <button className="text-slate-600 hover:underline" onClick={() => makePrimary(c)}>Make primary</button>}
                  <button className="text-brand-600 hover:underline" onClick={() => setEditing(c)}>Edit</button>
                  <button className="text-red-600 hover:underline" onClick={() => remove(c)}>Remove</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <ContactModal sub={sub} contact={editing._id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged() }} />}
    </div>
  )
}

/** Add or edit a person at a subcontractor (also used on works orders). onSaved gets the saved subcontractor. */
export function ContactModal({ sub, contact, role = '', onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', role, phone: '', email: '', primary: !sub.contacts.length, ...(contact || {}) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onSaved(contact
        ? await api.put('/subcontractors/' + sub._id + '/contacts/' + contact._id, form)
        : await api.post('/subcontractors/' + sub._id + '/contacts', form))
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={(contact ? 'Edit' : 'Add') + ' contact · ' + sub.name}>
      <form onSubmit={save} className="space-y-4">
        <Banner onDismiss={() => setError('')}>{error}</Banner>
        <Field label="Name" required><input className="input" value={form.name} onChange={set('name')} required /></Field>
        <Field label="Role"><input className="input" value={form.role} onChange={set('role')} placeholder="e.g. Director, Site supervisor, Accounts" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone"><input className="input" type="tel" value={form.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input className="input" type="email" value={form.email} onChange={set('email')} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={form.primary} onChange={(e) => setForm({ ...form, primary: e.target.checked })} /> Primary contact</label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

// --- Certificates -------------------------------------------------------------------------------------

function Certificates({ sub, cfg, canEdit, onChanged }) {
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const files = Object.fromEntries((sub.files || []).map((f) => [String(f._id), f]))
  const missing = sub.compliance.checks.filter((ch) => ch.state === 'missing')
  const sorted = [...sub.certificates].sort((a, b) => (a.expiresAt ? new Date(a.expiresAt) : Infinity) - (b.expiresAt ? new Date(b.expiresAt) : Infinity))

  const act = async (key, fn) => { setBusy(key); setError(''); try { await fn(); onChanged() } catch (err) { setError(err.message) } finally { setBusy('') } }
  const remove = (c) => window.confirm('Remove this certificate and its file?') && act(c._id, () => api.del('/subcontractors/' + sub._id + '/certificates/' + c._id))
  const verify = (c, on) => act(c._id, () => api.post('/subcontractors/' + sub._id + '/certificates/' + c._id + '/verify', { verified: on }))
  const attach = (c, file) => file && act(c._id, () => uploadFile(sub._id, file, { certificate: c._id }))

  return (
    <div className="py-2">
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      {missing.length > 0 && (
        <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Missing: {missing.map((m, i) => (
            <span key={m.type}>{i > 0 && ', '}{canEdit
              ? <button type="button" className="underline" onClick={() => setEditing({ type: m.type })}>{m.label}</button>
              : m.label}{m.level === 'recommended' ? ' (recommended)' : ''}</span>
          ))}
        </div>
      )}
      {canEdit && <div className="flex justify-end mb-2"><button className="btn-primary" onClick={() => setEditing({})}>+ Add certificate</button></div>}
      {!sorted.length ? <p className="py-6 text-center text-sm text-slate-400">No certificates or insurance on file.</p> : (
        <ul className="space-y-3">
          {sorted.map((c) => {
            const state = certState(c, cfg.expiringDays)
            const file = c.file && files[String(c.file)]
            return (
              <li key={c._id} className={'rounded-lg border p-3 ' + (state === 'expired' ? 'border-red-200 bg-red-50/40' : state === 'expiring' ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200')}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{c.type === 'other' && c.name ? c.name : cfg.certTypes[c.type]}</p>
                    <p className="text-xs text-slate-500">
                      {[c.provider, c.reference && 'Ref ' + c.reference, c.coverAmount && 'Cover ' + money(c.coverAmount), c.issuedAt && 'Issued ' + shortDate(c.issuedAt)].filter(Boolean).join(' · ') || 'No details'}
                    </p>
                    {c.notes && <p className="text-xs text-slate-600 mt-0.5">{c.notes}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">{c.expiresAt ? 'Expires ' + shortDate(c.expiresAt) : 'No expiry'}</span>
                    <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  {c.verifiedAt
                    ? <span className="text-xs text-emerald-700">✓ Verified by {c.verifiedBy} {shortDate(c.verifiedAt)}</span>
                    : <span className="text-xs text-amber-700">Not verified</span>}
                  {file
                    ? <span className="text-xs">{VIEWABLE.has(file.contentType) && <button className="text-brand-600 hover:underline mr-3" onClick={() => openFile(file, true)}>View</button>}<button className="text-brand-600 hover:underline" onClick={() => openFile(file, false)}>Download {file.name}</button></span>
                    : <span className="text-xs text-slate-400">No file</span>}
                  {canEdit && (
                    <span className="ml-auto flex flex-wrap gap-3">
                      <label className="text-brand-600 hover:underline cursor-pointer">
                        {busy === c._id ? 'Working...' : file ? 'Replace file' : 'Upload file'}
                        <input type="file" accept={FILE_ACCEPT} className="sr-only" onChange={(e) => { attach(c, e.target.files[0]); e.target.value = '' }} />
                      </label>
                      <button className="text-slate-600 hover:underline" onClick={() => verify(c, !c.verifiedAt)}>{c.verifiedAt ? 'Unverify' : 'Mark verified'}</button>
                      <button className="text-brand-600 hover:underline" onClick={() => setEditing(c)}>Edit</button>
                      <button className="text-red-600 hover:underline" onClick={() => remove(c)}>Remove</button>
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-slate-500">Verify against the original, or the scheme’s online register (NICEIC, NAPIT, MCS, OZEV installer list), and the insurer for policies. Changing the type, reference or expiry clears the verification.</p>
      {editing && <CertificateModal sub={sub} cfg={cfg} cert={editing._id ? editing : null} initialType={editing.type} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged() }} />}
    </div>
  )
}

function CertificateModal({ sub, cfg, cert, initialType, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    type: initialType || 'publicLiability', name: '', reference: '', provider: '', coverAmount: '', notes: '',
    ...(cert || {}), issuedAt: inputDate(cert?.issuedAt), expiresAt: inputDate(cert?.expiresAt),
  }))
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const insurance = /Liability|Indemnity/.test(form.type)
  const needed = new Set(sub.compliance.checks.map((c) => c.type))

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const payload = { ...form, coverAmount: form.coverAmount === '' ? undefined : form.coverAmount }
      let certId = cert?._id
      if (cert) await api.put('/subcontractors/' + sub._id + '/certificates/' + cert._id, payload)
      else certId = (await api.post('/subcontractors/' + sub._id + '/certificates', payload)).certificateId
      if (file) await uploadFile(sub._id, file, { certificate: certId })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={(cert ? 'Edit' : 'Add') + ' certificate · ' + sub.name}>
      <form onSubmit={save} className="space-y-4">
        <Banner onDismiss={() => setError('')}>{error}</Banner>
        <Field label="Type" required>
          <select className="input" value={form.type} onChange={set('type')}>
            {Object.entries(cfg.certTypes).map(([k, label]) => <option key={k} value={k}>{label}{needed.has(k) ? ' *' : ''}</option>)}
          </select>
          <p className="mt-1 text-xs text-slate-400">* needed for this subcontractor’s trades</p>
        </Field>
        {form.type === 'other' && <Field label="Certificate name" required><input className="input" value={form.name} onChange={set('name')} required /></Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={insurance ? 'Insurer' : 'Issued by / scheme'}><input className="input" value={form.provider} onChange={set('provider')} /></Field>
          <Field label={insurance ? 'Policy number' : 'Registration / certificate no.'}><input className="input" value={form.reference} onChange={set('reference')} /></Field>
          {insurance && <Field label="Cover £"><input className="input" type="number" min="0" value={form.coverAmount ?? ''} onChange={set('coverAmount')} placeholder="e.g. 5000000" /></Field>}
          <Field label="Issued / start date"><input className="input" type="date" value={form.issuedAt} onChange={set('issuedAt')} /></Field>
          <Field label="Expiry / renewal date"><input className="input" type="date" value={form.expiresAt} onChange={set('expiresAt')} /></Field>
        </div>
        <Field label={cert?.file ? 'Replace file (optional)' : 'File (optional)'}>
          <input type="file" accept={FILE_ACCEPT} className="block text-sm" onChange={(e) => setFile(e.target.files[0] || null)} />
        </Field>
        <Field label="Notes"><textarea className="input" rows={2} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

// --- Jobs ------------------------------------------------------------------------------------------------

function Jobs({ sub, canEdit, onChanged }) {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState([])
  const [work, setWork] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const onJob = new Set(sub.jobs.map((j) => String(j._id)))

  useEffect(() => {
    const q = query.trim()
    if (!q) { setMatches([]); return undefined }
    let cancelled = false
    const t = setTimeout(() => {
      api.get('/installations' + qs({ q, limit: 8 })).then((r) => { if (!cancelled) setMatches(r.items || []) }).catch((err) => !cancelled && setError(err.message))
    }, 250)
    return () => { cancelled = true; clearTimeout(t) }
  }, [query])

  const assign = async (job, force) => {
    setBusy(job._id)
    setError('')
    try {
      await api.post('/subcontractors/' + sub._id + '/jobs' + (force ? '?force=1' : ''), { installationId: job._id, work })
      setQuery('')
      setWork('')
      onChanged()
    } catch (err) {
      if (err.status === 409 && err.data?.problems && !force && window.confirm(err.message + '\n\nPut them on ' + job.installNo + ' anyway? This is recorded.')) {
        setBusy('')
        return assign(job, true)
      }
      setError(err.message)
    } finally { setBusy('') }
  }
  const unassign = async (job) => {
    if (!window.confirm('Take ' + sub.name + ' off ' + job.installNo + '?')) return
    try { await api.del('/subcontractors/' + sub._id + '/jobs/' + job._id); onChanged() } catch (err) { setError(err.message) }
  }

  return (
    <div className="py-2">
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      {canEdit && (
        <div className="mb-4 rounded-lg bg-slate-50 p-3">
          <p className="text-sm font-medium text-slate-800 mb-2">Put {sub.name} on a job</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <SearchInput value={query} onChange={setQuery} placeholder="Find a job: number, client, postcode..." />
            <input className="input" value={work} onChange={(e) => setWork(e.target.value)} placeholder="Their work, e.g. Groundworks for cable run" maxLength={200} />
          </div>
          {matches.length > 0 && (
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {matches.map((j) => (
                <li key={j._id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-sm">{j.installNo} <span className="text-slate-500">· {j.client?.name} · {j.status}</span></span>
                  {onJob.has(String(j._id))
                    ? <span className="text-xs text-slate-400">Already on it</span>
                    : <button className="btn-secondary text-sm" disabled={busy === j._id} onClick={() => assign(j)}>Assign</button>}
                </li>
              ))}
            </ul>
          )}
          {sub.compliance.status === 'notCompliant' && <p className="mt-2 text-xs text-red-700">Not compliant: assigning asks for confirmation and is recorded.</p>}
        </div>
      )}
      <Table
        rows={sub.jobs}
        empty="Not on any jobs yet."
        columns={[
          { key: 'installNo', header: 'Job', render: (j) => <Link to={'/installations/' + j._id} className="font-medium text-brand-600 hover:underline">{j.installNo}</Link> },
          { key: 'client', header: 'Client' },
          { key: 'products', header: 'Installing', render: (j) => <ProductChips products={j.products} size="xs" /> },
          { key: 'work', header: 'Their work', render: (j) => j.work || '--' },
          ...(sub.jobs.some((j) => j.scaffolding) ? [{ key: 'scaffolding', header: 'Scaffolding', render: (j) => (j.scaffolding ? <ScaffoldBadge scaffolding={j.scaffolding} /> : '--') }] : []),
          { key: 'installDate', header: 'Date', render: (j) => (j.installDate ? shortDate(j.installDate) : '--') },
          { key: 'status', header: 'Status', render: (j) => <Badge>{j.status}</Badge> },
          ...(canEdit ? [{ key: 'actions', header: '', render: (j) => <button className="text-red-600 text-sm hover:underline" onClick={() => unassign(j)}>Take off job</button> }] : []),
        ]}
      />
    </div>
  )
}

// --- Files -------------------------------------------------------------------------------------------------

function Files({ sub, canEdit, onChanged }) {
  const [category, setCategory] = useState('Agreement')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const upload = async (list) => {
    setBusy(true)
    setError('')
    try { for (const f of list) await uploadFile(sub._id, f, { category }); onChanged() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const remove = async (f) => {
    if (!window.confirm('Remove ' + f.name + '?' + (f.certificate ? ' It is attached to a certificate.' : ''))) return
    try { await api.del('/subcontractor-files/' + f._id); onChanged() } catch (err) { setError(err.message) }
  }
  return (
    <div className="py-2">
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      {canEdit && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select className="input w-auto" value={category} onChange={(e) => setCategory(e.target.value)}>
            {['Agreement', 'RAMS', 'Price list', 'Insurance', 'Certificate', 'Other'].map((c) => <option key={c}>{c}</option>)}
          </select>
          <label className="btn-primary cursor-pointer">
            {busy ? 'Uploading...' : 'Upload files'}
            <input type="file" multiple accept={FILE_ACCEPT} className="sr-only" disabled={busy} onChange={(e) => { upload([...e.target.files]); e.target.value = '' }} />
          </label>
          <span className="text-xs text-slate-500">PDF, pictures, Word or Excel · up to 10 MB. Certificate files are added on the Certificates tab.</span>
        </div>
      )}
      {!sub.files?.length ? <p className="py-6 text-center text-sm text-slate-400">No files yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {sub.files.map((f) => (
            <li key={f._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="block text-sm text-slate-800 break-all">{f.name}</span>
                <span className="text-xs text-slate-500">{f.category} · {fileSize(f.size)} · {shortDate(f.createdAt)}{f.uploadedByName ? ' · ' + f.uploadedByName : ''}</span>
              </span>
              <span className="flex gap-3 text-sm">
                {VIEWABLE.has(f.contentType) && <button className="text-brand-600 hover:underline" onClick={() => openFile(f, true)}>View</button>}
                <button className="text-brand-600 hover:underline" onClick={() => openFile(f, false)}>Download</button>
                {canEdit && <button className="text-red-600 hover:underline" onClick={() => remove(f)}>Remove</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
