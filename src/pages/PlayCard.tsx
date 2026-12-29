import { useEffect, useRef } from 'react';
import { cellNumber, proofLabel, type Cell, type Task } from '../lib/boardRules';
import { PLAY_MESSAGES, canCheckHere, needsConfirmation, type BoardCell } from '../lib/playRules';
import { CheckButton, UncheckButton, type SaveAction } from './CardActions';
import { ConfirmationCard, type ConfirmationActions } from './ConfirmationCard';

/** Was man auf der Karte darf: auf dem eigenen Brett spielen, ein fremdes nur lesen (S7), nach dem Ende nichts (V15). */
export type CardMode = 'play' | 'ended' | 'other';

type Props = {
  cell: Cell;
  size: number;
  /** Fehlt bei Freifeld. */
  task: Task | undefined;
  /** Haken und Anfrage um Bestätigung (#8) zu diesem Feld; fehlt beim Freifeld. */
  own: BoardCell | undefined;
  mode: CardMode;
  /** Nur für den Ersteller, solange das Spiel läuft (S8). */
  onCorrect: (() => void) | null;
  /** Liefert die Meldung oder `null`; bei Erfolg schließt sich die Karte. */
  onCheck: SaveAction;
  onUncheck: SaveAction;
  confirming: ConfirmationActions;
  onClose: () => void;
};

/**
 * Karte eines Felds (Issue #6): die ganze Aufgabe, bei jeder Größe; auf dem eigenen Brett dazu der Nachweis und, bei
 * Nachweis „keiner“, „Erledigt“ bzw. „Doch nicht erledigt“ mit Rückfrage, bei „Bestätigung“ die Anfrage (#8). Ein echtes
 * Fenster des Browsers (`dialog`), wie das Fenster beim Füllen (#33).
 */
export function PlayCard(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="cell-dialog"
      aria-labelledby="play-card-title"
      onCancel={(event) => {
        event.preventDefault();
        props.onClose();
      }}
    >
      <h2 id="play-card-title">Feld {cellNumber(props.cell, props.size)}</h2>
      {props.task ? <TaskCard {...props} task={props.task} /> : <p>{PLAY_MESSAGES.freeCell}</p>}
      <button type="button" className="secondary" onClick={props.onClose}>
        Schließen
      </button>
    </dialog>
  );
}

/** Inhalt der Karte eines Felds mit Aufgabe. */
function TaskCard(props: Props & { task: Task }) {
  const { task, own, mode, onCorrect } = props;
  const checked = Boolean(own?.checkedAt);
  if (mode === 'other') return <p className="cell-dialog-task">{task.text}</p>;
  return (
    <>
      <p className="cell-dialog-task">{task.text}</p>
      <p>{proofLabel(task.proofTypes)}</p>
      {mode === 'ended' && <p>{PLAY_MESSAGES.gameOver}</p>}
      {needsConfirmation(task.proofTypes) ? (
        <ConfirmationCard
          {...props.confirming}
          text={task.text}
          checked={checked}
          confirmation={own?.confirmation ?? null}
          playing={mode === 'play'}
          onUncheck={props.onUncheck}
        />
      ) : (
        <PlainCheck {...props} task={task} checked={checked} />
      )}
      {mode === 'play' && onCorrect && (
        <button type="button" className="secondary" onClick={onCorrect}>
          Aufgabe korrigieren
        </button>
      )}
    </>
  );
}

/** Stand und Knopf eines Felds, das man selbst abhakt (#6); Felder mit Foto oder Video haben noch keinen Knopf. */
function PlainCheck({ task, checked, mode, onCheck, onUncheck }: Props & { task: Task; checked: boolean }) {
  const editable = mode === 'play' && canCheckHere(task.proofTypes);
  return (
    <>
      {checked && <p className="card-done">Erledigt</p>}
      {editable && (checked ? <UncheckButton text={task.text} onUncheck={onUncheck} /> : <CheckButton onCheck={onCheck} />)}
    </>
  );
}
