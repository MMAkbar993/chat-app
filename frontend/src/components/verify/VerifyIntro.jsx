import { useState } from 'react'
import { Link } from 'react-router-dom'
import { displayNameOptions } from '../../utils/displayName'
import { updateProfile } from '../../api/users'
import { useAuth } from '../../context/AuthContext'
import { kycAccess, msUntilDeadline, timeLeftLabel } from '../../utils/kycAccess'

const CHECK = 'M5 13l4 4L19 7'

// The three things people worry about before handing over an ID, answered in order: who sees it,
// what others will see, and what is kept. Every line matches the code: Didit runs the check,
// kyc.service.js deletes it once verified, only the name and a checkmark are public, and the display
// name is chosen from parts of the ID name (utils/displayName.js).
const STEPS = [
  { title: 'Scan your ID and take a selfie', body: 'Checked by Didit. Pulse never stores your ID.' },
  { title: 'You get a verified checkmark', body: 'Your name comes from your ID.' },
  { title: 'Your ID is deleted', body: 'Permanently, once you are verified.' },
]

function Tick({ className = 'w-4 h-4' }) {
  return (
    <span className={`rounded-full bg-violet-600 text-white flex items-center justify-center shrink-0 ${className}`}>
      <svg className="w-2/3 h-2/3" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3.5} d={CHECK} />
      </svg>
    </span>
  )
}

// What other members will see once verified, drawn with the member's own name. Tapping a chip
// saves it as the display name straight away (PATCH /users/me checks it is part of full_name), and
// verification keeps it as long as it is also part of the name on the ID (backend utils/names.js).
function WhatOthersSee({ name, username, current, onChosen }) {
  const [saving, setSaving] = useState(null)
  const [error, setError] = useState('')
  const options = displayNameOptions(name).slice(0, 4)
  const chosen = options.includes(current) ? current : options[0]
  const shown = chosen || 'Your name'

  const choose = async (option) => {
    if (option === chosen || saving) return
    setSaving(option)
    setError('')
    try {
      const data = await updateProfile({ display_name: option })
      onChosen?.(data.user)
    } catch {
      setError('Could not save that name. Please try again.')
    } finally {
      setSaving(null)
    }
  }
  const initials = shown.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 p-3.5 text-left">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">What other members see</p>
      <div className="mt-2 flex items-center gap-3 rounded-xl bg-white border border-gray-100 px-3 py-2">
        <span className="relative w-10 h-10 shrink-0 rounded-full bg-linear-to-br from-violet-500 to-fuchsia-500 text-white text-sm font-bold flex items-center justify-center">
          {initials}
          <Tick className="absolute -bottom-0.5 -right-0.5 w-4 h-4 ring-2 ring-white" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900 truncate">{shown}</p>
          {username && <p className="text-xs text-gray-500 truncate">@{username}</p>}
        </div>
      </div>
      <p className="mt-2 text-xs text-gray-500">Your ID, its photo, your date of birth and ID number are not shown or stored.</p>

      {options.length > 1 && (
        <>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-gray-400">Choose how your name appears</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {options.map((o) => {
              const active = o === chosen
              return (
                <button
                  key={o}
                  type="button"
                  onClick={() => choose(o)}
                  disabled={Boolean(saving)}
                  aria-pressed={active}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-wait ${active ? 'bg-violet-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-violet-300 hover:text-violet-700'} ${saving === o ? 'opacity-60' : ''}`}
                >
                  {o}
                </button>
              )
            })}
          </div>
          {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
          <p className="mt-1.5 text-xs text-gray-500">Tap one to choose it. It must match the name on your ID. Change it any time in Settings.</p>
        </>
      )}
    </div>
  )
}

// For a new member inside their 24 hours (utils/kycAccess.js): they can go into the app now and
// come back to the check. Also shown under a failed check (pages/VerifyPage.jsx).
export function VerifyLater({ user }) {
  // Read once when the screen opens: a countdown is not needed here.
  const [openedAt] = useState(() => Date.now())
  if (kycAccess(user, openedAt) !== 'grace') return null
  return (
    <div className="mt-5 border-t border-gray-100 pt-4">
      <p className="text-sm font-semibold text-gray-900">Don't have your ID handy?</p>
      <p className="mt-1 text-xs text-gray-500">
        You can look around Pulse now and verify within the next {timeLeftLabel(msUntilDeadline(user, openedAt))}.
        Messages, calls and groups open once you are verified.
      </p>
      <Link to="/chat" className="mt-2 inline-block text-sm font-semibold text-violet-600 hover:underline">
        Verify later →
      </Link>
    </div>
  )
}

// The first screen of the identity check (pages/VerifyPage.jsx), before the member is sent to
// Didit. `user` is the signed-in member, for the name preview; `onStart` opens the check.
export default function VerifyIntro({ user, onStart }) {
  const { setUser } = useAuth()
  const [openedAt] = useState(() => Date.now())
  const timeIsUp = user?.kyc_deadline && kycAccess(user, openedAt) === 'locked'
  return (
    <>
      {timeIsUp && (
        <p className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800">
          Your 24 hours to verify have run out. Verify your ID to keep using Pulse.
        </p>
      )}
      <h2 className="text-xl font-bold text-gray-900 mb-1.5">Verify your identity</h2>
      <p className="text-gray-500 text-sm mb-5">
        So everyone knows who they are talking to. It takes about 2 minutes: you need your ID and a camera.
      </p>

      <ol className="space-y-2.5 text-left mb-5">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex items-start gap-3">
            <span className="w-6 h-6 mt-0.5 shrink-0 rounded-full bg-violet-50 text-violet-700 text-xs font-bold flex items-center justify-center">{i + 1}</span>
            <p className="text-sm leading-snug">
              <span className="font-semibold text-gray-900">{s.title}.</span>{' '}
              <span className="text-gray-500">{s.body}</span>
            </p>
          </li>
        ))}
      </ol>

      <WhatOthersSee
        name={user?.full_name || user?.display_name}
        username={user?.username}
        current={user?.display_name}
        onChosen={(updated) => setUser((u) => (u ? { ...u, display_name: updated?.display_name ?? u.display_name } : u))}
      />

      <button
        onClick={onStart}
        className="mt-5 w-full bg-violet-600 hover:bg-violet-700 text-white font-semibold rounded-xl px-6 py-3 transition-colors"
      >
        Start verification
      </button>
      <VerifyLater user={user} />
      <p className="mt-3 text-xs text-gray-400">
        Read our{' '}
        <Link to="/kyc-policy" target="_blank" className="text-violet-600 hover:underline">ID Verification Policy</Link>
        {' '}and{' '}
        <Link to="/privacy" target="_blank" className="text-violet-600 hover:underline">Privacy Policy</Link>
      </p>
    </>
  )
}
