import { useCallback, useRef, useState } from 'react';
import {
  PHOTO_MESSAGES,
  deletePhotoQuestion,
  photoLabel,
  removePhotoQuestion,
  removedByLabel,
  type Noun,
} from '../lib/photoRules';
import type { VideoSource } from '../lib/videoFile';
import { uploadingVideo } from '../lib/videoRules';
import { ActionMessage, ConfirmedAction, type SaveAction } from './CardActions';
import { Photo, usePhotoLinks } from './Photo';
import { VideoButton, filesOfVideo } from './Video';
import { VideoRecorder } from './VideoRecorder';

/**
 * Stand des Hochladens zu einem Feld; die Meldung bleibt bis zum nächsten Versuch oder bis die Karte zugeht. `percent`
 * gibt es nur bei Videos (#10). `retry` ist ein Video, dessen Hochladen scheiterte: Eine Aufnahme aus der App gibt es
 * sonst nirgends, sie ginge verloren.
 */
export type Upload = { busy: boolean; message: string | null; percent?: number; retry?: EvidenceSource };

/** Was hochgeladen werden soll: ein Foto oder ein Video. */
export type EvidenceSource = { photo: File } | { video: VideoSource };

/** Was die Karte eines Felds mit Foto oder Video tun kann. */
export type PhotoActions = {
  /** Fehlt, solange für dieses Feld nichts hochlädt oder gescheitert ist. */
  upload: Upload | undefined;
  onChoose: (source: EvidenceSource) => void;
  /** Löscht das eigene Foto oder Video oder entfernt als Ersteller ein fremdes. */
  onRemove: SaveAction;
};

/** Das Foto eines Felds, groß auf der Karte (S30, S37). */
function CardPhoto({ photo, text }: { photo: string; text: string }) {
  const linkOf = usePhotoLinks([photo]);
  return <Photo link={linkOf(photo)} label={photoLabel(text)} className="card-photo" />;
}

/** Das Vorschaubild eines Videos auf der Karte (#10, S39, S47). */
function CardVideo({ video, seconds, text }: { video: string; seconds: number; text: string }) {
  const linkOf = usePhotoLinks(filesOfVideo(video));
  return (
    <VideoButton video={video} seconds={seconds} text={text} title={photoLabel(text, 'Video')} linkOf={linkOf} className="card-photo" />
  );
}

type EvidenceProps = { photo: string; seconds: number | null; text: string };

/** Foto oder Video eines Felds; nur Videos haben eine Länge. */
function CardEvidence({ photo, seconds, text }: EvidenceProps) {
  if (seconds === null) return <CardPhoto photo={photo} text={text} />;
  return <CardVideo video={photo} seconds={seconds} text={text} />;
}

type FileButtonProps = { label: string; accept: string; outline: boolean; onFile: (file: File) => void };

/** Knopf, der die Auswahl des Geräts öffnet. */
function FileButton({ label, accept, outline, onFile }: FileButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Leeren, damit dieselbe Datei nach einem Fehler noch einmal gewählt werden kann.
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      <button type="button" className={outline ? 'outline' : undefined} onClick={() => input.current?.click()}>
        {label}
      </button>
    </>
  );
}

type ChooseProps = { replacing: boolean; onChoose: (source: EvidenceSource) => void };

/** „Foto hinzufügen“ bzw. „Foto ersetzen“; das iPhone bietet dort „Foto aufnehmen“ und „Fotomediathek“ an (S31). */
function ChoosePhoto({ replacing, onChoose }: ChooseProps) {
  const label = replacing ? 'Foto ersetzen' : 'Foto hinzufügen';
  return <FileButton label={label} accept="image/*" outline={replacing} onFile={(photo) => onChoose({ photo })} />;
}

/** „Video aufnehmen“ und „Aus Mediathek wählen“ (#10, S39, S42); gibt es schon eins, erst nach „Video ersetzen“ (S43). */
function ChooseVideo({ replacing, onChoose }: ChooseProps) {
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fail = useCallback((message: string) => {
    setRecording(false);
    setProblem(message);
  }, []);
  if (replacing && !open) {
    return (
      <button type="button" className="outline" onClick={() => setOpen(true)}>
        Video ersetzen
      </button>
    );
  }
  return (
    <>
      <ActionMessage message={problem} />
      <button
        type="button"
        onClick={() => {
          setProblem(null);
          setRecording(true);
        }}
      >
        Video aufnehmen
      </button>
      <FileButton label="Aus Mediathek wählen" accept="video/*" outline onFile={(file) => onChoose({ video: { file, seconds: null } })} />
      {recording && (
        <VideoRecorder
          onUse={(clip) => {
            setRecording(false);
            onChoose({ video: clip });
          }}
          onClose={() => setRecording(false)}
          onFail={fail}
        />
      )}
    </>
  );
}

type DeleteProps = { text: string; playing: boolean; noun: Noun; onRemove: SaveAction };

/** „Doch nicht erledigt“ löscht Foto oder Video und Haken (S33, S44), nach dem Spielende bleibt der Haken (S35, S46). */
function DeleteEvidence({ text, playing, noun, onRemove }: DeleteProps) {
  return (
    <ConfirmedAction
      label={playing ? 'Doch nicht erledigt' : `${noun} löschen`}
      question={deletePhotoQuestion(text, !playing, noun)}
      confirmLabel="Löschen"
      onConfirm={onRemove}
    />
  );
}

/** „Nochmal hochladen“: dasselbe Video, ohne neu aufzunehmen (G30). */
function RetryUpload({ source, onChoose }: { source: EvidenceSource; onChoose: (source: EvidenceSource) => void }) {
  return (
    <button type="button" onClick={() => onChoose(source)}>
      Nochmal hochladen
    </button>
  );
}

/** „Video wird hochgeladen … 40 %“ bzw. „Foto wird hochgeladen …“. */
function Uploading({ noun, percent = 0 }: { noun: Noun; percent?: number }) {
  return <p role="status">{noun === 'Video' ? uploadingVideo(percent) : PHOTO_MESSAGES.uploading}</p>;
}

type OwnProps = PhotoActions & {
  /** Was das Feld verlangt. */
  noun: Noun;
  text: string;
  photo: string | null;
  seconds: number | null;
  checked: boolean;
  /** Nach dem Ende lässt sich das Foto oder Video nur noch löschen; der Haken bleibt (S35, V35, S46, V40). */
  playing: boolean;
  /** Name des Erstellers, wenn er das Foto oder Video entfernt hat (S34, S45). */
  removedBy: string | null;
};

/** Die Knöpfe der eigenen Karte: nochmal hochladen, hinzufügen oder ersetzen, löschen. */
function OwnActions({ noun, text, photo, playing, upload, onChoose, onRemove }: OwnProps) {
  const Choose = noun === 'Video' ? ChooseVideo : ChoosePhoto;
  return (
    <div className="card-actions">
      {playing && upload?.retry && <RetryUpload source={upload.retry} onChoose={onChoose} />}
      {playing && <Choose replacing={photo !== null} onChoose={onChoose} />}
      {photo && <DeleteEvidence text={text} playing={playing} noun={noun} onRemove={onRemove} />}
    </div>
  );
}

/** Teil der eigenen Karte eines Felds mit Nachweis „Foto“ (#9) oder „Video“ (#10): Bild, Stand und was man tun kann. */
export function OwnPhotoCard(props: OwnProps) {
  const { noun, text, photo, seconds, checked, removedBy, upload } = props;
  return (
    <>
      {photo && <CardEvidence photo={photo} seconds={seconds} text={text} />}
      {checked && <p className="card-done">Erledigt</p>}
      {removedBy && <p>{removedByLabel(removedBy, noun)}</p>}
      <ActionMessage message={upload?.message ?? null} />
      {upload?.busy ? <Uploading noun={noun} percent={upload.percent} /> : <OwnActions {...props} />}
    </>
  );
}

type OtherProps = EvidenceProps & {
  ownerName: string;
  ended: boolean;
  /** Nur für den Ersteller (S34, V34, V39); sonst `null`. */
  onRemove: SaveAction | null;
};

/** Foto oder Video auf der Karte eines fremden Bretts (S37, S47); der Ersteller kann es entfernen (S34, S35, S45, S46). */
export function OtherPhotoCard({ text, photo, seconds, ownerName, ended, onRemove }: OtherProps) {
  const noun = seconds === null ? 'Foto' : 'Video';
  return (
    <>
      <CardEvidence photo={photo} seconds={seconds} text={text} />
      {onRemove && (
        <ConfirmedAction
          label={`${noun} entfernen`}
          question={removePhotoQuestion(ownerName, ended, noun)}
          confirmLabel="Entfernen"
          onConfirm={onRemove}
        />
      )}
    </>
  );
}
