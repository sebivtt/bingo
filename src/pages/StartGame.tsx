import { useRef, useState } from 'react';
import { startGame } from '../lib/boards';
import type { Game } from '../lib/gameRules';
import { PLAY_MESSAGES, endDatePassed, parkedNotice, startQuestion } from '../lib/playRules';
import { ConfirmDialog } from './ConfirmDialog';

type Props = {
  game: Game;
  /** „Noch 3 Felder ohne Aufgabe“; `null`, wenn nichts fehlt. */
  missing: string | null;
  /** Wie viele Aufgaben unter „Nicht mehr auf dem Brett“ liegen (G11). */
  parkedCount: number;
  /** Ein Feld wird noch gespeichert oder geleert; gestartet wird erst, wenn klar ist, ob das gelang (Issue 76). */
  waiting: boolean;
  onStarted: () => void;
  /** Lädt das Brett neu; fertig, sobald es dasteht. */
  onRefresh: () => Promise<unknown>;
};

/**
 * „Spiel starten“ für den Ersteller, sobald kein Feld mehr leer ist (Issue #6, S1): Rückfrage mit „Starten“ und
 * „Abbrechen“. Ist das Enddatum schon vorbei, kommt gleich die Meldung (G8); die Datenbank prüft das und die leeren
 * Felder trotzdem selbst. Ohne Netz bleibt die Rückfrage mit der Meldung offen (G7), ebenso, wenn inzwischen ein Feld
 * leer ist (Issue 185, V104). Solange etwas fehlt, steht hier statt des Knopfs, wie viel.
 */
export function StartGame({ game, missing, parkedCount, waiting, onStarted, onRefresh }: Props) {
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Ein zweiter Tipp kommt an, bevor der Knopf gesperrt ist; die Sperre greift sofort.
  const inFlight = useRef(false);

  function ask() {
    setMessage(null);
    if (endDatePassed(game.endsOn, new Date())) setMessage(PLAY_MESSAGES.endDatePassed);
    else setAsking(true);
  }

  async function start() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const error = await startGame(game.id);
    // Erst das Brett, dann die Meldung: Sie nennt die Zahl der Felder, die jetzt leer sind.
    if (error === PLAY_MESSAGES.cellsMissing) await onRefresh();
    inFlight.current = false;
    setBusy(false);
    if (!error) {
      setAsking(false);
      onStarted();
    } else if (error === PLAY_MESSAGES.endDatePassed) {
      // Ein zweiter Tipp auf „Starten“ hülfe nicht; die Meldung sagt, wo man das Enddatum ändert.
      setAsking(false);
      setMessage(error);
    } else {
      setMessage(error);
    }
  }

  const notice = parkedNotice(parkedCount);
  return (
    <>
      {missing ? (
        <p>{missing}</p>
      ) : (
        <button type="button" disabled={waiting} onClick={ask}>
          Spiel starten
        </button>
      )}
      {message && !asking && !missing && (
        <p className="message" role="alert">
          {message}
        </p>
      )}
      {asking && (
        <ConfirmDialog
          lines={notice ? [startQuestion(game.title), notice] : [startQuestion(game.title)]}
          confirmLabel="Starten"
          busy={busy}
          message={message === PLAY_MESSAGES.cellsMissing ? (missing ?? message) : message}
          onConfirm={() => void start()}
          onCancel={() => {
            setAsking(false);
            setMessage(null);
          }}
        />
      )}
    </>
  );
}
