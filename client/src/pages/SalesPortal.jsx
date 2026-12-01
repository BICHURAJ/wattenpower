import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { money, shortDate } from '../api'
import { PageHeader, Card, Badge, Banner, Loading, StatCard, useFetch } from '../components/ui'
import { ProductChips } from '../processes'

// Sales Portal: the sales team's EV, solar and battery pipeline -- quotes by
// stage and product, this month's wins, conversion, and quotes to follow up
// (server: GET /api/sales/summary in routes/sales.js).

const PRODUCT_LABEL = { ev: 'EV charging', solar: 'Solar PV', battery: 'Battery storage' }
const gbp0 = (v) => '£' + Math.round(Number(v) || 0).toLocaleString('en-GB')

export default function SalesPortal() {
  return (
    <>
      <PageHeader title="Sales Portal" subtitle="EV, solar and battery pipeline">
        <Link to="/quotations/new" className="btn-primary">+ New quotation</Link>
      </PageHeader>
      <Overview />
    </>
  )
}

// --- Overview ----------------------------------------------------------------------

function Overview() {
  const [mine, setMine] = useState(false)
  const { data, loading, error } = useFetch('/sales/summary' + (mine ? '?mine=1' : ''))
  const navigate = useNavigate()

  if (loading && !data) return <Loading />
  if (error) return <Banner>{error}</Banner>
  const d = data
  const stages = ['Draft', 'Sent', 'Accepted', 'Declined', 'Expired']
  const maxStage = Math.max(1, ...stages.map((s) => d.stage[s].value))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="text-sm text-slate-500">Showing</span>
        {[[false, 'Everyone'], [true, 'My deals']].map(([value, label]) => (
          <button key={label} type="button" onClick={() => setMine(value)}
            className={'rounded-full px-3 py-1 text-xs font-medium ' + (mine === value ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Open pipeline" value={gbp0(d.openValue)} hint={d.stage.Draft.count + ' draft · ' + d.stage.Sent.count + ' sent'} />
        <StatCard label="Won this month" value={gbp0(d.wonThisMonth.value)} hint={d.wonThisMonth.count + ' accepted'} />
        <StatCard label="Conversion" value={d.conversion == null ? '--' : d.conversion + '%'} hint="Accepted of accepted + declined" />
        <StatCard label="To follow up" value={d.followUps.length} hint="Sent a week+ ago or expiring soon" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Pipeline by stage" className="lg:col-span-2">
          <ul className="space-y-3">
            {stages.map((s) => (
              <li key={s}>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-700">{s} <span className="text-slate-400">· {d.stage[s].count}</span></span>
                  <span className="font-medium text-slate-900">{gbp0(d.stage[s].value)}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-slate-100">
                  <div className={'h-2 rounded-full ' + (s === 'Accepted' ? 'bg-emerald-500' : s === 'Declined' || s === 'Expired' ? 'bg-slate-300' : 'bg-brand-500')}
                    style={{ width: Math.max(2, (d.stage[s].value / maxStage) * 100) + '%' }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Open deals by product">
          <ul className="space-y-3">
            {['ev', 'solar', 'battery'].map((p) => (
              <li key={p} className="flex items-center justify-between gap-2 text-sm">
                <ProductChips products={[p]} />
                <span className="text-slate-500">{d.product[p].count} · <span className="font-medium text-slate-900">{gbp0(d.product[p].value)}</span></span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Follow up" subtitle="Sent over a week ago, or running out within a week" bodyClass="">
          <QuoteList rows={d.followUps} empty="Nothing to chase. Nice." onOpen={(q) => navigate('/quotations/' + q._id)} showAge />
        </Card>
        <Card title="Recent quotations" bodyClass="">
          <QuoteList rows={d.recent} empty="No quotations yet." onOpen={(q) => navigate('/quotations/' + q._id)} />
        </Card>
      </div>
    </div>
  )
}

function QuoteList({ rows, empty, onOpen, showAge }) {
  if (!rows.length) return <p className="px-5 py-8 text-center text-sm text-slate-400">{empty}</p>
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((q) => (
        <li key={q._id}>
          <button type="button" onClick={() => onOpen(q)} className="w-full text-left px-5 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-slate-800 truncate">{q.quoteNo} · {q.client}</span>
              <span className="block text-xs text-slate-500 truncate">
                {(q.products || []).map((p) => PRODUCT_LABEL[p]).join(' + ')}
                {q.financeOption && q.financeOption !== 'None' ? ' · ' + q.financeOption : ''}
                {showAge && q.sentDaysAgo != null ? ' · sent ' + q.sentDaysAgo + ' days ago' : ''}
                {showAge && q.validUntil ? ' · valid to ' + shortDate(q.validUntil) : ''}
              </span>
            </span>
            <span className="flex items-center gap-2 shrink-0">
              <span className="text-sm text-slate-700">{money(q.total)}</span>
              <Badge>{q.status}</Badge>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
