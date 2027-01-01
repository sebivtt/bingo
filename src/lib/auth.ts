import { isAuthApiError } from '@supabase/supabase-js';
import { isConnectionLoss } from './connectionRules';
import { signInStage } from './pendingRules';
import { sessionReady } from './session';
import { signInLimit } from './signInLimits';
import { forgetStoredSession, supabase } from './supabase';

/** Wortlaut der Meldungen (Issue #3, „Beispiel“, und #67); `tooSoon` und `failed` kamen mit dem Pull Request zu #3 dazu. */
export const MESSAGES = {
  // „schon benutzt“ trifft auch, wessen Anmeldung gelang, aber wegen eines Funklochs nie auf dem Handy ankam (#67).
  wrongCode: 'Der Code stimmt nicht, ist abgelaufen oder wurde schon benutzt. Fordere einen neuen an.',
  invalidEmail: 'Bitte gib eine gültige Mail-Adresse ein.',
  offline: 'Keine Verbindung. Versuch es gleich noch einmal.',
  // Supabase verschickt je Adresse höchstens eine Mail pro Minute, auch wenn sie von einem anderen Gerät kam.
  tooSoon: 'Gerade wurde schon ein Code verschickt. Versuch es in einer Minute noch einmal.',
  // Stundengrenze für Mails oder Grenze je IP-Adresse; im WLAN der Hütte haben alle dieselbe (#67).
  crowded: 'Gerade melden sich viele gleichzeitig an. Versuch es in ein paar Minuten noch einmal.',
  failed: 'Das hat nicht geklappt. Versuch es gleich noch einmal.',
} as const;

/** Wie lange „Neuen Code schicken“ nach dem letzten Code gesperrt ist (Issue #3, S13). */
export const RESEND_WAIT_MS = 60_000;

/** Eine angefangene Anmeldung: an welche Adresse und wann der letzte Code ging. */
export type PendingSignIn = { email: string; sentAt: number };

const PENDING_KEY = 'bingo.pending-sign-in';

function readPendingSignIn(): PendingSignIn | null {
  try {
    const stored = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as PendingSignIn | null;
    return stored && typeof stored.email === 'string' && typeof stored.sentAt === 'number' ? stored : null;
  } catch {
    // Speicher gesperrt oder Inhalt kaputt: Dann beginnt die Anmeldung eben von vorn.
    return null;
  }
}

/** Ob der Code einer angefangenen Anmeldung noch gelten kann (Issue 83, H3). */
export const codeStillCounts = (pending: PendingSignIn) => signInStage(pending.sentAt, Date.now()) === 'code';

/**
 * Liest die angefangene Anmeldung aus dem Speicher des Geräts. Sie liegt dort, weil das iPhone die App beim
 * Wechsel in die Mail-App manchmal neu lädt; ohne Speicher stünde man dann wieder vor dem Mail-Feld. `pending` gibt es,
 * solange der Code gelten kann; danach steht nur noch `email` im Mail-Feld, und nach 24 Stunden löscht sie das Gerät (Issue 83).
 */
export function loadPendingSignIn(): { pending: PendingSignIn | null; email: string } {
  const stored = readPendingSignIn();
  if (!stored) return { pending: null, email: '' };
  const { email } = stored;
  // Wurde die Uhr zurückgestellt, läge der Code in der Zukunft und verfiele nie; er zählt dann ab jetzt (G217).
  const pending = { email, sentAt: Math.min(stored.sentAt, Date.now()) };
  const stage = signInStage(pending.sentAt, Date.now());
  storePendingSignIn(stage === 'gone' ? null : pending);
  return { pending: stage === 'code' ? pending : null, email: stage === 'gone' ? '' : email };
}

function storePendingSignIn(pending: PendingSignIn | null) {
  try {
    if (pending) localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Ohne Speicher geht die Anmeldung trotzdem, nur übersteht sie kein Neuladen.
  }
}

/** Vergisst die angefangene Anmeldung, z. B. bei „Andere Mail-Adresse“. */
export function forgetPendingSignIn() {
  storePendingSignIn(null);
}

/** Kurzer technischer Hinweis wie „404“ oder „42501“, damit Sebastian einen Fehler ohne Suche im Protokoll melden kann. */
function technicalDetail(error: unknown): string {
  if (typeof error !== 'object' || error === null) return 'unbekannt';
  const { status, code, name } = error as { status?: unknown; code?: unknown; name?: unknown };
  const parts = [status, code].filter((part) => part !== undefined && part !== null && part !== '');
  return parts.length > 0 ? parts.join(' ') : String(name ?? 'unbekannt');
}

/**
 * Ordnet einen Fehler einer Meldung zu; ohne Netz zählt vor allem, was das Gerät selbst meldet. Auch für Spiele
 * (src/lib/games.ts), damit „Keine Verbindung“ überall gleich erkannt wird.
 */
export function messageFor(error: unknown, fallback: string): string {
  if (!navigator.onLine || isConnectionLoss(error)) return MESSAGES.offline;
  // Nur bei der allgemeinen Meldung; die übrigen sagen schon, was los ist.
  return fallback === MESSAGES.failed ? `${fallback}\nTechnischer Hinweis: ${technicalDetail(error)}` : fallback;
}

/**
 * Der Fehler einer Datenbank-Abfrage samt der Nummer der Antwort, falls er keine eigene Kennung hat: Kommt vom Server etwas
 * ohne die übliche Form (z. B. 503 mit leerem Inhalt), nennt der technische Hinweis sonst nur „unbekannt“ (Issue 83, G218).
 */
export function withStatus(error: unknown, status?: number): unknown {
  const { code } = (error ?? {}) as { code?: unknown };
  return error && status !== undefined && code === undefined ? { ...error, status } : error;
}

/** Ergebnis einer Aktion: `null` heißt gelungen, sonst der anzuzeigende Satz. */
export type ActionResult = string | null;

/**
 * Ergebnis beim Verschicken eines Codes. `pending` ist gesetzt, sobald ein Code unterwegs ist; mit Fehler zusammen
 * heißt das: Er ging schon vorher hinaus, dieser Versuch hat keinen neuen ausgelöst.
 */
export type SendResult = { pending: PendingSignIn | null; error: ActionResult };

/**
 * Schickt eine Mail mit Code und Link (Issue #3, F1); legt das Konto beim ersten Mal an (F3). Ging an die Adresse in der
 * letzten Minute schon ein Code, z. B. weil die Antwort darauf verloren ging, zählt die Restzeit ab diesem (#67, G4).
 */
export async function sendCode(email: string): Promise<SendResult> {
  const underWay = (sentAt: number, error: ActionResult): SendResult => {
    const pending = { email, sentAt };
    storePendingSignIn(pending);
    return { pending, error };
  };
  try {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      // Der Link in der Mail führt zur selben Adresse zurück, auch bei einer Vorschau (docs/betrieb.md, Schritt D8).
      options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/` },
    });
    if (!error) return underWay(Date.now(), null);
    const limit = signInLimit(error);
    if (limit?.kind === 'perAddress') return underWay(Date.now() - RESEND_WAIT_MS + limit.secondsLeft * 1000, MESSAGES.tooSoon);
    return { pending: null, error: limit ? MESSAGES.crowded : messageFor(error, MESSAGES.failed) };
  } catch (error) {
    return { pending: null, error: messageFor(error, MESSAGES.failed) };
  }
}

function messageForVerify(error: unknown): string {
  // Bei einer erreichten Grenze hat der Server den Code gar nicht geprüft; er gilt weiter (#67, G3).
  if (signInLimit(error)) return MESSAGES.crowded;
  // 4xx heißt: Der Server hat den Code geprüft und abgelehnt (falsch, abgelaufen oder schon benutzt).
  const rejected = isAuthApiError(error) && error.status >= 400 && error.status < 500;
  return rejected ? MESSAGES.wrongCode : messageFor(error, MESSAGES.failed);
}

/** Meldet mit dem 6-stelligen Code aus der Mail an; danach meldet `supabase.auth` die neue Anmeldung. */
export async function verifyCode(email: string, code: string): Promise<ActionResult> {
  try {
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
    if (error) return messageForVerify(error);
    forgetPendingSignIn();
    return null;
  } catch (error) {
    return messageForVerify(error);
  }
}

let linkResult: Promise<ActionResult> | undefined;

/** Ob die Seite gerade mit einem Link aus der Mail geöffnet wurde, den noch niemand ausgewertet hat. */
export const hasSignInLink = () => new URLSearchParams(window.location.search).has('token_hash');

/**
 * Meldet über den Link aus der Mail an, falls die Seite mit einem geöffnet wurde (Issue #3, S3), und entfernt ihn
 * aus der Adresse. Läuft je Seitenaufruf nur einmal, denn ein Link gilt nur einmal (S12).
 */
export function consumeSignInLink(): Promise<ActionResult> {
  if (!linkResult) {
    const params = new URLSearchParams(window.location.search);
    const tokenHash = params.get('token_hash');
    if (!tokenHash) {
      linkResult = Promise.resolve(null);
    } else {
      window.history.replaceState(null, '', '/');
      linkResult = supabase.auth
        .verifyOtp({ token_hash: tokenHash, type: 'email' })
        .then(({ error }) => {
          if (error) return messageForVerify(error);
          forgetPendingSignIn();
          return null;
        })
        .catch(messageForVerify);
    }
  }
  return linkResult;
}

/** Ergebnis beim Laden des eigenen Namens: `null` heißt, es gibt noch keinen (erstes Anmelden, S17). */
export type DisplayNameResult = { name: string | null; error: ActionResult };

/** Lädt den eigenen Anzeigenamen; fremde liefert die Datenbank ohnehin nicht (Issue #3, S9). */
export async function loadDisplayName(userId: string): Promise<DisplayNameResult> {
  try {
    if (!(await sessionReady())) return { name: null, error: MESSAGES.offline };
    const { data, error, status } = await supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle();
    if (error) return { name: null, error: messageFor(withStatus(error, status), MESSAGES.failed) };
    return { name: (data?.display_name as string | undefined) ?? null, error: null };
  } catch (error) {
    return { name: null, error: messageFor(error, MESSAGES.failed) };
  }
}

/** Speichert den eigenen Anzeigenamen, beim ersten Mal wie bei einer Änderung (Issue #3, F4, S5). */
export async function saveDisplayName(userId: string, name: string): Promise<ActionResult> {
  try {
    if (!(await sessionReady())) return MESSAGES.offline;
    const { error, status } = await supabase.from('profiles').upsert({ id: userId, display_name: name });
    return error ? messageFor(withStatus(error, status), MESSAGES.failed) : null;
  } catch (error) {
    return messageFor(error, MESSAGES.failed);
  }
}

/** So lange darf das Abmelden dauern, bevor die App die Anmeldung selbst vom Gerät löscht. */
const SIGN_OUT_PATIENCE_MS = 1000;

/** Meldet nur dieses Gerät ab (Issue #3, F2, S6); andere Geräte bleiben angemeldet, auch ohne Netz. */
export async function signOutThisDevice(): Promise<void> {
  // Die Anmeldung auf dem Gerät ist auch dann weg, wenn der Server nicht erreichbar ist; mehr ist hier nicht zu tun.
  const done = supabase.auth.signOut({ scope: 'local' }).then(() => true);
  const tooLate = new Promise<false>((resolve) => setTimeout(() => resolve(false), SIGN_OUT_PATIENCE_MS));
  // Eine abgelaufene Anmeldung will die Bibliothek ohne Netz erst rund 26 Sekunden lang erneuern. Wer die App vorher
  // schließt, wäre beim nächsten Öffnen wieder angemeldet (#40, V45).
  if (!(await Promise.race([done, tooLate]))) forgetStoredSession();
}
