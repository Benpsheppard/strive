import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import axios from 'axios'
import {
    isPushSupported, urlBase64ToUint8Array, enablePush, disablePush, isPushEnabled, scheduleRestPush, cancelRestPush
} from '../utils/pushNotifications.js'

vi.mock('axios')

const subscription = {
    endpoint: 'https://push.example/abc',
    toJSON: () => ({ endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn().mockResolvedValue(true)
}

let pushManager

// jsdom has no service worker or push support, so the browser pieces are faked
const installBrowserSupport = ({ permission = 'granted', existing = subscription } = {}) => {
    pushManager = {
        getSubscription: vi.fn().mockResolvedValue(existing),
        subscribe: vi.fn().mockResolvedValue(subscription)
    }
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve({ pushManager }) }, configurable: true })
    window.PushManager = function PushManager() {}
    window.Notification = { permission, requestPermission: vi.fn().mockImplementation(async () => permission) }
}

const removeBrowserSupport = () => {
    delete navigator.serviceWorker
    delete window.PushManager
    delete window.Notification
}

beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('Strive:user', JSON.stringify({ token: 'abc' }))
    vi.clearAllMocks()
    axios.get.mockResolvedValue({ data: { publicKey: 'AQAB' } })
    axios.post.mockResolvedValue({})
    axios.put.mockResolvedValue({})
    axios.delete.mockResolvedValue({})
})

afterEach(removeBrowserSupport)

describe('urlBase64ToUint8Array', () => {
    test('decodes base64url text to bytes', () => {
        expect(Array.from(urlBase64ToUint8Array('AQAB'))).toEqual([1, 0, 1])
        expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([251, 255])
    })
})

describe('isPushSupported', () => {
    test('false where the browser lacks push', () => {
        expect(isPushSupported()).toBe(false)
    })

    test('true where it has service workers, push and notifications', () => {
        installBrowserSupport()
        expect(isPushSupported()).toBe(true)
    })
})

describe('enablePush', () => {
    test('false when logged out', async () => {
        installBrowserSupport()
        localStorage.clear()
        expect(await enablePush()).toBe(false)
    })

    test('false when the user refuses permission', async () => {
        installBrowserSupport({ permission: 'denied' })
        expect(await enablePush()).toBe(false)
        expect(axios.post).not.toHaveBeenCalled()
    })

    test('subscribes a new device and sends it to the server', async () => {
        installBrowserSupport({ existing: null })

        expect(await enablePush()).toBe(true)
        expect(pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }))
        expect(axios.post).toHaveBeenCalledWith(
            expect.stringContaining('/api/push/subscribe'),
            expect.objectContaining({ endpoint: 'https://push.example/abc' }),
            { headers: { Authorization: 'Bearer abc' } }
        )
    })

    test('re-uses an existing subscription', async () => {
        installBrowserSupport()
        expect(await enablePush()).toBe(true)
        expect(pushManager.subscribe).not.toHaveBeenCalled()
    })

    test('false instead of throwing when the server fails', async () => {
        installBrowserSupport({ existing: null })
        axios.get.mockRejectedValue(new Error('offline'))
        expect(await enablePush()).toBe(false)
    })
})

describe('disablePush', () => {
    test('removes the subscription from the server and the browser', async () => {
        installBrowserSupport()
        await disablePush()

        expect(axios.delete).toHaveBeenCalledWith(
            expect.stringContaining('/api/push/subscribe'),
            expect.objectContaining({ data: { endpoint: 'https://push.example/abc' } })
        )
        expect(subscription.unsubscribe).toHaveBeenCalled()
    })
})

describe('isPushEnabled', () => {
    test('needs permission and a subscription', async () => {
        installBrowserSupport()
        expect(await isPushEnabled()).toBe(true)

        installBrowserSupport({ existing: null })
        expect(await isPushEnabled()).toBe(false)

        installBrowserSupport({ permission: 'default' })
        expect(await isPushEnabled()).toBe(false)
    })
})

describe('scheduleRestPush / cancelRestPush', () => {
    test('schedules the end time for this device', async () => {
        installBrowserSupport()
        await scheduleRestPush(123456)

        expect(axios.put).toHaveBeenCalledWith(
            expect.stringContaining('/api/push/rest'),
            { endpoint: 'https://push.example/abc', endTime: 123456 },
            { headers: { Authorization: 'Bearer abc' } }
        )
    })

    test('does nothing when notifications are off', async () => {
        installBrowserSupport({ existing: null })
        await scheduleRestPush(123456)
        expect(axios.put).not.toHaveBeenCalled()
    })

    test('never throws if the request fails', async () => {
        installBrowserSupport()
        axios.put.mockRejectedValue(new Error('offline'))
        await expect(scheduleRestPush(123456)).resolves.toBeUndefined()
    })

    test('cancel tells the server to drop the pending notification', async () => {
        installBrowserSupport()
        await cancelRestPush()

        expect(axios.delete).toHaveBeenCalledWith(
            expect.stringContaining('/api/push/rest'),
            expect.objectContaining({ data: { endpoint: 'https://push.example/abc' } })
        )
    })

    test('cancel does nothing on browsers without push', async () => {
        await cancelRestPush()
        expect(axios.delete).not.toHaveBeenCalled()
    })
})
