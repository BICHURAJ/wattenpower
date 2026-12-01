// Small pieces shared by the lead screening forms (pages/LeadScreening.jsx).

/** A question answered with pill buttons; click the chosen one again to clear it. */
export function Question({ label, value, options, onChange }) {
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {Object.entries(options).map(([k, text]) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(value === k ? '' : k)}
            className={'rounded-full border px-3 py-1 text-sm ' + (value === k ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300')}>
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

export const Check = ({ label, checked, onChange }) => (
  <label className="flex items-start gap-2 text-sm text-slate-700">
    <input type="checkbox" className="mt-0.5" checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} />
    <span>{label}</span>
  </label>
)

export const Stat = ({ label, value, tone = 'text-slate-900' }) => (
  <div className="rounded-lg bg-slate-50 px-3 py-2.5">
    <p className="text-xs text-slate-400">{label}</p>
    <p className={'text-sm font-semibold mt-0.5 ' + tone}>{value}</p>
  </div>
)
