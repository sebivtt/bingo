import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !key) {
  // Ohne diese Werte kann die App nichts; lieber gleich laut scheitern als später mit unklaren Fehlern.
  throw new Error('VITE_SUPABASE_URL und VITE_SUPABASE_PUBLISHABLE_KEY fehlen (README, „App lokal auf dem Mac starten“).');
}

/**
 * Neuer Zugang zur Datenbank mit derselben gespeicherten Anmeldung. Außer `supabase` braucht ihn nur das Erneuern der
 * Anmeldung nach einem Funkloch (src/lib/session.ts).
 */
export function createAccess(options: { autoRefreshToken: boolean; fetch?: typeof fetch }) {
  return createClient(url!, key!, {
    auth: { persistSession: true, autoRefreshToken: options.autoRefreshToken, detectSessionInUrl: false },
    global: { fetch: options.fetch },
  });
}

/** Löscht die gespeicherte Anmeldung von diesem Gerät, ohne auf die Bibliothek zu warten. */
export function forgetStoredSession() {
  for (const key of Object.keys(localStorage)) if (/^sb-.*-auth-token/.test(key)) localStorage.removeItem(key);
}

/** Adresse und Schlüssel fürs Hochladen mit Fortschritt (src/lib/request.ts); alles andere geht über `supabase`. */
export const access = { url, key };

/**
 * Zugang der App zur Datenbank. Die Anmeldung bleibt im Speicher des Geräts, bis man sich abmeldet (Issue #3, F2);
 * den Link aus der Mail wertet `consumeSignInLink` selbst aus, deshalb `detectSessionInUrl: false`.
 */
export const supabase = createAccess({ autoRefreshToken: true });
