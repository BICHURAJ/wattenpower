import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, qs, shortDate, inputDate } from '../api'
import { useAuth } from '../auth'
import { Badge, Banner, useFetch } from './ui'

// A job's scaffolding (Installation > Scaffolding): the scaffolder, the dates
// and where it's got to. Scaffolders come from Operations > Scaffolders. The
// status ticks the job's scaffolding steps, and the steps move the status
// (server/src/scaffolding.js).

export const SCAFFOLD_STATUSES = ['Not arranged', 'Requested', 'Booked', 'Up', 'Removed', 'Not required']
export const SCAFFOLD_TONE = { 'Not arranged': 'slate', Requested: 'amber', Booked: 'blue', Up: 'violet', Removed: 'green', 'Not required': 'slate' }
const isOnSite = (status) => status === 'Up' || status === 'Removed'

/** "Booked · up 12 Dec 2026" and the like, as a badge. */
export function ScaffoldBadge({ scaffolding }) {
  const status = scaffolding?.status || 'Not arranged'
  const when = ['Requested', 'Booked'].includes(status) && scaffolding.upDate ? ' · up ' + shortDate(scaffolding.upDate)
    : status === 'Up' && scaffolding.downDate ? ' · down ' + shortDate(scaffolding.downDate) : ''
  return <Badge tone={SCAFFOLD_TONE[status]}>{status + when}</Badge>
}

export default function ScaffoldingPanel({ install, canEdit, canProgress, onSaved }) {
  const { can } = useAuth()
  const current = install.scaffolding || {}
  const status = current.status || 'Not arranged'
  const canPick = canEdit && can('subcontractors')
  const list = useFetch(canPick ? '/subcontractors' + qs({ trade: 'scaffolding', status: 'Active' }) : null)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const values = form || {
    scaffolder: current.scaffolder || '',
    status,
    upDate: inputDate(current.upDate),
    downDate: inputDate(current.downDate),
    notes: current.notes || '',
  }
  const set = (key) => (e) => setForm({ ...values, [key]: e.target.value })
  const scaffolders = list.data?.items || []
  const onJob = install.subcontractors?.find((s) => s.subcontractor === current.scaffolder)
  const chosen = scaffolders.find((s) => s._id === values.scaffolder)
  const problems = chosen ? (chosen.compliance.status === 'notCompliant' ? chosen.compliance.problems : [])
    : values.scaffolder && values.scaffolder === current.scaffolder ? onJob?.compliance?.status === 'notCompliant' ? onJob.compliance.problems : [] : []

  // Only what changed is sent, so a save can't undo someone else's change to the rest.
  const save = async (patch, force) => {
    setBusy(true)
    setError('')
    try {
      const result = await api.put('/installations/' + install._id + '/scaffolding' + (force ? '?force=1' : ''), patch)
      setForm(null)
      // The page reloads the job, so it shows the note.
      onSaved?.(result.stepNote ? 'Scaffolding saved. Its progress step hasn’t changed: ' + result.stepNote : '')
    } catch (err) {
      if (err.status === 409 && err.data?.problems && !force && can('subcontractors', 'update') &&
          window.confirm(err.message + '\n\nUse them on ' + install.installNo + ' anyway? This is recorded.')) return save(patch, true)
      setError(err.message)
    } finally { setBusy(false) }
  }
  const submit = (e) => {
    e.preventDefault()
    const saved = { scaffolder: current.scaffolder || '', status, upDate: inputDate(current.upDate), downDate: inputDate(current.downDate), notes: current.notes || '' }
    save(Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== saved[k])))
  }

  // The usual next step, in one click.
  const next = status === 'Requested' && current.scaffolder ? ['Mark booked', 'Booked']
    : status === 'Booked' && canProgress ? ['Mark up', 'Up']
      : status === 'Up' && canProgress ? ['Mark removed', 'Removed'] : null
  // Going up and coming down are the engineers' to record.
  const locked = (s) => s !== status && !canProgress && (isOnSite(s) || isOnSite(status))

  return (
    <form onSubmit={submit} className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">Scaffolding</p>
          <p className="mt-0.5 text-xs text-slate-500">Marking it up or removed also ticks the job’s scaffolding step when it’s next.</p>
        </div>
        <ScaffoldBadge scaffolding={current} />
      </div>
      <div className="mt-3">
        <Banner onDismiss={() => setError('')}>{error || list.error}</Banner>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Scaffolder</span>
          <select className="input" value={values.scaffolder} onChange={set('scaffolder')} disabled={!canPick}>
            <option value="">Not chosen</option>
            {current.scaffolder && !scaffolders.some((s) => s._id === current.scaffolder) && <option value={current.scaffolder}>{current.name}</option>}
            {scaffolders.map((s) => <option key={s._id} value={s._id}>{s.name}{s.compliance.status === 'notCompliant' ? ' (not compliant)' : ''}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Status</span>
          <select className="input" value={values.status} onChange={set('status')} disabled={!canEdit}>
            {SCAFFOLD_STATUSES.map((s) => <option key={s} disabled={locked(s)}>{s}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Goes up</span>
          <input className="input" type="date" value={values.upDate} onChange={set('upDate')} disabled={!canEdit} />
        </label>
        <label className="block">
          <span className="label">Comes down</span>
          <input className="input" type="date" min={values.upDate || undefined} value={values.downDate} onChange={set('downDate')} disabled={!canEdit} />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Notes (access, lifts, permits)</span>
          <textarea className="input" rows={2} maxLength={1000} value={values.notes} onChange={set('notes')} disabled={!canEdit} />
        </label>
      </div>

      {problems.length > 0 && <p className="mt-2 text-xs text-red-700">Not compliant: {problems.join('; ')}.</p>}
      {canPick && list.data && !scaffolders.length && (
        <p className="mt-2 text-xs text-slate-500">No active scaffolders yet. <Link to="/scaffolders" className="text-brand-600 hover:underline">Open Scaffolders</Link></p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">
          {current.statusAt && <>{status} since {shortDate(current.statusAt)}{current.statusBy ? ' · ' + current.statusBy : ''}</>}
          {current.scaffolder && onJob?.compliance && can('subcontractors') && <> · <Link to={'/scaffolders/' + current.scaffolder} className="text-brand-600 hover:underline">{current.name}</Link></>}
        </p>
        {canEdit && (
          <div className="flex gap-2">
            {!form && next && <button type="button" className="btn-secondary text-xs px-3 py-1.5" disabled={busy} onClick={() => save({ status: next[1] })}>{next[0]}</button>}
            {form && <button type="button" className="btn-secondary text-xs px-3 py-1.5" onClick={() => setForm(null)}>Cancel</button>}
            {form && <button className="btn-primary text-xs px-3 py-1.5" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>}
          </div>
        )}
      </div>
    </form>
  )
}
