import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useSocket } from '../../context/SocketContext'
import { kycAccess, msUntilDeadline, timeLeftLabel } from '../../utils/kycAccess'

const TICK_MS = 30 * 1000

// The bar across the top of the app while a new member is inside their 24 hours to verify. When
// the time runs out, the app moves to the verify screen. An admin changing the deadline
// (kyc-deadline-changed) or the check finishing elsewhere is picked up straight away.
export default function VerifyCountdownBanner({ darkMode }) {
  const { user, refreshUser } = useAuth()
  const { socket } = useSocket()
  const navigate = useNavigate()
  const [now, setNow] = useState(() => Date.now())

  const access = kycAccess(user, now)

  useEffect(() => {
    if (access !== 'grace') return
    const id = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [access])

  useEffect(() => {
    if (access === 'locked') navigate('/verify', { replace: true })
  }, [access, navigate])

  useEffect(() => {
    if (!socket) return
    const onChanged = async () => { await refreshUser(); setNow(Date.now()) }
    socket.on('kyc-deadline-changed', onChanged)
    return () => socket.off('kyc-deadline-changed', onChanged)
  }, [socket, refreshUser])

  if (access !== 'grace') return null
  const ms = msUntilDeadline(user, now)
  const urgent = ms <= 3 * 3600000

  return (
    <div
      role="status"
      className={`shrink-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 px-4 py-2 text-sm ${
        urgent ? 'bg-amber-500 text-white' : darkMode ? 'bg-violet-900 text-violet-100' : 'bg-violet-600 text-white'
      }`}
    >
      <p className="text-center">
        <span className="font-semibold">Verify your ID within {timeLeftLabel(ms)} to keep your account.</span>{' '}
        <span className="opacity-90">Messages, calls and groups open once you are verified.</span>
      </p>
      <button
        onClick={() => navigate('/verify')}
        className="shrink-0 rounded-lg bg-white px-3 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-50 transition-colors"
      >
        Verify now
      </button>
    </div>
  )
}
