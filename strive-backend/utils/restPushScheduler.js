// restPushScheduler.js
// Sends the "rest over" push for every subscription whose notifyAt has passed. Driven by the
// database (not in-memory timers) so a pending notification survives a server restart.

const PushSubscription = require('../models/pushSubscriptionModel.js')
const { isPushConfigured, sendPush } = require('./push.js')

const POLL_INTERVAL_MS = 5000
// A notification this overdue (server was asleep or down) is no longer useful
const MAX_LATE_MS = 2 * 60 * 1000

const REST_OVER_PAYLOAD = {
    title: 'Rest over',
    body: 'Time for your next set',
    tag: 'rest-timer',
    url: '/'
}

// Sends everything that is due. Returns how many notifications were sent.
const sendDueRestPushes = async (now = new Date()) => {
    if (!isPushConfigured()) return 0

    const due = await PushSubscription.find({ notifyAt: { $lte: now } })
    let sent = 0

    for (const subscription of due) {
        // Claim it first so a slow send is never repeated by the next poll
        const claimed = await PushSubscription.findOneAndUpdate(
            { _id: subscription._id, notifyAt: subscription.notifyAt },
            { notifyAt: null }
        )
        if (!claimed) continue

        if (now - subscription.notifyAt > MAX_LATE_MS) continue

        const result = await sendPush(subscription, REST_OVER_PAYLOAD)
        if (result === 'sent') sent++
        if (result === 'gone') await PushSubscription.deleteOne({ _id: subscription._id })
    }

    return sent
}

// Starts polling. Returns a function that stops it.
const startRestPushScheduler = () => {
    if (!isPushConfigured()) {
        console.warn('Warning: VAPID keys are not set, so rest timer push notifications are disabled')
        return () => {}
    }

    const interval = setInterval(() => {
        sendDueRestPushes().catch(error => console.error('Rest push scheduler failed:', error.message))
    }, POLL_INTERVAL_MS)
    interval.unref()

    return () => clearInterval(interval)
}

module.exports = { sendDueRestPushes, startRestPushScheduler, POLL_INTERVAL_MS, MAX_LATE_MS }
