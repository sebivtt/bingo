// Service Worker der App: macht sie installierbar (Issue #1) und öffnet sie auch ohne Netz (Issue #40);
// zeigt außerdem Mitteilungen (Issue #117).
// Gespeichert werden nur die Dateien der App selbst, nie Spieldaten, Fotos oder Videos; die Spielstände liegen getrennt
// davon im Speicher der Seite (src/lib/saved.ts).

// Beide Werte setzt der Bau ein (vite.config.ts): alle Dateien dieser Fassung und ihre gemeinsame Kennung. Ändert sich eine
// Datei, ändert sich die Kennung, damit diese Datei hier, und der Browser holt die neue Fassung.
const FILES = self.__FILES__ ?? [];
const CACHE = `app-${self.__VERSION__ ?? 'dev'}`;

/** So lange darf die Seite aus dem Netz auf sich warten lassen, bevor die gespeicherte einspringt. */
const PATIENCE_MS = 4000;

/**
 * Holt eine Datei der App aus dem Netz. Für eine Datei, die es nicht gibt, schickt das Hosting die Seite der App; die darf
 * nie als Programmdatei gespeichert werden, sonst bliebe die App leer.
 */
async function download(address, options) {
  const response = await fetch(address, options);
  const isPage = (response.headers.get('content-type') ?? '').includes('text/html');
  if (!response.ok || isPage !== (address === '/')) throw new Error(`Datei der App fehlt: ${address}`);
  return response;
}

/** Holt alle Dateien und speichert sie erst, wenn alle da sind. */
async function store(addresses, options) {
  const responses = await Promise.all(addresses.map((address) => download(address, options)));
  const cache = await caches.open(CACHE);
  await Promise.all(addresses.map((address, index) => cache.put(address, responses[index])));
}

self.addEventListener('install', (event) => {
  // Alles oder nichts: Fehlt nach einem Funkloch eine Datei, bleibt die bisherige Fassung, und der Browser versucht es wieder.
  event.waitUntil(
    store(FILES, { cache: 'reload' })
      // Neue Fassung sofort übernehmen, statt zu warten, bis alle Fenster der App geschlossen sind.
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

/** Eine Datei dieser Fassung; ist sie nicht gespeichert (z. B. aus einer neueren), kommt sie aus dem Netz. */
async function file(request) {
  const cache = await caches.open(CACHE);
  // „Vary“ zählt nicht: Eine Adresse hat hier genau eine Fassung, und Chrome fände die Programmdatei sonst nicht wieder.
  return (await cache.match(request, { ignoreVary: true })) ?? fetch(request);
}

/**
 * Die Seite aus dem Netz, aber erst, wenn auch ihre Programmdateien da sind. Bricht das Netz dazwischen ab, bliebe eine
 * neue Fassung sonst leer, obwohl die bisherige vollständig auf dem Handy liegt.
 */
async function wholePage(request) {
  const response = await fetch(request);
  const cache = await caches.open(CACHE);
  const needed = [...(await response.clone().text()).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((found) => found[1]);
  const stored = await Promise.all(needed.map((address) => cache.match(address)));
  await store(needed.filter((_, index) => !stored[index]));
  return response;
}

/**
 * Die Seite selbst: mit Netz immer die neueste, damit keine alte Fassung hängen bleibt; ohne Netz, bei gestörtem Server
 * oder wenn nichts ankommt, die gespeicherte. Unter jeder Adresse (z. B. einem Einladungslink) steht dieselbe Seite.
 */
async function page(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match('/');
  if (!saved) return fetch(request);
  const tooLate = new Promise((resolve) => setTimeout(() => resolve(null), PATIENCE_MS));
  const response = await Promise.race([wholePage(request).catch(() => null), tooLate]);
  return response && response.status < 500 ? response : saved;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Anfragen an die Datenbank, Fotos und Videos gehen hier unverändert vorbei.
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(request.mode === 'navigate' ? page(request) : file(request));
});

// Mitteilung vom Server (supabase/functions/send-notifications), auch wenn die App geschlossen ist. Jede muss zu sehen sein:
// Eine stille ließe das iPhone die Zustimmung zurücknehmen.
self.addEventListener('push', (event) => {
  const { title, body, path } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body, icon: '/icon-192.png', data: { path } }));
});

/** Holt die App nach vorn und lässt sie zum Spiel wechseln (src/lib/notifications.ts); ist sie zu, öffnet sie sich dort. */
async function openFromNotification(path) {
  const [open] = await self.clients.matchAll({ type: 'window' });
  if (!open) return self.clients.openWindow(path);
  // Darf sie nicht nach vorn, soll sie trotzdem schon beim richtigen Spiel stehen.
  await open.focus().catch(() => undefined);
  open.postMessage({ open: path });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openFromNotification(event.notification.data.path));
});
