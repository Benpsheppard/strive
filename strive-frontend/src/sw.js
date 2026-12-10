// sw.js
// Service worker: offline app shell (precache) plus the rest timer push notification.

import { clientsClaim } from 'workbox-core'
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching'
import { registerRoute, NavigationRoute } from 'workbox-routing'

self.skipWaiting()
clientsClaim()

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

// Single page app: any page load falls back to the cached shell, but API calls never do.
// (Skipped in dev, where nothing is precached so there is no shell to fall back to.)
if (!import.meta.env.DEV) {
    registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//] }))
}

self.addEventListener('push', (event) => {
    let data = {}
    try { data = event.data ? event.data.json() : {} } catch { /* not JSON, use the defaults */ }

    const show = async () => {
        // The in-app beep and vibration already cover someone looking at the app
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        if (windows.some(client => client.visibilityState === 'visible')) return

        await self.registration.showNotification(data.title || 'Rest over', {
            body: data.body || 'Time for your next set',
            icon: '/icons/android-chrome-192x192.png',
            badge: '/icons/android-chrome-192x192.png',
            tag: data.tag || 'rest-timer',
            renotify: true,
            vibrate: [200, 100, 200],
            data: { url: data.url || '/' }
        })
    }

    event.waitUntil(show())
})

self.addEventListener('notificationclick', (event) => {
    event.notification.close()
    const url = event.notification.data?.url || '/'

    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        const existing = windows[0]
        if (existing) return existing.focus()
        return self.clients.openWindow(url)
    })())
})
