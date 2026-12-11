import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { VERIFY_FIRST_EVENT, kycAccess, msUntilDeadline, timeLeftLabel } from '../../utils/kycAccess'

// Opens when a member who has not verified yet tries to message, call, join a group or post
// (utils/kycAccess.js askToVerify). Mounted once for the whole app in App.jsx.
export default function VerifyFirstPrompt() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener(VERIFY_FIRST_EVENT, show)
    return () => window.removeEventListener(VERIFY_FIRST_EVENT, show)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!open || !user || user.kyc_status === 'verified') return null
  const dark = localStorage.getItem('pulse:darkMode') === '1'
  const inGrace = kycAccess(user) === 'grace'

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="verify-first-title"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-sm rounded-2xl p-6 text-center shadow-xl ${dark ? 'bg-gray-800 text-white' : 'bg-white text-gray-900'}`}
      >
        <div className="mx-auto mb-3 w-12 h-12 rounded-full bg-violet-100 text-violet-600 flex items-center justify-center">
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
        </div>
        <h2 id="verify-first-title" className="text-lg font-bold mb-1.5">Verify your ID first</h2>
        <p className={`text-sm mb-1 ${dark ? 'text-gray-300' : 'text-gray-500'}`}>
          Everyone on Pulse is verified, so messages, calls and groups open once your ID check is done.
          It takes about 2 minutes: you need your ID and a camera.
        </p>
        {inGrace && (
          <p className={`text-xs mb-1 ${dark ? 'text-gray-400' : 'text-gray-400'}`}>
            You have {timeLeftLabel(msUntilDeadline(user))} left to verify.
          </p>
        )}
        <button
          onClick={() => { setOpen(false); navigate('/verify') }}
          className="mt-4 w-full bg-violet-600 hover:bg-violet-700 text-white font-semibold rounded-xl px-6 py-3 transition-colors"
        >
          Start Verification
        </button>
        <button
          onClick={() => setOpen(false)}
          className={`mt-2 w-full text-sm font-medium rounded-xl px-6 py-2.5 transition-colors ${dark ? 'text-gray-300 hover:bg-gray-700' : 'text-gray-500 hover:bg-gray-50'}`}
        >
          Not now
        </button>
      </div>
    </div>
  )
}
