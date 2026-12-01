import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, qs } from '../api'
import { Badge } from '../components/ui'
import { useAuth } from '../auth'

// "Is this person already a client?" on the lead form (server: clientMatch.js).
// Checks as the contact details are typed. On a saved lead it can link the lead
// to the client found; on a new lead, `onPick` sets it before saving.

/** One matched client, with what matched and what they already have with us. */
export function MatchRow({ match, action }) {
  const c = match.client
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2">
          <Link to={'/clients/' + c._id} target="_blank" className="text-sm font-medium text-brand-600 hover:underline">{c.name}</Link>
          <Badge tone={match.strength === 'strong' ? 'amber' : 'slate'}>{match.strength === 'strong' ? 'Very likely' : 'Possible'}</Badge>
          {c.status === 'Inactive' && <Badge tone="slate">Inactive</Badge>}
        </span>
        <span className="block text-xs text-slate-500">
          Same {match.matchedOn.join(' and ')} · {[c.email, c.phone, [c.address, c.postcode].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
        </span>
        {(match.quotes || match.installations) ? (
          <span className="block text-xs text-slate-500">{match.quotes || 0} quote{match.quotes === 1 ? '' : 's'} · {match.installations || 0} job{match.installations === 1 ? '' : 's'}</span>
        ) : null}
      </span>
      {action}
    </li>
  )
}

export default function ClientCheck({ lead, leadId, linkedClientId, onPick, onLinked }) {
  const { can } = useAuth()
  const [matches, setMatches] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const canLink = can('leads', 'update') && can('clients')
  const { email, phone, fullName, postcode } = lead

  // Check shortly after typing stops.
  useEffect(() => {
    if (linkedClientId || !can('clients')) return undefined
    if (!email && !phone && !postcode) { setMatches(null); return undefined }
    let cancelled = false
    const timer = setTimeout(() => {
      api.get('/leads/client-check' + qs({ email, phone, fullName, postcode }))
        .then((r) => { if (!cancelled) { setMatches(r.matches); setError('') } })
        .catch((err) => { if (!cancelled) setError(err.message) })
    }, 400)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [email, phone, fullName, postcode, linkedClientId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!can('clients')) return null

  if (linkedClientId) {
    return (
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
        <span>✓ Linked to an existing client.</span>
        <span className="flex gap-3">
          <Link to={'/clients/' + linkedClientId} className="font-medium underline">Open client</Link>
          {!leadId && <button type="button" className="underline" onClick={() => onPick(null)}>Unlink</button>}
        </span>
      </div>
    )
  }

  const link = async (m) => {
    if (!leadId) { onPick(m.client._id); return }
    if (!window.confirm('Link this lead to ' + m.client.name + '? Their quotes and jobs will show in Work progress.')) return
    setBusy(m.client._id)
    try { await api.post('/leads/' + leadId + '/link-client', { clientId: m.client._id }); onLinked?.(m.client) } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  if (error) return <p className="mt-4 text-xs text-red-600">Couldn’t check for an existing client: {error}</p>
  if (!matches) return null
  if (!matches.length) {
    return <p className="mt-4 text-xs text-slate-500">✓ No existing client with this email, phone or postcode and name: a new customer.</p>
  }
  return (
    <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
      <p className="text-sm font-medium text-amber-900">Already a client? {matches.length === 1 ? 'This looks like' : 'These look like'} an existing customer:</p>
      <ul className="divide-y divide-amber-100">
        {matches.map((m) => (
          <MatchRow key={m.client._id} match={m} action={canLink && (
            <button type="button" className="btn-secondary text-sm" disabled={busy === m.client._id} onClick={() => link(m)}>
              {busy === m.client._id ? 'Linking...' : 'Link to this client'}
            </button>
          )} />
        ))}
      </ul>
      <p className="text-xs text-amber-800 mt-1">Linking avoids a duplicate client and shows their quotes and jobs in the lead’s progress.</p>
    </div>
  )
}
