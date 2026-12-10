jest.mock('../models/pushSubscriptionModel.js')
jest.mock('../utils/push.js')

const PushSubscription = require('../models/pushSubscriptionModel.js')
const { getPublicKey } = require('../utils/push.js')
const {
    getPushKey, subscribe, unsubscribe, scheduleRestPush, cancelRestPush, MAX_SUBSCRIPTIONS_PER_USER
} = require('../controllers/pushController.js')

const createRes = () => ({
    statusCode: 200,
    status: jest.fn(function (code) { this.statusCode = code; return this }),
    json: jest.fn()
})

// asyncHandler passes thrown errors to next()
const run = async (handler, body, user = { _id: 'user1' }) => {
    const res = createRes()
    const next = jest.fn()
    await handler({ body, user }, res, next)
    return { res, error: next.mock.calls[0]?.[0] }
}

const validSubscription = () => ({ endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } })

beforeEach(() => jest.clearAllMocks())

describe('getPushKey', () => {
    test('returns the public key', async () => {
        getPublicKey.mockReturnValue('PUBLIC')
        const { res } = await run(getPushKey, {})
        expect(res.json).toHaveBeenCalledWith({ publicKey: 'PUBLIC' })
    })

    test('503 when push is not configured', async () => {
        getPublicKey.mockReturnValue(null)
        const { res, error } = await run(getPushKey, {})
        expect(res.statusCode).toBe(503)
        expect(error).toBeDefined()
    })
})

describe('subscribe', () => {
    beforeEach(() => {
        PushSubscription.findOne.mockResolvedValue(null)
        PushSubscription.countDocuments.mockResolvedValue(0)
        PushSubscription.findOneAndUpdate.mockResolvedValue({})
    })

    test('saves the subscription for the user', async () => {
        const { res } = await run(subscribe, validSubscription())

        expect(PushSubscription.findOneAndUpdate).toHaveBeenCalledWith(
            { endpoint: 'https://push.example/abc' },
            expect.objectContaining({ user: 'user1', keys: { p256dh: 'p', auth: 'a' }, notifyAt: null }),
            expect.objectContaining({ upsert: true })
        )
        expect(res.statusCode).toBe(201)
    })

    test('rejects a malformed subscription', async () => {
        const { res, error } = await run(subscribe, { endpoint: 'x', keys: {} })
        expect(res.statusCode).toBe(400)
        expect(error).toBeDefined()
        expect(PushSubscription.findOneAndUpdate).not.toHaveBeenCalled()
    })

    test('limits how many devices one user can subscribe', async () => {
        PushSubscription.countDocuments.mockResolvedValue(MAX_SUBSCRIPTIONS_PER_USER)
        const { res, error } = await run(subscribe, validSubscription())
        expect(res.statusCode).toBe(400)
        expect(error).toBeDefined()
    })

    test('an existing device can re-subscribe even at the limit', async () => {
        PushSubscription.findOne.mockResolvedValue({ endpoint: 'https://push.example/abc' })
        PushSubscription.countDocuments.mockResolvedValue(MAX_SUBSCRIPTIONS_PER_USER)
        const { res } = await run(subscribe, validSubscription())
        expect(res.statusCode).toBe(201)
    })
})

describe('unsubscribe', () => {
    test('only removes the caller\'s own subscription', async () => {
        PushSubscription.deleteOne.mockResolvedValue({})
        await run(unsubscribe, { endpoint: 'https://push.example/abc' })
        expect(PushSubscription.deleteOne).toHaveBeenCalledWith({ endpoint: 'https://push.example/abc', user: 'user1' })
    })

    test('requires an endpoint', async () => {
        const { res } = await run(unsubscribe, {})
        expect(res.statusCode).toBe(400)
    })
})

describe('scheduleRestPush', () => {
    test('stores when the notification is due', async () => {
        PushSubscription.findOneAndUpdate.mockResolvedValue({})
        const endTime = Date.now() + 60_000
        const { res } = await run(scheduleRestPush, { endpoint: 'https://push.example/abc', endTime })

        expect(PushSubscription.findOneAndUpdate).toHaveBeenCalledWith(
            { endpoint: 'https://push.example/abc', user: 'user1' },
            { notifyAt: new Date(endTime) }
        )
        expect(res.statusCode).toBe(200)
    })

    test('404 when the device is not subscribed', async () => {
        PushSubscription.findOneAndUpdate.mockResolvedValue(null)
        const { res } = await run(scheduleRestPush, { endpoint: 'https://push.example/abc', endTime: Date.now() + 60_000 })
        expect(res.statusCode).toBe(404)
    })

    test.each([
        ['a time in the past', Date.now() - 1000],
        ['a time over an hour away', Date.now() + 2 * 60 * 60 * 1000],
        ['a non-number', 'soon']
    ])('rejects %s', async (_label, endTime) => {
        const { res } = await run(scheduleRestPush, { endpoint: 'https://push.example/abc', endTime })
        expect(res.statusCode).toBe(400)
        expect(PushSubscription.findOneAndUpdate).not.toHaveBeenCalled()
    })
})

describe('cancelRestPush', () => {
    test('clears the pending notification', async () => {
        PushSubscription.updateOne.mockResolvedValue({})
        const { res } = await run(cancelRestPush, { endpoint: 'https://push.example/abc' })

        expect(PushSubscription.updateOne).toHaveBeenCalledWith(
            { endpoint: 'https://push.example/abc', user: 'user1' },
            { notifyAt: null }
        )
        expect(res.statusCode).toBe(200)
    })

    test('requires an endpoint', async () => {
        const { res } = await run(cancelRestPush, {})
        expect(res.statusCode).toBe(400)
    })
})
