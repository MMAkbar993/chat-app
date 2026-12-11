import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { authMiddleware } from '../middleware/auth.js'
import { requireVerified } from '../middleware/requireVerified.js'
import multer from 'multer'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  getProfile, updateProfile, uploadAvatar, getUserById, getPublicProfile, getMySocialConnections, getBlockedUsers, deactivateAccount, changePassword, changeEmail, deleteMyAccount, clearAllChats, deleteAllChats, markTourSeenHandler, markGiftProSeenHandler, getEmailPreferencesHandler, updateEmailPreferencesHandler, exportMyDataHandler, getPrivacy, updatePrivacy, updateTimezone,
} from '../controllers/user.controller.js'
import {
  initWebsiteVerification, confirmWebsiteVerification, removeWebsiteVerification, requestRepresentation, getRepresentationRequests, handleRepresentationRequest, getApprovedRepresentatives, revokeRepresentative, getWebsiteRepresentatives, transferWebsiteOwnership, getMyVerifiedWebsites, revokeRepresentation, getMyRepresentationStatus, cancelRepresentationRequest, sendRepEmailCode, confirmRepEmailCode, removeMyRepresentation,
} from '../controllers/website.controller.js'
import {
  getNotifications, markNotificationsRead, clearNotifications,
} from '../controllers/notification.controller.js'
import { blockUserHandler, unblockUserHandler, reportUserHandler, submitFeedback } from '../controllers/user_actions.controller.js'
import { imageOnlyFilter, imageExtension } from '../middleware/fileFilters.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const uploadDir = path.join(__dirname, '../../uploads')

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    cb(null, `avatar-${req.user.id}-${Date.now()}${imageExtension(file)}`)
  },
})
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: imageOnlyFilter })

export const userRouter = Router()

// Public route — no auth required
userRouter.get('/profile/:username', getPublicProfile)

userRouter.use(authMiddleware)

userRouter.get('/me', getProfile)
userRouter.get('/me/social', getMySocialConnections)
userRouter.get('/me/blocked', getBlockedUsers)
userRouter.patch('/me', updateProfile)
userRouter.patch('/me/timezone', updateTimezone)
userRouter.get('/me/privacy', getPrivacy)
userRouter.patch('/me/privacy', updatePrivacy)
userRouter.patch('/me/deactivate', deactivateAccount)
userRouter.patch('/me/password', changePassword)
userRouter.patch('/me/email', changeEmail)
userRouter.delete('/me', deleteMyAccount)
userRouter.patch('/me/chats/clear', clearAllChats)
userRouter.delete('/me/chats', deleteAllChats)
userRouter.get('/me/websites', getMyVerifiedWebsites)
userRouter.post('/me/website/verify-init', initWebsiteVerification)
userRouter.post('/me/website/verify-confirm', confirmWebsiteVerification)
userRouter.post('/me/website/rep-email-code', sendRepEmailCode)
userRouter.post('/me/website/rep-email-confirm', confirmRepEmailCode)
userRouter.delete('/me/website/representation-for', removeMyRepresentation)
userRouter.post('/me/website/request-representation', requireVerified, requestRepresentation)
userRouter.delete('/me/website/representation', revokeRepresentation)
userRouter.get('/me/website/:id/representatives', getWebsiteRepresentatives)
userRouter.post('/me/website/:id/transfer', transferWebsiteOwnership)
userRouter.delete('/me/website/:id', removeWebsiteVerification)
userRouter.get('/me/website/representatives', getApprovedRepresentatives)
userRouter.delete('/me/website/representatives/:userId', revokeRepresentative)
userRouter.get('/me/website/representation-requests', getRepresentationRequests)
userRouter.patch('/me/website/representation-requests/:id', handleRepresentationRequest)
userRouter.get('/me/website/my-requests', getMyRepresentationStatus)
userRouter.delete('/me/website/my-requests/:id', cancelRepresentationRequest)
userRouter.get('/me/notifications', getNotifications)
userRouter.patch('/me/notifications/read-all', markNotificationsRead)
userRouter.delete('/me/notifications', clearNotifications)
userRouter.post('/me/avatar', upload.single('avatar'), uploadAvatar)
userRouter.post('/me/feedback', submitFeedback)
userRouter.patch('/me/tour-seen', markTourSeenHandler)
userRouter.patch('/me/gift-pro-seen', markGiftProSeenHandler)
userRouter.get('/me/email-preferences', getEmailPreferencesHandler)
// Download my data: a few a day is plenty, and each one reads the whole account.
const exportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: (req) => `export:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'You have downloaded your data a few times already. Please try again in an hour.' },
})
userRouter.get('/me/export', exportLimiter, exportMyDataHandler)
userRouter.patch('/me/email-preferences', updateEmailPreferencesHandler)
userRouter.get('/:id', getUserById)
userRouter.post('/:id/block', blockUserHandler)
userRouter.delete('/:id/block', unblockUserHandler)
userRouter.post('/:id/report', reportUserHandler)
