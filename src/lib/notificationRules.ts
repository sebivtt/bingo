import type { EndState } from './gameRules';
import { isAppleMobile, type Device } from './installRules';

// Regeln, was der Abschnitt „Meine Mitteilungen“ auf diesem Gerät anbietet (Issue 117). Wer welche Mitteilung bekommt,
// entscheidet die Datenbank (supabase/migrations/20261231070000_notifications.sql).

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

/** Gerüst (Issue 118); der Inhalt folgt nach den Tests. */
export const NOTIFICATION_QUESTION = '';

/** Gerüst (Issue 118); der Inhalt folgt nach den Tests. */
export function gameForQuestion<T extends EndState>(games: T[], now: Date): T | null {
  return games.length > now.getTime() ? games[0]! : null;
}
