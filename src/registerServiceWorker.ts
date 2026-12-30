/** Ob inzwischen eine neuere Fassung der App auf dem Handy liegt als die, die gerade läuft. */
let newerVersion = false;

/** Ob eine neuere Fassung bereitliegt; neu laden holt sie, auch ohne Netz (Issue #40, S50). */
export function newerVersionReady(): boolean {
  return newerVersion;
}

/** Vergleicht die laufende Fassung mit der gespeicherten; der Name der Programmdatei ändert sich mit jeder Fassung. */
async function compareVersions() {
  const running = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  const saved = await (await caches.match('/'))?.text();
  if (running && saved) newerVersion = !saved.includes(new URL(running.src).pathname);
}

/**
 * Meldet den Service Worker an, damit sich die App auf dem Home-Bildschirm installieren lässt und ohne Netz startet.
 * Nur im fertigen Bau: Im Entwicklungsmodus würde er alte Stände festhalten und verwirren. Beim Zurückkehren in die App
 * sieht er nach einer neuen Fassung: Das iPhone hält eine App oft tagelang im Hintergrund, ohne sie neu zu öffnen (#40, S50).
 */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    return;
  }
  const { serviceWorker } = navigator;
  serviceWorker.addEventListener('controllerchange', () => void compareVersions().catch(reportError));
  window.addEventListener('load', () => {
    serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        document.addEventListener('visibilitychange', () => {
          // Ohne Netz scheitert das Nachsehen; das nächste Zurückkehren versucht es wieder.
          if (document.visibilityState === 'visible') registration.update().catch(() => undefined);
        });
      })
      .catch((error: unknown) => {
        // Ohne Service Worker läuft die App weiter, nur nicht installierbar; der Fehler bleibt in der Konsole sichtbar.
        reportError(error);
      });
  });
}
