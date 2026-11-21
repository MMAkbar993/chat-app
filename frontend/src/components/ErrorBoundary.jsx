import { Component } from 'react'
import { reportError, isStaleBuildError, reloadOnceForNewVersion } from '../utils/errorReporter'

// If a page crashes while drawing, members see a short message with a reload button instead of a
// blank screen, and the error is reported (utils/errorReporter.js). A crash caused by a new
// version being deployed while the tab was open just reloads to the new version.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error, info) {
    if (isStaleBuildError(error) && reloadOnceForNewVersion()) return
    reportError(error, { kind: 'render', componentStack: info?.componentStack })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6 text-center">
        <div className="max-w-sm rounded-2xl bg-white p-8 shadow-lg">
          <p className="text-4xl" aria-hidden="true">😕</p>
          <h1 className="mt-3 text-xl font-bold text-gray-900">Something went wrong</h1>
          <p className="mt-2 text-sm text-gray-600">Sorry about that. We have been told about it automatically. Reloading usually fixes it.</p>
          <button type="button" onClick={() => window.location.reload()}
            className="mt-6 w-full rounded-xl bg-violet-600 py-3 font-semibold text-white hover:bg-violet-700">
            Reload Pulse
          </button>
        </div>
      </div>
    )
  }
}
