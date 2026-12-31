import { gameStatus, type EndState } from './gameRules';
import { isAppleMobile, type Device } from './installRules';

// Regeln, was der Abschnitt „Meine Mitteilungen“ und die Frage auf der Startseite auf diesem Gerät anbieten (Issues 117 und
// 118). Wer welche Mitteilung bekommt, entscheidet die Datenbank (supabase/migrations/20261231070000_notifications.sql und
// 20261231080000_request_and_bingo_notifications.sql).

/** `supported`: Der Browser kann Mitteilungen; `registered`: Dieses Gerät ist für die angemeldete Person eingetragen. */
export type DeviceState = Device & { supported: boolean; permission: NotificationPermission; registered: boolean };

/** `off`: einschalten ist möglich; `on`: eingeschaltet; alles andere sagt, warum es nicht geht. */
export type NotificationStep = 'not-apple' | 'not-installed' | 'too-old' | 'denied' | 'off' | 'on';

/** Wortlaut aus dem Issue 117; `not-apple`, `too-old` und `on` kamen bei der Umsetzung dazu. */
export const NOTIFICATION_MESSAGES: Record<Exclude<NotificationStep, 'off'>, string> = {
  // Android stellte Google zu, ein weiterer Empfänger; das ist nicht vereinbart (docs/entscheidungen.md, Issue 117).
  'not-apple': 'Mitteilungen gibt es nur auf dem iPhone und iPad.',
  'not-installed': 'Mitteilungen gibt es nur, wenn die App auf dem Home-Bildschirm liegt.',
  'too-old': 'Für Mitteilungen braucht dein iPhone mindestens iOS 16.4.',
  denied: 'Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen unter Mitteilungen → Pisten-Bingo einschalten.',
  on: 'Auf diesem Gerät eingeschaltet.',
};

/** Der Zustand dieses Geräts, das grundsätzlichste Hindernis zuerst. */
export function notificationStep(state: DeviceState): NotificationStep {
  if (!isAppleMobile(state)) return 'not-apple';
  if (!state.standalone) return 'not-installed';
  if (!state.supported) return 'too-old';
  if (state.permission === 'denied') return 'denied';
  return state.permission === 'granted' && state.registered ? 'on' : 'off';
}

/** Frage auf der Startseite (Wortlaut aus dem Issue 118). */
export const NOTIFICATION_QUESTION = 'Mitteilungen aufs Handy, wenn dich jemand um Bestätigung bittet oder jemand ein Bingo hat?';

/** Ein Spiel, das nicht beendet ist: Nur dann lohnt die Frage auf der Startseite (G74). `null`, wenn es keines gibt. */
export function gameForQuestion<T extends EndState>(games: T[], now: Date): T | null {
  return games.find((game) => gameStatus(game, now) !== 'ended') ?? null;
}

/** Welche Mitteilungen man aus einem Spiel bekommt, je Schalter. */
export type NotificationSwitches = { onRequest: boolean; onBingo: boolean; onStart: boolean };

/** Voreinstellung; gilt auch für Schalter, die ein von einer älteren Fassung gespeicherter Stand noch nicht kennt. */
export const ALL_NOTIFICATIONS: NotificationSwitches = { onRequest: true, onBingo: true, onStart: true };

/** Die Schalter in „Meine Mitteilungen“, in der Reihenfolge und mit dem Wortlaut aus dem Issue 118. */
export const NOTIFICATION_LABELS: [keyof NotificationSwitches, string][] = [
  ['onRequest', 'Bestätigungsanfragen'],
  ['onBingo', 'Bingos'],
  ['onStart', 'Spielstart'],
];
