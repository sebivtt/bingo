// Service Worker der App: macht sie installierbar (Issue #1) und öffnet sie auch ohne Netz (Issue #40).
// Gespeichert werden nur die Dateien der App selbst, nie Spieldaten, Fotos oder Videos; die Spielstände liegen getrennt
// davon im Speicher der Seite (src/lib/saved.ts).

// Beide Werte setzt der Bau ein (vite.config.ts): alle Dateien dieser Fassung und ihre gemeinsame Kennung. Ändert sich eine
// Datei, ändert sich die Kennung, damit diese Datei hier, und der Browser holt die neue Fassung.
const FILES = self.__FILES__ ?? [];
const CACHE = `app-${self.__VERSION__ ?? 'dev'}`;

/** So lange darf die Seite aus dem Netz auf sich warten lassen, bevor die gespeicherte einspringt. */
const PATIENCE_MS = 4000;

self.addEventListener('install', (event) => {
  // Alles oder nichts: Fehlt nach einem Funkloch eine Datei, bleibt die bisherige Fassung, und der Browser versucht es wieder.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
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
  return (await cache.match(request)) ?? fetch(request);
}

/**
 * Die Seite selbst: mit Netz immer die neueste, damit keine alte Fassung hängen bleibt; ohne Netz, bei gestörtem Server
 * oder wenn nichts ankommt, die gespeicherte. Unter jeder Adresse (z. B. einem Einladungslink) steht dieselbe Seite.
 */
async function page(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match('/');
  const fromNet = fetch(request);
  if (!saved) return fromNet;
  const tooLate = new Promise((resolve) => setTimeout(() => resolve(null), PATIENCE_MS));
  const response = await Promise.race([fromNet.catch(() => null), tooLate]);
  return response && response.status < 500 ? response : saved;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Anfragen an die Datenbank, Fotos und Videos gehen hier unverändert vorbei.
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(request.mode === 'navigate' ? page(request) : file(request));
});
