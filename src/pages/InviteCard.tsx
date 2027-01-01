import { useState } from 'react';
import { MESSAGES } from '../lib/auth';
import type { Game } from '../lib/gameRules';
import type { GameStore } from '../lib/gameStore';
import { INVITE_MESSAGES, inviteLink, shareText } from '../lib/inviteRules';
import { loadInviteCode } from '../lib/invites';
import { PLAYER_MESSAGES, renewInvite } from '../lib/players';
import { SectionTitle } from './Layout';
import { useClosed } from './useHeldPage';

type InviteCardProps = { game: Game; code: string; store: GameStore };

/**
 * „Mitspieler einladen“ im eigenen Spiel (Issue #36, E1): Code für die App, „Einladen“ öffnet das Teilen-Menü des
 * iPhones, „Link kopieren“ legt den Link in die Zwischenablage. Den Code lädt die Spielseite zusammen mit dem Spiel;
 * die Datenbank liefert ihn nur dem Ersteller. Ohne Teilen-Menü (z. B. Firefox am Rechner) bleibt „Link kopieren“.
 * Jede Aktion zeigt nur ihr eigenes Ergebnis (Prüfung, Befund 7). „Link erneuern“ (Issue #37, M6) macht nach einer
 * Rückfrage alten Link und alten Code ungültig; der neue Code steht danach sofort da.
 */
export function InviteCard({ game, code, store }: InviteCardProps) {
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const link = inviteLink(window.location.origin, code);
  const canShare = typeof navigator.share === 'function';

  async function share() {
    setMessage(null);
    setNotice(null);
    try {
      await navigator.share({ text: shareText(game.title, link, code) });
    } catch (error) {
      // Schließt jemand das Teilen-Menü ohne zu teilen, ist das kein Fehler.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setMessage(MESSAGES.failed);
    }
  }

  async function copy() {
    setMessage(null);
    setNotice(null);
    try {
      await navigator.clipboard.writeText(link);
      setNotice(INVITE_MESSAGES.linkCopied);
    } catch {
      setMessage(MESSAGES.failed);
    }
  }

  return (
    <>
      <SectionTitle>Mitspieler einladen</SectionTitle>
      <section className="card">
        <p>
          Code für die App: <span className="invite-code">{code}</span>
        </p>
        <div className="invite-actions">
          {canShare && (
            <button type="button" onClick={() => void share()}>
              Einladen
            </button>
          )}
          <button type="button" className="neutral" onClick={() => void copy()}>
            Link kopieren
          </button>
        </div>
        {notice && <p role="status">{notice}</p>}
        {message && (
          <p className="message" role="alert">
            {message}
          </p>
        )}
        <RenewInvite gameId={game.id} code={code} store={store} />
      </section>
    </>
  );
}

/**
 * „Link erneuern“ mit Rückfrage und eigener Meldung, etwa ohne Netz (G5); bei Erfolg kommt der neue Code nach oben.
 * Scheitert die Antwort, lädt die Karte den Code noch einmal: Kam die Anfrage an und nur die Antwort ging verloren,
 * gilt schon der neue Code, und der alte darf nicht mehr zum Teilen dastehen (Prüfung, B3). Während die Anfrage läuft,
 * ist der Knopf gesperrt, damit ein zweiter Tipp nicht gleich wieder einen neuen Code macht.
 */
function RenewInvite({ gameId, code, store }: { gameId: string; code: string; store: GameStore }) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closed = useClosed();

  async function renew() {
    if (!window.confirm(PLAYER_MESSAGES.confirmRenew)) return;
    setMessage(null);
    setBusy(true);
    const renewed = await renewInvite(gameId);
    const current = renewed.code ? renewed : await loadInviteCode(gameId);
    setBusy(false);
    if (current.code && current.code !== code) {
      store.change((parts) => ({ ...parts, inviteCode: current.code }));
      return;
    }
    const failed = renewed.error ?? MESSAGES.failed;
    setMessage(failed);
    if (closed.current) store.failedLate(failed);
  }

  return (
    <>
      <button type="button" className="neutral" disabled={busy} onClick={() => void renew()}>
        Link erneuern
      </button>
      {message && (
        <p className="message" role="alert">
          {message}
        </p>
      )}
    </>
  );
}
