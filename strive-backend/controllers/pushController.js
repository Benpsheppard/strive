// pushController.js
// Web Push for the rest timer: store a device's subscription and schedule or cancel the
// "rest over" notification for it.

const asyncHandler = require('express-async-handler')

const PushSubscription = require('../models/pushSubscriptionModel.js')
const { getPublicKey } = require('../utils/push.js')

const MAX_SUBSCRIPTIONS_PER_USER = 10
const MAX_REST_MS = 60 * 60 * 1000
const MAX_ENDPOINT_LENGTH = 2000

const isText = (value) => typeof value === 'string' && value.length > 0 && value.length <= MAX_ENDPOINT_LENGTH

/**
*   @route GET /api/push/key
*   @desc Gets the public key the browser needs to subscribe to push
*   @access private
*/
const getPushKey = asyncHandler(async (req, res) => {
    const publicKey = getPublicKey()
    if (!publicKey) {
        res.status(503)
        throw new Error('Push notifications are not available')
    }
    res.status(200).json({ publicKey })
})

/**
*   @route POST /api/push/subscribe
*   @desc Saves this device's push subscription
*   @access private
*   @body endpoint: string, keys: { p256dh: string, auth: string }
*/
const subscribe = asyncHandler(async (req, res) => {
    const { endpoint, keys } = req.body || {}

    if (!isText(endpoint) || !isText(keys?.p256dh) || !isText(keys?.auth)) {
        res.status(400)
        throw new Error('A valid push subscription is required')
    }

    // The same device re-subscribing (or a different account signing in on it) takes over the entry
    const existing = await PushSubscription.findOne({ endpoint })
    if (!existing) {
        const count = await PushSubscription.countDocuments({ user: req.user._id })
        if (count >= MAX_SUBSCRIPTIONS_PER_USER) {
            res.status(400)
            throw new Error('Too many devices are subscribed to notifications')
        }
    }

    await PushSubscription.findOneAndUpdate(
        { endpoint },
        { user: req.user._id, endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, notifyAt: null },
        { upsert: true, setDefaultsOnInsert: true }
    )

    res.status(201).json({ message: 'Subscribed' })
})

/**
*   @route DELETE /api/push/subscribe
*   @desc Removes this device's push subscription
*   @access private
*   @body endpoint: string
*/
const unsubscribe = asyncHandler(async (req, res) => {
    const { endpoint } = req.body || {}

    if (!isText(endpoint)) {
        res.status(400)
        throw new Error('A push endpoint is required')
    }

    await PushSubscription.deleteOne({ endpoint, user: req.user._id })
    res.status(200).json({ message: 'Unsubscribed' })
})

/**
*   @route PUT /api/push/rest
*   @desc Schedules (or reschedules) the rest-over notification for this device
*   @access private
*   @body endpoint: string, endTime: number (ms since epoch)
*/
const scheduleRestPush = asyncHandler(async (req, res) => {
    const { endpoint, endTime } = req.body || {}

    if (!isText(endpoint) || !Number.isFinite(endTime)) {
        res.status(400)
        throw new Error('An endpoint and an end time are required')
    }

    const now = Date.now()
    if (endTime <= now || endTime > now + MAX_REST_MS) {
        res.status(400)
        throw new Error('End time must be within the next hour')
    }

    const updated = await PushSubscription.findOneAndUpdate(
        { endpoint, user: req.user._id },
        { notifyAt: new Date(endTime) }
    )

    if (!updated) {
        res.status(404)
        throw new Error('Subscription not found')
    }

    res.status(200).json({ message: 'Scheduled' })
})

/**
*   @route DELETE /api/push/rest
*   @desc Cancels the pending rest-over notification for this device
*   @access private
*   @body endpoint: string
*/
const cancelRestPush = asyncHandler(async (req, res) => {
    const { endpoint } = req.body || {}

    if (!isText(endpoint)) {
        res.status(400)
        throw new Error('A push endpoint is required')
    }

    await PushSubscription.updateOne({ endpoint, user: req.user._id }, { notifyAt: null })
    res.status(200).json({ message: 'Cancelled' })
})

module.exports = { getPushKey, subscribe, unsubscribe, scheduleRestPush, cancelRestPush, MAX_SUBSCRIPTIONS_PER_USER }
