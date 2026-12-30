import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { createAccess, supabase } from './supabase';

/**
 * Erneuert die gespeicherte Anmeldung über einen frischen Zugang, mit genau einem Versuch; `false` heißt „keine
 * Verbindung“. Der eigentliche Zugang merkt sich einen Fehlschlag 60 Sekunden lang und versucht es so lange nicht
 * wieder, auch wenn das Netz zurück ist. Der frische weiß davon nichts, nutzt aber denselben Speicher: Der eigentliche
 * Zugang findet dort die neue Anmeldung vor und erfährt auch, wenn der Server sie abgelehnt hat (Konto gelöscht).
 */
async function refreshWithFreshAccess(): Promise<boolean> {
  let connectionLost = () => {};
  const lost = new Promise<false>((resolve) => {
    connectionLost = () => resolve(false);
  });
  const access = createAccess({
    autoRefreshToken: false,
    fetch: async (...request) => {
      try {
        return await fetch(...request);
      } catch {
        connectionLost();
        // Nie antworten: Sonst versuchte es die Bibliothek rund 26 Sekunden lang weiter, und so lange stünde keine Meldung da.
        return new Promise<Response>(() => {});
      }
    },
  });
  try {
    const refreshed = access.auth.getSession().then(({ error }) => !isAuthRetryableFetchError(error));
    return await Promise.race([refreshed, lost]);
  } finally {
    await access.auth.dispose();
  }
}

let refreshing: Promise<boolean> | null = null;

/**
 * Stellt vor einer Abfrage sicher, dass die Anmeldung gilt; `false`, wenn sie abgelaufen ist und sich ohne Verbindung
 * nicht erneuern lässt. Ohne diese Prüfung ginge die Abfrage unangemeldet hinaus, und die Datenbank lehnte sie mit
 * 42501 ab (Issue #75). Ist die Anmeldung ungültig, kommt `true`: Dann ist man abgemeldet, und das zeigt die App selbst.
 */
export async function sessionReady(): Promise<boolean> {
  const { error } = await supabase.auth.getSession();
  if (!isAuthRetryableFetchError(error)) return true;
  // Eine Seite fragt mehreres gleichzeitig ab; ein Versuch reicht für alle.
  refreshing ??= refreshWithFreshAccess().finally(() => {
    refreshing = null;
  });
  return refreshing;
}
