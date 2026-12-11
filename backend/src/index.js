import http from 'http'
import { config } from './config/env.js'
import { checkConnection } from './config/database.js'
import { createApp } from './server.js'
import { initSocket } from './socket/index.js'
import { checkUnreadMessages } from './jobs/unreadMessageEmail.js'
import { purgeFinishedKycSessions } from './jobs/purgeKycSessions.js'
import { cleanUpUploads } from './jobs/uploadCleanup.js'
import { warnIfTurnstileMissing } from './services/giveawayJoin.service.js'
import { warnIfHostMissing } from './services/giveawayClaim.service.js'
import { remindProEndingSoon } from './jobs/proEndingReminder.js'
import { remindKycDeadline } from './jobs/kycDeadlineReminder.js'
import { runAutomaticDraw } from './services/giveawayDraw.service.js'
import { recordError } from './services/errorMonitor.service.js'

// Faults outside a request (a background job, a socket handler). A rejected promise nobody caught
// is recorded and the server keeps going; an uncaught exception leaves the process in an unknown
// state, so it is recorded and the process exits for pm2 to restart it.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason)
  recordError({ source: 'server', message: `Unhandled rejection: ${reason?.message || reason}`, stack: reason?.stack, path: 'background' })
})
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err)
  const exit = () => process.exit(1)
  setTimeout(exit, 3000).unref()
  recordError({ source: 'server', message: `Crash: ${err.message}`, stack: err.stack, path: 'background' }).finally(exit)
})

const UNREAD_EMAIL_INTERVAL_MS = 15 * 60 * 1000
const KYC_PURGE_INTERVAL_MS = 60 * 60 * 1000
const KYC_DEADLINE_REMINDER_INTERVAL_MS = 10 * 60 * 1000

async function start() {
  await checkConnection()
  warnIfTurnstileMissing()
  warnIfHostMissing()
  const app = createApp()
  const httpServer = http.createServer(app)
  initSocket(httpServer)
  httpServer.listen(config.port, () => {
    console.log(`Server running on http://localhost:${config.port}`)
  })
  setInterval(() => {
    checkUnreadMessages().catch((err) => console.error('checkUnreadMessages failed:', err.message))
  }, UNREAD_EMAIL_INTERVAL_MS)
  // Delete finished ID checks at Didit that are still there (see jobs/purgeKycSessions.js).
  const purgeKyc = () => purgeFinishedKycSessions().catch((err) => console.error('purgeFinishedKycSessions failed:', err.message))
  purgeKyc()
  setInterval(purgeKyc, KYC_PURGE_INTERVAL_MS)
  // Expire large chat files after 30 days and clear abandoned upload pieces (jobs/uploadCleanup.js).
  const cleanUploads = () => cleanUpUploads().catch((err) => console.error('cleanUpUploads failed:', err.message))
  cleanUploads()
  setInterval(cleanUploads, KYC_PURGE_INTERVAL_MS)
  // A week before free Pro time ends, tell the member (jobs/proEndingReminder.js).
  const remindPro = () => remindProEndingSoon().catch((err) => console.error('remindProEndingSoon failed:', err.message))
  remindPro()
  setInterval(remindPro, KYC_PURGE_INTERVAL_MS)
  // New members' 24 hours to verify: an early and a last reminder (jobs/kycDeadlineReminder.js).
  const remindKyc = () => remindKycDeadline().catch((err) => console.error('remindKycDeadline failed:', err.message))
  remindKyc()
  setInterval(remindKyc, KYC_DEADLINE_REMINDER_INTERVAL_MS)
  // Christmas Grand Prize Draw: draws by itself within the hour after the giveaway ends.
  const draw = () => runAutomaticDraw().catch((err) => console.error('Grand Prize Draw failed:', err.message))
  draw()
  setInterval(draw, KYC_PURGE_INTERVAL_MS)
}

start().catch((err) => {
  console.error('Failed to start server:', err)
  process.exit(1)
})
