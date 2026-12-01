import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, money, inputDate } from '../api'
import { PageHeader, Card, Badge, Field, Banner, Loading, useFetch } from '../components/ui'
import { useAuth } from '../auth'
import { ProductPicker, normaliseProducts } from '../processes'
import {
  OPTIONS, YES_NO, OZEV_STAGES, OZEV_CLOSED_STAGES, SCHEMES, LINKS, FUNDING_ENDS, PHOENIX_APR,
  routeScheme, screeningFlags, suggestedOutcome, grantEstimate, financeRules, FINANCE_SCRIPTS, OPENING_SCRIPT, SAY_THIS,
} from '../leads/ozevScreening'
import { sizing, suggestedSolarOutcome } from '../leads/solarScreening'
import { SolarBatterySections, SolarResult, solarAnswers } from '../leads/SolarBatterySections'
import { Question, Check, Stat } from '../leads/FormBits'
import LeadJourney from '../leads/LeadJourney'
import ClientCheck from '../leads/ClientCheck'

// Lead screening (Leads > New lead, or open a lead). The sections follow the
// products: EV uses the OZEV sales team guide (scheme, grant estimate, OZEV
// stages); solar PV and battery use leads/solarScreening.js (roof, use, rough
// sizing, DNO route). Phoenix finance rules apply to all. Sales record a
// preliminary outcome only -- OZEV decides grant eligibility, the survey and
// MCS design decide the system.

const SOURCES = ['Phone', 'Email', 'Website', 'Referral', 'Walk-in', 'Existing customer']
const LEAD_TYPES = ['Installation Enquiry', 'Survey Request', 'Support Request', 'General Enquiry']
const CONTACT_METHODS = ['Phone', 'Email', 'SMS']
const LEAD_STATUSES = ['New', 'Contacted', 'Survey Booked', 'Quoted', 'Closed']
const GRANT_SCHEMES = ['rentersFlats', 'landlord', 'onStreet']
const OUTCOME_TONE = { potentiallyEligible: 'green', furtherChecks: 'amber', unlikely: 'red', notGrant: 'slate' }

const blankLead = (products = ['ev']) => ({
  fullName: '', phone: '', email: '', address: '', postcode: '', source: 'Phone', status: 'New', products,
  message: '', assignedTo: '', leadType: 'Installation Enquiry', preferredContactMethod: 'Phone',
  screening: { enquiryChannel: 'inbound', sockets: 1 },
  solar: { stage: products.includes('ev') ? '' : 'Qualification' },
  ozev: { stage: products.includes('ev') ? 'Screening' : '' },
  finance: { interested: false, quoteSentInPhoenix: false, phoenixReference: '', decision: '' },
})

/** Lead from the API -> form values (dates as yyyy-mm-dd). */
function leadForm(lead) {
  const o = lead.ozev || {}
  return {
    ...blankLead(),
    ...lead,
    assignedTo: lead.assignedTo || '',
    products: normaliseProducts(lead.products, { allowEmpty: true }),
    screening: { enquiryChannel: 'inbound', sockets: 1, ...(lead.screening || {}) },
    solar: { ...(lead.solar || {}), surveyDate: inputDate(lead.solar?.surveyDate) },
    ozev: { stage: '', ...o, approvalReceivedAt: inputDate(o.approvalReceivedAt), installDeadline: inputDate(o.installDeadline), claimDeadline: inputDate(o.claimDeadline) },
    finance: { ...blankLead().finance, ...(lead.finance || {}) },
  }
}

export default function LeadScreening() {
  const { id } = useParams()
  const isNew = !id || id === 'new'
  const [params] = useSearchParams()
  const lead = useFetch(isNew ? null : '/leads/' + id)
  if (!isNew && lead.loading) return <Loading />
  if (!isNew && lead.error) return <Banner>{lead.error}</Banner>
  // /leads/new?products=solar,battery starts a solar / battery lead.
  const start = normaliseProducts((params.get('products') || 'ev').split(','), { allowEmpty: true })
  return <ScreeningForm key={id || 'new'} initial={isNew ? blankLead(start.length ? start : ['ev']) : leadForm(lead.data)} leadId={isNew ? null : id} onSaved={lead.reload} />
}

function ScreeningForm({ initial, leadId, onSaved }) {
  const navigate = useNavigate()
  const { can, user } = useAuth()
  const canEdit = leadId ? can('leads', 'update') : can('leads', 'create')
  const staff = useFetch('/messages/users')
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [outcomeTouched, setOutcomeTouched] = useState(Boolean(initial.screening.outcome))
  const [solarTouched, setSolarTouched] = useState(Boolean(initial.solar?.outcome))
  const [journeyKey, setJourneyKey] = useState(0) // bump to reload Work progress
  const hasEv = (form.products || []).includes('ev')
  const hasSolar = (form.products || []).some((p) => p === 'solar' || p === 'battery')
  const solarProducts = (form.products || []).filter((p) => p === 'solar' || p === 'battery')
  const sAnswers = solarAnswers(form.solar, form.screening)

  const s = form.screening
  const scheme = routeScheme(s)
  const flags = screeningFlags(s)
  const suggestion = suggestedOutcome(s)
  const outcome = outcomeTouched ? s.outcome : suggestion || ''
  const isGrant = GRANT_SCHEMES.includes(scheme)
  const estimate = isGrant && s.eligiblePrice ? grantEstimate({ eligiblePrice: s.eligiblePrice, sockets: s.sockets, extras: s.extras, scheme }) : null
  const finance = financeRules(s, form.products)
  const showVehicle = scheme === 'rentersFlats' || scheme === 'onStreet' || (s.tenure && s.tenure !== 'landlord' && scheme !== 'standard')

  // New leads: the person adding it looks after it.
  useEffect(() => { if (!leadId && user?.id && !form.assignedTo) setForm((f) => ({ ...f, assignedTo: user.id })) }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))
  const setS = (key, value) => setForm((f) => ({ ...f, screening: { ...f.screening, [key]: value } }))
  const setO = (key, value) => setForm((f) => ({ ...f, ozev: { ...f.ozev, [key]: value } }))
  const setF = (key, value) => setForm((f) => ({ ...f, finance: { ...f.finance, [key]: value } }))
  const setSolar = (solar) => setForm((f) => ({ ...f, solar }))

  const save = async (e) => {
    e?.preventDefault()
    setError('')
    setNotice('')
    if (!form.fullName.trim()) { setError('Enter the customer’s name.'); return }
    if (!form.phone.trim() && !form.email.trim()) { setError('Enter a phone number or email address.'); return }
    setBusy(true)
    try {
      const num = (v) => (v === '' || v == null ? undefined : Number(v))
      const payload = {
        ...form,
        products: normaliseProducts(form.products, { allowEmpty: true }),
        screening: hasEv ? {
          ...s,
          sockets: num(s.sockets), socketAllowance: num(s.socketAllowance), eligiblePrice: num(s.eligiblePrice), extras: num(s.extras),
          scheme: scheme || '',
          outcome: outcome || '',
          grantEstimate: estimate?.grant,
        } : { ...s, scheme: '', outcome: '' },
        solar: hasSolar ? solarPayload(form.solar, sAnswers, solarProducts, solarTouched) : form.solar,
        ozev: {
          ...form.ozev,
          approvalReceivedAt: form.ozev.approvalReceivedAt || null,
          installDeadline: form.ozev.installDeadline || null,
          claimDeadline: form.ozev.claimDeadline || null,
        },
      }
      delete payload._id; delete payload.createdAt; delete payload.updatedAt; delete payload.__v
      if (leadId) {
        await api.put('/leads/' + leadId, payload)
        setNotice('Lead saved.')
        onSaved()
      } else {
        const created = await api.post('/leads', payload)
        navigate('/leads/' + created._id, { replace: true })
      }
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  const remove = async () => {
    const converted = Boolean(form.convertedClient)
    if (!window.confirm('Delete the lead ' + form.fullName + '? This cannot be undone.'
      + (converted ? ' The client made from it, and their quotes and jobs, are kept.' : ''))) return
    setBusy(true)
    setError('')
    try {
      await api.del('/leads/' + leadId)
      navigate('/leads')
    } catch (err) { setError(err.message); setBusy(false) }
  }

  const people = [...(user ? [{ id: user.id, name: user.name + ' (me)' }] : []), ...(staff.data?.items || []).filter((p) => String(p.id || p._id) !== String(user?.id))]

  return (
    <form onSubmit={save}>
      <PageHeader
        title={leadId ? form.fullName || 'Lead' : 'New lead'}
        subtitle={[hasEv && 'EV · OZEV grants', hasSolar && solarProducts.map((p) => (p === 'solar' ? 'Solar PV' : 'Battery storage')).join(' + '), 'Phoenix finance rules'].filter(Boolean).join(' · ')}
      >
        <Link to="/leads" className="btn-secondary">Back to leads</Link>
        {leadId && can('leads', 'delete') && (
          <button type="button" className="btn-secondary text-red-600 hover:bg-red-50 hover:border-red-200" disabled={busy} onClick={remove}>Delete</button>
        )}
        {canEdit && <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : leadId ? 'Save' : 'Save lead'}</button>}
      </PageHeader>
      <Banner onDismiss={() => setError('')}>{error}</Banner>
      <Banner kind="success" onDismiss={() => setNotice('')}>{notice}</Banner>

      {leadId && (
        <div className="mb-4">
          {(form.createdByName || form.assignedToName) && (
            <p className="mb-2 text-xs text-slate-500">
              {form.createdByName && <>Raised by <span className="font-medium text-slate-700">{form.createdByName}</span></>}
              {form.createdByName && form.assignedToName && ' · '}
              {form.assignedToName && <>Looked after by <span className="font-medium text-slate-700">{form.assignedToName}</span></>}
            </p>
          )}
          <LeadJourney key={journeyKey} leadId={leadId} onLinked={(client) => set('convertedClient', client._id)} />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <fieldset disabled={!canEdit} className="xl:col-span-2 space-y-4 min-w-0">
          {hasEv && (
            <div className="rounded-lg bg-brand-50/60 ring-1 ring-brand-100 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">EV opening script</p>
              <p className="mt-1 text-sm text-slate-700">“{OPENING_SCRIPT}”</p>
            </div>
          )}

          <Card title="1. Contact and enquiry">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" required><input className="input" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} /></Field>
              <Field label="Phone"><input className="input" type="tel" value={form.phone || ''} onChange={(e) => set('phone', e.target.value)} /></Field>
              <Field label="Email"><input className="input" type="email" value={form.email || ''} onChange={(e) => set('email', e.target.value)} /></Field>
              <Field label="Source">
                <select className="input" value={form.source || ''} onChange={(e) => set('source', e.target.value)}>
                  {[...new Set([...SOURCES, form.source].filter(Boolean))].map((x) => <option key={x}>{x}</option>)}
                </select>
              </Field>
              <Field label="Installation address"><input className="input" value={form.address || ''} onChange={(e) => set('address', e.target.value)} /></Field>
              <Field label="Postcode"><input className="input" value={form.postcode || ''} onChange={(e) => set('postcode', e.target.value.toUpperCase())} /></Field>
              <Field label="Interested in">
                <ProductPicker value={form.products} onChange={(v) => set('products', v)} allowEmpty />
                {!hasEv && !hasSolar && <p className="mt-1 text-xs text-amber-700">Pick EV, solar or battery to see the screening questions.</p>}
              </Field>
              <Field label="Responsible staff member">
                <select className="input" value={form.assignedTo || ''} onChange={(e) => set('assignedTo', e.target.value)}>
                  <option value="">Unassigned</option>
                  {people.map((p) => <option key={p.id || p._id} value={p.id || p._id}>{p.name}</option>)}
                </select>
              </Field>
            </div>
            <ClientCheck
              lead={{ email: form.email, phone: form.phone, fullName: form.fullName, postcode: form.postcode }}
              leadId={leadId}
              linkedClientId={form.convertedClient}
              onPick={(clientId) => set('convertedClient', clientId)}
              onLinked={(client) => { set('convertedClient', client._id); setJourneyKey((k) => k + 1) }}
            />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Enquiry type">
                <select className="input" value={form.leadType || 'Installation Enquiry'} onChange={(e) => set('leadType', e.target.value)}>
                  {LEAD_TYPES.map((x) => <option key={x}>{x}</option>)}
                </select>
              </Field>
              <Field label="Preferred contact">
                <select className="input" value={form.preferredContactMethod || 'Phone'} onChange={(e) => set('preferredContactMethod', e.target.value)}>
                  {CONTACT_METHODS.map((x) => <option key={x}>{x}</option>)}
                </select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Their message / what they asked for">
                  <textarea className="input" rows={3} maxLength={4000} value={form.message || ''} onChange={(e) => set('message', e.target.value)} />
                </Field>
              </div>
            </div>
            <div className="mt-4"><Question label="How did this enquiry come in?" value={s.enquiryChannel} options={OPTIONS.enquiryChannel} onChange={(v) => setS('enquiryChannel', v)} /></div>
          </Card>

          <Card title="2. Property and occupancy">
            <div className="space-y-4">
              <Question label="Do they own or rent the property, or manage it?" value={s.tenure} options={OPTIONS.tenure} onChange={(v) => setS('tenure', v)} />
              {hasEv && <Question label="Property type" value={s.propertyType} options={OPTIONS.propertyType} onChange={(v) => setS('propertyType', v)} />}
              {hasEv && s.tenure !== 'landlord' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Question label="Do they live there?" value={s.livesThere} options={YES_NO} onChange={(v) => setS('livesThere', v)} />
                  <Question label="Planning to move?" value={s.planningToMove} options={YES_NO} onChange={(v) => setS('planningToMove', v)} />
                </div>
              )}
            </div>
          </Card>

          {hasEv && (
            <>
          <Card title="3. Parking">
            <div className="space-y-4">
              <Question label="Where would they charge?" value={s.parking} options={OPTIONS.parking} onChange={(v) => setS('parking', v)} />
              {s.parking && s.parking !== 'onStreet' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Question label="Legal rights to the space?" value={s.parkingRights} options={YES_NO} onChange={(v) => setS('parkingRights', v)} />
                  <Question label="Private, defined and accessible at all times?" value={s.parkingAccessible} options={YES_NO} onChange={(v) => setS('parkingAccessible', v)} />
                </div>
              )}
              {s.parking === 'onStreet' && (
                <Question label="Any exclusive private off-street parking?" value={s.offStreetParking} options={YES_NO} onChange={(v) => setS('offStreetParking', v)} />
              )}
            </div>
          </Card>

          <Card title="4. The charger, grant history and permissions">
            <div className="space-y-4">
              <Question label="Charger situation" value={s.chargerSituation} options={OPTIONS.chargerSituation} onChange={(v) => setS('chargerSituation', v)} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Question label="Required by building regulations or planning?" value={s.mandatoryInstall} options={YES_NO} onChange={(v) => setS('mandatoryInstall', v)} />
                <Question label="Had a home chargepoint grant before?" value={s.previousGrant} options={YES_NO} onChange={(v) => setS('previousGrant', v)} />
              </div>
              {s.previousGrant === 'unsure' && (
                <Check label="Signed declaration obtained (refer for clarification)" checked={s.declarationObtained} onChange={(v) => setS('declarationObtained', v)} />
              )}
              <Question label="Landlord, freeholder or other permissions" value={s.permissions}
                options={{ have: 'Have written permission', needed: 'Still needed', notNeeded: 'Not needed', missing: 'Can’t get it' }} onChange={(v) => setS('permissions', v)} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Charger make / model"><input className="input" value={s.chargerModel || ''} onChange={(e) => setS('chargerModel', e.target.value)} placeholder="Confirmed by the technical team" /></Field>
                <Question label="On the OZEV eligible chargepoint list?" value={s.chargerEligible} options={{ yes: 'Yes', no: 'No', unchecked: 'Not checked' }} onChange={(v) => setS('chargerEligible', v)} />
              </div>
            </div>
          </Card>

          {showVehicle && (
            <Card title="5. Vehicle" subtitle="Renters / flat owners and on-street schemes">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Make"><input className="input" value={s.vehicleMake || ''} onChange={(e) => setS('vehicleMake', e.target.value)} /></Field>
                <Field label="Model"><input className="input" value={s.vehicleModel || ''} onChange={(e) => setS('vehicleModel', e.target.value)} /></Field>
                <Field label="Variant"><input className="input" value={s.vehicleVariant || ''} onChange={(e) => setS('vehicleVariant', e.target.value)} /></Field>
              </div>
              <div className="mt-4 space-y-4">
                <Question label="Own, lease, work use or on order?" value={s.vehicleArrangement} options={OPTIONS.vehicleArrangement} onChange={(v) => setS('vehicleArrangement', v)} />
                <Question label="On the OZEV eligible vehicles list?" value={s.vehicleEligible} options={{ yes: 'Yes', no: 'No', unchecked: 'Not checked' }} onChange={(v) => setS('vehicleEligible', v)} />
                <Check label="Proof seen (V5C, order confirmation, lease or employer evidence)" checked={s.vehicleProof} onChange={(v) => setS('vehicleProof', v)} />
              </div>
            </Card>
          )}

          {s.tenure === 'landlord' && (
            <Card title="5. Landlord" subtitle="Don’t apply individual EV ownership criteria">
              <div className="space-y-4">
                <Question label="Registered at" value={s.landlordRegistration} options={OPTIONS.landlordRegistration} onChange={(v) => setS('landlordRegistration', v)} />
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Registration number"><input className="input" value={s.landlordRegNumber || ''} onChange={(e) => setS('landlordRegNumber', e.target.value)} /></Field>
                  <Field label="Sockets requested"><input className="input" type="number" min="1" max="200" value={s.sockets ?? ''} onChange={(e) => setS('sockets', e.target.value)} /></Field>
                  <Field label="Remaining socket allowance"><input className="input" type="number" min="0" max="200" value={s.socketAllowance ?? ''} onChange={(e) => setS('socketAllowance', e.target.value)} /></Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Question label="Is it the landlord’s own residence?" value={s.landlordOwnResidence} options={YES_NO} onChange={(v) => setS('landlordOwnResidence', v)} />
                  <Question label="Holiday-only accommodation?" value={s.holidayLet} options={YES_NO} onChange={(v) => setS('holidayLet', v)} />
                </div>
                <p className="text-xs text-slate-500">Evidence: rental insurance, freehold title, management appointment or company / appointment records. Separate applications for different addresses or installers.</p>
              </div>
            </Card>
          )}

          {s.parking === 'onStreet' && (
            <Card title="6. On-street (cross-pavement)">
              <div className="grid gap-4 sm:grid-cols-2">
                <Question label="Highway authority consent" value={s.highwayConsent} options={{ yes: 'Granted', pending: 'Applied', no: 'Not yet' }} onChange={(v) => setS('highwayConsent', v)} />
                <Question label="Permanent cross-pavement solution" value={s.crossPavement} options={{ arranged: 'Arranged', toArrange: 'To arrange' }} onChange={(v) => setS('crossPavement', v)} />
              </div>
              <p className="mt-3 text-xs text-slate-500">The customer arranges the solution and permissions; planning rules differ by council. Don’t promise a reserved bay or funding for the pavement works.</p>
            </Card>
          )}

          {isGrant && (
            <Card title="Quote and grant estimate" subtitle="75% of VAT-inclusive eligible costs, capped at £500 per eligible socket">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Eligible price inc VAT £"><input className="input" type="number" min="0" step="0.01" value={s.eligiblePrice ?? ''} onChange={(e) => setS('eligiblePrice', e.target.value)} /></Field>
                <Field label="Non-eligible extras inc VAT £"><input className="input" type="number" min="0" step="0.01" value={s.extras ?? ''} onChange={(e) => setS('extras', e.target.value)} /></Field>
                {scheme === 'landlord' && <Field label="Eligible sockets"><input className="input" type="number" min="1" max="200" value={s.sockets ?? 1} onChange={(e) => setS('sockets', e.target.value)} /></Field>}
              </div>
              {estimate && (
                <>
                  <div className="mt-4 grid gap-3 grid-cols-3">
                    <Stat label="Eligible price" value={money(s.eligiblePrice)} />
                    <Stat label={'Estimated grant' + (estimate.sockets > 1 ? ' (' + estimate.sockets + ' sockets)' : '')} value={money(estimate.grant)} tone="text-emerald-700" />
                    <Stat label={'Customer pays' + (estimate.extras ? ' (inc extras)' : '')} value={money(estimate.customerPays)} />
                  </div>
                  <p className="mt-3 text-sm text-slate-700 rounded-lg bg-slate-50 px-3 py-2">
                    “Your installation is {money(s.eligiblePrice)} including VAT. If the full {money(estimate.grant)} grant is approved, your contribution will be {money(estimate.eligibleBalance)}
                    {estimate.extras ? ' plus ' + money(estimate.extras) + ' for the extra work' : ''}. The grant is paid to Watten Power after the claim is approved. We will wait for the government’s eligibility confirmation before installation.”
                  </p>
                </>
              )}
              <p className="mt-3 text-xs font-medium text-red-700">No deposit or advance payment before installation on an OZEV job. Never start before written eligibility confirmation.</p>
            </Card>
          )}
            </>
          )}

          {hasSolar && <SolarBatterySections value={form.solar || {}} products={solarProducts} onChange={setSolar} />}

          <Card title="Finance (Phoenix)" subtitle={'EV finance through Phoenix Financial Consultants, a credit broker, not a lender · fixed ' + PHOENIX_APR + '% APR'}>
            {finance.blocks.map((b) => <p key={b} className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{b}</p>)}
            {finance.allowed && (
              <div className="space-y-4">
                <Question label="Established customer under Phoenix’s instructions?" value={s.establishedCustomer} options={YES_NO} onChange={(v) => setS('establishedCustomer', v)} />
                {finance.cautions.map((c) => <p key={c} className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{c}</p>)}
                <Check label="Customer asked to explore finance" checked={form.finance.interested} onChange={(v) => setF('interested', v)} />
                {form.finance.interested && (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Check label="Quote created and emailed in the Phoenix portal" checked={form.finance.quoteSentInPhoenix} onChange={(v) => setF('quoteSentInPhoenix', v)} />
                    <Field label="Phoenix reference"><input className="input" value={form.finance.phoenixReference || ''} onChange={(e) => setF('phoenixReference', e.target.value)} /></Field>
                    <Field label="Lender decision (from Phoenix email)">
                      <select className="input" value={form.finance.decision || ''} onChange={(e) => setF('decision', e.target.value)}>
                        <option value="">Not applied yet</option>
                        {['Pending', 'Approved', 'Declined'].map((d) => <option key={d}>{d}</option>)}
                      </select>
                    </Field>
                  </div>
                )}
                <p className="text-xs text-slate-500">Same price whether they pay upfront or use finance: no surcharge. Deposit up to 25%, subject to Phoenix and lender rules. Use only the approved Phoenix calculator: don’t do your own calculations, recommend a term or fill in the application.</p>
              </div>
            )}
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium text-brand-700">Approved finance wording (training: check with Phoenix before customer use)</summary>
              <dl className="mt-2 space-y-2">
                {FINANCE_SCRIPTS.map((f) => (
                  <div key={f.when}>
                    <dt className="text-xs font-semibold text-slate-500">{f.when}</dt>
                    <dd className="text-sm text-slate-700">“{f.say}”</dd>
                  </div>
                ))}
              </dl>
            </details>
          </Card>

          {hasEv && (
          <Card title="OZEV progress" subtitle={'Funding currently scheduled until ' + FUNDING_ENDS}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Stage">
                <select className="input" value={form.ozev.stage || ''} onChange={(e) => setO('stage', e.target.value)}>
                  <option value="">Not an OZEV job</option>
                  {[...OZEV_STAGES, ...OZEV_CLOSED_STAGES].map((x) => <option key={x}>{x}</option>)}
                </select>
              </Field>
              <Field label="Government reference"><input className="input" value={form.ozev.reference || ''} onChange={(e) => setO('reference', e.target.value)} /></Field>
              <Field label="Written approval received"><input className="input" type="date" value={form.ozev.approvalReceivedAt || ''} onChange={(e) => setO('approvalReceivedAt', e.target.value)} /></Field>
              <div />
              <Field label="Installation deadline"><input className="input" type="date" value={form.ozev.installDeadline || ''} onChange={(e) => setO('installDeadline', e.target.value)} /></Field>
              <Field label="Claim deadline"><input className="input" type="date" value={form.ozev.claimDeadline || ''} onChange={(e) => setO('claimDeadline', e.target.value)} /></Field>
            </div>
            <p className="mt-3 text-xs text-slate-500">“Approved” and later stages need the reference and the date OZEV’s written confirmation arrived. The customer applies themselves: explain the requirements, never apply or sign declarations for them, and never ask for their government login.</p>
          </Card>
          )}

          <Card title="Notes">
            <textarea className="input" rows={4} maxLength={4000} value={s.notes || ''} onChange={(e) => setS('notes', e.target.value)} placeholder="Answers to follow up, issues sent to compliance or technical..." />
            <Field label="Lead status">
              <select className="input mt-1" value={form.status || 'New'} onChange={(e) => set('status', e.target.value)}>
                {LEAD_STATUSES.map((x) => <option key={x}>{x}</option>)}
              </select>
            </Field>
          </Card>
        </fieldset>

        <div>
          <div className="xl:sticky xl:top-4 space-y-4">
            {hasSolar && (
              <SolarResult
                answers={sAnswers}
                products={solarProducts}
                outcome={form.solar?.outcome}
                touched={solarTouched}
                canEdit={canEdit}
                onOutcome={(k) => { setSolarTouched(true); setSolar({ ...form.solar, outcome: k }) }}
                onUseSuggestion={() => { setSolarTouched(false); setSolar({ ...form.solar, outcome: '' }) }}
              />
            )}
            {hasEv && (
              <>
            <Card title="EV screening">
              <p className="text-xs text-slate-400">Scheme to check</p>
              <p className="text-sm font-semibold text-slate-900">{scheme ? SCHEMES[scheme].label : 'Answer the property and parking questions'}</p>

              <p className="mt-4 text-xs text-slate-400">Preliminary outcome {suggestion && !outcomeTouched && '(suggested)'}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {Object.entries(OPTIONS.outcome).map(([k, label]) => (
                  <button key={k} type="button" disabled={!canEdit}
                    onClick={() => { setOutcomeTouched(true); setS('outcome', k) }}
                    className={'rounded-full px-2.5 py-1 text-xs font-medium ' + (outcome === k ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
                    {label}
                  </button>
                ))}
              </div>
              {outcomeTouched && suggestion && outcome !== suggestion && (
                <p className="mt-1 text-xs text-amber-700">The answers suggest “{OPTIONS.outcome[suggestion]}”. <button type="button" className="underline" onClick={() => { setOutcomeTouched(false); setS('outcome', '') }}>Use suggestion</button></p>
              )}
              <p className="mt-2 text-xs text-slate-500">Never mark a customer as approved: OZEV decides.</p>

              {flags.length > 0 && (
                <ul className="mt-4 space-y-1.5">
                  {flags.map((f) => (
                    <li key={f.text} className={'rounded-md px-2.5 py-1.5 text-xs ' + (f.level === 'stop' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900')}>
                      <span className="font-semibold">{f.level === 'stop' ? 'Rules it out: ' : 'Check: '}</span>{f.text}
                    </li>
                  ))}
                </ul>
              )}
              {estimate && (
                <p className="mt-4 text-sm">Estimated grant <span className="font-semibold text-emerald-700">{money(estimate.grant)}</span> · customer pays {money(estimate.customerPays)}</p>
              )}
              {outcome && <div className="mt-3"><Badge tone={OUTCOME_TONE[outcome]}>{OPTIONS.outcome[outcome]}</Badge></div>}
            </Card>

            <Card title="Say this, not that">
              <ul className="space-y-2 text-xs">
                {SAY_THIS.map(([good, bad]) => (
                  <li key={good}>
                    <p className="text-emerald-800">✓ “{good}”</p>
                    <p className="text-red-700 line-through decoration-red-300">✗ “{bad}”</p>
                  </li>
                ))}
              </ul>
              <div className="mt-3 space-y-1">
                {LINKS.map((l) => <a key={l.key} href={l.url} target="_blank" rel="noreferrer" className="block text-xs text-brand-600 hover:underline">{l.label}</a>)}
              </div>
              <p className="mt-3 text-xs text-slate-500">Escalate uncertain eligibility, related-party applications, grant-history disputes, technical restrictions, missing approvals or close deadlines to management.</p>
            </Card>
              </>
            )}
            {canEdit && <button className="btn-primary w-full" disabled={busy}>{busy ? 'Saving...' : 'Save lead'}</button>}
          </div>
        </div>
      </div>
    </form>
  )
}

/** Solar / battery answers for the API: numbers, rough sizing and the outcome. */
function solarPayload(solar = {}, answers, products, touched) {
  const num = (v) => (v === '' || v == null ? undefined : Number(v))
  const size = sizing(answers, products)
  return {
    ...solar,
    roofPanels: num(solar.roofPanels), annualKwh: num(solar.annualKwh), monthlyBill: num(solar.monthlyBill),
    existingKwp: num(solar.existingKwp), budget: num(solar.budget),
    surveyDate: solar.surveyDate || null,
    estimatedKwp: size.kWp ?? undefined,
    estimatedGeneration: size.generation ?? undefined,
    estimatedBatteryKwh: size.batteryKwh ?? undefined,
    dnoRoute: size.dno || '',
    outcome: (touched ? solar.outcome : suggestedSolarOutcome(answers, products)) || '',
  }
}
