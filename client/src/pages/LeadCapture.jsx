import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, qs, shortDate } from '../api'
import {
  PageHeader, Card, Table, Badge, SearchInput, Select, Pagination, Field, Banner, Loading, useFetch, BrandLogo,
} from '../components/ui'
import { useAuth } from '../auth'
import LocationPicker from '../components/LocationPicker'
import { useProcesses, ProductPicker, ProductChips, productLabel } from '../processes'
import { SCHEMES, OPTIONS } from '../leads/ozevScreening'
import { SOLAR_OPTIONS } from '../leads/solarScreening'
import { JourneyStrip } from '../leads/LeadJourney'

// Screen 5: Website Lead Capture.
// This is the "Website (Lead Capture)" node on the workflow -- it posts to a
// public endpoint, so a prospective customer can use it without an account.
export default function LeadCapture() {
  const [form, setForm] = useState({
    fullName: '', email: '', phone: '', address: '', postcode: '', location: null,
    leadType: 'Installation Enquiry', preferredContactMethod: 'Email', message: '', products: [],
  })
  // The product list comes from the server; this page is outside the signed-in app.
  useProcesses()
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.public.post('/public/leads', { ...form, location: form.location || undefined })
      setDone(true)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4">
      <div className="max-w-3xl mx-auto">
        <div className="mb-6">
          <BrandLogo className="w-60 max-w-full" />
        </div>

        <Card title="New Lead Capture" action={<span className="text-xs text-slate-400">Source: Website</span>}>
          {done ? (
            <div className="py-10 text-center">
              <p className="text-lg font-semibold text-slate-900">Thanks, we have your enquiry.</p>
              <p className="text-sm text-slate-500 mt-2">
                Our sales team will be in touch by {form.preferredContactMethod.toLowerCase()} to arrange your survey.
              </p>
              <button className="btn-secondary mt-6" onClick={() => { setDone(false); setForm({ ...form, fullName: '', email: '', phone: '', message: '' }) }}>
                Submit another enquiry
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <Banner onDismiss={() => setError('')}>{error}</Banner>

              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Full Name" required>
                  <input className="input" placeholder="Enter full name" value={form.fullName} onChange={set('fullName')} required />
                </Field>
                <Field label="Email" required>
                  <input className="input" type="email" placeholder="Enter email" value={form.email} onChange={set('email')} required />
                </Field>
                <Field label="Phone" required>
                  <input className="input" placeholder="Enter phone" value={form.phone} onChange={set('phone')} required />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="What are you interested in?">
                    <ProductPicker value={form.products} onChange={(products) => setForm((f) => ({ ...f, products }))} allowEmpty />
                    <p className="mt-1.5 text-xs text-slate-400">Pick any that apply, or leave blank if you're not sure yet.</p>
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Where is the installation? (optional)">
                    <LocationPicker value={form} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} height={240} />
                  </Field>
                </div>
                <Field label="Address">
                  <input className="input" placeholder="Enter address" value={form.address} onChange={set('address')} />
                </Field>
                <Field label="Postcode">
                  <input className="input" placeholder="Enter postcode" value={form.postcode} onChange={set('postcode')} />
                </Field>
                <Field label="Lead Type">
                  <select className="input" value={form.leadType} onChange={set('leadType')}>
                    <option>Installation Enquiry</option>
                    <option>Survey Request</option>
                    <option>Support Request</option>
                    <option>General Enquiry</option>
                  </select>
                </Field>
                <Field label="Preferred Contact Method">
                  <select className="input" value={form.preferredContactMethod} onChange={set('preferredContactMethod')}>
                    <option>Email</option>
                    <option>Phone</option>
                    <option>SMS</option>
                  </select>
                </Field>
                <Field label="Message / Requirements">
                  <textarea className="input h-[42px] min-h-[42px]" rows="1" placeholder="Enter message..." value={form.message} onChange={set('message')} />
                </Field>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Link to="/login" className="btn-secondary">Cancel</Link>
                <button className="btn-primary" disabled={busy}>{busy ? 'Submitting...' : 'Submit Lead'}</button>
              </div>
            </form>
          )}
        </Card>

        <p className="mt-4 text-center text-xs text-slate-400">
          Staff member? <Link to="/login" className="text-brand-600 hover:underline">Sign in to the platform</Link>
        </p>
      </div>
    </div>
  )
}

// The staff-side view of everything the website form has captured.
export function LeadsList() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('All')
  const [product, setProduct] = useState('All')
  const [mine, setMine] = useState(() => { try { return localStorage.getItem('wp.myLeads') === '1' } catch { return false } })
  const chooseMine = (value) => { setMine(value); setPage(1); try { localStorage.setItem('wp.myLeads', value ? '1' : '0') } catch { /* ignore */ } }
  const [page, setPage] = useState(1)
  const [error, setError] = useState('')
  const { data, loading, reload } = useFetch('/leads' + qs({ q: search, status, products: product, page, mine: mine ? '1' : '' }))
  // Where each lead's work has got (lead -> client -> quote -> job -> completed).
  const ids = (data?.items || []).map((r) => r._id).join(',')
  const progress = useFetch(ids ? '/leads/progress' + qs({ ids }) : null, [data])
  // Unconverted leads that look like an existing client.
  const clientMatches = useFetch(ids && can('clients') ? '/leads/client-matches' + qs({ ids }) : null, [data])
  const { can } = useAuth()
  const navigate = useNavigate()
  // Converting updates the lead and creates a client.
  const canConvert = can('leads', 'update') && can('clients', 'create')

  // Sending to Easy-PV creates a lead there and marks this one as sent.
  const canSendToEasyPv = can('easyPv', 'create') && can('leads', 'update')
  const [notice, setNotice] = useState('')
  const sendToEasyPv = async (lead) => {
    try {
      await api.post('/easy-pv/from-lead/' + lead._id)
      setNotice(lead.fullName + ' was sent to Easy-PV.')
      reload()
    } catch (err) { setError(err.message) }
  }

  const remove = async (lead) => {
    if (!window.confirm('Delete the lead ' + lead.fullName + '? This cannot be undone.'
      + (lead.convertedClient ? ' The client made from it, and their quotes and jobs, are kept.' : ''))) return
    try {
      await api.del('/leads/' + lead._id)
      setNotice(lead.fullName + ' was deleted.')
      reload()
    } catch (err) { setError(err.message) }
  }

  // Converting checks for an existing client first (server answers 409 with the matches).
  const convert = async (lead) => {
    try {
      await api.post('/leads/' + lead._id + '/convert')
      setNotice(lead.fullName + ' is now a client.')
      reload()
    } catch (err) {
      const best = err.status === 409 && err.data?.matches?.[0]
      if (!best) { setError(err.message); return }
      try {
        if (window.confirm(err.message + '\n\nLink this lead to ' + best.client.name + ' instead of creating a new client?')) {
          await api.post('/leads/' + lead._id + '/link-client', { clientId: best.client._id })
          setNotice(lead.fullName + ' was linked to existing client ' + best.client.name + '.')
        } else if (window.confirm('Create a new client for ' + lead.fullName + ' anyway?')) {
          await api.post('/leads/' + lead._id + '/convert?force=1')
          setNotice(lead.fullName + ' is now a client.')
        } else return
        reload()
      } catch (err2) { setError(err2.message) }
    }
  }

  const columns = [
    {
      key: 'fullName', header: 'Name', render: (r) => {
        const m = clientMatches.data?.[r._id]
        return (
          <span>
            <span className="font-medium text-slate-900">{r.fullName}</span>
            {m && (
              <span className={'mt-0.5 block text-xs ' + (m.strength === 'strong' ? 'text-amber-700' : 'text-slate-500')} title={'Same ' + m.matchedOn.join(' and ')}>
                {m.strength === 'strong' ? 'Existing client: ' : 'Possibly client: '}{m.client.name}
              </span>
            )}
          </span>
        )
      },
    },
    { key: 'email', header: 'Email' },
    { key: 'phone', header: 'Phone' },
    { key: 'products', header: 'Interested in', render: (r) => <ProductChips products={r.products} size="xs" emptyLabel="Not sure" /> },
    { key: 'source', header: 'Source', render: (r) => r.source || '--' },
    {
      key: 'screening', header: 'Screening', render: (r) => (r.screening?.scheme || r.solar?.outcome
        ? (
          <span className="text-xs">
            {r.screening?.scheme && (
              <span className="block">
                <span className="text-slate-700">EV: {SCHEMES[r.screening.scheme]?.short}</span>
                {r.screening.outcome && <span className="text-slate-500"> · {OPTIONS.outcome[r.screening.outcome]}</span>}
                {r.ozev?.stage && <span className="text-slate-400"> · {r.ozev.stage}</span>}
              </span>
            )}
            {r.solar?.outcome && (
              <span className="block">
                <span className="text-slate-700">Solar/battery: {SOLAR_OPTIONS.outcome[r.solar.outcome]}</span>
                {r.solar.estimatedKwp ? <span className="text-slate-500"> · ~{r.solar.estimatedKwp} kWp</span> : null}
                {r.solar.stage && <span className="text-slate-400"> · {r.solar.stage}</span>}
              </span>
            )}
          </span>
        )
        : <span className="text-xs text-slate-400">Not screened</span>),
    },
    { key: 'createdAt', header: 'Received', render: (r) => shortDate(r.createdAt) },
    { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
    {
      key: 'progress', header: 'Work progress', render: (r) => {
        const p = progress.data?.[r._id]
        if (!p) return <span className="text-xs text-slate-400">--</span>
        return (
          <span className="block min-w-[150px]">
            <JourneyStrip journey={p.journey} stage={p.stage} lost={p.lost} small />
            <span className={'mt-1 block text-xs ' + (p.lost ? 'text-red-600' : p.hold ? 'text-amber-700' : 'text-slate-600')}>
              {p.label}{p.percent != null && p.stage === 4 ? ' · ' + p.percent + '%' : ''}
            </span>
          </span>
        )
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <span className="flex flex-wrap gap-3" onClick={(e) => e.stopPropagation()}>
          <Link to={'/leads/' + r._id} className="text-brand-600 text-sm hover:underline">{r.screening?.scheme || r.solar?.outcome ? 'Open' : 'Screen'}</Link>
          {r.convertedClient
            ? <span className="text-xs text-slate-400">Converted</span>
            : canConvert
              ? <button className="text-brand-600 text-sm hover:underline" onClick={() => convert(r)}>Convert to client</button>
              : <span className="text-xs text-slate-400">Not converted</span>}
          {r.easyPvLeadId
            ? <span className="text-xs text-slate-400">In Easy-PV</span>
            : canSendToEasyPv && <button className="text-brand-600 text-sm hover:underline" onClick={() => sendToEasyPv(r)}>Send to Easy-PV</button>}
          {can('leads', 'delete') && <button className="text-red-600 text-sm hover:underline" onClick={() => remove(r)}>Delete</button>}
        </span>
      ),
    },
  ]

  return (
    <>
      <PageHeader title="Leads" subtitle="Website enquiries, and phone, email and referral leads with EV screening">
        <Link to="/lead-capture" className="btn-secondary">Open public form</Link>
        {can('leads', 'create') && <Link to="/leads/new?products=solar,battery" className="btn-secondary">+ Solar / battery lead</Link>}
        {can('leads', 'create') && <Link to="/leads/new" className="btn-primary">+ EV lead</Link>}
      </PageHeader>

      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <Banner kind="success" onDismiss={() => setNotice('')}>{notice}</Banner>

      <Card bodyClass="">
        <div className="flex flex-wrap gap-2 p-4 border-b border-slate-200">
          <span className="flex rounded-lg border border-slate-200 p-0.5">
            {[[false, 'Everyone'], [true, 'My leads']].map(([value, label]) => (
              <button key={label} type="button" onClick={() => chooseMine(value)}
                className={'rounded-md px-3 py-1 text-sm ' + (mine === value ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50')}>
                {label}
              </button>
            ))}
          </span>
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Search leads..." />
          <Select value={status} onChange={setStatus} options={['All', 'New', 'Contacted', 'Survey Booked', 'Quoted', 'Closed']} />
          <Select
            value={product}
            onChange={(v) => { setProduct(v); setPage(1) }}
            options={[{ value: 'All', label: 'All interests' }, ...['ev', 'solar', 'battery'].map((k) => ({ value: k, label: productLabel(k) }))]}
          />
        </div>
        {loading ? <Loading /> : (
          <>
            <Table columns={columns} rows={data?.items || []} empty="No leads yet." onRowClick={(r) => navigate('/leads/' + r._id)} />
            <Pagination page={data?.page} pages={data?.pages} total={data?.total} onChange={setPage} />
          </>
        )}
      </Card>
    </>
  )
}
