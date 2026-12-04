const CACHE = 'vyron-static-v13'
const SHELL = [
  './offline.html', './style.css', './theme.css?v=9', './js/theme.js?v=9', './icon.svg', './manifest.webmanifest', './js/pwa.js',
  './app-icons/icon-192.png', './app-icons/icon-512.png', './app-icons/maskable-512.png', './app-icons/apple-touch.png',
]
const staticFiles = new Set(SHELL.map(file => new URL(file, self.registration.scope).href))

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('vyron-static-') && key !== CACHE).map(key => caches.delete(key)))),
    self.clients.claim(),
  ]))
})

self.addEventListener('message', event => {
  if (event.data?.type === 'VYRON_ACTIVATE') self.skipWaiting()
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request, { cache: 'no-cache' }).catch(() => caches.open(CACHE).then(cache => cache.match('./offline.html'))))
  } else if (staticFiles.has(url.href)) {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then(cache => cache.match(request))))
  }
})

self.addEventListener('push', event => {
  let message = {}
  try { message = event.data?.json() ?? {} } catch { /* Show the default reminder. */ }
  event.waitUntil(self.registration.showNotification('VYRON', {
    body: typeof message.body === 'string' ? message.body.slice(0, 180) : 'Você tem um lembrete no VYRON.',
    tag: message.tag === 'vyron-test' ? 'vyron-test' : 'vyron-daily',
    icon: new URL('./app-icons/icon-192.png', self.registration.scope).href,
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find(client => client.url.startsWith(self.registration.scope))
    if (existing) await existing.focus()
    else await self.clients.openWindow(self.registration.scope)
  })())
})
