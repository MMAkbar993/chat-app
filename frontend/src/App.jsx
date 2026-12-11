import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { SocketProvider } from './context/SocketContext'
import { ChatProvider } from './context/ChatContext'
import { AdProvider } from './context/AdContext'
import { ToastProvider } from './context/ToastContext'
import SignupPage from './pages/SignupPage'
import LoginPage from './pages/LoginPage'
import VerifyPage from './pages/VerifyPage'
import VerifyFirstPrompt from './components/verify/VerifyFirstPrompt'
import { kycAccess } from './utils/kycAccess'
import ChatPage from './pages/ChatPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import OtpPage from './pages/OtpPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import TwoFactorChallengePage from './pages/TwoFactorChallengePage'
import PrivacyPolicyPage from './pages/PrivacyPolicyPage'
import UnsubscribePage from './pages/UnsubscribePage'
import TermsPage from './pages/TermsPage'
import CookiePolicyPage from './pages/CookiePolicyPage'
import KycPolicyPage from './pages/KycPolicyPage'
import PublicProfilePage from './pages/PublicProfilePage'
import HowItWorksPage from './pages/HowItWorksPage'
import HomePage from './pages/HomePage'
import BusinessProfilePage from './pages/BusinessProfilePage'
import JoinGroupPage from './pages/JoinGroupPage'
import SocialConnectErrorPage from './pages/SocialConnectErrorPage'
import PaymentSuccessPage from './pages/PaymentSuccessPage'
import PaymentCancelPage from './pages/PaymentCancelPage'
import SigningInPage from './pages/SigningInPage'
import { AdminAuthProvider, useAdminAuth } from './admin/context/AdminAuthContext'
import AdminSignupPage from './admin/pages/AdminSignupPage'
import AdminLoginPage from './admin/pages/AdminLoginPage'
import AdminSetup2FAPage from './admin/pages/AdminSetup2FAPage'
import AdminDashboardPage from './admin/pages/AdminDashboardPage'
import AdminUsersPage from './admin/pages/AdminUsersPage'
import AdminGroupsPage from './admin/pages/AdminGroupsPage'
import AdminChatPage from './admin/pages/AdminChatPage'
import AdminCallsPage from './admin/pages/AdminCallsPage'
import AdminBillingPage from './admin/pages/AdminBillingPage'
import AdminWebsitesPage from './admin/pages/AdminWebsitesPage'
import AdminReportsPage from './admin/pages/AdminReportsPage'
import AdminAdsPage from './admin/pages/AdminAdsPage'
import AdminToolsPage from './admin/pages/AdminToolsPage'
import AdminGiveawayPage from './admin/pages/AdminGiveawayPage'
import AdminErrorsPage from './admin/pages/AdminErrorsPage'
import AdminSettingsPage from './admin/pages/AdminSettingsPage'
import AdminLayout from './admin/components/AdminLayout'
import PrivateBetaBadge from './components/ui/PrivateBetaBadge'
import CookieConsent from './components/legal/CookieConsent'
import { initAnalytics } from './utils/cookieConsent'

// The Christmas giveaway pages load only when someone opens them.
const GiveawayPage = lazy(() => import('./features/giveaway/GiveawayPage'))
const GiveawayTermsPage = lazy(() => import('./features/giveaway/GiveawayTermsPage'))
const ClaimPrizePage = lazy(() => import('./features/giveaway/ClaimPrizePage'))

const Spinner = () => (
  <div className="min-h-screen flex items-center justify-center bg-lavender">
    <div className="w-8 h-8 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" />
  </div>
)

function ProtectedRoute({ children, requireVerified = false }) {
  const { user, loading } = useAuth()
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" replace />
  // A new member may use the app before the ID check for their first 24 hours (utils/kycAccess.js).
  if (requireVerified && kycAccess(user) === 'locked') return <Navigate to="/verify" replace />
  return children
}

function GuestRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <Spinner />
  if (user) return <Navigate to="/chat" replace />
  return children
}

function ChatApp() {
  return (
    <ToastProvider>
      <SocketProvider>
        <ChatProvider>
          <AdProvider>
            <ChatPage />
          </AdProvider>
        </ChatProvider>
      </SocketProvider>
    </ToastProvider>
  )
}

function AdminProtectedRoute({ children }) {
  const { admin, loading } = useAdminAuth()
  if (loading) return <Spinner />
  if (!admin) return <Navigate to="/admin/login" replace />
  if (admin.mustSetup2FA) return <AdminSetup2FAPage />
  return <ToastProvider><AdminLayout>{children}</AdminLayout></ToastProvider>
}

function AdminGuestRoute({ children }) {
  const { admin, loading } = useAdminAuth()
  if (loading) return <Spinner />
  if (admin) return <Navigate to="/admin/dashboard" replace />
  return children
}

// Consent given on an earlier visit still stands, so analytics starts without asking again.
initAnalytics()

export default function App() {
  return (
    <BrowserRouter>
      <PrivateBetaBadge />
      <CookieConsent />
      <AuthProvider>
        <VerifyFirstPrompt />
        <Routes>
          {/* Auth — guest only */}
          <Route path="/signup" element={<GuestRoute><SignupPage /></GuestRoute>} />
          <Route path="/login" element={<GuestRoute><LoginPage /></GuestRoute>} />
          <Route path="/forgot-password" element={<GuestRoute><ForgotPasswordPage /></GuestRoute>} />
          <Route path="/otp" element={<GuestRoute><OtpPage /></GuestRoute>} />
          <Route path="/reset-password" element={<GuestRoute><ResetPasswordPage /></GuestRoute>} />
          <Route path="/2fa" element={<GuestRoute><TwoFactorChallengePage /></GuestRoute>} />

          {/* Verification — requires login */}
          <Route path="/verify" element={<ProtectedRoute><VerifyPage /></ProtectedRoute>} />

          {/* Main app — requires full verification */}
          <Route path="/chat" element={<ProtectedRoute requireVerified><ChatApp /></ProtectedRoute>} />

          {/* Public pages (no auth) */}
          {/* Deliberately outside GuestRoute: this is the page to send prospects to, and a
              signed-in user following that link should see it, not get bounced to /chat. */}
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          {/* The public home page. Inside GuestRoute on purpose: signed-in members who open the
              bare domain keep landing in the app, as they did before this page existed. */}
          <Route path="/" element={<GuestRoute><HomePage /></GuestRoute>} />
          {/* Business share link — opened by visitors to a company's website, usually signed out. */}
          <Route path="/b/:slug" element={<BusinessProfilePage />} />
          <Route path="/christmas" element={<Suspense fallback={<Spinner />}><GiveawayPage /></Suspense>} />
          <Route path="/claim" element={<Suspense fallback={<Spinner />}><ClaimPrizePage /></Suspense>} />
          <Route path="/christmas/terms" element={<Suspense fallback={<Spinner />}><GiveawayTermsPage /></Suspense>} />
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/unsubscribe" element={<UnsubscribePage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/cookies" element={<CookiePolicyPage />} />
          <Route path="/kyc-policy" element={<KycPolicyPage />} />
          <Route path="/u/:username" element={<PublicProfilePage />} />
          {/* Public on purpose — an invite link is usually opened signed out. */}
          <Route path="/join/:code" element={<JoinGroupPage />} />
          <Route path="/social-error" element={<SocialConnectErrorPage />} />

          {/* Payment popup pages */}
          <Route path="/payment/success" element={<PaymentSuccessPage />} />
          <Route path="/payment/cancel" element={<PaymentCancelPage />} />

          {/* Signing in loading page */}
          <Route path="/signing-in" element={<SigningInPage />} />

          {/* Redirects */}
          <Route path="/dashboard" element={<Navigate to="/chat" replace />} />
          <Route path="/status" element={<Navigate to="/chat" replace />} />
          <Route path="/my-status" element={<Navigate to="/chat" replace />} />
          <Route path="/user-status" element={<Navigate to="/chat" replace />} />
          <Route path="/all-calls" element={<Navigate to="/chat" replace />} />

          {/* Admin panel — separate auth context */}
          <Route path="/admin/*" element={
            <AdminAuthProvider>
              <Routes>
                <Route path="signup" element={<AdminGuestRoute><AdminSignupPage /></AdminGuestRoute>} />
                <Route path="login" element={<AdminGuestRoute><AdminLoginPage /></AdminGuestRoute>} />
                <Route path="dashboard" element={<AdminProtectedRoute><AdminDashboardPage /></AdminProtectedRoute>} />
                <Route path="users" element={<AdminProtectedRoute><AdminUsersPage /></AdminProtectedRoute>} />
                <Route path="groups" element={<AdminProtectedRoute><AdminGroupsPage /></AdminProtectedRoute>} />
                <Route path="chat" element={<AdminProtectedRoute><AdminChatPage /></AdminProtectedRoute>} />
                <Route path="calls" element={<AdminProtectedRoute><AdminCallsPage /></AdminProtectedRoute>} />
                <Route path="billing" element={<AdminProtectedRoute><AdminBillingPage /></AdminProtectedRoute>} />
                <Route path="websites" element={<AdminProtectedRoute><AdminWebsitesPage /></AdminProtectedRoute>} />
                <Route path="reports" element={<AdminProtectedRoute><AdminReportsPage /></AdminProtectedRoute>} />
                <Route path="ads" element={<AdminProtectedRoute><AdminAdsPage /></AdminProtectedRoute>} />
                <Route path="tools" element={<AdminProtectedRoute><AdminToolsPage /></AdminProtectedRoute>} />
                <Route path="giveaway" element={<AdminProtectedRoute><AdminGiveawayPage /></AdminProtectedRoute>} />
                <Route path="errors" element={<AdminProtectedRoute><AdminErrorsPage /></AdminProtectedRoute>} />
                <Route path="settings" element={<AdminProtectedRoute><AdminSettingsPage /></AdminProtectedRoute>} />
                <Route path="*" element={<Navigate to="/admin/login" replace />} />
              </Routes>
            </AdminAuthProvider>
          } />

          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
