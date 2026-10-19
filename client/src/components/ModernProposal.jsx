import { useEffect, useRef, useState } from 'react'
import { Modal, Field, Banner } from './ui'

/*
 * Turns an Easy-PV customer proposal PDF into our modern-style proposal:
 * reads it in the browser (reports/easyPvProposal.js), shows what it found so
 * the details can be checked and corrected, then builds the new PDF
 * (reports/modernProposal.js). Nothing is uploaded anywhere.
 *
 *   source: { buffer: ArrayBuffer, name } to start from a PDF we already have
 *           (e.g. one fetched from Easy-PV), or null to let the user pick one.
 */

const ORIENTATION_KEY = 'wp.proposalOrientation'
const savedOrientation = () => {
  try { return localStorage.getItem(ORIENTATION_KEY) === 'portrait' ? 'portrait' : 'landscape' } catch { return 'landscape' }
}

const money = (n) => (n == null ? '--' : '£' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const number = (n, unit) => (n == null ? '--' : Number(n).toLocaleString('en-GB') + (unit ? ' ' + unit : ''))

export default function ModernProposalModal({ open, onClose, source = null }) {
  const [state, setState] = useState({ step: 'pick', error: '' })
  const [parsed, setParsed] = useState(null)
  const [form, setForm] = useState({ customerName: '', address: '', preparedBy: '' })
  const [orientation, setOrientation] = useState(savedOrientation)
  const chooseOrientation = (value) => {
    setOrientation(value)
    try { localStorage.setItem(ORIENTATION_KEY, value) } catch { /* not remembered */ }
  }
  const fileInput = useRef(null)

  const read = async (buffer, name) => {
    setState({ step: 'reading', error: '', name })
    try {
      const { parseEasyPvProposal } = await import('../reports/easyPvProposal')
      const result = await parseEasyPvProposal(buffer)
      const p = result.proposal
      if (!p.customer.name && p.quote.total == null && !p.system.kw) {
        throw new Error('This doesn’t look like an Easy-PV customer proposal -- no customer, system or quote was found in it.')
      }
      setParsed(result)
      setForm({ customerName: p.customer.name || '', address: p.customer.address.join(', '), preparedBy: p.quote.by || '' })
      setState({ step: 'ready', error: '', name })
    } catch (err) {
      setParsed(null)
      setState({ step: 'pick', error: err.message || 'Could not read that PDF.' })
    }
  }

  useEffect(() => {
    if (!open) return
    setParsed(null)
    setState({ step: 'pick', error: '' })
    if (source?.buffer) read(source.buffer, source.name)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source])

  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      setState({ step: 'pick', error: 'Choose a PDF file.' })
      return
    }
    read(await file.arrayBuffer(), file.name)
  }

  const build = async () => {
    setState((s) => ({ ...s, step: 'building', error: '' }))
    try {
      const { exportModernProposal } = await import('../reports/modernProposal')
      await exportModernProposal({
        proposal: parsed.proposal,
        images: parsed.images,
        orientation,
        overrides: { customerName: form.customerName.trim(), address: form.address.trim(), preparedBy: form.preparedBy.trim() },
      })
      setState((s) => ({ ...s, step: 'ready' }))
    } catch (err) {
      setState((s) => ({ ...s, step: 'ready', error: 'Could not build the proposal: ' + err.message }))
    }
  }

  const p = parsed?.proposal
  const images = parsed?.images
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })

  return (
    <Modal open={open} onClose={onClose} title="Modern proposal" width="max-w-2xl">
      <Banner onDismiss={() => setState((s) => ({ ...s, error: '' }))}>{state.error}</Banner>

      {state.step === 'pick' && (
        <div className="text-center py-6">
          <p className="text-sm text-slate-600">
            Choose a customer proposal PDF exported from Easy-PV. We&rsquo;ll rebuild it as a clean, modern proposal with
            your figures, satellite layout and quote.
          </p>
          <input ref={fileInput} type="file" accept="application/pdf,.pdf" className="hidden" onChange={pick} />
          <button className="btn-primary mt-4" onClick={() => fileInput.current?.click()}>Choose PDF</button>
          <p className="text-xs text-slate-400 mt-3">The PDF is read on this computer and isn&rsquo;t uploaded.</p>
        </div>
      )}

      {state.step === 'reading' && (
        <p className="py-10 text-center text-sm text-slate-400">Reading {state.name || 'the proposal'}...</p>
      )}

      {p && (state.step === 'ready' || state.step === 'building') && (
        <div className="space-y-4">
          <p className="text-xs text-slate-400 break-words">From {state.name}</p>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['System', number(p.system.kw, 'kW')],
              ['Generation', number(p.performance.generation, 'kWh/yr')],
              ['Year-one saving', p.finance.saving == null ? '--' : '£' + Number(p.finance.saving).toLocaleString('en-GB')],
              ['Total inc VAT', money(p.quote.total)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-slate-50 px-3 py-2">
                <dt className="text-[11px] text-slate-400">{label}</dt>
                <dd className="text-sm font-semibold text-slate-800">{value}</dd>
              </div>
            ))}
          </dl>

          <p className="text-xs text-slate-500">
            {[
              p.system.panelCount && p.system.panelCount + ' panels',
              p.quote.items.length && p.quote.items.length + ' quote line' + (p.quote.items.length === 1 ? '' : 's'),
              p.cashflow.length && p.cashflow.length + '-year cash flow',
              images.layout ? 'satellite layout' : null,
              Object.keys(images.products).length && Object.keys(images.products).length + ' product photos',
            ].filter(Boolean).join(' · ')}
          </p>

          {parsed.missing.length > 0 && (
            <Banner kind="error">
              Not found in this PDF: {parsed.missing.join(', ')}. Those parts are left out of the new proposal.
            </Banner>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Customer name"><input className="input" value={form.customerName} onChange={set('customerName')} /></Field>
            <Field label="Prepared by"><input className="input" value={form.preparedBy} onChange={set('preparedBy')} /></Field>
          </div>
          <Field label="Address"><input className="input" value={form.address} onChange={set('address')} /></Field>

          <div>
            <p className="label">Page layout</p>
            <div className="inline-flex gap-1 p-1 rounded-xl bg-slate-50 border border-slate-100" role="radiogroup" aria-label="Page layout">
              {[
                ['landscape', 'Landscape', 'w-5 h-3.5'],
                ['portrait', 'Portrait', 'w-3.5 h-5'],
              ].map(([value, label, shape]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={orientation === value}
                  onClick={() => chooseOrientation(value)}
                  className={'flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ' +
                    (orientation === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
                >
                  <span className={'inline-block rounded-[3px] border-[1.5px] border-current ' + shape} />
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {orientation === 'portrait' ? 'A4 portrait: for printing and email attachments.' : 'A4 landscape: best on screen and for presenting.'}
            </p>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            {!source && <button className="btn-secondary" onClick={() => { setParsed(null); setState({ step: 'pick', error: '' }) }}>Choose another PDF</button>}
            <button className="btn-primary" disabled={state.step === 'building'} onClick={build}>
              {state.step === 'building' ? 'Building...' : 'Download modern proposal'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
