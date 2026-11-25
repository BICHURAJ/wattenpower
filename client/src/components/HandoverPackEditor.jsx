import { Modal, Field } from './ui'
import { usePhotoUrl } from './Photos'
import { handoverSectionsFor } from '../processes'
import { MAX_PACK_PHOTOS } from '../reports/handover'

// Edit what goes into the handover pack PDF before downloading it: the
// customer details, the installation summary, which checklist sections to
// print, the safety notes, extra notes, photos and the sign-off. Edits are
// for this download only -- the handover record itself isn't changed.

function Group({ title, hint, children }) {
  return (
    <section className="rounded-xl ring-1 ring-slate-200">
      <header className="px-4 pt-3 pb-2 border-b border-slate-100">
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
        {hint && <p className="text-[11px] text-slate-400 mt-0.5">{hint}</p>}
      </header>
      <div className="p-4 space-y-3">{children}</div>
    </section>
  )
}

function PhotoChoice({ photo, chosen, caption, onToggle, onCaption, disabled }) {
  const url = usePhotoUrl(photo.id, 'thumb')
  return (
    <div className={'rounded-xl ring-1 overflow-hidden ' + (chosen ? 'ring-brand-300' : 'ring-slate-200 opacity-60')}>
      <label className="block cursor-pointer">
        <div className="aspect-[4/3] bg-slate-50 grid place-items-center text-xs text-slate-400">
          {url ? <img src={url} alt={photo.caption || 'Completion photo'} className="w-full h-full object-cover" /> : 'Loading...'}
        </div>
        <span className="flex items-center gap-2 px-2 pt-2 text-xs text-slate-600">
          <input type="checkbox" checked={chosen} disabled={disabled && !chosen} onChange={onToggle} />
          Include
        </span>
      </label>
      <input className="input text-xs m-2 w-[calc(100%-1rem)]" placeholder="Caption" value={caption} disabled={!chosen} onChange={(e) => onCaption(e.target.value)} />
    </div>
  )
}

export default function HandoverPackEditor({ open, pack, setPack, products, photos, completed, busy, onReset, onDownload, onClose }) {
  if (!open || !pack) return null
  const set = (patch) => setPack({ ...pack, ...patch })
  const setCustomer = (key) => (e) => set({ customer: { ...pack.customer, [key]: e.target.value } })
  const setFact = (i, patch) => set({ facts: pack.facts.map((f, j) => (j === i ? { ...f, ...patch } : f)) })
  const moveFact = (i, by) => {
    const facts = [...pack.facts]
    const [f] = facts.splice(i, 1)
    facts.splice(i + by, 0, f)
    set({ facts })
  }
  const setGuide = (key, patch) => set({ guidance: { ...pack.guidance, [key]: { ...pack.guidance[key], ...patch } } })

  const chosen = new Map(pack.photos.map((p) => [p.id, p]))
  const togglePhoto = (photo) => set({
    photos: chosen.has(photo.id)
      ? pack.photos.filter((p) => p.id !== photo.id)
      // Keep the photos in the order they were taken.
      : photos.filter((p) => p.id === photo.id || chosen.has(p.id)).map((p) => chosen.get(p.id) || { id: p.id, caption: p.caption || '', createdAt: p.createdAt }),
  })
  const setCaption = (id, caption) => set({ photos: pack.photos.map((p) => (p.id === id ? { ...p, caption } : p)) })

  return (
    <Modal open={open} title="Edit handover pack" onClose={onClose} width="max-w-3xl">
      <div className="space-y-4">
        <p className="text-xs text-slate-500">
          Changes here only affect the PDF you download now, not the handover record.
          {!completed && ' The pack is marked DRAFT until the handover is completed.'}
        </p>

        <Group title="Prepared for">
          <Field label="Customer name"><input className="input" value={pack.customer.name} onChange={setCustomer('name')} /></Field>
          <Field label="Address"><textarea className="input" rows="2" value={pack.customer.address} onChange={setCustomer('address')} /></Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Phone"><input className="input" value={pack.customer.phone} onChange={setCustomer('phone')} /></Field>
            <Field label="Email"><input type="email" className="input" value={pack.customer.email} onChange={setCustomer('email')} /></Field>
          </div>
        </Group>

        <Group title="Your installation" hint="The summary beside the customer details. Change, reorder, remove or add lines.">
          {pack.facts.map((f, i) => (
            <div key={i} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input className="input sm:w-40" placeholder="Label" value={f.label} onChange={(e) => setFact(i, { label: e.target.value })} />
              <input className="input flex-1 min-w-0" placeholder="Value" value={f.value} onChange={(e) => setFact(i, { value: e.target.value })} />
              <span className="flex shrink-0">
                <button type="button" className="btn-ghost px-2 py-1" title="Move up" disabled={i === 0} onClick={() => moveFact(i, -1)}>&uarr;</button>
                <button type="button" className="btn-ghost px-2 py-1" title="Move down" disabled={i === pack.facts.length - 1} onClick={() => moveFact(i, 1)}>&darr;</button>
                <button type="button" className="btn-ghost px-2 py-1 text-red-600" title="Remove" onClick={() => set({ facts: pack.facts.filter((_, j) => j !== i) })}>&times;</button>
              </span>
            </div>
          ))}
          <button type="button" className="text-brand-600 text-sm hover:underline" onClick={() => set({ facts: [...pack.facts, { label: '', value: '' }] })}>+ Add line</button>
        </Group>

        <Group title="Checklist sections" hint="The recorded answers print as they are; untick a section to leave it out.">
          {handoverSectionsFor(products).map((s) => (
            <label key={s.key} className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-1" checked={pack.sections[s.key] !== false} onChange={(e) => set({ sections: { ...pack.sections, [s.key]: e.target.checked } })} />
              <span>{s.title} <span className="block text-[11px] text-slate-400">{s.reference}</span></span>
            </label>
          ))}
        </Group>

        <Group title="Additional notes" hint="Printed in its own section after the checklist, e.g. extra equipment, warranty or follow-up details.">
          <textarea className="input" rows="4" value={pack.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Anything else the customer should know..." />
        </Group>

        <Group title="Using your system safely">
          {Object.entries(pack.guidance).map(([key, g]) => (
            <div key={key} className="space-y-2 rounded-lg bg-slate-50 p-3">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input type="checkbox" checked={g.include} onChange={(e) => setGuide(key, { include: e.target.checked })} />
                Include
              </label>
              {g.include && (
                <>
                  <Field label="Title"><input className="input" value={g.title} onChange={(e) => setGuide(key, { title: e.target.value })} /></Field>
                  <Field label="How to isolate"><textarea className="input" rows="3" value={g.isolate} onChange={(e) => setGuide(key, { isolate: e.target.value })} /></Field>
                  <Field label="Care tips (one per line)"><textarea className="input" rows="4" value={g.care} onChange={(e) => setGuide(key, { care: e.target.value })} /></Field>
                </>
              )}
            </div>
          ))}
          <Field label="Inspection and contact line"><textarea className="input" rows="2" value={pack.contactLine} onChange={(e) => set({ contactLine: e.target.value })} /></Field>
        </Group>

        <Group title="Completion photos" hint={photos.length ? pack.photos.length + ' of ' + photos.length + ' chosen (up to ' + MAX_PACK_PHOTOS + ')' : undefined}>
          {!photos.length ? <p className="text-sm text-slate-400">No completion photos on this job. Add them in the Photos tab.</p> : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {photos.map((p) => (
                <PhotoChoice
                  key={p.id}
                  photo={p}
                  chosen={chosen.has(p.id)}
                  caption={chosen.get(p.id)?.caption ?? p.caption ?? ''}
                  disabled={pack.photos.length >= MAX_PACK_PHOTOS}
                  onToggle={() => togglePhoto(p)}
                  onCaption={(c) => setCaption(p.id, c)}
                />
              ))}
            </div>
          )}
        </Group>

        <Group title="Sign-off">
          <Field label="Declaration"><textarea className="input" rows="3" value={pack.declaration} onChange={(e) => set({ declaration: e.target.value })} /></Field>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Engineer name"><input className="input" value={pack.engineerName} onChange={(e) => set({ engineerName: e.target.value })} /></Field>
            <Field label="Customer name"><input className="input" value={pack.customerSignName} onChange={(e) => set({ customerSignName: e.target.value })} /></Field>
            <Field label="Date"><input className="input" value={pack.signDate} onChange={(e) => set({ signDate: e.target.value })} placeholder="Leave blank to sign by hand" /></Field>
          </div>
          <Field label="Prepared by"><input className="input" value={pack.preparedBy} onChange={(e) => set({ preparedBy: e.target.value })} /></Field>
        </Group>

        <div className="flex flex-wrap justify-between gap-2 pt-1">
          <button type="button" className="btn-ghost text-sm" onClick={onReset} disabled={busy}>Reset to original</button>
          <span className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
            <button type="button" className="btn-primary" disabled={busy} onClick={onDownload}>{busy ? 'Creating PDF...' : 'Download pack'}</button>
          </span>
        </div>
      </div>
    </Modal>
  )
}
