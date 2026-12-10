// pushSubscriptionModel.js
// A browser/device that agreed to receive push notifications. notifyAt is when its pending
// rest-timer notification is due (null when nothing is waiting to be sent).

const mongoose = require('mongoose')

const pushSubscriptionSchema = mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    endpoint: {
        type: String,
        required: true,
        unique: true
    },
    keys: {
        p256dh: { type: String, required: true },
        auth: { type: String, required: true }
    },
    notifyAt: {
        type: Date,
        default: null
    }
}, {
    timestamps: true
})

// The scheduler only ever asks for subscriptions that are due
pushSubscriptionSchema.index({ notifyAt: 1 }, { partialFilterExpression: { notifyAt: { $type: 'date' } } })

module.exports = mongoose.model('PushSubscription', pushSubscriptionSchema)
