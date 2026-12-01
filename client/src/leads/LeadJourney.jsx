import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, money, shortDate } from '../api'
import { Card, Badge, Banner, useFetch } from '../components/ui'
import { useAuth } from '../auth'
import { ProductChips } from '../processes'
import { MatchRow } from './ClientCheck'

// Where the work from a lead has got (server: leadProgress.js), so the person
// who raised or looks after the lead can follow it through to the finished job:
// Lead -> Client -> Quote -> Accepted -> Installation -> Completed.

/** The six-stage strip; `stage` is the index reached. Small for list rows. */
export function JourneyStrip({ journey, stage, lost, small }) {
  return (
    <ol className={'flex items-center ' + (small ? 'gap-0.5' : 'gap-1')} aria-label={'Stage: ' + journey[stage]}>
      {journey.map((name, i) => {
        const reached = i <= stage
        const tone = lost && i === stage ? 'bg-red-400' : reached ? (i === journey.length - 1 ? 'bg-emerald-500' : 'bg-brand-500') : 'bg-slate-200'
        return small ? (
          <li key={name} title={name} className={'h-1.5 w-4 rounded-full ' + tone} />
        ) : (
          <li key={name} className="flex-1 min-w-0">
            <div className={'h-1.5 rounded-full ' + tone} />
            <p className={'mt-1 text-[11px] truncate ' + (i === stage ? 'font-semibold text-slate-900' : reached ? 'text-slate-600' : 'text-slate-400')}>{name}</p>
          </li>
        )
      })}
    </ol>
  )
}

export default function LeadJourney({ leadId, onConverted, onLinked }) {
  const { can } = useAuth()
  const { data, loading, error, reload } = useFetch('/leads/' + leadId + '/progress')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [duplicates, setDuplicates] = useState(null) // existing clients the server found on convert

  // The server won't make a duplicate client: it answers 409 with the matches.
  const convert = async (force) => {
    setBusy(true)
    setActionError('')
    try {
      await api.post('/leads/' + leadId + '/convert' + (force ? '?force=1' : ''))
      setDuplicates(null)
      reload()
      onConverted?.()
    } catch (err) {
      if (err.status === 409 && err.data?.matches?.length) setDuplicates(err.data.matches)
      else setActionError(err.message)
    } finally { setBusy(false) }
  }
  const link = async (client) => {
    setBusy(true)
    setActionError('')
    try {
      await api.post('/leads/' + leadId + '/link-client', { clientId: client._id })
      setDuplicates(null)
      reload()
      onLinked?.(client)
    } catch (err) { setActionError(err.message) } finally { setBusy(false) }
  }

  if (loading && !data) return <Card title="Work progress"><p className="text-sm text-slate-400">Loading...</p></Card>
  if (error) return <Card title="Work progress"><Banner>{error}</Banner></Card>
  const d = data

  return (
    <Card title="Work progress" subtitle={d.label} action={d.client && <Link to={'/clients/' + d.client._id} className="text-sm text-brand-600 hover:underline">{d.client.name}</Link>}>
      <Banner onDismiss={() => setActionError('')}>{actionError}</Banner>
      <JourneyStrip journey={d.journey} stage={d.stage} lost={d.lost} />

      {!d.client && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
          <span className="text-slate-600">Not a client yet. Convert the lead to quote and book the work; its progress then shows here.</span>
          {can('clients', 'create') && can('leads', 'update') && (
            <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => convert(false)}>{busy ? 'Checking...' : 'Convert to client'}</button>
          )}
        </div>
      )}

      {!d.client && duplicates && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
          <p className="text-sm font-medium text-amber-900">This looks like an existing client. Link to them instead of creating a duplicate?</p>
          <ul className="divide-y divide-amber-100">
            {duplicates.map((m) => (
              <MatchRow key={m.client._id} match={m} action={
                <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => link(m.client)}>Link to this client</button>
              } />
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => setDuplicates(null)}>Cancel</button>
            <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => convert(true)}>No, create a new client</button>
          </div>
        </div>
      )}

      {d.client && !d.quotes?.length && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
          <span className="text-slate-600">No quotation yet.</span>
          {can('quotations', 'create') && <Link to="/quotations/new" className="btn-secondary text-sm">New quotation</Link>}
        </div>
      )}

      {d.quotes?.length > 0 && (
        <section className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Quotations</h3>
          <ul className="divide-y divide-slate-100">
            {d.quotes.map((q) => (
              <li key={q._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex items-center gap-2 min-w-0">
                  <Link to={'/quotations/' + q._id} className="text-sm font-medium text-brand-600 hover:underline">{q.quoteNo}</Link>
                  <ProductChips products={q.products} size="xs" />
                  <span className="text-xs text-slate-500">{shortDate(q.quoteDate)}</span>
                </span>
                <span className="flex items-center gap-2">
                  {q.finance && <span className="text-xs text-slate-500">Finance: {q.finance.status}</span>}
                  {q.total != null && <span className="text-sm text-slate-700">{money(q.total)}</span>}
                  <Badge>{q.status}</Badge>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.installations?.length > 0 && (
        <section className="mt-5 space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Installations</h3>
          {d.installations.map((j) => (
            <div key={j._id} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Link to={'/installations/' + j._id} className="text-sm font-semibold text-brand-600 hover:underline">{j.installNo}</Link>
                  <ProductChips products={j.products} size="xs" />
                </span>
                <Badge>{j.status}</Badge>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <div className="h-2 flex-1 rounded-full bg-slate-100">
                  <div className={'h-2 rounded-full ' + (j.status === 'Completed' ? 'bg-emerald-500' : 'bg-brand-500')} style={{ width: Math.max(3, j.percent) + '%' }} />
                </div>
                <span className="text-xs font-medium text-slate-700 whitespace-nowrap">{j.done} of {j.total}</span>
              </div>
              {j.next && j.status !== 'Completed' && <p className="mt-1 text-xs text-slate-600">Next: <span className="font-medium">{j.next}</span></p>}
              {j.hold != null && <p className="mt-1 text-xs text-amber-700">On hold{j.hold ? ': ' + j.hold : ''}</p>}

              <dl className="mt-3 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
                <Fact label="Install date">{j.installDate ? shortDate(j.installDate) : 'Not booked'}</Fact>
                <Fact label="Engineer">{j.engineer || 'Unassigned'}</Fact>
                <Fact label="Site survey">{j.survey ? j.survey.status + (j.survey.scheduledAt ? ' · ' + shortDate(j.survey.scheduledAt) : '') : '--'}</Fact>
                {j.dno && <Fact label={'DNO (' + j.dno.route + ')'}>{j.dno.status}</Fact>}
                <Fact label="Handover">{j.handoverCompletedAt ? 'Done ' + shortDate(j.handoverCompletedAt) : 'Not yet'}</Fact>
                {j.completedAt && <Fact label="Completed">{shortDate(j.completedAt)}</Fact>}
              </dl>

              <ol className="mt-3 grid gap-1 sm:grid-cols-2">
                {j.steps.map((s) => (
                  <li key={s.key} className="flex items-center gap-2 text-xs">
                    <span className={'grid h-4 w-4 shrink-0 place-items-center rounded-full text-[10px] ' + (s.done ? 'bg-emerald-500 text-white' : 'border border-slate-300 text-transparent')}>✓</span>
                    <span className={s.done ? 'text-slate-700' : 'text-slate-400'}>{s.label}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </section>
      )}
    </Card>
  )
}

const Fact = ({ label, children }) => (
  <div className="flex justify-between gap-2">
    <dt className="text-slate-400">{label}</dt>
    <dd className="text-slate-700 text-right">{children}</dd>
  </div>
)
