import { useEffect, useRef, useState } from 'react';
import { uncheckQuestion } from '../lib/playRules';
import { useClosed } from './useHeldPage';

/** Eine Aktion, die speichert: liefert die Meldung oder `null`, wenn alles geklappt hat. */
export type SaveAction = () => Promise<string | null>;

/**
 * Führt eine Aktion mit Meldung aus, z. B. „Erledigt“ oder „Bestätigen“; ein zweiter Tipp währenddessen zählt nicht.
 * `onFailedLate` bekommt die Meldung, wenn der Baustein bis dahin weg ist und sie selbst nicht mehr zeigen kann (Issue 177).
 */
export function useAction(onFailedLate?: (message: string) => void) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const closed = useClosed();
  async function act(action: SaveAction) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    const error = await action();
    inFlight.current = false;
    setBusy(false);
    setMessage(error);
    if (error && closed.current) onFailedLate?.(error);
  }
  return { message, busy, act };
}

/** Meldung zu einer Aktion; ohne Meldung nichts. */
export function ActionMessage({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="message" role="alert">
      {message}
    </p>
  );
}

/** „Erledigt“ (S4); ohne Netz bleibt die Meldung stehen (G7). */
export function CheckButton({ onCheck }: { onCheck: SaveAction }) {
  const { message, busy, act } = useAction();
  return (
    <>
      <ActionMessage message={message} />
      <button type="button" className="confirm" disabled={busy} onClick={() => void act(onCheck)}>
        Erledigt
      </button>
    </>
  );
}

type ConfirmedProps = {
  label: string;
  question: string;
  /** Beschriftung des Knopfs, der die Rückfrage bestätigt. */
  confirmLabel: string;
  /** Danach ist etwas endgültig weg: Der Knopf in der Rückfrage ist rot. */
  final?: boolean;
  onConfirm: SaveAction;
};

/**
 * Ein Knopf mit Rückfrage in der Karte selbst, damit nicht zwei Fenster übereinanderliegen (#6). Steht darüber ein Foto,
 * läge sie unter dem Rand der Karte; deshalb rückt sie ins Bild (#41).
 */
export function ConfirmedAction({ label, question, confirmLabel, final, onConfirm }: ConfirmedProps) {
  const { message, busy, act } = useAction();
  const [confirming, setConfirming] = useState(false);
  const lastButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) lastButton.current?.scrollIntoView({ block: 'nearest' });
  }, [confirming]);
  if (!confirming) {
    return (
      <button type="button" className="neutral" onClick={() => setConfirming(true)}>
        {label}
      </button>
    );
  }
  return (
    <>
      <p>{question}</p>
      <ActionMessage message={message} />
      <button type="button" className={final ? 'danger' : undefined} disabled={busy} onClick={() => void act(onConfirm)}>
        {confirmLabel}
      </button>
      <button ref={lastButton} type="button" className="cancel" disabled={busy} onClick={() => setConfirming(false)}>
        Abbrechen
      </button>
    </>
  );
}

/** „Doch nicht erledigt“ mit Rückfrage (S5), auch für bestätigte Felder (#8, S25). */
export function UncheckButton({ text, onUncheck }: { text: string; onUncheck: SaveAction }) {
  return (
    <ConfirmedAction
      label="Doch nicht erledigt"
      question={uncheckQuestion(text)}
      confirmLabel="Zurücknehmen"
      onConfirm={onUncheck}
    />
  );
}
