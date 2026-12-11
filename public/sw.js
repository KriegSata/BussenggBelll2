const CACHE = 'tong-buffet-shell-v195';
const SHELL = ['/app.js?v=dish-display-refill-20261212', '/', '/index.html', '/styles.css', '/pending-sync.js', '/app.js', '/approval-inbox.js', '/procurement.js', '/item-cost-chart.js', '/takeout.js', '/kitchen-supplies.js', '/stock-export.js', '/export-options.js', '/export-ui.js', '/manifest.webmanifest'];
SHELL.push('/delivery-orders.js','/vendor/echarts.min.js','/report-charts.js','/report-tables.js','/table-columns.js','/chart-interactions.js');
SHELL.push('/booking-plan.js','/table-bookings.js','/book.html');
SHELL.push('/booking-payments.js','/booking-visit.js','/booking-schedule.js');
SHELL.push('/table-bookings.js?v=193','/booking-payments.js?v=193');
self.addEventListener('install', (event) => event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (event) => event.waitUntil(Promise.all([
  caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('tong-buffet-shell-') && key !== CACHE).map((key) => caches.delete(key)))),
  self.clients.claim()
])));
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).then((response) => {
    if (response.ok && (SHELL.includes(url.pathname) || SHELL.includes(url.pathname + url.search))) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(event.request, copy)));
    }
    return response;
  }).catch(() => caches.match(event.request).then((cached) => cached || Response.error())));
});
