import { useEffect, useState } from 'react'
import adminClient from '../api/adminClient'
import { useToast } from '../../context/ToastContext'
import { apiErrorMessage } from '../../utils/apiError'

// Errors recorded by the error monitor (backend services/errorMonitor.service.js): server faults
// and errors in members' browsers, one row per kind of error with how often it happened. Mark one
// resolved once it is fixed; if it happens again it opens itself and an alert email goes out.

const BTN = 'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40'
const LIMIT = 30

function ago(d) {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function ErrorRow({ e, onChanged }) {
  const { showToast } = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function setResolved(resolved) {
    setBusy(true)
    try {
      await adminClient.post(`/errors/${e.id}/resolve`, { resolved })
      showToast(resolved ? 'Marked resolved' : 'Opened again', 'success')
      onChanged()
    } catch (err) {
      showToast(apiErrorMessage(err, 'Could not update'), 'error')
    }
    setBusy(false)
  }

  return (
    <li className="px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <button type="button" onClick={() => setOpen((o) => !o)} className="min-w-0 flex-1 text-left">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${e.source === 'server' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
              {e.source === 'server' ? 'Server' : 'Browser'}
            </span>
            <span className="text-xs text-gray-500">{e.count}× · last {ago(e.last_seen)} · first {ago(e.first_seen)}</span>
          </div>
          <p className="mt-1 font-mono text-sm text-gray-900 break-words">{e.message}</p>
          {e.path && <p className="mt-0.5 text-xs text-gray-500 break-all">{e.method ? `${e.method} ` : ''}{e.path}</p>}
        </button>
        <div className="shrink-0">
          {e.resolved_at
            ? <button disabled={busy} onClick={() => setResolved(false)} className={`${BTN} border border-gray-200 text-gray-600 hover:bg-gray-50`}>Open again</button>
            : <button disabled={busy} onClick={() => setResolved(true)} className={`${BTN} bg-emerald-600 text-white hover:bg-emerald-700`}>Mark resolved</button>}
        </div>
      </div>
      {open && (
        <div className="mt-3 space-y-2 text-xs text-gray-600">
          <p>
            {e.signed_in_count > 0 ? `${e.signed_in_count} of ${e.count} times to a signed in member` : 'Not seen by a signed in member'}
            {e.last_username ? ` · last: @${e.last_username}` : ''}
          </p>
          {e.user_agent && <p className="break-all">Browser: {e.user_agent}</p>}
          {e.resolved_at && <p>Resolved {ago(e.resolved_at)} by {e.resolved_by}</p>}
          {e.stack && <pre className="max-h-64 overflow-auto rounded-lg bg-gray-900 p-3 text-[11px] leading-relaxed text-gray-100 whitespace-pre-wrap">{e.stack}</pre>}
          {e.context?.componentStack && (
            <pre className="max-h-40 overflow-auto rounded-lg bg-gray-100 p-3 text-[11px] text-gray-700 whitespace-pre-wrap">{e.context.componentStack}</pre>
          )}
        </div>
      )}
    </li>
  )
}

export default function AdminErrorsPage() {
  const { showToast } = useToast()
  const [status, setStatus] = useState('open')
  const [source, setSource] = useState('')
  const [page, setPage] = useState(1)
  const [tick, setTick] = useState(0)
  const [data, setData] = useState(null)

  useEffect(() => {
    let gone = false
    adminClient.get('/errors', { params: { status, source, page } })
      .then(({ data: d }) => { if (!gone) setData(d) })
      .catch((err) => { if (!gone) showToast(apiErrorMessage(err, 'Could not load errors'), 'error') })
    return () => { gone = true }
  }, [status, source, page, tick, showToast])

  const reload = () => setTick((t) => t + 1)
  const pages = data ? Math.ceil(data.total / LIMIT) : 1

  async function resolveAll() {
    if (!window.confirm('Mark every open error as resolved? Any that happen again will open themselves and alert you.')) return
    try {
      const { data: d } = await adminClient.post('/errors/resolve-all')
      showToast(`${d.resolved} marked resolved`, 'success')
      reload()
    } catch (err) {
      showToast(apiErrorMessage(err, 'Could not update'), 'error')
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Errors</h1>
          <p className="text-sm text-gray-500">
            {data ? `${data.counts.open} open · ${data.counts.open_today} happened in the last 24 hours` : 'Loading…'}
            {' '}· New errors are emailed to you, at most once an hour each.
          </p>
        </div>
        {status === 'open' && data?.counts.open > 0 && (
          <button onClick={resolveAll} className={`${BTN} border border-gray-200 text-gray-600 hover:bg-gray-50`}>Mark all resolved</button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[['open', 'Open'], ['resolved', 'Resolved']].map(([v, label]) => (
          <button key={v} onClick={() => { setStatus(v); setPage(1) }}
            className={`${BTN} ${status === v ? 'bg-violet-600 text-white' : 'border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>{label}</button>
        ))}
        <select value={source} onChange={(e) => { setSource(e.target.value); setPage(1) }} aria-label="Where"
          className="ml-2 border border-gray-200 rounded-lg px-3 py-1.5 text-sm">
          <option value="">Server and browser</option>
          <option value="server">Server only</option>
          <option value="client">Browser only</option>
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        {!data ? (
          <div className="flex items-center justify-center h-40">
            <div className="w-7 h-7 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : data.errors.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-400">{status === 'open' ? 'No open errors. 🎉' : 'Nothing resolved yet.'}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {data.errors.map((e) => <ErrorRow key={`${e.id}-${e.resolved_at}`} e={e} onChanged={reload} />)}
          </ul>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-gray-100">
            <p className="text-xs text-gray-400">Page {page} of {pages}</p>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className={`${BTN} border border-gray-200 text-gray-600`}>Previous</button>
              <button disabled={page >= pages} onClick={() => setPage(page + 1)} className={`${BTN} border border-gray-200 text-gray-600`}>Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
