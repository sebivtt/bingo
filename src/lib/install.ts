import { inviteLink } from './inviteRules';
import { loadPendingInvite } from './invites';
import { installHint, type Device } from './installRules';

/** Woran die App erkennt, wo sie gerade läuft. */
export function thisDevice(): Device {
  // `standalone` gibt es nur bei Safari; Android und Computer bekommen weder Hinweis noch Mitteilungen.
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return { userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, standalone };
}

/** Der Hinweis, der auf diesem Gerät passt, siehe `installHint`. */
export function hintForThisDevice() {
  return installHint(thisDevice());
}

/** Die Adresse für Safari; mit offener Einladung samt Code, denn die Adressleiste zeigt ihn nicht mehr. */
export function linkForSafari(): string {
  const code = loadPendingInvite();
  return code ? inviteLink(window.location.origin, code) : `${window.location.origin}/`;
}

const DISMISSED_KEY = 'bingo.install-hint-dismissed';

/** Gilt, solange die App offen ist, auch wenn der Speicher des Geräts gesperrt ist (G3). */
let dismissedWhileOpen = false;

/** Ob jemand die Karte auf diesem Gerät schon mit „Verstanden“ geschlossen hat. */
export function isInstallCardDismissed(): boolean {
  if (dismissedWhileOpen) return true;
  try {
    return localStorage.getItem(DISMISSED_KEY) !== null;
  } catch {
    // Speicher gesperrt: Dann erscheint die Karte beim nächsten Öffnen eben noch einmal.
    return false;
  }
}

/** Merkt sich „Verstanden“, nur auf diesem Gerät. */
export function dismissInstallCard() {
  dismissedWhileOpen = true;
  try {
    localStorage.setItem(DISMISSED_KEY, 'yes');
  } catch {
    // Ohne Speicher bleibt die Karte zu, bis die App neu geöffnet wird.
  }
}
