import { useEffect, useSyncExternalStore } from 'react';
import { isConnectionLoss } from './connectionRules';
import { PATIENCE_MS } from './savedRules';
import { sessionReady } from './session';
import { supabase } from './supabase';

// Ob die App gerade Netz hat (Issue #40). „Kein Netz“ merkt sie am Gerät oder daran, dass eine Abfrage abreißt; dass es
// zurück ist, erst an einer gelungenen Probe. Dann laden die offenen Seiten neu.

/** So oft sieht die App nach, ob das Netz zurück ist; nicht jedes Funkloch meldet das Gerät. */
const RETRY_MS = 15_000;

let offline = typeof navigator !== 'undefined' && !navigator.onLine;
let checking: Promise<void> | null = null;
const watchers = new Set<() => void>();
const reloads = new Set<() => void>();

function setOffline(next: boolean) {
  if (offline === next) return;
  offline = next;
  for (const watcher of watchers) watcher();
}

/** Eine Abfrage ist ohne Antwort geblieben; ab jetzt steht oben der Hinweis. */
export function connectionLost() {
  setOffline(true);
}

/** Eine kleine Abfrage; auch eine Ablehnung beweist, dass Netz da ist. */
async function reachable(): Promise<boolean> {
  try {
    if (!(await sessionReady())) return false;
    const { error } = await supabase.from('profiles').select('id').limit(1);
    return !isConnectionLoss(error);
  } catch (error) {
    return !isConnectionLoss(error);
  }
}

/** Sieht nach, ob das Netz zurück ist, und lässt dann die offenen Seiten neu laden (S49). */
function checkConnection(): Promise<void> {
  if (!offline || document.visibilityState !== 'visible') return Promise.resolve();
  const tooLate = new Promise<false>((resolve) => setTimeout(() => resolve(false), PATIENCE_MS));
  checking ??= Promise.race([reachable(), tooLate])
    .then((back) => {
      if (!back) return;
      setOffline(false);
      for (const reload of reloads) reload();
    })
    .finally(() => {
      checking = null;
    });
  return checking;
}

/** Beobachtet das Netz, solange die App offen ist; einmal in der App einzubauen. */
export function useConnectionWatch() {
  useEffect(() => {
    const check = () => void checkConnection();
    const timer = setInterval(check, RETRY_MS);
    window.addEventListener('offline', connectionLost);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    check();
    return () => {
      clearInterval(timer);
      window.removeEventListener('offline', connectionLost);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
}

const watch = (watcher: () => void) => {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
};

/** Ob die App gerade ohne Netz ist. */
export function useOffline(): boolean {
  return useSyncExternalStore(watch, () => offline);
}

/** Ruft `reload` auf, sobald das Netz zurück ist; liefert das Abmelden, passend für `useEffect`. */
export function onReconnect(reload: () => void): () => void {
  reloads.add(reload);
  return () => {
    reloads.delete(reload);
  };
}
