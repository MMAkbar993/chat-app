import { useState, useEffect } from 'react'
import { deleteAccount, deactivateAccount, downloadMyData } from '../../api/users'
import { useAuth } from '../../context/AuthContext'
import BlockedContactsModal from '../contacts/BlockedContactsModal'
import ConfirmDialog from '../ui/ConfirmDialog'
import {
  ensureSocialOAuthListeners,
  getPlatformLabel,
  subscribeSocialOAuthResults,
} from '../../utils/socialOAuth'

// ─── helpers ────────────────────────────────────────────────────────────────

function SectionLabel({ children, darkMode }) {
  return (
    <p className={`px-4 mt-5 mb-2 text-xs font-bold uppercase tracking-wider ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>
      {children}
    </p>
  )
}

// A flat, Telegram-style row: colored icon badge + label + chevron.
// Highlights when it's the active/selected section. On mobile, rows are grouped into a shared
// card by SettingsGroup below (which supplies the divider between rows via divide-y), so the
// row itself only draws its own border on desktop's flat list.
function ListRow({ icon, label, description, active, onClick, darkMode, danger = false, dataTour }) {
  const dm = darkMode
  return (
    <button
      onClick={onClick}
      data-tour={dataTour}
      className={`w-full flex items-center gap-3 px-4 py-3.5 text-left md:border-b transition-colors ${
        dm ? 'md:border-gray-700' : 'md:border-gray-100'
      } ${
        active
          ? (dm ? 'bg-gray-800' : 'bg-violet-50')
          : (dm ? 'hover:bg-gray-800' : 'hover:bg-gray-50')
      }`}
    >
      {icon}
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-medium ${danger ? 'text-red-500' : (dm ? 'text-white' : 'text-gray-900')}`}>{label}</p>
        {description && <p className={`text-xs ${dm ? 'text-gray-500' : 'text-gray-400'}`}>{description}</p>}
      </div>
      <svg className="w-4 h-4 text-gray-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
      </svg>
    </button>
  )
}

// Wraps a group of rows into its own rounded card on mobile (Telegram-style), with a divider
// between rows instead of each row drawing its own border. On desktop this is a no-op — display:
// contents means the wrapper paints nothing and its own classes (bg/shadow/rounding) are ignored,
// so the rows fall back to their normal flat list with each row's own md:border-b, unchanged.
function SettingsGroup({ darkMode, children }) {
  return (
    <div className={`mx-4 mb-4 rounded-2xl overflow-hidden shadow-sm divide-y md:contents ${
      darkMode ? 'bg-gray-800 divide-gray-700' : 'bg-white divide-gray-100'
    }`}>
      {children}
    </div>
  )
}

// ─── main list ───────────────────────────────────────────────────────────────

export default function SettingsView({ darkMode, onDarkMode, activeSection, onSelect, mobileHidden, onStartTour }) {
  const { logout, user: authUser } = useAuth()
  const [showBlocked, setShowBlocked] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')

  // Download my data (UK and EU privacy law): the server builds the file, the browser saves it.
  async function handleDownloadData() {
    setExporting(true)
    setExportError('')
    try {
      const res = await downloadMyData()
      const name = /filename="([^"]+)"/.exec(res.headers['content-disposition'] || '')?.[1] || 'pulse-data.json'
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      let msg = 'Could not prepare your data. Please try again.'
      try { msg = JSON.parse(await err.response?.data?.text?.())?.error || msg } catch { /* keep the default */ }
      setExportError(msg)
    }
    setExporting(false)
  }
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [showDeactivateConfirm, setShowDeactivateConfirm] = useState(false)
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deactivating, setDeactivating] = useState(false)
  const [toast, setToast] = useState(null)
  const dm = darkMode

  function showToast(msg, type = 'success') {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3000)
  }

  useEffect(() => {
    ensureSocialOAuthListeners()
    return subscribeSocialOAuthResults((data) => {
      if (data.type === 'social-connect-success') {
        const label = getPlatformLabel(data.platform)
        showToast(`${label} account connected successfully.`, 'success')
      } else if (data.type === 'social-connect-error') {
        const label = data.platform ? getPlatformLabel(data.platform) : null
        const detail = data.reason || 'Please try again.'
        showToast(label ? `${label}: ${detail}` : detail, 'error')
      }
    })
  }, [])

  async function handleDeleteAccount() {
    setShowDeleteConfirm(false)
    setDeleting(true)
    try {
      await deleteAccount()
      logout()
    } catch {
      showToast('Could not delete account. Please try again.', 'error')
    }
    setDeleting(false)
  }

  async function handleDeactivateAccount() {
    setShowDeactivateConfirm(false)
    setDeactivating(true)
    try {
      await deactivateAccount()
      logout()
    } catch {
      showToast('Could not deactivate account. Please try again.', 'error')
    }
    setDeactivating(false)
  }

  // Icon helper — colored rounded-square badge (Telegram-style)
  const icon = (path, color = 'bg-violet-500') => (
    <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${color}`}>
      <svg className="w-4.5 h-4.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={path} />
      </svg>
    </span>
  )

  return (
    <div className={`w-full md:w-96 shrink-0 ${mobileHidden ? 'hidden md:flex' : 'flex'} flex-col border-r overflow-y-auto pb-28 md:pb-0 ${dm ? 'bg-gray-900 border-gray-700' : 'bg-white border-gray-100'}`}>

      {/* Toast */}
      {toast && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-200 px-4 py-2 rounded-xl text-sm font-medium shadow-lg ${
          toast.type === 'error' ? 'bg-red-500 text-white' : 'bg-green-500 text-white'
        }`}>
          {toast.msg}
        </div>
      )}

      <div className="px-4 pt-5 pb-2 shrink-0">
        {/* Mobile: logo left, title centered */}
        <div className="relative flex items-center md:hidden">
          <img src="/Icon.png" alt="Pulse" className="w-8 h-8 shrink-0" />
          <h2 className={`absolute left-1/2 -translate-x-1/2 text-lg font-bold ${dm ? 'text-white' : 'text-gray-900'}`}>Settings</h2>
        </div>
        {/* Desktop: original layout, unchanged */}
        <h2 className={`hidden md:block text-lg font-bold ${dm ? 'text-white' : 'text-gray-900'}`}>Settings</h2>
      </div>

      <div className="pb-8">

        {/* ── PREFERENCES — mobile only; desktop already has these in the side rail ── */}
        <div className="md:hidden">
          <SectionLabel darkMode={dm}>Preferences</SectionLabel>
          <div className={`mx-4 mb-4 rounded-2xl overflow-hidden shadow-sm ${dm ? 'bg-gray-800' : 'bg-white'}`}>
          <button
            onClick={onDarkMode}
            className={`w-full flex items-center gap-3 px-4 py-3.5 text-left transition-colors ${
              dm ? 'hover:bg-gray-800' : 'hover:bg-gray-50'
            }`}
          >
            <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${dm ? 'bg-slate-600' : 'bg-slate-700'}`}>
              {dm ? (
                <svg className="w-4.5 h-4.5 text-yellow-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707M18.364 18.364l-.707-.707M6.343 6.343l-.707-.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                </svg>
              ) : (
                <svg className="w-4.5 h-4.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                </svg>
              )}
            </span>
            <span className={`flex-1 text-sm font-medium ${dm ? 'text-white' : 'text-gray-900'}`}>Dark Mode</span>
            <span className={`relative w-9 h-5 rounded-full transition-colors duration-200 ${dm ? 'bg-violet-600' : 'bg-gray-300'}`}>
              <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform duration-200 ${dm ? 'translate-x-4' : 'translate-x-0'}`} />
            </span>
          </button>
          </div>
        </div>

        {/* ── ACCOUNT ── */}
        <SectionLabel darkMode={dm}>Account</SectionLabel>

        <SettingsGroup darkMode={dm}>
        <ListRow
          darkMode={dm}
          active={activeSection === 'profile'}
          onClick={() => onSelect('profile')}
          icon={icon('M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z', 'bg-red-500')}
          label="Profile Info"
        />

        <ListRow
          darkMode={dm}
          active={activeSection === 'website'}
          onClick={() => onSelect('website')}
          dataTour="settings-website"
          icon={icon('M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z', 'bg-blue-500')}
          label="Website Verification"
        />

        {/* Only for people who verified a website themselves — an approved representative
            speaks for the company but doesn't control its listing. */}
        {authUser?.website_verified && (
          <ListRow
            darkMode={dm}
            active={activeSection === 'business'}
            onClick={() => onSelect('business')}
            icon={icon('M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4', 'bg-violet-600')}
            label="Business Profile"
          />
        )}

        <ListRow
          darkMode={dm}
          active={activeSection === 'social'}
          onClick={() => onSelect('social')}
          dataTour="settings-social"
          icon={icon('M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1', 'bg-pink-500')}
          label="Social Profiles"
        />
        </SettingsGroup>

        {/* ── BILLING ── */}
        <SectionLabel darkMode={dm}>Billing</SectionLabel>
        <SettingsGroup darkMode={dm}>
        <ListRow
          darkMode={dm}
          active={activeSection === 'billing'}
          onClick={() => onSelect('billing')}
          icon={icon('M3 10h18M7 15h1m4 0h1M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z', 'bg-cyan-600')}
          label="Billing"
          description="Plan, payment method, invoices"
        />
        </SettingsGroup>

        {/* ── SECURITY ── */}
        <SectionLabel darkMode={dm}>Security</SectionLabel>

        <SettingsGroup darkMode={dm}>
        <ListRow
          darkMode={dm}
          active={activeSection === 'password'}
          onClick={() => onSelect('password')}
          icon={icon('M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z', 'bg-slate-500')}
          label="Password"
        />

        <ListRow
          darkMode={dm}
          active={activeSection === 'twofa'}
          onClick={() => onSelect('twofa')}
          icon={icon('M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z', 'bg-indigo-500')}
          label="Two-Factor Authentication"
        />

        <ListRow
          darkMode={dm}
          active={activeSection === 'privacy'}
          onClick={() => onSelect('privacy')}
          icon={icon('M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-4.242-4.242m4.242 4.242L3 3m6.878 6.878L21 21', 'bg-teal-600')}
          label="Privacy"
          description="Search visibility, group invites"
        />
        </SettingsGroup>

        {/* ── CHAT ── */}
        <SectionLabel darkMode={dm}>Chat</SectionLabel>
        <SettingsGroup darkMode={dm}>
        <ListRow
          darkMode={dm}
          active={activeSection === 'chat'}
          onClick={() => onSelect('chat')}
          icon={icon('M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z', 'bg-green-500')}
          label="Chat"
          description="Clear history"
        />
        </SettingsGroup>

        {/* ── NOTIFICATIONS ── */}
        <SectionLabel darkMode={dm}>Notifications</SectionLabel>
        <SettingsGroup darkMode={dm}>
        <ListRow
          darkMode={dm}
          active={activeSection === 'notifications'}
          onClick={() => onSelect('notifications')}
          icon={icon('M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9', 'bg-orange-500')}
          label="Notifications"
        />
        </SettingsGroup>

        {/* ── MANAGE DEVICE ── */}
        <SectionLabel darkMode={dm}>Manage Device</SectionLabel>

        <SettingsGroup darkMode={dm}>
        <ListRow
          darkMode={dm}
          active={activeSection === 'devices'}
          onClick={() => onSelect('devices')}
          icon={icon('M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z', 'bg-amber-500')}
          label="Device History"
        />
        </SettingsGroup>

        {/* ── OTHERS ── */}
        <SectionLabel darkMode={dm}>Other</SectionLabel>

        <SettingsGroup darkMode={dm}>
        <ListRow
          darkMode={dm}
          icon={icon('M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z', 'bg-blue-500')}
          label="Terms & Conditions"
          onClick={() => window.open('/terms', '_blank', 'noopener,noreferrer')}
        />

        <ListRow
          darkMode={dm}
          icon={icon('M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z', 'bg-green-500')}
          label="Privacy Policy"
          onClick={() => window.open('/privacy', '_blank', 'noopener,noreferrer')}
        />

        <ListRow
          darkMode={dm}
          active={activeSection === 'faq'}
          onClick={() => onSelect('faq')}
          icon={icon('M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z', 'bg-yellow-500')}
          label="FAQ"
          description="Answers to common questions"
        />

        <ListRow
          darkMode={dm}
          active={activeSection === 'feedback'}
          onClick={() => onSelect('feedback')}
          icon={icon('M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z', 'bg-violet-500')}
          label="Feedback & Support"
          description="Report an issue or request a feature"
        />

        {onStartTour && (
          <ListRow
            darkMode={dm}
            onClick={onStartTour}
            icon={icon('M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z', 'bg-teal-500')}
            label="Take a Tour"
            description="Replay the guided walkthrough"
          />
        )}

        <ListRow
          darkMode={dm}
          icon={icon('M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636', 'bg-orange-500')}
          label="Blocked Users"
          description="Manage blocked contacts"
          onClick={() => setShowBlocked(true)}
        />

        <ListRow
          darkMode={dm}
          icon={icon('M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4', 'bg-sky-500')}
          label={exporting ? 'Preparing your data…' : 'Download My Data'}
          description={exportError || 'A copy of everything Pulse holds about you'}
          onClick={exporting ? undefined : handleDownloadData}
        />

        <ListRow
          darkMode={dm}
          icon={icon('M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z', 'bg-orange-500')}
          label="Deactivate Account"
          description="Temporarily hide your profile from others"
          onClick={() => setShowDeactivateConfirm(true)}
        />

        <ListRow
          darkMode={dm}
          danger
          icon={icon('M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16', 'bg-red-500')}
          label="Delete Account"
          description="Permanently remove your account"
          onClick={() => setShowDeleteConfirm(true)}
        />

        <button
          onClick={() => setShowLogoutConfirm(true)}
          className={`w-full flex items-center gap-3 px-4 py-3.5 text-left transition-colors ${
            dm ? 'hover:bg-gray-800' : 'hover:bg-gray-50'
          }`}
        >
          {icon('M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1', 'bg-gray-500')}
          <div className="flex-1">
            <p className={`text-sm font-medium ${dm ? 'text-white' : 'text-gray-900'}`}>Logout</p>
            <p className={`text-xs ${dm ? 'text-gray-500' : 'text-gray-400'}`}>Sign out from this device</p>
          </div>
          <svg className="w-4 h-4 text-gray-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
        </SettingsGroup>

      </div>

      {/* Blocked contacts modal */}
      {showBlocked && <BlockedContactsModal darkMode={dm} onClose={() => setShowBlocked(false)} />}

      {/* Deactivate account confirmation */}
      <ConfirmDialog
        open={showDeactivateConfirm}
        darkMode={dm}
        title="Deactivate Account?"
        message="You will be signed out and your profile will no longer appear to others. You can reactivate by logging back in."
        confirmLabel={deactivating ? 'Deactivating…' : 'Deactivate Account'}
        variant="warning"
        onConfirm={handleDeactivateAccount}
        onCancel={() => setShowDeactivateConfirm(false)}
      />

      {/* Delete account confirmation */}
      <ConfirmDialog
        open={showDeleteConfirm}
        darkMode={dm}
        title="Delete Account?"
        message="This will permanently delete your account and all associated data. This action cannot be undone."
        confirmLabel={deleting ? 'Deleting…' : 'Delete Account'}
        variant="danger"
        onConfirm={handleDeleteAccount}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      {/* Logout confirmation */}
      <ConfirmDialog
        open={showLogoutConfirm}
        darkMode={dm}
        title="Log Out?"
        message="You will be signed out of this device."
        confirmLabel="Log Out"
        variant="warning"
        onConfirm={() => { setShowLogoutConfirm(false); logout() }}
        onCancel={() => setShowLogoutConfirm(false)}
      />
    </div>
  )
}
