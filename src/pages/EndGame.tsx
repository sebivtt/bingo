import { useRef, useState } from 'react';
import { endQuestion } from '../lib/bingoRules';
import type { Game } from '../lib/gameRules';
import { endGame } from '../lib/standings';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * „Spiel beenden“ für den Ersteller, solange das Spiel läuft (S16): Rückfrage mit „Beenden“ und „Abbrechen“. Ohne Netz
 * bleibt sie mit der Meldung offen, und das Spiel läuft weiter (G12).
 */
export function EndGame({ game, onEnded }: { game: Game; onEnded: () => void }) {
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Ein zweiter Tipp kommt an, bevor der Knopf gesperrt ist; die Sperre greift sofort.
  const inFlight = useRef(false);

  async function end() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const error = await endGame(game.id);
    inFlight.current = false;
    setBusy(false);
    setMessage(error);
    if (error) return;
    setAsking(false);
    onEnded();
  }

  return (
    <>
      <button type="button" className="danger" onClick={() => setAsking(true)}>
        Spiel beenden
      </button>
      {asking && (
        <ConfirmDialog
          lines={[endQuestion(game.title)]}
          confirmLabel="Beenden"
          look="danger"
          busy={busy}
          message={message}
          onConfirm={() => void end()}
          onCancel={() => {
            setAsking(false);
            setMessage(null);
          }}
        />
      )}
    </>
  );
}
