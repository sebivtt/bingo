import { useEffect, useRef } from 'react';
import { cellNumber, proofLabel, type Cell, type Task } from '../lib/boardRules';
import { PLAY_MESSAGES, canCheckHere, needsConfirmation, needsPhoto, type BoardCell } from '../lib/playRules';
import { CheckButton, UncheckButton, type SaveAction } from './CardActions';
import { ConfirmationCard, type ConfirmationActions } from './ConfirmationCard';
import { OtherPhotoCard, OwnPhotoCard, type PhotoActions } from './PhotoCard';

/** Was man auf der Karte darf: auf dem eigenen Brett spielen, ein fremdes nur lesen (S7), nach dem Ende nichts (V15). */
export type CardMode = 'play' | 'ended' | 'other';

type Props = {
  cell: Cell;
  size: number;
  /** Fehlt bei Freifeld. */
  task: Task | undefined;
  /** Haken, Anfrage um Bestätigung (#8) und Foto (#9) zu diesem Feld; fehlt beim Freifeld. */
  own: BoardCell | undefined;
  mode: CardMode;
  /** Nur für den Ersteller, solange das Spiel läuft (S8). */
  onCorrect: (() => void) | null;
  /** Liefert die Meldung oder `null`; bei Erfolg schließt sich die Karte. */
  onCheck: SaveAction;
  onUncheck: SaveAction;
  confirming: ConfirmationActions;
  photos: PhotoActions;
  /** Name des Erstellers, für „Tom hat dein Foto entfernt.“ (#9, S34). */
  creatorName: string;
  /** Fremdes Brett: wem es gehört, ob das Spiel vorbei ist und ob man als Ersteller Fotos entfernen darf (#9). */
  other: { name: string; ended: boolean; mayRemove: boolean } | null;
  onClose: () => void;
};

/**
 * Karte eines Felds (Issue #6): die ganze Aufgabe, bei jeder Größe; auf dem eigenen Brett dazu der Nachweis und, bei
 * Nachweis „keiner“, „Erledigt“ bzw. „Doch nicht erledigt“ mit Rückfrage, bei „Bestätigung“ die Anfrage (#8), bei
 * „Foto“ das Foto (#9), das auch auf fremden Brettern. Ein echtes Fenster des Browsers (`dialog`), wie das Fenster beim Füllen (#33).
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
  const { task, mode, onCorrect } = props;
  const checked = Boolean(props.own?.checkedAt);
  if (mode === 'other') return <OtherTask {...props} task={task} />;
  return (
    <>
      <p className="cell-dialog-task">{task.text}</p>
      <p>{proofLabel(task.proofTypes)}</p>
      {mode === 'ended' && <p>{PLAY_MESSAGES.gameOver}</p>}
      <ProofPart {...props} task={task} checked={checked} />
      {mode === 'play' && onCorrect && (
        <button type="button" className="secondary" onClick={onCorrect}>
          Aufgabe korrigieren
        </button>
      )}
    </>
  );
}

/** Karte auf einem fremden Brett: nur lesen (#6, S7), mit dem Foto, falls es eins gibt (#9, S37). */
function OtherTask({ task, own, other, photos }: Props & { task: Task }) {
  return (
    <>
      <p className="cell-dialog-task">{task.text}</p>
      {own?.photo && other && (
        <OtherPhotoCard
          text={task.text}
          photo={own.photo}
          ownerName={other.name}
          ended={other.ended}
          onRemove={other.mayRemove ? photos.onRemove : null}
        />
      )}
    </>
  );
}

/** Der Teil der eigenen Karte, der vom Nachweis abhängt: Bestätigung (#8), Foto (#9) oder einfach abhaken (#6). */
function ProofPart(props: Props & { task: Task; checked: boolean }) {
  const { task, own, checked } = props;
  const playing = props.mode === 'play';
  if (needsConfirmation(task.proofTypes)) {
    return (
      <ConfirmationCard
        {...props.confirming}
        text={task.text}
        checked={checked}
        confirmation={own?.confirmation ?? null}
        playing={playing}
        onUncheck={props.onUncheck}
      />
    );
  }
  if (needsPhoto(task.proofTypes)) {
    return (
      <OwnPhotoCard
        {...props.photos}
        text={task.text}
        photo={own?.photo ?? null}
        checked={checked}
        playing={playing}
        removedBy={own?.photoRemoved ? props.creatorName : null}
      />
    );
  }
  return <PlainCheck {...props} />;
}

/** Stand und Knopf eines Felds, das man selbst abhakt (#6); Felder mit Video haben noch keinen Knopf (#10). */
function PlainCheck({ task, checked, mode, onCheck, onUncheck }: Props & { task: Task; checked: boolean }) {
  const editable = mode === 'play' && canCheckHere(task.proofTypes);
  return (
    <>
      {checked && <p className="card-done">Erledigt</p>}
      {editable && (checked ? <UncheckButton text={task.text} onUncheck={onUncheck} /> : <CheckButton onCheck={onCheck} />)}
    </>
  );
}
