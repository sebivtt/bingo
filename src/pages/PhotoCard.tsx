import { useRef } from 'react';
import { PHOTO_MESSAGES, deletePhotoQuestion, photoLabel, removePhotoQuestion, removedByLabel } from '../lib/photoRules';
import { ActionMessage, ConfirmedAction, type SaveAction } from './CardActions';
import { Photo, usePhotoLinks } from './Photo';

/** Stand des Hochladens zu einem Feld; die Meldung bleibt bis zum nächsten Versuch oder bis die Karte zugeht. */
export type Upload = { busy: boolean; message: string | null };

/** Was die Karte eines Foto-Felds tun kann. */
export type PhotoActions = {
  /** Fehlt, solange für dieses Feld nichts hochlädt oder gescheitert ist. */
  upload: Upload | undefined;
  onChoose: (file: File) => void;
  /** Löscht das eigene Foto oder entfernt als Ersteller ein fremdes. */
  onRemove: SaveAction;
};

/** Das Foto eines Felds, groß auf der Karte (S30, S37). */
function CardPhoto({ photo, text }: { photo: string; text: string }) {
  const linkOf = usePhotoLinks([photo]);
  return <Photo link={linkOf(photo)} label={photoLabel(text)} className="card-photo" />;
}

type ChooseProps = { replacing: boolean; onChoose: (file: File) => void };

/** „Foto hinzufügen“ bzw. „Foto ersetzen“: Knopf, der die Auswahl des Geräts öffnet; das iPhone bietet dort „Foto aufnehmen“ und „Fotomediathek“ an (S31). */
function ChoosePhoto({ replacing, onChoose }: ChooseProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Leeren, damit dieselbe Datei nach einem Fehler noch einmal gewählt werden kann.
          event.target.value = '';
          if (file) onChoose(file);
        }}
      />
      <button type="button" className={replacing ? 'outline' : undefined} onClick={() => input.current?.click()}>
        {replacing ? 'Foto ersetzen' : 'Foto hinzufügen'}
      </button>
    </>
  );
}

type DeleteProps = { text: string; playing: boolean; onRemove: SaveAction };

/** „Doch nicht erledigt“ löscht Foto und Haken (S33), nach dem Spielende „Foto löschen“ nur das Foto (S35). */
function DeletePhoto({ text, playing, onRemove }: DeleteProps) {
  return (
    <ConfirmedAction
      label={playing ? 'Doch nicht erledigt' : 'Foto löschen'}
      question={deletePhotoQuestion(text, !playing)}
      confirmLabel="Löschen"
      onConfirm={onRemove}
    />
  );
}

type OwnProps = PhotoActions & {
  text: string;
  photo: string | null;
  checked: boolean;
  /** Nach dem Ende lässt sich das Foto nur noch löschen; der Haken bleibt (S35, V35). */
  playing: boolean;
  /** Name des Erstellers, wenn er das Foto entfernt hat (S34). */
  removedBy: string | null;
};

/** Teil der eigenen Karte eines Felds mit Nachweis „Foto“ (Issue #9): Foto, Stand und was man tun kann. */
export function OwnPhotoCard({ text, photo, checked, playing, removedBy, upload, onChoose, onRemove }: OwnProps) {
  return (
    <>
      {photo && <CardPhoto photo={photo} text={text} />}
      {checked && <p className="card-done">Erledigt</p>}
      {removedBy && <p>{removedByLabel(removedBy)}</p>}
      <ActionMessage message={upload?.message ?? null} />
      {upload?.busy ? (
        <p role="status">{PHOTO_MESSAGES.uploading}</p>
      ) : (
        <>
          {playing && <ChoosePhoto replacing={photo !== null} onChoose={onChoose} />}
          {photo && <DeletePhoto text={text} playing={playing} onRemove={onRemove} />}
        </>
      )}
    </>
  );
}

type OtherProps = {
  text: string;
  photo: string;
  ownerName: string;
  ended: boolean;
  /** Nur für den Ersteller (S34, V34); sonst `null`. */
  onRemove: SaveAction | null;
};

/** Foto auf der Karte eines fremden Bretts (S37); der Ersteller kann es entfernen (S34, S35). */
export function OtherPhotoCard({ text, photo, ownerName, ended, onRemove }: OtherProps) {
  return (
    <>
      <CardPhoto photo={photo} text={text} />
      {onRemove && (
        <ConfirmedAction
          label="Foto entfernen"
          question={removePhotoQuestion(ownerName, ended)}
          confirmLabel="Entfernen"
          onConfirm={onRemove}
        />
      )}
    </>
  );
}
