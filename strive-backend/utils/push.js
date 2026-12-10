// push.js
// Sends Web Push messages. Push is optional: without VAPID keys in the environment every
// function here is a safe no-op, so the rest of the app is unaffected.

const webpush = require('web-push')

let configured = null

const isPushConfigured = () => {
    if (configured !== null) return configured

    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env
    configured = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT)
    if (configured) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
    return configured
}

// Test helper: forget the cached configuration so env changes are picked up
const resetPushConfig = () => { configured = null }

const getPublicKey = () => (isPushConfigured() ? process.env.VAPID_PUBLIC_KEY : null)

// Sends one notification. Returns 'sent', 'gone' (subscription expired: delete it) or 'failed'.
const sendPush = async (subscription, payload) => {
    if (!isPushConfigured()) return 'failed'

    try {
        await webpush.sendNotification(
            { endpoint: subscription.endpoint, keys: subscription.keys },
            JSON.stringify(payload),
            { TTL: 60, urgency: 'high' }
        )
        return 'sent'
    } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) return 'gone'
        console.error('Push send failed:', error.statusCode || error.message)
        return 'failed'
    }
}

module.exports = { isPushConfigured, getPublicKey, sendPush, resetPushConfig }
