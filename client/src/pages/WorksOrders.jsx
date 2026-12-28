import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, qs, money, shortDate } from '../api'
import { useAuth } from '../auth'
import { ContactModal } from './Subcontractors'
import SignaturePad from '../components/SignaturePad'
import IssueAcceptance from '../components/IssueAcceptance'
import { PageHeader, Card, Table, Badge, SearchInput, Select, Field, Modal, Banner, Loading, useFetch } from '../components/ui'

// Jobs > Works Orders: the instruction sent to a subcontractor to do a job. An
// installation one is drafted when a quotation is accepted; a scaffolding one,
// for the scaffolder, is added from the job. Staff choose who it's for and the
// price, and emailing it (through Gmail) issues it. Each kind's form comes from
// the server (server/src/worksOrder.js, GET /works-orders/config).

const TONE = { Draft: 'amber', Issued: 'blue', Accepted: 'green', 'In Progress': 'violet', Completed: 'green', Hired: 'violet', 'Pending removal': 'amber', Removed: 'slate', Cancelled: 'red' }
// Scaffolding only, once accepted: the scaffold's hire (POST /works-orders/:id/hire).
const HIRE = ['Accepted', 'Hired', 'Pending removal', 'Removed']
// Installation only, once accepted: the subcontractor's work (POST /works-orders/:id/work).
const WORK = ['Accepted', 'In Progress', 'Completed']
const isAccepted = (status) => HIRE.includes(status) || WORK.includes(status)
const StatusBadge = ({ status }) => <Badge tone={TONE[status]}>{status}</Badge>
const TYPE_LABEL = { installation: 'Installation', scaffolding: 'Scaffolding' }
const TypeBadge = ({ type }) => <Badge tone={type === 'scaffolding' ? 'violet' : 'slate'}>{TYPE_LABEL[type] || 'Installation'}</Badge>

/**
 * Runs `check` every `seconds` while `on`, and as soon as this tab is looked at
 * again, so a works order signed elsewhere shows without reloading the page.
 * Hidden tabs don't ask.
 */
function useCheck(on, seconds, check) {
  const latest = useRef(check)
  useEffect(() => { latest.current = check })
  useEffect(() => {
    if (!on) return undefined
    const tick = () => { if (!document.hidden) latest.current() }
    const timer = setInterval(tick, seconds * 1000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [on, seconds])
}
const waiting = (items) => Boolean(items?.some((o) => o.status === 'Issued'))

/** format: 'docx' (Word) or 'pdf'. */
async function downloadDocument(order, format = 'docx') {
  const blob = await api.blob('/works-orders/' + order._id + '/document' + (format === 'pdf' ? '?format=pdf' : ''))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = (order.title || 'Works Order ' + order.displayNo) + '.' + format
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

// --- List ----------------------------------------------------------------------------------

export function WorksOrdersList() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('All')
  const [type, setType] = useState('All')
  const { data, loading, error, reload } = useFetch('/works-orders' + qs({ q, status, type }))
  useCheck(waiting(data?.items), 20, reload)
  return (
    <>
      <PageHeader title="Works Orders" subtitle="Installation works orders are drafted when a quotation is accepted; scaffolding ones are added from the job. Both are emailed to the subcontractor." />
      <Banner>{error}</Banner>
      <Card bodyClass="">
        <div className="flex flex-wrap gap-2 p-4 border-b border-slate-200">
          <SearchInput value={q} onChange={setQ} placeholder="Search number, subcontractor, client, site..." />
          <Select value={type} onChange={setType} options={[{ value: 'All', label: 'Any kind' }, ...Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))]} />
          <Select value={status} onChange={setStatus} options={[{ value: 'All', label: 'Any status' }, ...Object.keys(TONE)]} />
        </div>
        {loading && !data ? <Loading /> : (
          <Table
            rows={data?.items || []}
            empty="No works orders to show."
            onRowClick={(o) => navigate('/works-orders/' + o._id)}
            columns={[
              { key: 'displayNo', header: 'Works order', render: (o) => <span className="font-medium text-slate-900">{o.displayNo}</span> },
              { key: 'type', header: 'Kind', render: (o) => <TypeBadge type={o.type} /> },
              { key: 'client', header: 'Client', render: (o) => o.client?.name || '--' },
              { key: 'installation', header: 'Job', render: (o) => o.installation?.installNo || '--' },
              { key: 'subcontractorName', header: 'Subcontractor', render: (o) => o.subcontractorName || <span className="text-slate-400">Not chosen</span> },
              { key: 'startDate', header: 'Start / scaffold up', render: (o) => shortDate(o.startDate) },
              { key: 'price', header: 'Price (ex VAT)', render: (o) => (o.price ? money(Number(o.price)) : '--') },
              { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.status} /> },
            ]}
          />
        )}
      </Card>
    </>
  )
}

// --- On an installation ----------------------------------------------------------------------

/** The job's works orders, for the Installation page. */
export function WorksOrdersCard({ installationId }) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const { data, reload } = useFetch('/works-orders?installation=' + installationId)
  useCheck(waiting(data?.items), 20, reload)
  // type: installation (to the subcontractor doing the job) or scaffolding (to the scaffolder).
  const create = async (type) => {
    setBusy(type)
    try {
      const order = await api.post('/works-orders', { installationId, type })
      navigate('/works-orders/' + order._id)
    } catch (err) { setError(err.message); setBusy('') }
  }
  const items = data?.items || []
  return (
    <Card
      title="Works orders"
    >
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      {can('worksOrders', 'create') && (
        <div className="mb-3 flex flex-wrap gap-2">
          <button className="btn-secondary text-xs px-2.5 py-1" disabled={Boolean(busy)} onClick={() => create('installation')} title="A works order for the subcontractor doing the installation">
            {busy === 'installation' ? 'Creating...' : '+ Subcontractor works order'}
          </button>
          <button className="btn-secondary text-xs px-2.5 py-1" disabled={Boolean(busy)} onClick={() => create('scaffolding')} title="A works order for the scaffolder">
            {busy === 'scaffolding' ? 'Creating...' : '+ Scaffolding works order'}
          </button>
        </div>
      )}
      {!items.length ? <p className="text-sm text-slate-400">None for this job.</p> : (
        <ul className="space-y-2">
          {items.map((o) => (
            <li key={o._id} className="flex items-start justify-between gap-2 text-sm">
              <span className="min-w-0">
                <Link to={'/works-orders/' + o._id} className="font-medium text-brand-600 hover:underline">{o.displayNo}</Link>
                <span className="block text-xs text-slate-500">{TYPE_LABEL[o.type] || 'Installation'} · {o.subcontractorName || (o.type === 'scaffolding' ? 'No scaffolder yet' : 'No subcontractor yet')}</span>
              </span>
              <StatusBadge status={o.status} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// --- One works order ---------------------------------------------------------------------------

export function WorksOrderDetails() {
  const { id } = useParams()
  const config = useFetch('/works-orders/config')
  const { data, loading, error } = useFetch('/works-orders/' + id)
  if (error || config.error) return <Banner>{error || config.error}</Banner>
  if ((loading && !data) || !data || !config.data) return <Loading />
  return <WorksOrderPage key={id} initial={data} config={config.data} />
}

function WorksOrderPage({ initial, config }) {
  const { can, user } = useAuth()
  const navigate = useNavigate()
  const [order, setOrder] = useState(initial)
  const [edits, setEdits] = useState({}) // only what's been changed and not saved
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState('') // 'send' | 'accept' | 'sign' | 'inperson' | 'person' | 'supervisor'
  const [madeLink, setMadeLink] = useState(null) // { url, expiresAt } made on this visit: the server can't show it again
  const canEdit = can('worksOrders', 'update')
  const draft = order.status === 'Draft'
  const editing = canEdit && draft
  const scaffolding = order.type === 'scaffolding'
  const sections = (config.types?.[order.type] || config).sections
  const who = scaffolding ? 'Scaffolder' : 'Subcontractor'
  const subs = useFetch(editing && can('subcontractors') ? '/subcontractors?status=Active' + (scaffolding ? '&trade=scaffolding' : '') : null)
  const engineers = useFetch(editing && can('engineers') ? '/engineers?limit=200' : null)
  const dirty = Object.keys(edits).length > 0
  const path = '/works-orders/' + order._id

  // Waiting for the subcontractor: when they sign, the page updates by itself.
  const shown = useRef(order)
  useEffect(() => { shown.current = order }, [order])
  useCheck(order.status === 'Issued' && !busy, 10, async () => {
    const before = shown.current
    const now = await api.get(path).catch(() => null) // offline for a moment: try again next time
    // Nothing new, or something was done here meanwhile: leave the page as it is.
    if (!now || shown.current !== before || now.updatedAt === before.updatedAt) return
    setOrder(now)
    if (now.status === 'Issued') return
    setDialog('')
    setError('')
    setNotice(isAccepted(now.status) ? now.displayNo + ' has been signed by ' + now.acceptedName + ' and accepted.' : now.displayNo + ' is now ' + now.status.toLowerCase() + '.')
  })

  const run = async (name, fn, message = '') => {
    setBusy(name)
    setError('')
    setNotice('')
    try {
      const result = await fn()
      if (result?._id) setOrder(result)
      setNotice(message)
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally { setBusy('') }
  }
  const save = () => run('save', async () => {
    const saved = await api.put(path, { fields: edits })
    setEdits({})
    return saved
  }, 'Saved.')
  // Anything typed is saved first, so the document and email always match the page.
  const saveFirst = async () => !dirty || save()
  // { subcontractor } or { contact }: the server fills in their details.
  const pick = (choice) => run('save', async () => {
    const saved = await api.put(path, { fields: edits, ...choice })
    setEdits({})
    return saved
  })
  const fill = async () => { if (await saveFirst()) run('fill', () => api.post(path + '/fill'), 'Blanks filled in from the job.') }
  const download = async (format) => { if (await saveFirst()) run('download-' + format, () => downloadDocument(order, format)) }
  const openSend = async () => { if (await saveFirst()) setDialog('send') }
  const resetDesign = () => window.confirm('Replace what was typed in “System and products” with the system design?') &&
    run('design', async () => {
      const saved = await api.post(path + '/design')
      setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !order.design.edited.includes(k))))
      return saved
    }, 'Taken from the system design.')
  const revise = () => window.confirm('Change ' + order.displayNo + '? It goes back to a draft as the next revision, to be sent again.') &&
    run('revise', () => api.post(path + '/revise'))
  const cancel = () => window.confirm('Cancel ' + order.displayNo + '?' + (order.wasIssued ? ' The subcontractor isn’t told automatically.' : '')) &&
    run('cancel', () => api.post(path + '/cancel'))
  const turnOffLink = () => window.confirm('Turn off the signing link for ' + order.displayNo + '? Whoever has it can no longer open or sign it.') &&
    run('link', () => api.del(path + '/link'), 'Signing link turned off.')
  const remove = async () => {
    if (!window.confirm('Delete ' + order.displayNo + '? This cannot be undone.')) return
    if (await run('delete', () => api.del(path))) navigate('/works-orders')
  }

  const value = (key) => edits[key] ?? order.fields[key] ?? ''
  const set = (key, v) => setEdits((e) => ({ ...e, [key]: v }))
  const last = order.emails[order.emails.length - 1]
  const scope = {
    editing,
    value,
    set,
    // Who can be picked as technical supervisor.
    people: [
      { label: order.subcontractorName, names: order.contacts.map((c) => ({ name: c.name, role: c.role })) },
      {
        // Other companies with the "Technical supervisor" trade: their people, or the company if none are listed.
        label: 'Technical supervisors',
        names: (subs.data?.items || [])
          .filter((s) => s._id !== order.subcontractor && s.trades?.includes('technicalSupervisor'))
          .flatMap((s) => (s.contacts?.length ? s.contacts.map((c) => ({ name: c.name, role: s.name })) : [{ name: s.name }])),
      },
      { label: 'Watten Power engineers', names: (engineers.data?.items || []).map((e) => ({ name: e.name })) },
    ].filter((g) => g.names.length),
    addPerson: order.subcontractor && can('subcontractors', 'update') ? () => setDialog('supervisor') : null,
  }

  // Section 9. A draft can be signed for us before it's sent; once issued,
  // the subcontractor signs from the email link, or here, in person.
  const ours = order.signatures?.issued
  const theirs = order.signatures?.accepted
  const draftSigned = draft && ours && !ours.stale
  const mine = draftSigned && ours.userId === user?.id
  const button = (label, onClick, kind = 'btn-secondary') => <button key={label} type="button" className={kind + ' text-xs px-3 py-1.5'} onClick={onClick} disabled={Boolean(busy)}>{label}</button>
  const ourSide = draft
    ? {
        name: draftSigned ? ours.name : user?.name,
        at: draftSigned ? ours.at : null,
        signed: Boolean(draftSigned),
        note: draftSigned
          ? (mine ? 'Goes out with the works order when you send it. Changing any details clears it.' : 'Signed by ' + ours.name + '. If someone else sends it, they sign again.')
          : ours?.stale ? ours.name + ' signed, but the details have changed since. Sign again.'
            : 'Sign now, or when you send it.',
        action: editing && (
          <div className="flex flex-wrap gap-2">
            {button(draftSigned ? 'Sign again' : 'Sign', async () => { if (await saveFirst()) setDialog('sign') }, draftSigned ? 'btn-secondary' : 'btn-primary')}
            {ours && button('Remove signature', () => window.confirm('Remove the signature from ' + order.displayNo + '?') && run('sign', () => api.del(path + '/sign')))}
          </div>
        ),
      }
    : {
        name: order.issuedBy,
        at: ours?.at || order.issuedAt, // as in the Word file: when we signed
        signed: Boolean(ours),
        note: !ours && order.status !== 'Cancelled' ? 'Issued before e-signatures: not signed electronically.' : '',
      }
  const theirSide = {
    name: order.acceptedName,
    at: order.acceptedAt,
    signed: Boolean(theirs),
    note: theirs ? (theirs.witnessedBy ? 'Signed in person, with ' + theirs.witnessedBy + '.' : 'Signed online.')
      : isAccepted(order.status) ? 'Signed on paper (copy recorded by staff).'
        : order.status === 'Issued' ? (order.signLink ? 'Waiting for ' + (order.fields.contactName || order.subcontractorName) + ' to sign online. ' + (order.signLink.shared ? 'A link to share was made; it works until ' + shortDate(order.signLink.expiresAt) + '.' : 'The link was sent to ' + order.signLink.to + '.') : 'No signing link is open. Create one, or send it again.')
          : order.status === 'Draft' ? 'The subcontractor signs once it’s sent: online from a link, or here in person.' : '',
    action: canEdit && order.status === 'Issued' && (
      <div className="flex flex-wrap gap-2">
        {button('Sign in person', () => setDialog('inperson'), 'btn-primary')}
        {button('Record signed copy', () => setDialog('accept'))}
      </div>
    ),
  }

  return (
    <>
      <PageHeader title={order.title || 'Works Order ' + order.displayNo} subtitle={order.client?.name}>
        <Link to="/works-orders" className="btn-secondary">Back</Link>
        <button className="btn-secondary" onClick={() => download('pdf')} disabled={Boolean(busy)}>{busy === 'download-pdf' ? 'Making PDF...' : 'Download PDF'}</button>
        <button className="btn-secondary" onClick={() => download('docx')} disabled={Boolean(busy)}>{busy === 'download-docx' ? 'Preparing...' : 'Download Word file'}</button>
        {can('worksOrders', 'delete') && !order.wasIssued && <button className="btn-secondary text-red-600 hover:bg-red-50" onClick={remove} disabled={Boolean(busy)}>Delete</button>}
        {canEdit && !draft && order.status !== 'Cancelled' && (
          <>
            <button className="btn-secondary text-red-600 hover:bg-red-50" onClick={cancel} disabled={Boolean(busy)}>Cancel order</button>
            {['Issued', 'Accepted'].includes(order.status) && <button className="btn-secondary" onClick={revise} disabled={Boolean(busy)}>Revise</button>}
            <button className="btn-secondary" onClick={openSend} disabled={Boolean(busy)}>Send again</button>
          </>
        )}
        {canEdit && order.status === 'Issued' && <button className="btn-secondary" onClick={() => setDialog('accept')} disabled={Boolean(busy)}>Record signed copy</button>}
        {editing && dirty && <button className="btn-secondary" onClick={save} disabled={Boolean(busy)}>{busy === 'save' ? 'Saving...' : 'Save'}</button>}
        {editing && <button className="btn-secondary" onClick={async () => { if (await saveFirst()) setDialog('link') }} disabled={Boolean(busy)}>Create signing link</button>}
        {editing && <button className="btn-primary" onClick={openSend} disabled={Boolean(busy)}>Send by email</button>}
      </PageHeader>
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <Banner kind="success" onDismiss={() => setNotice('')}>{notice}</Banner>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {sections.map((section, i) => (
            <Card
              key={section.title}
              title={i + 1 + '. ' + section.title}
              action={i === 0 && editing && <button type="button" className="btn-secondary text-xs px-2.5 py-1" onClick={fill} disabled={Boolean(busy)}>Fill blanks from the job</button>}
            >
              {i === 0 && (
                <div className="mb-4 grid gap-4 sm:grid-cols-2">
                  <Field label="Works Order No."><input className="input" value={order.displayNo} disabled readOnly /></Field>
                  <Field label="Date issued">
                    <input className="input" value={order.dateIssued ? shortDate(order.dateIssued) : ''} placeholder={draft ? 'The date you sign it' : ''} disabled readOnly />
                  </Field>
                  {order.dateIssued && <p className="-mt-2 text-xs text-slate-500 sm:col-span-2">The date Watten Power signed it{draft ? ' (signed in section ' + (sections.length + 1) + ')' : ''}.</p>}
                </div>
              )}
              {i === 0 && (
                <div className="mb-4">
                  <Field label={who} required>
                    <select className="input" value={order.subcontractor || ''} onChange={(e) => pick({ subcontractor: e.target.value })} disabled={!subs.data || Boolean(busy)}>
                      <option value="">Not chosen</option>
                      {order.subcontractor && !subs.data?.items.some((s) => s._id === order.subcontractor) && <option value={order.subcontractor}>{order.subcontractorName}</option>}
                      {(subs.data?.items || []).map((s) => <option key={s._id} value={s._id}>{s.name}{s.compliance.status === 'notCompliant' ? ' (not compliant)' : ''}</option>)}
                    </select>
                  </Field>
                  {scaffolding && editing && subs.data && !subs.data.items.length && <p className="mt-1 text-xs text-slate-500">No active scaffolders yet. Add one under Operations &gt; Scaffolders.</p>}
                  {draft && order.compliance?.status === 'notCompliant' && <p className="mt-1 text-xs text-red-700">Not compliant: {order.compliance.problems.join('; ')}.</p>}
                  {editing && order.subcontractor && (
                    <div className="mt-4">
                      <Field label="Contact person there">
                        <div className="flex flex-wrap gap-2">
                          <select className="input min-w-0 flex-1" value={order.contact || ''} onChange={(e) => pick({ contact: e.target.value })} disabled={!order.contacts.length || Boolean(busy)}>
                            {!order.contacts.length && <option value="">No one added yet</option>}
                            {order.contacts.map((c) => <option key={c._id} value={c._id}>{c.name}{c.role ? ' · ' + c.role : ''}{c.email ? '' : ' (no email)'}</option>)}
                          </select>
                          {can('subcontractors', 'update') && <button type="button" className="btn-secondary" onClick={() => setDialog('person')} disabled={Boolean(busy)}>+ Add person</button>}
                        </div>
                      </Field>
                    </div>
                  )}
                </div>
              )}
              {section.items && order.design.applies && <DesignNote order={order} editing={editing} busy={Boolean(busy)} onReset={resetDesign} />}
              <SectionFields section={section} scope={scope} />
            </Card>
          ))}
          <Card title={sections.length + 1 + '. Issue and acceptance'}>
            <IssueAcceptance
              loadImage={(kind) => api.blob(path + '/signatures/' + kind)}
              issued={ourSide}
              accepted={theirSide}
            />
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Status" action={<StatusBadge status={order.status} />}>
            <dl className="space-y-2 text-sm">
              <Row label="Job">{order.installation && <Link to={'/installations/' + order.installation._id} className="text-brand-600 hover:underline">{order.installation.installNo}</Link>}</Row>
              <Row label="Quotation">{order.quotation && (can('quotations') ? <Link to={'/quotations/' + order.quotation._id} className="text-brand-600 hover:underline">{order.quotation.quoteNo}</Link> : order.quotation.quoteNo)}</Row>
              {/* The issue date is when we signed it (as on the document), else when it was sent. */}
              <Row label="Issued">{order.issuedAt && shortDate(order.signatures?.issued?.at || order.issuedAt) + ' by ' + order.issuedBy}</Row>
              <Row label="Accepted">{order.acceptedAt && shortDate(order.acceptedAt) + ' by ' + order.acceptedName}</Row>
            </dl>
            <Signatures order={order} />
            {draft && order.missing.length > 0 && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Needed before sending: {order.missing.join(', ')}.</p>}
            {order.design.outdated && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">The system design has changed since this was issued. Revise it to send the new details.</p>}
            {!draft && <p className="mt-3 text-xs text-slate-500">Details are locked.{['Issued', 'Accepted'].includes(order.status) ? ' Use Revise to change them.' : ''}</p>}
            {canEdit && !config.emailReady && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Gmail isn’t connected yet, so works orders can’t be sent from here. An admin can connect it on the server (see the README).</p>}
          </Card>
          {scaffolding && isAccepted(order.status) && (
            <HireCard order={order} canEdit={canEdit} busy={Boolean(busy)} onMove={(status) => setDialog('hire:' + status)} />
          )}
          {canEdit && ['Draft', 'Issued'].includes(order.status) && (
            <SigningLinkCard
              order={order}
              // Only while it's still the open link: not once it's replaced, turned off or revised.
              url={madeLink && order.signLink?.expiresAt === madeLink.expiresAt ? madeLink.url : ''}
              busy={Boolean(busy)}
              onCreate={async () => { if (await saveFirst()) setDialog('link') }}
              onTurnOff={turnOffLink}
            />
          )}
          {!scaffolding && isAccepted(order.status) && (
            <WorkCard order={order} canEdit={canEdit} busy={Boolean(busy)} onMove={(status) => setDialog('work:' + status)} />
          )}
          {last && (
            <Card title="Emails sent">
              <ul className="space-y-2 text-sm">
                {[...order.emails].reverse().map((e) => (
                  <li key={e.messageId || e.at}>
                    <span className="block break-all text-slate-800">{e.to}{e.cc ? ', cc ' + e.cc : ''}</span>
                    <span className="text-xs text-slate-500">{new Date(e.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · {e.by}{e.revision ? ' · rev ' + e.revision : ''}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      {dialog === 'send' && (
        <SendDialog order={order} ready={config.emailReady} onClose={() => setDialog('')}
          onUpdated={(updated, message) => { setOrder(updated); setDialog(''); setError(message) }}
          onSent={(sent, to) => { setOrder(sent); setDialog(''); setError(''); setNotice(sent.displayNo + ' sent to ' + to + '.') }} />
      )}
      {dialog === 'link' && (
        <LinkDialog order={order} onClose={() => setDialog('')} onCreated={(saved, link) => { setOrder(saved); setMadeLink(link); setError(''); setNotice('') }}
          onUpdated={(updated, message) => { setOrder(updated); setDialog(''); setError(message) }} />
      )}
      {dialog === 'supervisor' && (
        <ContactModal role="Technical supervisor" sub={{ _id: order.subcontractor, name: order.subcontractorName, contacts: order.contacts }} onClose={() => setDialog('')}
          onSaved={(sub) => {
            setDialog('')
            const supervisor = sub.contacts[sub.contacts.length - 1].name
            run('save', async () => {
              const saved = await api.put(path, { fields: { ...edits, supervisor } })
              setEdits({})
              return saved
            })
          }} />
      )}
      {dialog === 'person' && (
        <ContactModal sub={{ _id: order.subcontractor, name: order.subcontractorName, contacts: order.contacts }} onClose={() => setDialog('')}
          onSaved={(sub) => { setDialog(''); pick({ contact: sub.contacts[sub.contacts.length - 1]._id }) }} />
      )}
      {dialog === 'sign' && (
        <SignDialog order={order} onClose={() => setDialog('')}
          onSaved={(saved) => { setOrder(saved); setDialog(''); setNotice('Signed. Your signature goes out with ' + saved.displayNo + ' when you send it.') }} />
      )}
      {dialog === 'inperson' && (
        <InPersonDialog order={order} onClose={() => setDialog('')}
          onSaved={(saved) => { setOrder(saved); setDialog(''); setNotice(saved.displayNo + ' signed by ' + saved.acceptedName + ' and accepted.') }} />
      )}
      {dialog.startsWith('work:') && (
        <WorkDialog order={order} status={dialog.slice(5)} onClose={() => setDialog('')}
          onSaved={(saved) => { setOrder(saved); setDialog(''); setError(''); setNotice(saved.displayNo + ': ' + saved.status.toLowerCase() + '.') }} />
      )}
      {dialog.startsWith('hire:') && (
        <HireDialog order={order} status={dialog.slice(5)} emailReady={config.emailReady} onClose={() => setDialog('')}
          onSaved={(saved) => {
            setOrder(saved)
            setDialog('')
            setNotice(saved.displayNo + ': ' + saved.status.toLowerCase() + '.' + (saved.emailed ? ' Removal requested from ' + saved.emailed + '.' : ''))
            setError(saved.jobNote || '')
          }} />
      )}
      {dialog === 'accept' && (
        <AcceptDialog order={order} onClose={() => setDialog('')}
          onSaved={(saved) => { setOrder(saved); setDialog(''); setNotice('Acceptance recorded.') }} />
      )}
    </>
  )
}

const when = (d) => new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

/** Who has signed it, and whether the subcontractor's link is waiting. */
function Signatures({ order }) {
  if (order.status === 'Draft' || order.status === 'Cancelled') return null
  const { issued, accepted } = order.signatures || {}
  const mark = (ok) => <span className={'mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full ' + (ok ? 'bg-emerald-500' : 'bg-slate-300')} />
  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Signatures</p>
      <ul className="space-y-1.5 text-xs text-slate-700">
        <li className="flex gap-2">{mark(issued)}<span>{issued ? 'Watten Power: signed electronically by ' + issued.name + ', ' + when(issued.at) : 'Watten Power: not signed electronically'}</span></li>
        <li className="flex gap-2">{mark(isAccepted(order.status))}<span>
          {accepted ? order.subcontractorName + ': signed ' + (accepted.witnessedBy ? 'in person' : 'online') + ' by ' + accepted.name + ', ' + when(accepted.at)
            : isAccepted(order.status) ? order.subcontractorName + ': signed copy recorded by staff'
              : order.signLink ? 'Waiting for ' + order.subcontractorName + ' to sign online (' + (order.signLink.shared ? 'link made to share' : 'link sent to ' + order.signLink.to) + ', works until ' + shortDate(order.signLink.expiresAt) + ')'
                : order.subcontractorName + ': no signing link is open. Create one, send it again, or record a signed copy.'}
        </span></li>
      </ul>
    </div>
  )
}

const Row = ({ label, children }) => (
  <div className="flex justify-between gap-3">
    <dt className="text-slate-500 shrink-0">{label}</dt>
    <dd className="min-w-0 text-right text-slate-800 break-words">{children || '--'}</dd>
  </div>
)

/** Where "System and products" comes from, and how far the design has got. */
function DesignNote({ order, editing, busy, onReset }) {
  const { can } = useAuth()
  const { status, edited } = order.design
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
      <span>
        {order.status !== 'Draft' ? 'From the system design when this was sent.'
          : status === 'Not started' ? 'The system design hasn’t been started. These fill in from it once it has.'
            : 'Filled in from the system design' + (status === 'Designed' ? '.' : ', which isn’t finished yet.') + (edited.length ? ' Some details here were typed in and are kept.' : '')}
        {can('systemDesign') && order.installation && <> <Link to={'/system-design/' + order.installation._id} className="text-brand-600 hover:underline">Open system design</Link></>}
      </span>
      {editing && edited.length > 0 && status !== 'Not started' && <button type="button" className="btn-secondary text-xs px-2.5 py-1" disabled={busy} onClick={onReset}>Use system design</button>}
    </div>
  )
}

// --- The form ------------------------------------------------------------------------------------

function SectionFields({ section, scope }) {
  const ticks = section.fields.filter((f) => f.type === 'tick')
  const itemKeys = Object.keys(section.items || {}).flatMap((k) => [k + 'Model', k + 'Qty', k + 'By'])
  const byKey = Object.fromEntries(section.fields.map((f) => [f.key, f]))
  const rest = section.fields.filter((f) => f.type !== 'tick' && !itemKeys.includes(f.key))
  // Tick boxes, a row per group ("Elevations", "Scaffold type"...).
  const groups = Object.entries(ticks.reduce((g, f) => ({ ...g, [f.group || '']: [...(g[f.group || ''] || []), f] }), {}))
  return (
    <div className="space-y-4">
      {section.items && Object.entries(section.items).map(([k, label]) => (
        <fieldset key={k} className="grid gap-2 sm:grid-cols-[9rem,1fr,5rem,10rem] sm:items-center">
          <legend className="sr-only">{label}</legend>
          <span className="text-sm text-slate-700">{label}</span>
          {['Model', 'Qty', 'By'].map((part) => <Input key={part} field={byKey[k + part]} scope={scope} hint={label + ': ' + byKey[k + part].label} />)}
        </fieldset>
      ))}
      {groups.map(([group, fields]) => (
        <fieldset key={group}>
          <legend className="label">{group}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {fields.map((f) => (
              <label key={f.key} className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={scope.value(f.key) === 'yes'} disabled={!scope.editing} onChange={(e) => scope.set(f.key, e.target.checked ? 'yes' : '')} /> {f.label}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="grid gap-4 sm:grid-cols-2">
        {rest.map((f) => (f.people ? <PersonField key={f.key} field={f} scope={scope} /> : (
          <label key={f.key} className={'block ' + (f.type === 'textarea' ? 'sm:col-span-2' : '')}>
            <span className="label">{f.label}{f.required && <span className="text-red-500"> *</span>}</span>
            <Input field={f} scope={scope} />
          </label>
        )))}
      </div>
    </div>
  )
}

/** A name: picked from the subcontractor's people or our engineers, or typed in. */
function PersonField({ field, scope }) {
  const current = scope.value(field.key)
  const listed = scope.people.some((g) => g.names.some((p) => p.name === current))
  return (
    <div className="space-y-2">
      <label className="block">
        <span className="label">{field.label}</span>
        <Input field={field} scope={scope} />
      </label>
      {scope.editing && (
        <div className="flex flex-wrap gap-2">
          {scope.people.length > 0 && (
            <select className="input min-w-0 flex-1" aria-label={'Choose the ' + field.label.toLowerCase()} value={listed ? current : ''} onChange={(e) => scope.set(field.key, e.target.value)}>
              <option value="" disabled>Choose from the list...</option>
              {scope.people.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.names.map((p, i) => <option key={p.name + i} value={p.name}>{p.name}{p.role ? ' · ' + p.role : ''}</option>)}
                </optgroup>
              ))}
            </select>
          )}
          {scope.addPerson && <button type="button" className="btn-secondary" onClick={scope.addPerson}>+ Add person</button>}
        </div>
      )}
    </div>
  )
}

function Input({ field, scope, hint }) {
  const props = {
    className: 'input',
    value: scope.value(field.key),
    disabled: !scope.editing,
    onChange: (e) => scope.set(field.key, e.target.value),
    ...(hint ? { 'aria-label': hint, placeholder: field.label } : {}),
  }
  if (field.type === 'choice') {
    return (
      <select {...props}>
        <option value="">{hint ? field.label + '...' : 'Not set'}</option>
        {Object.entries(field.options).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
    )
  }
  if (field.type === 'textarea') return <textarea {...props} rows={3} maxLength={3000} />
  if (field.type === 'date') return <input {...props} type="date" />
  if (field.type === 'money') return <input {...props} type="number" min="0" step="0.01" />
  return (
    <>
      <input {...props} maxLength={200} list={field.suggestions ? 'wo-' + field.key : undefined} />
      {field.suggestions && <datalist id={'wo-' + field.key}>{field.suggestions.map((s) => <option key={s} value={s} />)}</datalist>}
    </>
  )
}

// --- Sending and acceptance ------------------------------------------------------------------------

function SendDialog({ order, ready, onClose, onUpdated, onSent }) {
  const { can, user } = useAuth()
  const [form, setForm] = useState({ cc: '', ...order.email })
  const first = order.status === 'Draft'
  // Already signed in section 9 by this user, on these details: no need to sign again.
  const ours = order.signatures?.issued
  const signedAlready = first && ours && !ours.stale && ours.userId === user?.id
  const [resign, setResign] = useState(false)
  const [signature, setSignature] = useState(null)
  const needSignature = first && (!signedAlready || resign)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const send = async (force) => {
    setBusy(true)
    setError('')
    try {
      onSent(await api.post('/works-orders/' + order._id + '/send' + (force ? '?force=1' : ''), { ...form, signature: needSignature ? signature : undefined }), form.to)
    } catch (err) {
      setBusy(false)
      if (err.data?.order) return onUpdated(err.data.order, err.message)
      if (err.data?.problems && !force && can('subcontractors', 'update') && window.confirm(err.message + '\n\nSend it to them anyway? This is recorded.')) return send(true)
      setError(err.message)
    }
  }
  const blocked = first && order.missing.length > 0
  return (
    <Modal open onClose={onClose} title={'Send ' + order.displayNo} width="max-w-2xl">
      <form onSubmit={(e) => { e.preventDefault(); send() }} className="space-y-4">
        <Banner>{error || (!ready && 'Gmail isn’t connected yet. An admin can connect it on the server (see the README).') || (blocked && 'Fill in before sending: ' + order.missing.join(', ') + '.')}</Banner>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="To" required><input className="input" type="email" required value={form.to} onChange={set('to')} /></Field>
          <Field label="Cc (separate with commas)"><input className="input" value={form.cc} onChange={set('cc')} /></Field>
        </div>
        <Field label="Subject" required><input className="input" required maxLength={200} value={form.subject} onChange={set('subject')} /></Field>
        <Field label="Message" required><textarea className="input" required rows={10} maxLength={5000} value={form.message} onChange={set('message')} /></Field>
        <p className="text-xs text-slate-500">
          Attached: {order.title || 'Works Order ' + order.displayNo}.docx{first || order.signatures?.issued ? ', signed by ' + (first ? 'you' : order.signatures.issued.name) : ''}. Replies go to your own email address.
          {!isAccepted(order.status) && (order.eSign
            ? ' A private link for them to review and sign it online is added to the end of the email' + (order.emails.length ? '; links in earlier emails stop working.' : '.')
            : ' There’s no link to sign online because the server doesn’t know the web app’s address (set APP_URL).')}
          {first ? ' Sending issues the works order and locks its details.' : ''}
        </p>
        {first && !needSignature && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            <span>Signed by you in section 9, {new Date(ours.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.</span>
            <button type="button" className="text-xs font-medium text-brand-600 hover:underline" onClick={() => setResign(true)}>Sign again</button>
          </div>
        )}
        {needSignature && (
          <fieldset className="rounded-lg border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Your signature, as {user?.name}, for Watten Power</legend>
            <SignaturePad name={user?.name || ''} onChange={setSignature} disabled={busy} />
            <p className="mt-2 text-xs text-slate-500">It’s printed in section 9 of the works order, with the date and time.</p>
          </fieldset>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button className="btn-primary" disabled={busy || !ready || blocked || (needSignature && !signature)}>{busy ? 'Sending...' : needSignature ? 'Sign and send' : 'Send'}</button>
        </div>
      </form>
    </Modal>
  )
}

/** Gmail's compose window with the signing link written in, to check and send from the user's own account. Nothing is attached: they can download it from the link. */
function gmailUrl(order, link) {
  const title = order.title || 'Works Order ' + order.displayNo
  const name = (order.fields.contactName || '').split(' ')[0]
  const body = 'Hello' + (name ? ' ' + name : '') + ',\n\nPlease review and sign ' + title + ' using this private link:\n\n' + link.url +
    '\n\nYou can read and download the works order there. The link is for you only and works until ' + shortDate(link.expiresAt) +
    '. If anything needs changing, please reply to this email instead of signing.\n\nKind regards,\n' + (order.issuedBy ? order.issuedBy + '\n' : '') + 'Watten Power'
  return 'https://mail.google.com/mail/?' + new URLSearchParams({ view: 'cm', fs: '1', to: order.email?.to || '', su: title + ' to sign – Watten Power', body })
}
const isLocal = (url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname)
const GmailButton = ({ order, link, className = '' }) => (
  <a className={'btn-secondary ' + className} href={gmailUrl(order, link)} target="_blank" rel="noopener noreferrer">Email in Gmail</a>
)

/** The subcontractor's signing link: the link itself if it was made on this visit, else where it stands. */
function SigningLinkCard({ order, url, busy, onCreate, onTurnOff }) {
  const [copied, setCopied] = useState('') // the link last copied
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(url)
    } catch { /* clipboard blocked: the link is still shown to copy by hand */ }
  }
  const open = order.signLink
  return (
    <Card title="Signing link">
      {url && (
        <div className="mb-3 space-y-2">
          <input className="input text-xs" readOnly aria-label="Signing link" value={url} onFocus={(e) => e.target.select()} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary text-xs px-3 py-1.5" onClick={copy}>{copied === url ? 'Copied' : 'Copy link'}</button>
            <GmailButton order={order} link={{ url, expiresAt: open.expiresAt }} className="text-xs px-3 py-1.5" />
          </div>
          {isLocal(url) && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">This link only opens on this computer. Set APP_URL to the web app’s public https address before sending it to anyone.</p>}
        </div>
      )}
      <p className="text-sm text-slate-600">
        {!open ? 'No link is open. Create one for ' + (order.subcontractorName || 'the subcontractor') + ' to review and sign online, and send it to them yourself.'
          : url ? 'Works until ' + shortDate(open.expiresAt) + '. Copy it before you leave this page.'
            : (open.shared ? 'A link is open' : 'A link was emailed to ' + open.to) + ', until ' + shortDate(open.expiresAt) + '. For security it can’t be shown again; a new one replaces it.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={(open ? 'btn-secondary' : 'btn-primary') + ' text-xs px-3 py-1.5'} disabled={busy} onClick={onCreate}>{open ? 'New link' : 'Create signing link'}</button>
        {open && <button type="button" className="btn-secondary text-xs px-3 py-1.5" disabled={busy} onClick={onTurnOff}>Turn off link</button>}
      </div>
    </Card>
  )
}

/** A private signing link to pass on ourselves. On a draft, making it issues the works order. It's shown once: the server keeps only its hash. */
function LinkDialog({ order, onClose, onCreated, onUpdated }) {
  const { can, user } = useAuth()
  const [first] = useState(order.status === 'Draft')
  const ours = order.signatures?.issued
  const needSignature = first && !(ours && !ours.stale && ours.userId === user?.id)
  const [signature, setSignature] = useState(null)
  const [link, setLink] = useState(null) // { url, expiresAt }
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const blocked = first && order.missing.length > 0
  const create = async (force) => {
    setBusy(true)
    setError('')
    try {
      const made = await api.post('/works-orders/' + order._id + '/link' + (force ? '?force=1' : ''), { signature: needSignature ? signature : undefined })
      const created = { url: made.url, expiresAt: made.expiresAt }
      setLink(created)
      onCreated(made.order, created)
      setBusy(false)
    } catch (err) {
      setBusy(false)
      if (err.data?.order) return onUpdated(err.data.order, err.message)
      if (err.data?.problems && !force && can('subcontractors', 'update') && window.confirm(err.message + '\n\nIssue it to them anyway? This is recorded.')) return create(true)
      setError(err.message)
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
    } catch { /* clipboard blocked: the link is still shown to copy by hand */ }
  }

  if (link) {
    const { protocol } = new URL(link.url)
    const local = isLocal(link.url)
    return (
      <Modal open onClose={onClose} title={'Signing link for ' + order.displayNo} width="max-w-xl">
        <div className="space-y-4">
          {local ? <Banner>This link only opens on this computer. For subcontractors to use it, set APP_URL on the server to the web app’s public https address, then make a new one.</Banner>
            : protocol !== 'https:' && <Banner>This link isn’t secure (http). Set APP_URL on the server to an https address before sharing it.</Banner>}
          <div className="flex gap-2">
            <input className="input min-w-0 flex-1" readOnly aria-label="Signing link" value={link.url} onFocus={(e) => e.target.select()} />
            <button type="button" className="btn-primary" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>
          <p className="text-sm text-slate-600">Copy it now: once you leave this works order it can’t be shown again, only replaced. Send it only to {order.fields.contactName || order.subcontractorName}, as anyone with the link can read and sign this works order. It opens nothing else, and works until {shortDate(link.expiresAt)}.</p>
          <div className="flex justify-end gap-2">
            <GmailButton order={order} link={link} />
            <button type="button" className="btn-secondary" onClick={onClose}>Done</button>
          </div>
        </div>
      </Modal>
    )
  }
  return (
    <Modal open onClose={onClose} title={'Create a signing link for ' + order.displayNo} width="max-w-xl">
      <form onSubmit={(e) => { e.preventDefault(); create() }} className="space-y-4">
        <Banner>{error || (blocked && 'Fill in first: ' + order.missing.join(', ') + '.')}</Banner>
        <p className="text-sm text-slate-600">A private link for {order.subcontractorName || 'the subcontractor'} to review and sign this works order without an account. You send it to them yourself; nothing is emailed.{first ? ' Creating it issues the works order and locks its details.' : ' Any earlier link stops working.'}</p>
        {needSignature && (
          <fieldset className="rounded-lg border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Your signature, as {user?.name}, for Watten Power</legend>
            <SignaturePad name={user?.name || ''} onChange={setSignature} disabled={busy} />
          </fieldset>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button className="btn-primary" disabled={busy || blocked || (needSignature && !signature)}>{busy ? 'Creating...' : needSignature ? 'Sign and create link' : 'Create link'}</button>
        </div>
      </form>
    </Modal>
  )
}

/** Watten Power signs a draft (section 9). It goes out with the works order when it's sent. */
function SignDialog({ order, onClose, onSaved }) {
  const { user } = useAuth()
  const [signature, setSignature] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try { onSaved(await api.post('/works-orders/' + order._id + '/sign', { signature })) } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={'Sign ' + order.displayNo + ' for Watten Power'} width="max-w-xl">
      <form onSubmit={save} className="space-y-4">
        <Banner>{error}</Banner>
        <p className="text-sm text-slate-600">
          You’re signing as <span className="font-medium text-slate-900">{user?.name}</span>. Your signature is printed in section 9 and goes out when you send the works order.
          If the details change before then, it’s cleared and you sign again.
        </p>
        <SignaturePad name={user?.name || ''} onChange={setSignature} disabled={busy} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button className="btn-primary" disabled={busy || !signature}>{busy ? 'Saving...' : 'Sign'}</button>
        </div>
      </form>
    </Modal>
  )
}

/** The subcontractor signs on this device, in front of us. That accepts it. */
function InPersonDialog({ order, onClose, onSaved }) {
  const { user } = useAuth()
  const [form, setForm] = useState({ name: order.fields.contactName || '', agree: false })
  const [signature, setSignature] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try { onSaved(await api.post('/works-orders/' + order._id + '/sign-in-person', { ...form, signature })) } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={'Sign to accept ' + order.displayNo} width="max-w-xl">
      <form onSubmit={save} className="space-y-4">
        <Banner>{error}</Banner>
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Hand this device to the person signing for {order.subcontractorName}. It’s recorded as signed in person, with {user?.name}.
        </p>
        <Field label="Full name of the person signing" required>
          <input className="input" required minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <SignaturePad name={form.name} onChange={setSignature} disabled={busy} />
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-1" checked={form.agree} onChange={(e) => setForm({ ...form, agree: e.target.checked })} />
          <span>I have read {order.title || 'Works Order ' + order.displayNo} and accept it on behalf of {order.subcontractorName}, and I agree to sign it electronically.</span>
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button className="btn-primary" disabled={busy || !signature || !form.agree || form.name.trim().length < 2}>{busy ? 'Signing...' : 'Sign and accept'}</button>
        </div>
      </form>
    </Modal>
  )
}

// --- Installation work, once accepted ---------------------------------------------------------------

const WORK_STEPS = [
  { status: 'In Progress', label: 'In progress', date: 'startedAt', action: 'Mark in progress', help: 'The subcontractor has started the works.' },
  { status: 'Completed', label: 'Completed', date: 'completedAt', action: 'Mark completed', help: 'The subcontractor has finished everything on this works order.' },
]

/** How far the subcontractor's work has got, with the next step and a way back. */
function WorkCard({ order, canEdit, busy, onMove }) {
  const at = WORK.indexOf(order.status) // 0 = accepted, not started
  const next = WORK_STEPS[at] // undefined once completed
  return (
    <Card title="Work progress" action={<StatusBadge status={order.status} />}>
      <ol className="space-y-2 text-sm">
        {WORK_STEPS.map((step, i) => {
          const done = i < at
          return (
            <li key={step.status} className="flex items-start gap-2">
              <span className={'mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full ' + (done ? 'bg-emerald-500' : 'bg-slate-300')} />
              <span className="min-w-0 flex-1">
                <span className={done ? 'text-slate-900' : 'text-slate-500'}>{i === 0 && at > 1 ? 'Started' : step.label}</span>
                {done && order.work?.[step.date] && <span className="text-slate-500"> · {shortDate(order.work[step.date])}</span>}
              </span>
            </li>
          )
        })}
      </ol>
      {canEdit && (
        <div className="mt-3 flex flex-wrap gap-2">
          {next && <button type="button" className="btn-primary text-xs px-3 py-1.5" disabled={busy} onClick={() => onMove(next.status)}>{next.action}</button>}
          {at > 0 && <button type="button" className="btn-secondary text-xs px-3 py-1.5" disabled={busy} onClick={() => onMove(WORK[at - 1])}>Undo: back to {WORK[at - 1].toLowerCase()}</button>}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">This is the works order only. The job’s own progress is updated on the installation.</p>
    </Card>
  )
}

function WorkDialog({ order, status, onClose, onSaved }) {
  const today = new Date().toISOString().slice(0, 10)
  const step = WORK_STEPS.find((s) => s.status === status)
  const back = WORK.indexOf(status) < WORK.indexOf(order.status)
  const [date, setDate] = useState(today)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try { onSaved(await api.post('/works-orders/' + order._id + '/work', { status, ...(back ? {} : { date }) })) } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={(back ? 'Back to ' + status.toLowerCase() : step.action) + ' – ' + order.displayNo}>
      <form onSubmit={save} className="space-y-4">
        <Banner>{error}</Banner>
        <p className="text-sm text-slate-600">{back ? 'This undoes the last stage and clears its date.' : step.help}</p>
        {!back && <Field label={status === 'Completed' ? 'Date completed' : 'Date started'} required><input className="input" type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} /></Field>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : back ? 'Go back' : step.action}</button>
        </div>
      </form>
    </Modal>
  )
}

// --- Scaffolding hire --------------------------------------------------------------------------------

const HIRE_STEPS = [
  { status: 'Hired', label: 'On hire', date: 'hiredAt', action: 'Mark on hire', help: 'The scaffold is up and handed over.' },
  { status: 'Pending removal', label: 'Removal requested', date: 'removalRequestedAt', action: 'Request removal', help: 'We’ve asked for it to be struck (clause 9: within 3 working days).' },
  { status: 'Removed', label: 'Removed', date: 'removedAt', action: 'Mark removed', help: 'Struck, and the site left clear.' },
]

/** Where the scaffold's hire has got to, with the next step and a way back. */
function HireCard({ order, canEdit, busy, onMove }) {
  const at = HIRE.indexOf(order.status) // 0 = accepted, not up yet
  const next = HIRE_STEPS[at] // undefined once removed
  const weeks = order.hire?.hiredAt && Math.max(1, Math.ceil(((order.hire.removedAt ? new Date(order.hire.removedAt) : new Date()) - new Date(order.hire.hiredAt)) / (7 * 86400000)))
  return (
    <Card title="Scaffold hire" action={<StatusBadge status={order.status} />}>
      <ol className="space-y-2 text-sm">
        {HIRE_STEPS.map((step, i) => {
          const done = i < at
          return (
            <li key={step.status} className="flex items-start gap-2">
              <span className={'mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full ' + (done ? 'bg-emerald-500' : 'bg-slate-300')} />
              <span className="min-w-0 flex-1">
                <span className={done ? 'text-slate-900' : 'text-slate-500'}>{step.label}</span>
                {done && order.hire?.[step.date] && <span className="text-slate-500"> · {shortDate(order.hire[step.date])}</span>}
              </span>
            </li>
          )
        })}
      </ol>
      {weeks && <p className="mt-3 text-xs text-slate-500">{order.status === 'Removed' ? 'On hire for' : 'On hire so far:'} {weeks} week{weeks === 1 ? '' : 's'}{order.fields.hireWeeks ? ' (agreed ' + order.fields.hireWeeks + ')' : ''}.</p>}
      {canEdit && (
        <div className="mt-3 flex flex-wrap gap-2">
          {next && <button type="button" className="btn-primary text-xs px-3 py-1.5" disabled={busy} onClick={() => onMove(next.status)}>{next.action}</button>}
          {at > 0 && <button type="button" className="btn-secondary text-xs px-3 py-1.5" disabled={busy} onClick={() => onMove(HIRE[at - 1])}>Undo: back to {HIRE[at - 1] === 'Accepted' ? 'accepted' : HIRE_STEPS[at - 2].label.toLowerCase()}</button>}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">The job’s scaffolding follows: on hire = up, removed = removed.</p>
    </Card>
  )
}

function HireDialog({ order, status, emailReady, onClose, onSaved }) {
  const today = new Date().toISOString().slice(0, 10)
  const step = HIRE_STEPS.find((s) => s.status === status)
  const back = HIRE.indexOf(status) < HIRE.indexOf(order.status)
  const removal = status === 'Pending removal' && !back
  const [form, setForm] = useState({ date: today, email: removal && emailReady })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try { onSaved(await api.post('/works-orders/' + order._id + '/hire', { status, date: form.date, email: removal && form.email })) } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={(back ? 'Back to ' + (step?.label.toLowerCase() || 'accepted') : step.action) + ' – ' + order.displayNo}>
      <form onSubmit={save} className="space-y-4">
        <Banner>{error}</Banner>
        <p className="text-sm text-slate-600">{back ? 'This undoes the later stages and clears their dates.' : step.help}</p>
        {!back && <Field label="Date" required><input className="input" type="date" required max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>}
        {removal && (
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-1" checked={form.email} disabled={!emailReady} onChange={(e) => setForm({ ...form, email: e.target.checked })} />
            <span>Email {order.fields.contactName || order.subcontractorName} asking for it to be dismantled and removed{emailReady ? '' : ' (Gmail isn’t connected)'}.</span>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : back ? 'Go back' : step.action}</button>
        </div>
      </form>
    </Modal>
  )
}

function AcceptDialog({ order, onClose, onSaved }) {
  const today = new Date().toISOString().slice(0, 10)
  const [form, setForm] = useState({ name: order.fields.contactName || '', date: today })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try { onSaved(await api.post('/works-orders/' + order._id + '/accept', form)) } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={'Acceptance of ' + order.displayNo}>
      <form onSubmit={save} className="space-y-4">
        <Banner>{error}</Banner>
        <p className="text-sm text-slate-600">For a works order {order.subcontractorName} signed on paper and returned. If they sign online, it’s accepted by itself.{order.signLink ? ' Recording it here closes their signing link.' : ''}</p>
        <Field label="Signed by" required><input className="input" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Date signed" required><input className="input" type="date" required max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Record acceptance'}</button>
        </div>
      </form>
    </Modal>
  )
}
