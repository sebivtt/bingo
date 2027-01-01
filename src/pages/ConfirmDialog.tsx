import { useEffect, useRef } from 'react';
import { useHeldPage } from './useHeldPage';

type Props = {
  /** Die Frage und, falls nötig, Zusätze darunter, je ein Absatz. */
  lines: string[];
  /** Beschriftung des Knopfs, der bestätigt, z. B. „Starten“. */
  confirmLabel: string;
  /** Farbe dieses Knopfs: grün, wenn er etwas anlegt, rot, wenn danach etwas endgültig weg oder vorbei ist. */
  look?: 'confirm' | 'danger';
  busy: boolean;
  message: string | null;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Rückfrage als echtes Fenster des Browsers (`dialog`), mit eigenen Knöpfen statt „OK“: Das Issue #6 verlangt „Starten“
 * und „Abbrechen“; das Hinweisfenster des Geräts (`confirm`) kann das nicht. Eine Meldung (z. B. ohne Netz) steht im
 * Fenster, das dann offen bleibt.
 */
export function ConfirmDialog({ lines, confirmLabel, look, busy, message, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useHeldPage('window');
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="cell-dialog"
      aria-labelledby="confirm-question"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      {lines.map((line, index) => (
        <p key={line} id={index === 0 ? 'confirm-question' : undefined}>
          {line}
        </p>
      ))}
      {message && (
        <p className="message" role="alert">
          {message}
        </p>
      )}
      <button type="button" className={look} disabled={busy} onClick={onConfirm}>
        {confirmLabel}
      </button>
      <button type="button" className="cancel" disabled={busy} onClick={onCancel}>
        Abbrechen
      </button>
    </dialog>
  );
}
