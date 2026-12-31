import { useCallback, useRef, useState } from 'react';
import { expiredLabel } from '../lib/expiryRules';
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
import { ActionMessage, ConfirmedAction, useAction, type SaveAction } from './CardActions';
import { Photo, usePhotoLinks } from './Photo';
import { VideoButton, filesOfVideo } from './Video';
import { VideoRecorder } from './VideoRecorder';

/**
 * Stand des Hochladens zu einem Feld, `noun`: Foto oder Video; die Meldung bleibt bis zum nächsten Versuch oder bis die Karte zugeht. `percent`
 * gibt es nur bei Videos (#10). `retry` ist ein Video, dessen Hochladen scheiterte: Eine Aufnahme aus der App gibt es
 * sonst nirgends, sie ginge verloren.
 */
export type Upload = { noun: Noun; busy: boolean; message: string | null; percent?: number; retry?: EvidenceSource };

/** Was hochgeladen werden soll: ein Foto oder ein Video; `phoneTime` steht beim zweiten Versuch schon fest (#41). */
export type EvidenceSource = ({ photo: File } | { video: VideoSource }) & { phoneTime?: string };

/** Was die Karte eines Felds tun kann, das Foto oder Video erlaubt. */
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

type FileButtonProps = { label: string; accept: string; neutral: boolean; onFile: (file: File) => void };

/** Knopf, der die Auswahl des Geräts öffnet. */
function FileButton({ label, accept, neutral, onFile }: FileButtonProps) {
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
      <button type="button" className={neutral ? 'neutral' : undefined} onClick={() => input.current?.click()}>
        {label}
      </button>
    </>
  );
}

type ChooseProps = { replacing: boolean; onChoose: (source: EvidenceSource) => void };

/** „Foto hinzufügen“ bzw. „Foto ersetzen“; das iPhone bietet dort „Foto aufnehmen“ und „Fotomediathek“ an (S31). */
function ChoosePhoto({ replacing, onChoose }: ChooseProps) {
  const label = replacing ? 'Foto ersetzen' : 'Foto hinzufügen';
  return <FileButton label={label} accept="image/*" neutral={replacing} onFile={(photo) => onChoose({ photo })} />;
}

/**
 * „Video aufnehmen“ und „Aus Mediathek wählen“ (#10, S39, S42); gibt es schon eins, erst nach „Video ersetzen“ (S43).
 * Erlaubt das Feld auch Fotos, heißt es „Video aus Mediathek wählen“; sonst suchte man dort ein Foto aus (#50).
 */
function ChooseVideo({ replacing, onChoose, besidePhoto }: ChooseProps & { besidePhoto: boolean }) {
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fail = useCallback((message: string) => {
    setRecording(false);
    setProblem(message);
  }, []);
  if (replacing && !open) {
    return (
      <button type="button" className="neutral" onClick={() => setOpen(true)}>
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
      <FileButton
        label={besidePhoto ? 'Video aus Mediathek wählen' : 'Aus Mediathek wählen'}
        accept="video/*"
        neutral
        onFile={(file) => onChoose({ video: { file, seconds: null } })}
      />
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
      final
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
export function Uploading({ noun, percent = 0 }: { noun: Noun; percent?: number }) {
  return <p role="status">{noun === 'Video' ? uploadingVideo(percent) : PHOTO_MESSAGES.uploading}</p>;
}

type OwnProps = PhotoActions & {
  /** Was das Feld davon erlaubt, Foto vor Video. */
  nouns: Noun[];
  text: string;
  photo: string | null;
  seconds: number | null;
  /** Womit das Feld erledigt ist: mit Foto oder Video, über eine Bestätigung (#50) oder noch gar nicht. */
  done: 'evidence' | 'otherwise' | null;
  /** Nach dem Ende lässt sich das Foto oder Video nur noch löschen; der Haken bleibt (S35, V35, S46, V40). */
  playing: boolean;
  /** Was der Ersteller entfernt hat, und wie er heißt (S34, S45). */
  removed: { noun: Noun; by: string } | null;
  /** Was nach 30 Tagen gelöscht wurde (#43, S67). */
  expired: Noun | null;
};

type WaysProps = Pick<OwnProps, 'nouns' | 'upload' | 'onChoose'> & { current: Noun | null };

/**
 * Hinzufügen oder ersetzen. Ersetzt wird nur Foto durch Foto und Video durch Video; für den anderen Weg muss das Feld
 * erst wieder offen sein (#50).
 */
export function ChooseWays({ nouns, current, upload, onChoose }: WaysProps) {
  const offers = (noun: Noun) => (current ? current === noun : nouns.includes(noun));
  return (
    <>
      {offers('Video') && upload?.retry && <RetryUpload source={upload.retry} onChoose={onChoose} />}
      {offers('Foto') && <ChoosePhoto replacing={current !== null} onChoose={onChoose} />}
      {offers('Video') && <ChooseVideo replacing={current !== null} onChoose={onChoose} besidePhoto={nouns.includes('Foto')} />}
    </>
  );
}

/** Die Knöpfe zu Foto und Video auf der eigenen Karte; keine, wenn das Feld über eine Bestätigung erledigt ist (#50). */
function OwnActions({ nouns, text, photo, seconds, done, playing, upload, onChoose, onRemove }: OwnProps) {
  if (done === 'otherwise') return null;
  const current: Noun | null = photo === null ? null : seconds === null ? 'Foto' : 'Video';
  return (
    <div className="card-actions">
      {playing && <ChooseWays nouns={nouns} current={current} upload={upload} onChoose={onChoose} />}
      {current && <DeleteEvidence text={text} playing={playing} noun={current} onRemove={onRemove} />}
    </div>
  );
}

/**
 * Teil der eigenen Karte eines Felds, das Foto (#9) oder Video (#10) erlaubt: Bild, Stand und was man tun kann. Hält auch
 * die Meldung zum Löschen: Gilt inzwischen etwas anderes, verschwindet dabei der Knopf (#50).
 */
export function OwnPhotoCard(props: OwnProps) {
  const { text, photo, seconds, done, removed, expired, upload, onRemove } = props;
  const { message, act } = useAction();
  return (
    <>
      {photo && <CardEvidence photo={photo} seconds={seconds} text={text} />}
      {expired && <p>{expiredLabel(expired)}</p>}
      {done === 'evidence' && <p className="card-done">Erledigt</p>}
      {removed && <p>{removedByLabel(removed.by, removed.noun)}</p>}
      <ActionMessage message={message ?? upload?.message ?? null} />
      {upload?.busy ? <Uploading noun={upload.noun} percent={upload.percent} /> : <OwnActions {...props} onRemove={() => act(onRemove).then(() => null)} />}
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
          final
          onConfirm={onRemove}
        />
      )}
    </>
  );
}
