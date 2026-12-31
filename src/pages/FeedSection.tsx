import { useRef, useState, type ReactNode } from 'react';
import { loadFeed, type FeedPage } from '../lib/feed';
import { expiredLabel } from '../lib/expiryRules';
import { FEED_MESSAGES, FEED_PAGE, feedLine, feedTime, refreshAmount, type FeedEntry } from '../lib/feedRules';
import { photoLabel } from '../lib/photoRules';
import { ActionMessage, useAction } from './CardActions';
import { Eyebrow } from './Layout';
import { Photo, PhotoViewer, usePhotoLinks, type LinkOf } from './Photo';
import { VideoButton, filesOfVideo } from './Video';

/**
 * Hält den Verlauf; `refresh` lädt ihn neu (nach einem eigenen Haken und beim Zurückkehren in die App), so weit er schon
 * aufgeklappt war. Scheitert das, bleibt der letzte Stand; die Meldung zeigt das Brett, wie bei der Rangliste. `more`
 * hängt die nächsten Einträge an und liefert die Meldung selbst. Überschneiden sich beide, lädt der Verlauf noch einmal
 * im Ganzen, damit weder der neue Haken noch die älteren Einträge fehlen.
 */
export function useFeed(gameId: string, initial: FeedPage) {
  const [page, setPage] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  // Nur die Antwort auf das letzte Neuladen zählt, wie bei der Rangliste.
  const latest = useRef(0);
  // Zählt jedes neu geladene Stück; daran sieht `more`, ob seine Einträge noch unter die gezeigten passen.
  const reloaded = useRef(0);
  /** So viele Einträge sollen zu sehen sein. */
  const wanted = useRef(initial.entries.length);

  async function refresh(): Promise<void> {
    latest.current += 1;
    const current = latest.current;
    const amount = refreshAmount(wanted.current);
    const result = await loadFeed(gameId, null, amount);
    if (current !== latest.current) return;
    setError(result.error);
    if (result.error) return;
    // Inzwischen kam „Mehr laden“ dazu.
    if (refreshAmount(wanted.current) > amount) return refresh();
    reloaded.current += 1;
    wanted.current = result.page.entries.length;
    setPage(result.page);
  }

  async function more(): Promise<string | null> {
    const before = reloaded.current;
    const result = await loadFeed(gameId, page.entries.at(-1));
    if (result.error) return result.error;
    wanted.current += FEED_PAGE;
    if (before === reloaded.current) {
      setPage({ entries: [...page.entries, ...result.page.entries], more: result.page.more });
    } else {
      await refresh();
    }
    return null;
  }

  return { page, error, refresh, more };
}

/** Die Dateien, für die ein Eintrag Links braucht. */
function filesOfEntry({ photo, seconds }: FeedEntry): string[] {
  if (!photo) return [];
  return seconds == null ? [photo] : filesOfVideo(photo);
}

type Props = {
  page: FeedPage;
  onMore: () => Promise<string | null>;
  /** Steht über den Einträgen: „Meine Fotos und Videos sichern“ (#42). */
  children?: ReactNode;
};

/** Abschnitt „Verlauf“ (Issue #9, NAW-05): was alle geschafft haben, neueste zuerst; ein Tipp zeigt das Foto groß oder spielt das Video (#10). */
export function FeedSection({ page, onMore, children }: Props) {
  const { message, busy, act } = useAction();
  const [viewing, setViewing] = useState<{ entry: FeedEntry; link: string } | null>(null);
  const linkOf = usePhotoLinks(page.entries.flatMap(filesOfEntry), page);
  const now = new Date();
  return (
    <section aria-labelledby="feed-title">
      <Eyebrow>
        <span id="feed-title">Verlauf</span>
      </Eyebrow>
      <div className="card">
        {children}
        {page.entries.length === 0 && <p>{FEED_MESSAGES.empty}</p>}
        <ul className="feed">
          {page.entries.map((entry) => (
            <li key={entry.key}>
              <p>{feedLine(entry)}</p>
              <p className="feed-time">{feedTime(entry.happenedAt, now)}</p>
              <FeedEvidence entry={entry} linkOf={linkOf} onOpen={(link) => setViewing({ entry, link })} />
            </li>
          ))}
        </ul>
        <ActionMessage message={message} />
        {page.more && (
          <button type="button" className="outline" disabled={busy} onClick={() => void act(onMore)}>
            Mehr laden
          </button>
        )}
      </div>
      {viewing?.entry.photo && (
        <PhotoViewer
          photo={viewing.entry.photo}
          link={viewing.link}
          label={photoLabel(viewing.entry.taskText ?? '')}
          title={feedLine(viewing.entry)}
          onClose={() => setViewing(null)}
        />
      )}
    </section>
  );
}

type EvidenceProps = { entry: FeedEntry; linkOf: LinkOf; onOpen: (link: string) => void };

/** Foto oder Video eines Eintrags, nach 30 Tagen der Satz dazu (#43); ohne beides nichts. */
function FeedEvidence({ entry, linkOf, onOpen }: EvidenceProps) {
  const { photo, seconds, taskText, expired } = entry;
  if (expired) return <p className="feed-expired">{expiredLabel(expired)}</p>;
  if (!photo) return null;
  if (seconds == null) return <FeedPhoto entry={entry} link={linkOf(photo)} onOpen={onOpen} />;
  return (
    <VideoButton video={photo} seconds={seconds} text={taskText ?? ''} title={feedLine(entry)} linkOf={linkOf} className="feed-photo" />
  );
}

type FeedPhotoProps = { entry: FeedEntry; link: string | null | undefined; onOpen: (link: string) => void };

/** Das Foto eines Eintrags als Knopf; lässt es sich nicht laden, steht dort nur der Satz dazu. */
function FeedPhoto({ entry, link, onOpen }: FeedPhotoProps) {
  const label = photoLabel(entry.taskText ?? '');
  const photo = <Photo link={link} label={label} className="feed-photo" />;
  if (!link) return photo;
  return (
    <button type="button" className="photo-button" aria-label={`${label} groß zeigen`} onClick={() => onOpen(link)}>
      {photo}
    </button>
  );
}
