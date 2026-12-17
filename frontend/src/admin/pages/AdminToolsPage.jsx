import { useCallback, useEffect, useState } from 'react'
import adminClient from '../api/adminClient'
import { useToast } from '../../context/ToastContext'
import { apiErrorMessage } from '../../utils/apiError'

function fmtDate(d) {
  if (!d) return '—'
  return new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const AUDIENCES = [
  { key: 'all', label: 'All Users' },
  { key: 'pro', label: 'Pro Users' },
  { key: 'free', label: 'Free Users' },
]

const EMAIL_LABELS = {
  password_reset_otp: 'Password Reset Code',
  feedback_notification: 'Feedback Notification',
  welcome: 'Welcome / Registration Success',
  unread_message: 'Unread Message (24h)',
  two_factor_enabled: '2FA Enabled',
  password_changed: 'Password Changed',
  email_changed: 'Email Changed',
  website_verified: 'Website Verified',
  website_verify_code: 'Website Verification Code (Representative)',
  admin_new_signup: 'Admin: New Signup',
  kyc_reminder: 'KYC Reminder (finish ID check)',
  kyc_deadline_reminder: 'Verify Within 24 Hours Reminder',
  giveaway_code: 'Christmas Giveaway: Sign In Code',
  pro_ending_soon: 'Free Pro Ending Soon (7 days before)',
  giveaway_draw_winner: 'Christmas Giveaway: Grand Prize Draw Winner',
}

// appName and currentYear are available on every template automatically (merged in by the
// backend's render() for all of them) — listed on each entry below anyway so the admin panel's
// hint is a complete, accurate list of what that specific template can actually use.
const EMAIL_PLACEHOLDERS = {
  password_reset_otp: ['otp', 'name', 'appName', 'currentYear'],
  feedback_notification: ['label', 'username', 'userEmail', 'message', 'appName', 'currentYear'],
  welcome: ['appName', 'name', 'currentYear'],
  kyc_reminder: ['appName', 'name', 'verifyUrl', 'currentYear'],
  unread_message: ['appName', 'name', 'senderName', 'currentYear'],
  two_factor_enabled: ['appName', 'currentYear'],
  password_changed: ['appName', 'currentYear'],
  email_changed: ['appName', 'newEmail', 'currentYear'],
  website_verified: ['appName', 'url', 'currentYear'],
  website_verify_code: ['appName', 'domain', 'code', 'currentYear'],
  admin_new_signup: ['appName', 'username', 'email', 'fullName', 'currentYear'],
  giveaway_code: ['appName', 'code', 'currentYear'],
  pro_ending_soon: ['appName', 'name', 'endDate', 'upgradeUrl', 'currentYear'],
  kyc_deadline_reminder: ['appName', 'name', 'hoursLeft', 'verifyUrl', 'currentYear'],
  giveaway_draw_winner: ['appName', 'prizeName', 'code', 'claimUrl', 'claimDeadline', 'currentYear'],
}

function BroadcastsSection() {
  const [audience, setAudience] = useState('all')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [history, setHistory] = useState([])
  const [loadingHistory, setLoadingHistory] = useState(true)

  const { showToast } = useToast()
  const loadHistory = useCallback(async () => {
    setLoadingHistory(true)
    try {
      const { data } = await adminClient.get('/broadcasts')
      setHistory(data.broadcasts)
    } catch (err) {
      showToast(apiErrorMessage(err, 'Could not load past broadcasts'), 'error')
    }
    setLoadingHistory(false)
  }, [showToast])

  useEffect(() => { loadHistory() }, [loadHistory])

  async function send(e) {
    e.preventDefault()
    setError('')
    setResult('')
    setSending(true)
    try {
      const { data } = await adminClient.post('/broadcasts', { audience, title, body })
      setResult(`Sent to ${data.recipientCount} user${data.recipientCount === 1 ? '' : 's'}.`)
      setTitle('')
      setBody('')
      loadHistory()
    } catch (err) {
      setError(err.response?.data?.error || 'Could not send broadcast')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
        <form onSubmit={send} className="space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">{error}</div>
          )}
          {result && (
            <div className="bg-green-50 border border-green-200 text-green-700 rounded-xl px-4 py-3 text-sm">{result}</div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Audience</label>
            <div className="flex gap-2">
              {AUDIENCES.map((a) => (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => setAudience(a.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    audience === a.key ? 'bg-violet-600 text-white' : 'text-gray-500 border border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Title</label>
            <input
              value={title} onChange={(e) => setTitle(e.target.value)} required
              placeholder="e.g. New feature: Groups"
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Message</label>
            <textarea
              value={body} onChange={(e) => setBody(e.target.value)} required rows={3}
              placeholder="What do you want to tell them?"
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400 resize-none"
            />
          </div>

          <button type="submit" disabled={sending}
            className="bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white font-semibold rounded-xl px-5 py-2.5 text-sm transition-colors flex items-center gap-2">
            {sending && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
            Send Broadcast
          </button>
        </form>
      </div>

      <div>
        <p className="text-sm font-semibold text-gray-700 mb-3">Platform Announcements</p>
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          {loadingHistory ? (
            <div className="flex items-center justify-center h-32">
              <div className="w-6 h-6 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : history.length === 0 ? (
            <p className="text-center text-gray-400 text-sm py-10">No broadcasts sent yet</p>
          ) : (
            <div className="divide-y divide-gray-50">
              {history.map((b) => (
                <div key={b.broadcast_id} className="px-6 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-gray-800">{b.title}</p>
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 shrink-0 capitalize">
                      {b.audience}
                    </span>
                  </div>
                  <p className="text-sm text-gray-500 mt-0.5">{b.body}</p>
                  <p className="text-xs text-gray-400 mt-1">
                    {fmtDate(b.created_at)} · {b.recipient_count} recipient{b.recipient_count === 1 ? '' : 's'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function SystemEmailRow({ email, onSaved }) {
  const [enabled, setEnabled] = useState(email.enabled)
  const [subject, setSubject] = useState(email.subject)
  const [bodyHtml, setBodyHtml] = useState(email.body_html)
  const [saving, setSaving] = useState(false)
  const [savedMsg, setSavedMsg] = useState('')
  const dirty = enabled !== email.enabled || subject !== email.subject || bodyHtml !== email.body_html

  async function toggleEnabled() {
    const next = !enabled
    setEnabled(next)
    try {
      const { data } = await adminClient.patch(`/system-emails/${email.email_key}`, { enabled: next })
      onSaved(data.email)
    } catch {
      setEnabled(!next)
    }
  }

  async function save() {
    setSaving(true)
    setSavedMsg('')
    try {
      const { data } = await adminClient.patch(`/system-emails/${email.email_key}`, { subject, body_html: bodyHtml })
      onSaved(data.email)
      setSavedMsg('Saved.')
      setTimeout(() => setSavedMsg(''), 2000)
    } catch {
      setSavedMsg('Could not save.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-gray-800">{EMAIL_LABELS[email.email_key] || email.email_key}</p>
          <p className="text-xs text-gray-400">
            Placeholders: {(EMAIL_PLACEHOLDERS[email.email_key] || []).map((p) => `{{${p}}}`).join(', ')}
          </p>
        </div>
        <button
          onClick={toggleEnabled}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${enabled ? 'bg-violet-600' : 'bg-gray-200'}`}
        >
          <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${enabled ? 'translate-x-5' : ''}`} />
        </button>
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Subject</label>
        <input
          value={subject} onChange={(e) => setSubject(e.target.value)}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Body (HTML)</label>
        <textarea
          value={bodyHtml} onChange={(e) => setBodyHtml(e.target.value)} rows={6}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-violet-400 resize-y"
        />
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={!dirty || saving}
          className="text-xs font-semibold px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white transition-colors"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        {savedMsg && <span className="text-xs text-gray-500">{savedMsg}</span>}
      </div>
    </div>
  )
}

function SystemEmailsSection() {
  const [emails, setEmails] = useState([])
  const [loading, setLoading] = useState(true)

  const { showToast } = useToast()
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await adminClient.get('/system-emails')
      setEmails(data.emails)
    } catch (err) {
      showToast(apiErrorMessage(err, 'Could not load system emails'), 'error')
    }
    setLoading(false)
  }, [showToast])

  useEffect(() => { load() }, [load])

  function handleSaved(updated) {
    setEmails((prev) => prev.map((e) => (e.email_key === updated.email_key ? updated : e)))
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-48">
        <div className="w-7 h-7 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {emails.map((email) => (
        <SystemEmailRow key={email.email_key} email={email} onSaved={handleSaved} />
      ))}
    </div>
  )
}

function FounderWelcomeSection() {
  const { showToast } = useToast()
  const [loaded, setLoaded] = useState(null)
  const [fallback, setFallback] = useState(null)
  const [enabled, setEnabled] = useState(true)
  const [username, setUsername] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  function apply(data) {
    setLoaded(data.settings)
    setFallback(data.fallbackUsername)
    setEnabled(data.settings.enabled)
    setUsername(data.settings.founder_username || '')
    setMessage(data.settings.message)
  }

  useEffect(() => {
    adminClient.get('/founder-welcome')
      .then(({ data }) => apply(data))
      .catch((err) => showToast(apiErrorMessage(err, 'Could not load the founder welcome'), 'error'))
  }, [showToast])

  async function save(patch) {
    setSaving(true)
    try {
      const { data } = await adminClient.patch('/founder-welcome', patch)
      apply(data)
      showToast('Saved', 'success')
    } catch (err) {
      showToast(apiErrorMessage(err, 'Could not save'), 'error')
    } finally {
      setSaving(false)
    }
  }

  if (!loaded) {
    return (
      <div className="flex items-center justify-center h-48">
        <div className="w-7 h-7 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  const dirty = username !== (loaded.founder_username || '') || message !== loaded.message
  const firstName = 'Jan'
  const preview = message.replace(/\{\{\s*name\s*\}\}/g, firstName)

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-gray-800">Founder welcome</p>
          <p className="text-xs text-gray-400">
            When a new member's ID check passes, the founder is added to their contacts and this message arrives in a chat from the founder's account. Each member gets it once.
          </p>
        </div>
        <button
          onClick={() => { const next = !enabled; setEnabled(next); save({ enabled: next }) }}
          disabled={saving}
          aria-label={enabled ? 'Turn off the founder welcome' : 'Turn on the founder welcome'}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${enabled ? 'bg-violet-600' : 'bg-gray-200'}`}
        >
          <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${enabled ? 'translate-x-5' : ''}`} />
        </button>
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Founder's Pulse username</label>
        <input
          value={username} onChange={(e) => setUsername(e.target.value)}
          placeholder={fallback ? `Empty uses the giveaway host: ${fallback}` : 'e.g. eddietabus'}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Message ({'{{name}}'} becomes the member's first name)</label>
        <textarea
          value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={2000}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400 resize-y"
        />
      </div>
      <div>
        <p className="text-xs font-medium text-gray-500 mb-1">Preview for a member called {firstName}</p>
        <p className="text-sm text-gray-700 bg-violet-50 rounded-xl px-3 py-2 whitespace-pre-wrap">{preview}</p>
      </div>
      <button
        onClick={() => save({ founder_username: username, message })}
        disabled={!dirty || saving || !message.trim()}
        className="text-xs font-semibold px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white transition-colors"
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
    </div>
  )
}

const TABS = [
  { key: 'broadcasts', label: 'Broadcasts' },
  { key: 'emails', label: 'System Emails' },
  { key: 'welcome', label: 'Founder Welcome' },
]

export default function AdminToolsPage() {
  const [tab, setTab] = useState('broadcasts')

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Admin Tools</h1>
        <p className="text-sm text-gray-500">Broadcast notifications and configure automatic emails</p>
      </div>

      <div className="flex gap-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
              tab === t.key ? 'bg-violet-600 text-white' : 'text-gray-500 hover:bg-gray-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'broadcasts' && <BroadcastsSection />}
      {tab === 'emails' && <SystemEmailsSection />}
      {tab === 'welcome' && <FounderWelcomeSection />}
    </div>
  )
}
