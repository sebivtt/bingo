import { useEffect, useRef } from 'react';
import { cellNumber, proofLabel, type Cell, type Task } from '../lib/boardRules';
import { expiredLabel } from '../lib/expiryRules';
import type { Noun } from '../lib/photoRules';
import { PLAY_MESSAGES, allowsProof, canCheckHere, isConfirmed, type BoardCell } from '../lib/playRules';
import { CardTitle, cardTitleIds } from './CardTitle';
import { CheckButton, UncheckButton, type SaveAction } from './CardActions';
import { ConfirmationCard, type ConfirmationActions } from './ConfirmationCard';
import { OtherPhotoCard, OwnPhotoCard, type PhotoActions } from './PhotoCard';
import { WaitingCard } from './Waiting';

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
  /** „Nicht senden“ (#41): Der wartende Eintrag ist gelöscht. */
  onDiscarded: () => void;
  confirming: ConfirmationActions;
  photos: PhotoActions;
  /** Name des Erstellers, für „Tom hat dein Foto entfernt.“ (#9, S34). */
  creatorName: string;
  /** Fremdes Brett: wem es gehört, ob das Spiel vorbei ist und ob man als Ersteller Fotos entfernen darf (#9). */
  other: { name: string; ended: boolean; mayRemove: boolean } | null;
  onClose: () => void;
};

/**
 * Karte eines Felds (Issue #6): die ganze Aufgabe, bei jeder Größe; auf dem eigenen Brett dazu der verlangte Nachweis und, bei
 * Nachweis „keiner“, „Erledigt“ bzw. „Doch nicht erledigt“ mit Rückfrage, sonst alle erlaubten Wege (#50): Foto (#9),
 * Video (#10) und Bestätigung (#8). Fotos und Videos sind auch auf fremden Brettern zu sehen. Ein echtes Fenster des
 * Browsers (`dialog`), wie das Fenster beim Füllen (#33).
 */
export function PlayCard(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // Der Browser rollt zu dem, was den Fokus bekommt; eine sehr lange Aufgabe begänne dann mittendrin (Issue 136, G111).
    dialog.scrollTop = 0;
  }, []);

  return (
    <dialog
      ref={ref}
      className="cell-dialog"
      aria-labelledby={cardTitleIds('play-card-title')}
      onCancel={(event) => {
        // Auch eine abgebrochene Dateiauswahl und ein Fenster über der Karte melden sich hier; sie schließen sie nicht.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        props.onClose();
      }}
    >
      <CardTitle id="play-card-title" title={props.task?.text ?? 'Freifeld'} number={cellNumber(props.cell, props.size)} />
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
      {!canCheckHere(task.proofTypes) && <p>{proofLabel(task.proofTypes)}</p>}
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

/** Karte auf einem fremden Brett: nur lesen (#6, S7), mit dem Foto oder Video, falls es eins gibt (#9, S37; #10, S47) oder gab (#43). */
function OtherTask({ task, own, other, photos }: Props & { task: Task }) {
  return (
    <>
      {own?.expired && <p>{expiredLabel(own.expired)}</p>}
      {own?.photo && other && (
        <OtherPhotoCard
          text={task.text}
          photo={own.photo}
          seconds={own.seconds ?? null}
          ownerName={other.name}
          ended={other.ended}
          onRemove={other.mayRemove ? photos.onRemove : null}
        />
      )}
    </>
  );
}

/** Was ein Feld von Foto und Video erlaubt, in der Reihenfolge der Karte. */
function allowedNouns({ proofTypes }: Task): Noun[] {
  return [...(allowsProof(proofTypes, 'photo') ? (['Foto'] as const) : []), ...(allowsProof(proofTypes, 'video') ? (['Video'] as const) : [])];
}

/**
 * Der Teil der eigenen Karte, der vom Nachweis abhängt: einfach abhaken (#6) oder alle erlaubten Wege (#50). Ist das
 * Feld erledigt, zeigen beide Teile nur, was zum benutzten Weg gehört. Wartet es auf Netz, zählt nur das (#41).
 */
function ProofPart(props: Props & { task: Task; checked: boolean }) {
  const { task, own, checked } = props;
  if (own?.waiting) {
    const { upload, onChoose } = props.photos;
    const shared = { upload, onChoose, nouns: allowedNouns(task), playing: props.mode === 'play', onDiscarded: props.onDiscarded };
    return <WaitingCard {...shared} entry={own.waiting} />;
  }
  if (canCheckHere(task.proofTypes)) return <PlainCheck {...props} />;
  const nouns = allowedNouns(task);
  const confirmed = checked && (nouns.length === 0 || isConfirmed(own));
  const evidence = nouns.length > 0 && <EvidencePart {...props} nouns={nouns} confirmed={confirmed} />;
  if (!allowsProof(task.proofTypes, 'confirmation')) return evidence;
  return (
    <ConfirmationCard
      {...props.confirming}
      text={task.text}
      done={checked ? (confirmed ? 'confirmed' : 'otherwise') : null}
      confirmation={own?.confirmation ?? null}
      playing={props.mode === 'play'}
      onUncheck={props.onUncheck}
    >
      {evidence}
    </ConfirmationCard>
  );
}

type EvidencePartProps = Props & { task: Task; checked: boolean; nouns: Noun[]; confirmed: boolean };

/** Foto (#9) und Video (#10) auf der eigenen Karte. */
function EvidencePart({ task, own, checked, mode, photos, creatorName, nouns, confirmed }: EvidencePartProps) {
  return (
    <OwnPhotoCard
      {...photos}
      nouns={nouns}
      text={task.text}
      photo={own?.photo ?? null}
      seconds={own?.seconds ?? null}
      done={checked ? (confirmed ? 'otherwise' : 'evidence') : null}
      playing={mode === 'play'}
      removed={own?.removed ? { noun: own.removed, by: creatorName } : null}
      expired={own?.expired ?? null}
    />
  );
}

/** Stand und Knopf eines Felds ohne Nachweis, das man selbst abhakt (#6). */
function PlainCheck({ task, checked, mode, onCheck, onUncheck }: Props & { task: Task; checked: boolean }) {
  return (
    <>
      {checked && <p className="card-done">Erledigt</p>}
      {mode === 'play' && (checked ? <UncheckButton text={task.text} onUncheck={onUncheck} /> : <CheckButton onCheck={onCheck} />)}
    </>
  );
}
