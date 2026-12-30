import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MESSAGES } from '../lib/auth';
import { photoLabel, type Noun } from '../lib/photoRules';
import { discard, useQueue, type Queue } from '../lib/queue';
import { readFile, type EvidenceFile } from '../lib/queueStore';
import {
  ALL_SENT,
  REQUEST_WAITS,
  WAITS,
  discardQuestion,
  hasFile,
  problemLine,
  sendingLine,
  tryingLine,
  waitingLine,
  type WaitingEntry,
} from '../lib/waitingRules';
import { ActionMessage, ConfirmedAction, useAction } from './CardActions';
import { ChooseWays, Uploading, type PhotoActions } from './PhotoCard';

// Was man von der Warteschlange sieht (Issue #41): der Streifen oben, Meldungen zu nicht Angenommenem und die Karte eines
// wartenden Felds.

/** Kleine Wolke an einem wartenden Feld (S51); vorgelesen wird der Zustand in Worten. */
export function CloudSign() {
  return (
    <svg className="cell-cloud" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 19a5 5 0 0 1-.6-9.96 6 6 0 0 1 11.5 1.1A4.5 4.5 0 0 1 17.5 19z" />
    </svg>
  );
}

function stripLine({ sending, waiting, allSent }: Queue): string | null {
  if (sending) return sendingLine(sending.position, sending.total);
  if (waiting.length > 0) return waitingLine(waiting.length);
  return allSent ? ALL_SENT : null;
}

/** „3 Einträge warten auf Netz“, „Wird gesendet … 2 von 3“ oder „Alles gesendet.“ oben in der App (S51, S52). */
export function QueueStrip() {
  const line = stripLine(useQueue());
  return (
    <div className="offline-notice" data-testid="warteschlange" aria-live="polite">
      {line && <p>{line}</p>}
    </div>
  );
}

/** Foto oder Video eines Eintrags vom Handy; `null`, solange es lädt. */
function useStoredFile({ id, kind }: WaitingEntry): EvidenceFile | null {
  const [file, setFile] = useState<EvidenceFile | null>(null);
  useEffect(() => {
    let active = true;
    // Lässt es sich nicht lesen, bleibt die Fläche leer; nach dem nächsten Öffnen klappt es wieder.
    void readFile({ id, kind }).then(
      (stored) => active && setFile(stored),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [id, kind]);
  return file;
}

/** Gibt die Datei an das Teilen-Menü des Geräts; dort steht „Bild sichern“ bzw. „Video sichern“. */
async function saveToPhotos(entry: WaitingEntry, file: File): Promise<string | null> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      // Menü geschlossen, ohne zu sichern: Alles bleibt, wie es war.
      return error instanceof DOMException && error.name === 'AbortError' ? null : MESSAGES.failed;
    }
    return discard(entry.id);
  }
  // Ohne Teilen-Menü (Computer): herunterladen. Ob das klappte, erfährt die App nicht; deshalb bleibt der Eintrag bis „Verwerfen“.
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return null;
}

/** „In Fotos sichern“ und „Verwerfen“ zu einem nicht angenommenen Foto oder Video (V46). */
function KeepFile({ entry }: { entry: WaitingEntry }) {
  const { message, busy, act } = useAction();
  // Vorab geladen: Das Teilen-Menü öffnet sich auf dem iPhone nur direkt beim Tippen.
  const stored = useStoredFile(entry);
  const save = async () => {
    if (!stored) return null;
    return saveToPhotos(entry, new File([stored.file], `pisten-bingo.${stored.ending}`, { type: stored.file.type }));
  };
  return (
    <>
      <ActionMessage message={message} />
      <div className="request-actions">
        <button type="button" disabled={busy || !stored} onClick={() => void act(save)}>
          In Fotos sichern
        </button>
        <button type="button" className="outline" disabled={busy} onClick={() => void act(() => discard(entry.id))}>
          Verwerfen
        </button>
      </div>
    </>
  );
}

/** „Verstanden“ zu einem nicht angenommenen Haken oder einer Anfrage; zu sichern gibt es da nichts. */
function Understood({ entry }: { entry: WaitingEntry }) {
  const { message, busy, act } = useAction();
  return (
    <>
      <ActionMessage message={message} />
      <button type="button" className="outline" disabled={busy} onClick={() => void act(() => discard(entry.id))}>
        Verstanden
      </button>
    </>
  );
}

/** Meldungen zu Einträgen, die der Server nicht annimmt (V46, V47, G37) oder die wiederholt nicht hinausgehen (G41). */
export function QueueNews() {
  const { refused, trying } = useQueue();
  return (
    <>
      {trying.map((entry) => (
        <section key={entry.id} className="card queue-news" data-testid="warteschlange-meldung" role="alert">
          <p>{tryingLine(entry.taskText)}</p>
        </section>
      ))}
      {refused.map((entry) => (
        <section key={entry.id} className="card queue-news" data-testid="warteschlange-meldung" role="alert">
          <p>{problemLine(entry.problem!, entry.taskText)}</p>
          {hasFile(entry) ? <KeepFile entry={entry} /> : <Understood entry={entry} />}
        </section>
      ))}
    </>
  );
}

/** Das wartende Foto oder das Vorschaubild des wartenden Videos, direkt vom Handy. */
function WaitingPicture({ entry }: { entry: WaitingEntry }) {
  const stored = useStoredFile(entry);
  const picture = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!stored || !picture.current) return undefined;
    const url = URL.createObjectURL(stored.thumbnail ?? stored.file);
    picture.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [stored]);
  if (!stored) return <span className="card-photo photo-loading" aria-busy="true" />;
  return <img ref={picture} alt={photoLabel(entry.taskText, nounOf(entry))} className="card-photo" />;
}

const nounOf = ({ kind }: WaitingEntry): Noun => (kind === 'video' ? 'Video' : 'Foto');

type CardProps = Pick<PhotoActions, 'upload' | 'onChoose'> & {
  entry: WaitingEntry;
  /** Was das Feld von Foto und Video erlaubt. */
  nouns: Noun[];
  /** Ob das Spiel läuft; danach lässt sich nichts mehr ersetzen. */
  playing: boolean;
  /** Der Eintrag ist verworfen: Karte schließen. */
  onDiscarded: () => void;
};

/** Die Knöpfe eines wartenden Felds: ersetzen, solange das Spiel läuft (S56, M19), und „Nicht senden“ (S57). */
function WaitingActions({ entry, nouns, playing, upload, onChoose, onDiscarded }: CardProps) {
  const current = hasFile(entry) ? nounOf(entry) : null;
  const onDiscard = async () => {
    const error = await discard(entry.id);
    if (!error) onDiscarded();
    return error;
  };
  return (
    <div className="card-actions">
      {playing && <ChooseWays nouns={nouns} current={current} upload={upload} onChoose={onChoose} />}
      <ConfirmedAction
        label="Nicht senden"
        question={discardQuestion(entry.taskText, entry.kind)}
        confirmLabel="Nicht senden"
        onConfirm={onDiscard}
      />
    </div>
  );
}

/** Was gerade läuft, und sonst die Knöpfe (`children`). */
function WaitingState({ upload, leaving, children }: Pick<CardProps, 'upload'> & { leaving: boolean; children: ReactNode }) {
  if (upload?.busy) return <Uploading noun={upload.noun} percent={upload.percent} />;
  if (leaving) return <p role="status">Wird gesendet …</p>;
  return (
    <>
      <ActionMessage message={upload?.message ?? null} />
      {children}
    </>
  );
}

/** Teil der Karte eines Felds, das auf Netz wartet; während es hinausgeht, ohne Knöpfe. */
export function WaitingCard(props: CardProps) {
  const { entry, upload } = props;
  const { sending } = useQueue();
  const asks = entry.kind === 'request';
  return (
    <>
      {hasFile(entry) && <WaitingPicture entry={entry} />}
      <p className="card-done">{asks ? REQUEST_WAITS : 'Erledigt'}</p>
      {!asks && <p>{WAITS}</p>}
      <WaitingState upload={upload} leaving={sending?.id === entry.id}>
        <WaitingActions {...props} />
      </WaitingState>
    </>
  );
}
