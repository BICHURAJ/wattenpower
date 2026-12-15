import { useEffect, useState } from 'react'

// Section 9 of a works order, "Issue and acceptance", as it's printed in the
// Word file: who issued it for Watten Power and who accepted it for the
// subcontractor, with their signatures and dates. Used on the staff page
// (pages/WorksOrders.jsx) and the subcontractor's signing page
// (pages/SignWorksOrder.jsx), which load the signature pictures differently.

const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '')
const time = (d) => new Date(d).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** A signature picture, fetched as a blob (the staff API needs the sign-in token). */
function SignatureImage({ load, alt }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let objectUrl = ''
    let live = true
    load().then((blob) => {
      objectUrl = URL.createObjectURL(blob)
      if (live) setUrl(objectUrl)
      else URL.revokeObjectURL(objectUrl)
    }).catch(() => live && setFailed(true))
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [load])
  if (failed) return <span className="text-xs text-slate-400">Signature couldn’t be loaded</span>
  if (!url) return <span className="block h-12 w-40 animate-pulse rounded bg-slate-100" />
  return <img src={url} alt={alt} className="block h-14 max-w-full object-contain object-left" />
}

/**
 * party: { name, at, signed (has a picture), note, action (buttons) }
 * loadImage(kind): Promise<Blob> for kind 'issued' | 'accepted'.
 */
function Party({ heading, tone, party, kind, loadImage }) {
  const [load] = useState(() => () => loadImage(kind))
  return (
    <div className="min-w-0">
      <p className={'border-b border-slate-200 pb-2 text-sm font-semibold ' + tone}>{heading}</p>
      <dl className="divide-y divide-slate-100 text-sm">
        <div className="grid grid-cols-[5rem_1fr] gap-3 py-2">
          <dt className="font-medium text-slate-600">Name</dt>
          <dd className="min-w-0 break-words text-slate-900">{party.name || <span className="text-slate-400">--</span>}</dd>
        </div>
        <div className="grid min-h-[5.5rem] grid-cols-[5rem_1fr] items-center gap-3 py-2">
          <dt className="font-medium text-slate-600">Signed</dt>
          <dd className="min-w-0">
            {party.signed ? (
              <>
                <SignatureImage key={String(party.at)} load={load} alt={'Signature of ' + party.name} />
                <span className="mt-1 block text-[11px] text-slate-500">Signed electronically {time(party.at)}</span>
                {party.note && <p className="mt-1.5 text-xs text-slate-500">{party.note}</p>}
                {party.action && <div className="mt-2">{party.action}</div>}
              </>
            ) : (
              <div className="space-y-2">
                {party.note && <p className="text-xs text-slate-500">{party.note}</p>}
                {party.action && <div>{party.action}</div>}
              </div>
            )}
          </dd>
        </div>
        <div className="grid grid-cols-[5rem_1fr] gap-3 py-2">
          <dt className="font-medium text-slate-600">Date</dt>
          <dd className="text-slate-900">{day(party.at) || <span className="text-slate-400">--</span>}</dd>
        </div>
      </dl>
    </div>
  )
}

export default function IssueAcceptance({ issued, accepted, loadImage }) {
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <Party heading="Issued by Watten Power Limited" tone="text-brand-700" party={issued} kind="issued" loadImage={loadImage} />
      <Party heading="Accepted by the Subcontractor" tone="text-emerald-700" party={accepted} kind="accepted" loadImage={loadImage} />
    </div>
  )
}
