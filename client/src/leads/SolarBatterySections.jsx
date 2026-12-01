import { Card, Badge, Field } from '../components/ui'
import { Question, Stat } from './FormBits'
import {
  SOLAR_OPTIONS as O, GOALS, FUTURE_DEMAND, BATTERY_PURPOSE, SOLAR_STAGES, VAT_RELIEF_ENDS, SOLAR_SAY_THIS,
  sizing, solarFlags, suggestedSolarOutcome,
} from './solarScreening'

// Solar PV and battery (BESS) parts of the lead screening form
// (pages/LeadScreening.jsx). `value` is lead.solar; `tenure` comes from the
// shared property questions.

const OUTCOME_TONE = { goodFit: 'green', surveyNeeded: 'amber', unlikely: 'red' }

/** Answers for the rules: the solar answers plus the shared ownership answer. */
export const solarAnswers = (solar, screening) => ({ ...(solar || {}), tenure: screening?.tenure })

export function SolarBatterySections({ value: v, products, onChange }) {
  const set = (key, val) => onChange({ ...v, [key]: val })
  // "Nothing planned" (none) can't be picked alongside anything else.
  const toggle = (key, k) => {
    const list = (v[key] || []).filter((x) => (k === 'none' ? x === 'none' : x !== 'none'))
    set(key, list.includes(k) ? list.filter((x) => x !== k) : [...list, k])
  }
  const solar = products.includes('solar')
  const battery = products.includes('battery')
  const title = solar && battery ? 'Solar PV and battery' : solar ? 'Solar PV' : 'Battery storage'

  return (
    <>
      <div className="rounded-lg bg-amber-50/70 ring-1 ring-amber-100 px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">{title} · opening</p>
        <p className="mt-1 text-sm text-slate-700">
          “I can ask a few questions about your home, roof and electricity use, then we’ll book a survey. Our MCS design confirms the system and what it can generate.”
        </p>
      </div>

      <Card title={title + ': property and planning'}>
        <div className="space-y-4">
          <Question label="Building type" value={v.buildingType} options={O.buildingType} onChange={(x) => set('buildingType', x)} />
          {solar && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Question label="Listed building?" value={v.listed} options={O.listed} onChange={(x) => set('listed', x)} />
              <Question label="Conservation area?" value={v.conservationArea} options={O.conservationArea} onChange={(x) => set('conservationArea', x)} />
            </div>
          )}
        </div>
      </Card>

      {solar && (
        <Card title="Roof">
          <div className="space-y-4">
            <Question label="Roof type" value={v.roofType} options={O.roofType} onChange={(x) => set('roofType', x)} />
            <Question label="Which way does the main roof face?" value={v.roofOrientation} options={O.roofOrientation} onChange={(x) => set('roofOrientation', x)} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Question label="Roof condition" value={v.roofCondition} options={O.roofCondition} onChange={(x) => set('roofCondition', x)} />
              <Question label="Shading" value={v.shading} options={O.shading} onChange={(x) => set('shading', x)} />
            </div>
            <Field label="Roughly how many panels fit (from aerial view or Easy-PV)">
              <input className="input sm:w-40" type="number" min="0" max="500" value={v.roofPanels ?? ''} onChange={(e) => set('roofPanels', e.target.value)} />
            </Field>
          </div>
        </Card>
      )}

      <Card title="Energy use and supply">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Yearly use, kWh (from a bill or app)"><input className="input" type="number" min="0" value={v.annualKwh ?? ''} onChange={(e) => set('annualKwh', e.target.value)} /></Field>
            <Field label="…or monthly electricity bill £"><input className="input" type="number" min="0" step="0.01" value={v.monthlyBill ?? ''} onChange={(e) => set('monthlyBill', e.target.value)} /></Field>
          </div>
          <Question label="Who’s home in the day?" value={v.occupancy} options={O.occupancy} onChange={(x) => set('occupancy', x)} />
          <Question label="Electricity tariff" value={v.tariff} options={O.tariff} onChange={(x) => set('tariff', x)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Question label="Supply" value={v.supply} options={O.supply} onChange={(x) => set('supply', x)} />
            <Question label="Smart meter?" value={v.smartMeter} options={O.smartMeter} onChange={(x) => set('smartMeter', x)} />
          </div>
          <Question label="Consumer unit (fuse board)" value={v.consumerUnit} options={O.consumerUnit} onChange={(x) => set('consumerUnit', x)} />
          <Multi label="Planning to add" options={FUTURE_DEMAND} value={v.futureDemand} onToggle={(k) => toggle('futureDemand', k)} />
          <Multi label="What matters most to them" options={GOALS} value={v.goals} onToggle={(k) => toggle('goals', k)} />
        </div>
      </Card>

      <Card title={battery ? 'Existing system and battery' : 'Existing system'}>
        <div className="space-y-4">
          <Question label="Do they already have solar panels?" value={v.existingSolar} options={O.existingSolar} onChange={(x) => set('existingSolar', x)} />
          {v.existingSolar === 'yes' && (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Existing size kWp"><input className="input" type="number" min="0" step="0.01" value={v.existingKwp ?? ''} onChange={(e) => set('existingKwp', e.target.value)} /></Field>
              <Question label="MCS certificate?" value={v.existingMcs} options={O.existingMcs} onChange={(x) => set('existingMcs', x)} />
              <Question label="Inverter" value={v.existingInverter} options={O.existingInverter} onChange={(x) => set('existingInverter', x)} />
            </div>
          )}
          {battery && (
            <>
              <Multi label="What the battery is for" options={BATTERY_PURPOSE} value={v.batteryPurpose} onToggle={(k) => toggle('batteryPurpose', k)} />
              <Question label="Where could it go?" value={v.batteryLocation} options={O.batteryLocation} onChange={(x) => set('batteryLocation', x)} />
              <Question label="Want backup power in a power cut?" value={v.backup} options={O.backup} onChange={(x) => set('backup', x)} />
            </>
          )}
        </div>
      </Card>

      <Card title="Timescale, budget and progress">
        <div className="space-y-4">
          <Question label="Timescale" value={v.timescale} options={O.timescale} onChange={(x) => set('timescale', x)} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Budget in mind £"><input className="input" type="number" min="0" value={v.budget ?? ''} onChange={(e) => set('budget', e.target.value)} /></Field>
            <Field label="Stage">
              <select className="input" value={v.stage || ''} onChange={(e) => set('stage', e.target.value)}>
                <option value="">Not started</option>
                {SOLAR_STAGES.map((x) => <option key={x}>{x}</option>)}
              </select>
            </Field>
            <Field label="Survey date"><input className="input" type="date" value={v.surveyDate || ''} onChange={(e) => set('surveyDate', e.target.value)} /></Field>
          </div>
          <Field label="Notes">
            <textarea className="input" rows={3} maxLength={4000} value={v.notes || ''} onChange={(e) => set('notes', e.target.value)} placeholder="Roof details, access, what they’ve been quoted elsewhere..." />
          </Field>
          <p className="text-xs text-slate-500">
            Residential solar PV and batteries are currently zero-rated for VAT until {VAT_RELIEF_ENDS}. Export payments (SEG) need an MCS certificate and depend on the supplier’s tariff.
            Next: book the survey, then design it in Easy-PV (Leads list: “Send to Easy-PV”).
          </p>
        </div>
      </Card>
    </>
  )
}

/** The right-hand panel: sizing, flags and the preliminary outcome. */
export function SolarResult({ answers, products, outcome, touched, onOutcome, onUseSuggestion, canEdit }) {
  const size = sizing(answers, products)
  const flags = solarFlags(answers, products)
  const suggestion = suggestedSolarOutcome(answers, products)
  const chosen = touched ? outcome : suggestion
  return (
    <Card title={(products.includes('solar') ? 'Solar' : '') + (products.includes('solar') && products.includes('battery') ? ' + ' : '') + (products.includes('battery') ? 'battery' : '') + ' screening'}>
      <div className="grid grid-cols-2 gap-2">
        {products.includes('solar') && <Stat label="Rough size" value={size.kWp ? size.kWp + ' kWp' : '--'} />}
        {products.includes('solar') && <Stat label="Generation" value={size.generation ? size.generation.toLocaleString('en-GB') + ' kWh/yr' : '--'} />}
        <Stat label="Yearly use" value={size.use ? size.use.kwh.toLocaleString('en-GB') + ' kWh' + (size.use.from === 'bill' ? ' (from bill)' : '') : '--'} />
        {products.includes('battery') && <Stat label="Battery around" value={size.batteryKwh ? size.batteryKwh + ' kWh' : '--'} />}
        <Stat label="DNO" value={size.dno ? (size.dno === 'G99' ? 'G99: apply first' : 'G98: notify after') : '--'} tone={size.dno === 'G99' ? 'text-amber-700' : 'text-slate-900'} />
      </div>
      <p className="mt-1 text-[11px] text-slate-400">Rough guide only: the survey and MCS design set the system.</p>

      <p className="mt-4 text-xs text-slate-400">Preliminary outcome {!touched && '(suggested)'}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {Object.entries(O.outcome).map(([k, label]) => (
          <button key={k} type="button" disabled={!canEdit} onClick={() => onOutcome(k)}
            className={'rounded-full px-2.5 py-1 text-xs font-medium ' + (chosen === k ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
            {label}
          </button>
        ))}
      </div>
      {touched && outcome !== suggestion && (
        <p className="mt-1 text-xs text-amber-700">The answers suggest “{O.outcome[suggestion]}”. <button type="button" className="underline" onClick={onUseSuggestion}>Use suggestion</button></p>
      )}
      {flags.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {flags.map((f) => (
            <li key={f.text} className={'rounded-md px-2.5 py-1.5 text-xs ' + (f.level === 'stop' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900')}>
              <span className="font-semibold">{f.level === 'stop' ? 'Unsuitable: ' : 'Check: '}</span>{f.text}
            </li>
          ))}
        </ul>
      )}
      {chosen && <div className="mt-3"><Badge tone={OUTCOME_TONE[chosen]}>{O.outcome[chosen]}</Badge></div>}
      <ul className="mt-4 space-y-2 text-xs border-t border-slate-100 pt-3">
        {SOLAR_SAY_THIS.map(([good, bad]) => (
          <li key={good}>
            <p className="text-emerald-800">✓ “{good}”</p>
            <p className="text-red-700 line-through decoration-red-300">✗ “{bad}”</p>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Multi({ label, options, value = [], onToggle }) {
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(options).map(([k, text]) => (
          <button key={k} type="button" aria-pressed={value.includes(k)} onClick={() => onToggle(k)}
            className={'rounded-full border px-3 py-1 text-sm ' + (value.includes(k) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300')}>
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

