const CACHE = 'vyron-static-v6'
const SHELL = [
  './offline.html', './style.css', './icon.svg', './manifest.webmanifest', './js/pwa.js',
  './app-icons/icon-192.png', './app-icons/icon-512.png', './app-icons/maskable-512.png', './app-icons/apple-touch.png',
]
const staticFiles = new Set(SHELL.map(file => new URL(file, self.registration.scope).href))

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)))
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
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then(cache => cache.match('./offline.html'))))
  } else if (!url.search && staticFiles.has(url.href)) {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then(cache => cache.match(request))))
  }
})
