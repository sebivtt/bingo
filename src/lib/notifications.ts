import { MESSAGES, messageFor, type ActionResult } from './auth';
import { gameLinkFromPath, type GameLink } from './gameLink';
import type { Game } from './gameRules';
import { run, runChange } from './games';
import { thisDevice } from './install';
import { gameForQuestion, notificationStep, type NotificationStep, type NotificationSwitches } from './notificationRules';
import { supabase } from './supabase';

// Mitteilungen auf diesem Gerät einschalten, die Frage danach und die Schalter je Spiel (Issues 117 und 118). Die Zustelladresse, die das iPhone
// ausgibt, hängt in der Datenbank an der Anmeldung; mit dem Abmelden ist sie dort gelöscht.

/** „Meine Mitteilungen“ eines Spiels; `publicKey` fehlt, solange der Versand nicht eingerichtet ist (G66). */
export type NotificationSettings = { publicKey: string | null } & NotificationSwitches;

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

/**
 * Die Zustelladresse dieses Geräts, falls es eine hat. Sieht nur in der App auf dem Home-Bildschirm nach, denn nur dort lässt
 * sie sich einschalten: Safaris Technik blieb am Computer bei dieser Frage stehen, und mit ihr die Anmeldung.
 */
async function currentSubscription(): Promise<PushSubscription | null> {
  if (!thisDevice().standalone || !supported()) return null;
  return (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null;
}

const bytesOf = (key: string) =>
  Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));

/** Ob die Zustelladresse zum jetzigen Schlüssel gehört; mit einem alten nimmt Apple von Bingo nichts mehr an (Prüfung, M2). */
function belongsTo(subscription: PushSubscription, publicKey: string): boolean {
  const given = subscription.options.applicationServerKey;
  // Nennt der Browser den Schlüssel nicht, ist nichts zu vergleichen.
  return !given || String(new Uint8Array(given)) === String(bytesOf(publicKey));
}

/** Was der Abschnitt auf diesem Gerät gerade anbietet. */
export async function loadNotificationStep(userId: string, publicKey: string): Promise<NotificationStep> {
  const subscription = storedOwner() === userId ? await currentSubscription() : null;
  const registered = subscription !== null && belongsTo(subscription, publicKey);
  return notificationStep({ ...thisDevice(), supported: supported(), permission: supported() ? Notification.permission : 'default', registered });
}

function register(subscription: PushSubscription): Promise<{ error: ActionResult }> {
  const { endpoint, keys } = subscription.toJSON();
  return run(() => supabase.rpc('register_device', { device_endpoint: endpoint, device_key: keys?.p256dh, device_secret: keys?.auth }));
}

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
    // Schon jetzt merken, wem sie gehört; sonst räumte ein Erneuern der Anmeldung sie gleich wieder weg.
    storeOwner(userId);
    const { error } = await register(subscription);
    // Vielleicht ging nur die Antwort verloren: Dann soll hier trotzdem nichts ankommen, was niemand abschalten kann.
    if (error) await forgetDevice();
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
 * Löst die Zustelladresse auf dem Gerät auf, außer sie gehört `keepFor`: nach dem Abmelden und beim Wechsel des Kontos. In
 * der Datenbank löscht sie das Abmelden selbst; sonst erfährt Bingo es von Apple, und bis dahin käme hier trotzdem nichts
 * mehr an (G62). Sieht immer selbst nach, statt sich auf Gemerktes zu verlassen: So verschwindet auch ein Rest, und was
 * einmal scheitert, versucht das nächste Öffnen ohne Anmeldung wieder.
 */
export async function forgetDevice(keepFor: string | null = null): Promise<void> {
  if (keepFor !== null && storedOwner() === keepFor) return;
  storeOwner(null);
  // Scheitert das Auflösen, gilt immer noch das Abmelden in der Datenbank.
  await (await currentSubscription().catch(() => null))?.unsubscribe().catch(() => false);
}

/** Wie die Schalter in der Datenbank heißen. */
const COLUMNS = { onRequest: 'on_request', onBingo: 'on_bingo', onStart: 'on_start' } as const;

type Row = { public_key: string | null; on_request: boolean; on_bingo: boolean; on_start: boolean };

/** Lädt die eigenen Schalter zu einem Spiel. */
export async function loadNotificationSettings(gameId: string): Promise<{ settings: NotificationSettings | null; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('my_notifications', { game: gameId }));
  const row = (data as Row[] | null)?.[0];
  const settings = row && { publicKey: row.public_key, onRequest: row.on_request, onBingo: row.on_bingo, onStart: row.on_start };
  return { settings: settings ?? null, error };
}

/** Speichert einen Schalter, nur für die angemeldete Person; die anderen bleiben, wie sie sind. */
export async function saveSwitch(gameId: string, userId: string, name: keyof NotificationSwitches, on: boolean): Promise<ActionResult> {
  const row = { game_id: gameId, user_id: userId, [COLUMNS[name]]: on };
  return (await runChange(() => supabase.from('notification_settings').upsert(row))).error;
}

/** Dass eine Person die Frage auf der Startseite auf diesem Gerät beantwortet hat; je Person ein Eintrag. */
const answeredKey = (userId: string) => `bingo.notifications-question-answered.${userId}`;

/** Gilt, solange die App offen ist, auch wenn der Speicher des Geräts gesperrt ist. */
const answeredWhileOpen = new Set<string>();

/** Ob diese Person die Frage auf diesem Gerät schon beantwortet hat (G74). */
export function questionAnswered(userId: string): boolean {
  if (answeredWhileOpen.has(userId)) return true;
  try {
    return localStorage.getItem(answeredKey(userId)) !== null;
  } catch {
    // Speicher gesperrt: Dann kommt die Frage beim nächsten Öffnen eben noch einmal.
    return false;
  }
}

/** Merkt sich, dass die Frage beantwortet ist, mit „Später“ oder im Fenster des iPhones. */
export function rememberAnswer(userId: string) {
  answeredWhileOpen.add(userId);
  try {
    localStorage.setItem(answeredKey(userId), 'yes');
  } catch {
    // Ohne Speicher bleibt sie weg, bis die App neu geöffnet wird.
  }
}

/** So lange wartet die Startseite höchstens auf die Frage; sonst kommt sie beim nächsten Mal. */
const QUESTION_PATIENCE_MS = 1000;

/**
 * Der öffentliche Schlüssel, falls die Startseite fragen soll, sonst `null` (G74). Die Datenbank fragt sie nur, solange die
 * Antwort auf diesem Gerät noch aussteht. Lädt mit der Startseite statt danach, damit beim Antippen nichts verrutscht; eine
 * Störung oder langsames Netz kostet aber nur die Frage, nie die Startseite.
 */
export function keyForQuestion(userId: string, games: Game[]): Promise<string | null> {
  const game = gameForQuestion(games, new Date());
  if (!game || !thisDevice().standalone || questionAnswered(userId)) return Promise.resolve(null);
  const tooLate = new Promise<null>((resolve) => setTimeout(() => resolve(null), QUESTION_PATIENCE_MS));
  return Promise.race([openQuestion(userId, game.id).catch(() => null), tooLate]);
}

async function openQuestion(userId: string, gameId: string): Promise<string | null> {
  const publicKey = (await loadNotificationSettings(gameId)).settings?.publicKey;
  if (!publicKey) return null;
  const step = await loadNotificationStep(userId, publicKey);
  // Im Spiel schon eingeschaltet oder abgelehnt: Auch das ist eine Antwort.
  if (step === 'on' || step === 'denied') rememberAnswer(userId);
  return step === 'off' ? publicKey : null;
}

/** Ruft `open` mit dem Ziel auf, wenn jemand bei offener App auf eine Mitteilung tippt (public/sw.js); liefert das Abmelden. */
export function onNotificationTap(open: (link: GameLink) => void): () => void {
  if (!('serviceWorker' in navigator)) return () => undefined;
  const { serviceWorker } = navigator;
  const listener = ({ data }: MessageEvent<{ open?: unknown } | null>) => {
    const link = typeof data?.open === 'string' ? gameLinkFromPath(data.open) : null;
    if (link) open(link);
  };
  serviceWorker.addEventListener('message', listener);
  return () => serviceWorker.removeEventListener('message', listener);
}
