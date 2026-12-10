jest.mock('../models/pushSubscriptionModel.js')
jest.mock('../utils/push.js')

const PushSubscription = require('../models/pushSubscriptionModel.js')
const { isPushConfigured, sendPush } = require('../utils/push.js')
const { sendDueRestPushes, MAX_LATE_MS } = require('../utils/restPushScheduler.js')

const NOW = new Date('2026-12-08T12:00:00Z')
const due = (id, msAgo = 1000) => ({ _id: id, endpoint: `https://push.example/${id}`, keys: {}, notifyAt: new Date(NOW - msAgo) })

beforeEach(() => {
    jest.clearAllMocks()
    isPushConfigured.mockReturnValue(true)
    PushSubscription.findOneAndUpdate.mockResolvedValue({})
    PushSubscription.deleteOne.mockResolvedValue({})
    sendPush.mockResolvedValue('sent')
})

describe('sendDueRestPushes', () => {
    test('does nothing when push is not configured', async () => {
        isPushConfigured.mockReturnValue(false)
        expect(await sendDueRestPushes(NOW)).toBe(0)
        expect(PushSubscription.find).not.toHaveBeenCalled()
    })

    test('looks up only subscriptions that are due', async () => {
        PushSubscription.find.mockResolvedValue([])
        await sendDueRestPushes(NOW)
        expect(PushSubscription.find).toHaveBeenCalledWith({ notifyAt: { $lte: NOW } })
    })

    test('sends a notification for each due subscription and claims it first', async () => {
        PushSubscription.find.mockResolvedValue([due('a'), due('b')])

        expect(await sendDueRestPushes(NOW)).toBe(2)
        expect(sendPush).toHaveBeenCalledTimes(2)
        expect(sendPush).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'https://push.example/a' }), expect.objectContaining({ title: 'Rest over' }))
        expect(PushSubscription.findOneAndUpdate).toHaveBeenCalledWith(expect.objectContaining({ _id: 'a' }), { notifyAt: null })
    })

    test('skips one another poll already claimed', async () => {
        PushSubscription.find.mockResolvedValue([due('a')])
        PushSubscription.findOneAndUpdate.mockResolvedValue(null)

        expect(await sendDueRestPushes(NOW)).toBe(0)
        expect(sendPush).not.toHaveBeenCalled()
    })

    test('drops a notification that is far too late to be useful', async () => {
        PushSubscription.find.mockResolvedValue([due('a', MAX_LATE_MS + 1000)])

        expect(await sendDueRestPushes(NOW)).toBe(0)
        expect(sendPush).not.toHaveBeenCalled()
        expect(PushSubscription.findOneAndUpdate).toHaveBeenCalled()
    })

    test('deletes a subscription the push service says is gone', async () => {
        PushSubscription.find.mockResolvedValue([due('a')])
        sendPush.mockResolvedValue('gone')

        expect(await sendDueRestPushes(NOW)).toBe(0)
        expect(PushSubscription.deleteOne).toHaveBeenCalledWith({ _id: 'a' })
    })

    test('keeps the subscription when a send merely fails', async () => {
        PushSubscription.find.mockResolvedValue([due('a')])
        sendPush.mockResolvedValue('failed')

        expect(await sendDueRestPushes(NOW)).toBe(0)
        expect(PushSubscription.deleteOne).not.toHaveBeenCalled()
    })
})
