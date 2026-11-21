import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import axios from 'axios'

// /unsubscribe?u=…&k=…&t=… — the link at the bottom of optional emails (backend
// services/emailPreferences.service.js). No sign in needed: the link is signed. It waits for a
// click rather than unsubscribing when the page opens, because some mail scanners open every link
// in an email. The same switches are in Settings → Notifications.

const KIND_TEXT = {
  unread: { title: 'unread message reminders', what: 'emails telling you about messages you have not read for a day' },
  reminders: { title: 'reminder emails', what: 'reminders about your account, like finishing your ID check or your free Pro ending' },
}

export default function UnsubscribePage() {
  const [params] = useSearchParams()
  const kind = params.get('k')
  const text = KIND_TEXT[kind]
  const [state, setState] = useState('ask') // ask | busy | off | on | error
  const [error, setError] = useState('')

  async function send(action) {
    setState('busy')
    setError('')
    try {
      const q = new URLSearchParams({ u: params.get('u') || '', k: kind || '', t: params.get('t') || '' })
      await axios.post(`/api/email/${action}?${q}`)
      setState(action === 'unsubscribe' ? 'off' : 'on')
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong. Please try again.')
      setState('error')
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-lg">
        <img src="/full-logo.png" alt="Pulse" className="mx-auto h-9" />
        {!text ? (
          <>
            <h1 className="mt-6 text-xl font-bold text-gray-900">This link is not complete</h1>
            <p className="mt-2 text-sm text-gray-600">You can choose which emails you get in Pulse, under Settings, Notifications.</p>
          </>
        ) : state === 'off' ? (
          <>
            <p className="mt-6 text-4xl" aria-hidden="true">✓</p>
            <h1 className="mt-2 text-xl font-bold text-gray-900">You are unsubscribed</h1>
            <p className="mt-2 text-sm text-gray-600">We will not send you {text.title} any more. Emails about your account's security, like sign in codes, still come through.</p>
            <button onClick={() => send('resubscribe')} className="mt-6 text-sm font-semibold text-violet-600 hover:text-violet-700">Undo, keep sending them</button>
          </>
        ) : state === 'on' ? (
          <>
            <h1 className="mt-6 text-xl font-bold text-gray-900">You are subscribed again</h1>
            <p className="mt-2 text-sm text-gray-600">You will keep getting {text.title}.</p>
          </>
        ) : (
          <>
            <h1 className="mt-6 text-xl font-bold text-gray-900">Unsubscribe from {text.title}?</h1>
            <p className="mt-2 text-sm text-gray-600">You will stop getting {text.what}.</p>
            {state === 'error' && <p className="mt-4 text-sm text-red-600" role="alert">{error}</p>}
            <button onClick={() => send('unsubscribe')} disabled={state === 'busy'}
              className="mt-6 w-full rounded-xl bg-violet-600 py-3 font-semibold text-white hover:bg-violet-700 disabled:opacity-50">
              {state === 'busy' ? 'Please wait…' : 'Unsubscribe'}
            </button>
          </>
        )}
        <p className="mt-6 text-xs text-gray-400">
          <Link to="/login" className="underline hover:text-gray-600">Open Pulse</Link> to change all your email settings.
        </p>
      </div>
    </div>
  )
}
