// pushNotifications.js
// Lets the server send a "rest over" push to this device, so it arrives with the phone locked.
// Everything here is best effort: any failure is swallowed so the in-app sound and vibration
// keep working on their own.

import axios from 'axios'

const API_URL = import.meta.env.VITE_API_URL + '/api/push'

const getToken = () => {
    try { return JSON.parse(localStorage.getItem('Strive:user'))?.token || null } catch { return null }
}

const authHeader = (token) => ({ headers: { Authorization: `Bearer ${token}` } })

export const isPushSupported = () =>
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window

// Browsers want the public key as bytes, not base64url text
export const urlBase64ToUint8Array = (base64) => {
    const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
    const raw = atob(padded)
    return Uint8Array.from(raw, char => char.charCodeAt(0))
}

const WORKER_TIMEOUT_MS = 8000

// `ready` waits forever when no service worker is registered, so give up after a few seconds
const getRegistration = () => Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('The app is not ready for notifications yet. Reload the page and try again.')), WORKER_TIMEOUT_MS))
])

const getSubscription = async () => {
    const registration = await getRegistration()
    return registration.pushManager.getSubscription()
}

// Asks for permission (must be called from a tap) and subscribes this device.
// Returns { ok: true } or { ok: false, error } with a message that can be shown to the user.
export const enablePush = async () => {
    try {
        const token = getToken()
        if (!token) return { ok: false, error: 'Sign in to turn on notifications.' }
        if (!isPushSupported()) return { ok: false, error: 'This browser does not support notifications.' }

        if (Notification.permission === 'default') await Notification.requestPermission()
        if (Notification.permission !== 'granted') {
            return { ok: false, error: 'Notifications are blocked. Allow them for this site in your browser settings.' }
        }

        const registration = await getRegistration()
        let subscription = await registration.pushManager.getSubscription()

        if (!subscription) {
            const { data } = await axios.get(`${API_URL}/key`, authHeader(token))
            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(data.publicKey)
            })
        }

        // Sent every time so the server always has this account linked to this device
        await axios.post(`${API_URL}/subscribe`, subscription.toJSON(), authHeader(token))

        // Confirms it works, and shows what the alert will look like
        await registration.showNotification('Notifications on', {
            body: "You'll get an alert here when your rest timer ends.",
            icon: '/icons/android-chrome-192x192.png',
            tag: 'rest-timer-enabled'
        })

        return { ok: true }
    } catch (error) {
        const status = error?.response?.status
        if (status === 503) return { ok: false, error: 'Notifications are not set up on the server yet.' }
        return { ok: false, error: error?.response?.data?.message || error?.message || 'Could not turn on notifications.' }
    }
}

export const disablePush = async () => {
    try {
        const token = getToken()
        const subscription = await getSubscription()
        if (!subscription) return

        if (token) await axios.delete(`${API_URL}/subscribe`, { ...authHeader(token), data: { endpoint: subscription.endpoint } })
        await subscription.unsubscribe()
    } catch {
        // Nothing to undo
    }
}

// Whether this device is currently set up to receive pushes
export const isPushEnabled = async () => {
    try {
        if (!isPushSupported() || Notification.permission !== 'granted') return false
        return Boolean(await getSubscription())
    } catch {
        return false
    }
}

// Tells the server when the rest ends (also used to move that time after a +/-15s change)
export const scheduleRestPush = async (endTime) => {
    try {
        const token = getToken()
        if (!token || !(await isPushEnabled())) return
        const subscription = await getSubscription()
        await axios.put(`${API_URL}/rest`, { endpoint: subscription.endpoint, endTime }, authHeader(token))
    } catch {
        // The in-app alert still fires
    }
}

export const cancelRestPush = async () => {
    try {
        const token = getToken()
        if (!token || !isPushSupported()) return
        const subscription = await getSubscription()
        if (!subscription) return
        await axios.delete(`${API_URL}/rest`, { ...authHeader(token), data: { endpoint: subscription.endpoint } })
    } catch {
        // Nothing pending to cancel
    }
}
