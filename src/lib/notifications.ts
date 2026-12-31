import { MESSAGES, messageFor, type ActionResult } from './auth';
import { gameIdFromPath } from './gameLink';
import { run, runChange } from './games';
import { thisDevice } from './install';
import { notificationStep, type NotificationStep } from './notificationRules';
import { supabase } from './supabase';

// Mitteilungen auf diesem Gerät einschalten und die Schalter je Spiel (Issue 117). Die Zustelladresse, die das iPhone
// ausgibt, hängt in der Datenbank an der Anmeldung; mit dem Abmelden ist sie dort gelöscht.

/** „Meine Mitteilungen“ eines Spiels; `publicKey` fehlt, solange der Versand nicht eingerichtet ist (G66). */
export type NotificationSettings = { publicKey: string | null; onStart: boolean };

/** Für wen Mitteilungen auf diesem Gerät eingeschaltet sind; wer sich danach hier anmeldet, schaltet selbst ein (G63). */
const OWNER_KEY = 'bingo.notifications-for';

/** Gilt, solange die App offen ist, auch wenn der Speicher des Geräts gesperrt ist. */
let ownerWhileOpen: string | null = null;

function storedOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY) ?? ownerWhileOpen;
  } catch {
    // Speicher gesperrt.
    return ownerWhileOpen;
  }
}

function storeOwner(userId: string | null) {
  ownerWhileOpen = userId;
  try {
    if (userId) localStorage.setItem(OWNER_KEY, userId);
    else localStorage.removeItem(OWNER_KEY);
  } catch {
    // Ohne Speicher steht nach dem Neuladen eben wieder der Knopf da.
  }
}

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  return (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null;
}

/** Was der Abschnitt auf diesem Gerät gerade anbietet. */
export async function loadNotificationStep(userId: string): Promise<NotificationStep> {
  const registered = storedOwner() === userId && (await currentSubscription()) !== null;
  return notificationStep({ ...thisDevice(), supported: supported(), permission: supported() ? Notification.permission : 'default', registered });
}

function register(subscription: PushSubscription): Promise<{ error: ActionResult }> {
  const { endpoint, keys } = subscription.toJSON();
  return run(() => supabase.rpc('register_device', { device_endpoint: endpoint, device_key: keys?.p256dh, device_secret: keys?.auth }));
}

const bytesOf = (key: string) =>
  Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));

/** Fragt das iPhone und trägt das Gerät ein (S81); ein „Nein“ dort ist kein Fehler, dann ändert sich nur der Hinweis. */
export async function enableNotifications(userId: string, publicKey: string): Promise<ActionResult> {
  try {
    // Zuerst und ohne Warten davor: Das iPhone zeigt sein Fenster nur direkt nach dem Antippen.
    if ((await Notification.requestPermission()) !== 'granted') return null;
    // Eine alte Zustelladresse kann zu einem anderen Schlüssel gehören; dann ließe sich keine neue holen.
    await (await currentSubscription())?.unsubscribe();
    if (!(await navigator.serviceWorker.getRegistration())) return MESSAGES.failed;
    const { pushManager } = await navigator.serviceWorker.ready;
    const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(publicKey) });
    const { error } = await register(subscription);
    if (!error) storeOwner(userId);
    return error;
  } catch (error) {
    return messageFor(error, MESSAGES.failed);
  }
}

/**
 * Trägt ein eingeschaltetes Gerät beim Öffnen der App noch einmal ein: Das iPhone kann seine Zustelladresse wechseln. Ohne
 * Meldung, denn angetippt hat man nichts; scheitert es, versucht es das nächste Öffnen wieder.
 */
export async function refreshDevice(userId: string): Promise<void> {
  if (storedOwner() !== userId) return;
  const subscription = await currentSubscription().catch(() => null);
  // Inzwischen kann sich jemand abgemeldet haben.
  if (subscription && storedOwner() === userId) await register(subscription);
}

/**
 * Nach dem Abmelden: löst die Zustelladresse auf dem Gerät auf. In der Datenbank löscht sie das Abmelden selbst; ohne Netz
 * erfährt Bingo es erst von Apple, und bis dahin käme hier trotzdem nichts mehr an (G62).
 */
export async function forgetDevice(): Promise<void> {
  if (storedOwner() === null) return;
  storeOwner(null);
  // Scheitert das Auflösen, gilt immer noch das Abmelden in der Datenbank.
  await (await currentSubscription().catch(() => null))?.unsubscribe().catch(() => false);
}

type Row = { public_key: string | null; on_start: boolean };

/** Lädt die eigenen Schalter zu einem Spiel. */
export async function loadNotificationSettings(gameId: string): Promise<{ settings: NotificationSettings | null; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('my_notifications', { game: gameId }));
  const row = (data as Row[] | null)?.[0];
  return { settings: row ? { publicKey: row.public_key, onStart: row.on_start } : null, error };
}

/** Speichert den Schalter „Spielstart“, nur für die angemeldete Person. */
export async function saveOnStart(gameId: string, userId: string, onStart: boolean): Promise<ActionResult> {
  const row = { game_id: gameId, user_id: userId, on_start: onStart };
  return (await runChange(() => supabase.from('notification_settings').upsert(row))).error;
}

/** Ruft `open` mit dem Spiel auf, wenn jemand bei offener App auf eine Mitteilung tippt (public/sw.js); liefert das Abmelden. */
export function onNotificationTap(open: (gameId: string) => void): () => void {
  if (!('serviceWorker' in navigator)) return () => undefined;
  const { serviceWorker } = navigator;
  const listener = ({ data }: MessageEvent<{ open?: unknown } | null>) => {
    const gameId = typeof data?.open === 'string' ? gameIdFromPath(data.open) : null;
    if (gameId) open(gameId);
  };
  serviceWorker.addEventListener('message', listener);
  return () => serviceWorker.removeEventListener('message', listener);
}
