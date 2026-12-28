import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../api'
import { Card, Banner, Field, Loading, BrandLogo } from '../components/ui'
import SignaturePad from '../components/SignaturePad'
import IssueAcceptance from '../components/IssueAcceptance'

// A subcontractor reviewing and signing a works order, from the private link in
// its email. No account needed: the link is the key
// (server/src/routes/publicWorksOrders.js). Signing accepts the works order.

const when = (d) => new Date(d).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })

export default function SignWorksOrder() {
  const { token } = useParams()
  const path = '/public/works-orders/' + encodeURIComponent(token)
  const [order, setOrder] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState({ name: '', agree: false })
  const [signature, setSignature] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [thanks, setThanks] = useState(false) // just signed: the thank you page

  useEffect(() => {
    api.public.get(path).then((o) => {
      setOrder(o)
      setForm((f) => ({ ...f, name: f.name || o.contactName }))
    }).catch((err) => setLoadError(err.message))
  }, [path])

  const [downloadError, setDownloadError] = useState('')
  const download = async () => {
    setBusy('download')
    setDownloadError('')
    try {
      const blob = await api.public.blob(path + '/document')
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = (order.title || 'Works Order ' + order.displayNo) + '.pdf'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    } catch (err) { setDownloadError(err.message) } finally { setBusy('') }
  }

  const sign = async (e) => {
    e.preventDefault()
    setBusy('sign')
    setError('')
    try {
      setOrder(await api.public.post(path + '/sign', { name: form.name, signature, agree: form.agree }))
      setThanks(true)
      window.scrollTo(0, 0)
    } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 sm:py-10">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6"><BrandLogo className="w-52 max-w-full" /></div>
        {loadError ? (
          <Card title="Works order">
            <p className="py-6 text-center text-sm text-slate-600">{loadError}</p>
          </Card>
        ) : !order ? <Loading /> : thanks ? (
          <Card>
            <div className="px-2 py-8 text-center sm:py-12" role="status">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>
              </span>
              <h1 className="mt-5 text-2xl font-semibold text-slate-900">Thank you, {order.accepted.name}</h1>
              <p className="mx-auto mt-3 max-w-md text-slate-600">{order.title || 'Works Order ' + order.displayNo} is signed and accepted on behalf of {order.subcontractorName}. Watten Power can see it’s been signed, so there’s nothing more to do.</p>
              <p className="mt-2 text-sm text-slate-500">Signed on {when(order.accepted.at)}.</p>
              <p className="mt-6 text-sm text-slate-600">{order.copyEmailed ? 'A signed copy is on its way by email. You can also download it here.' : 'Please download a copy for your records.'}</p>
              {downloadError && <div className="mt-4 text-left"><Banner onDismiss={() => setDownloadError('')}>{downloadError}</Banner></div>}
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button type="button" className="btn-primary" onClick={download} disabled={Boolean(busy)}>{busy === 'download' ? 'Making PDF...' : 'Download signed PDF'}</button>
                <button type="button" className="btn-secondary" onClick={() => { setThanks(false); window.scrollTo(0, 0) }}>View works order</button>
              </div>
            </div>
          </Card>
        ) : (
          <div className="space-y-4">
            <Card title={order.title || 'Works Order ' + order.displayNo} action={
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary text-xs px-2.5 py-1" onClick={download} disabled={Boolean(busy)}>{busy === 'download' ? 'Making PDF...' : 'Download PDF'}</button>
              </div>
            }>
              {downloadError && <div className="mb-3"><Banner onDismiss={() => setDownloadError('')}>{downloadError}</Banner></div>}
              {order.accepted ? (
                <div className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                  <p className="font-semibold">This works order has been signed and accepted.</p>
                  <p className="mt-1">Signed by {order.accepted.name} on {when(order.accepted.at)}.</p>
                </div>
              ) : (
                <p className="text-sm text-slate-600">
                  Watten Power has issued this works order to <span className="font-medium text-slate-900">{order.subcontractorName}</span>
                  {order.issuedBy ? <> (issued by {order.issuedBy}{order.issuedAt ? ', ' + when(order.issuedAt) : ''}{order.issuerSigned ? ', signed electronically' : ''})</> : null}.
                  {' '}Please read it, then sign at the bottom to accept the works. If anything is wrong, don’t sign: contact Watten Power instead.
                </p>
              )}
            </Card>

            {order.sections.map((section) => (
              <Card key={section.title} title={section.title}>
                <dl className="divide-y divide-slate-100 text-sm">
                  {section.rows.map((r) => (
                    <div key={r.label} className="grid gap-1 py-2 sm:grid-cols-3 sm:gap-4">
                      <dt className="text-slate-500">{r.label}</dt>
                      <dd className="whitespace-pre-line break-words text-slate-900 sm:col-span-2">{r.value}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            ))}

            <Card title={order.issue.section + '. Issue and acceptance'}>
              <IssueAcceptance
                loadImage={(kind) => api.public.blob(path + '/signatures/' + kind)}
                issued={{ name: order.issue.issuedName, at: order.issue.issuedAt, signed: order.issue.issuedSigned }}
                accepted={{
                  name: order.issue.acceptedName,
                  at: order.issue.acceptedAt,
                  signed: order.issue.acceptedSigned,
                  note: order.accepted ? 'Signed on paper.' : 'Sign below to accept.',
                }}
              />
            </Card>

            {!order.accepted && (
              <Card title="Sign to accept">
                <form onSubmit={sign} className="space-y-4">
                  <Banner>{error}</Banner>
                  <Field label="Your full name" required>
                    <input className="input" required minLength={2} maxLength={120} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </Field>
                  <div>
                    <p className="mb-1.5 text-sm font-medium text-slate-700">Your signature</p>
                    <SignaturePad name={form.name} onChange={setSignature} disabled={busy === 'sign'} />
                  </div>
                  <label className="flex items-start gap-2 text-sm text-slate-700">
                    <input type="checkbox" className="mt-1" checked={form.agree} onChange={(e) => setForm({ ...form, agree: e.target.checked })} />
                    <span>I have read {order.title || 'Works Order ' + order.displayNo} and accept it on behalf of {order.subcontractorName}, and I agree to sign it electronically.</span>
                  </label>
                  <p className="text-xs text-slate-500">
                    Your name, signature, the date and time, and your IP address are recorded with the works order. You can download a signed copy afterwards.
                    {order.expiresAt ? ' This link works until ' + new Date(order.expiresAt).toLocaleDateString('en-GB', { dateStyle: 'long' }) + '.' : ''}
                  </p>
                  <div className="flex justify-end">
                    <button className="btn-primary" disabled={Boolean(busy) || !signature || !form.agree || form.name.trim().length < 2}>{busy === 'sign' ? 'Signing...' : 'Sign and accept'}</button>
                  </div>
                </form>
              </Card>
            )}
            {order.accepted && error && <Banner>{error}</Banner>}
          </div>
        )}
      </div>
    </div>
  )
}
