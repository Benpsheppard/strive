jest.mock('web-push')

const webpush = require('web-push')
const { isPushConfigured, getPublicKey, sendPush, resetPushConfig } = require('../utils/push.js')

const ORIGINAL_ENV = { ...process.env }
const subscription = { endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } }

const setKeys = () => {
    process.env.VAPID_PUBLIC_KEY = 'pub'
    process.env.VAPID_PRIVATE_KEY = 'priv'
    process.env.VAPID_SUBJECT = 'mailto:test@example.com'
}

beforeEach(() => {
    jest.clearAllMocks()
    resetPushConfig()
    delete process.env.VAPID_PUBLIC_KEY
    delete process.env.VAPID_PRIVATE_KEY
    delete process.env.VAPID_SUBJECT
})

afterAll(() => { process.env = ORIGINAL_ENV })

describe('isPushConfigured / getPublicKey', () => {
    test('off without keys', () => {
        expect(isPushConfigured()).toBe(false)
        expect(getPublicKey()).toBeNull()
        expect(webpush.setVapidDetails).not.toHaveBeenCalled()
    })

    test('on with all three variables', () => {
        setKeys()
        expect(isPushConfigured()).toBe(true)
        expect(getPublicKey()).toBe('pub')
        expect(webpush.setVapidDetails).toHaveBeenCalledWith('mailto:test@example.com', 'pub', 'priv')
    })
})

describe('sendPush', () => {
    test('does not send when unconfigured', async () => {
        expect(await sendPush(subscription, {})).toBe('failed')
        expect(webpush.sendNotification).not.toHaveBeenCalled()
    })

    test('sends the payload as JSON', async () => {
        setKeys()
        webpush.sendNotification.mockResolvedValue({})

        expect(await sendPush(subscription, { title: 'Rest over' })).toBe('sent')
        expect(webpush.sendNotification).toHaveBeenCalledWith(subscription, JSON.stringify({ title: 'Rest over' }), expect.objectContaining({ urgency: 'high' }))
    })

    test.each([404, 410])('reports an expired subscription (HTTP %i) as gone', async (statusCode) => {
        setKeys()
        webpush.sendNotification.mockRejectedValue(Object.assign(new Error('gone'), { statusCode }))
        expect(await sendPush(subscription, {})).toBe('gone')
    })

    test('other errors are a plain failure', async () => {
        setKeys()
        jest.spyOn(console, 'error').mockImplementation(() => {})
        webpush.sendNotification.mockRejectedValue(Object.assign(new Error('boom'), { statusCode: 500 }))
        expect(await sendPush(subscription, {})).toBe('failed')
    })
})
