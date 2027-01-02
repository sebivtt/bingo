import { useState, type ReactNode } from 'react';
import type { FeedPage } from '../lib/feed';
import { expiredLabel } from '../lib/expiryRules';
import { FEED_MESSAGES, feedLine, feedTime, type FeedEntry } from '../lib/feedRules';
import { photoLabel } from '../lib/photoRules';
import { ActionMessage, useAction } from './CardActions';
import { Photo, PhotoViewer, usePhotoLinks, type LinkOf } from './Photo';
import { VideoButton, filesOfVideo } from './Video';

/** Die Dateien, für die ein Eintrag Links braucht. */
function filesOfEntry({ photo, seconds }: FeedEntry): string[] {
  if (!photo) return [];
  return seconds == null ? [photo] : filesOfVideo(photo);
}

type Props = {
  page: FeedPage;
  /** „Mehr laden“; liefert die Meldung oder `null`. */
  onMore: () => Promise<string | null>;
  /** Steht über den Einträgen: „Meine Fotos und Videos sichern“ (#42). */
  children?: ReactNode;
};

/** Der Reiter „Verlauf“ (Issue #9, NAW-05): was alle geschafft haben, neueste zuerst; ein Tipp zeigt das Foto groß oder spielt das Video (#10). */
export function FeedCard({ page, onMore, children }: Props) {
  const { message, busy, act } = useAction();
  const [viewing, setViewing] = useState<{ entry: FeedEntry; link: string } | null>(null);
  const linkOf = usePhotoLinks(page.entries.flatMap(filesOfEntry), page);
  const now = new Date();
  return (
    <>
      <div className="card">
        {children}
        {page.entries.length === 0 && <p>{FEED_MESSAGES.empty}</p>}
        <ul className="feed">
          {page.entries.map((entry) => (
            <li key={entry.key}>
              <div className="feed-text">
                <p>{feedLine(entry)}</p>
                <p className="feed-time">{feedTime(entry.happenedAt, now)}</p>
                {entry.expired && <p className="feed-expired">{expiredLabel(entry.expired)}</p>}
              </div>
              <FeedEvidence entry={entry} linkOf={linkOf} onOpen={(link) => setViewing({ entry, link })} />
            </li>
          ))}
        </ul>
        <ActionMessage message={message} />
        {page.more && (
          <button type="button" className="neutral" disabled={busy} onClick={() => void act(onMore)}>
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
    </>
  );
}

type EvidenceProps = { entry: FeedEntry; linkOf: LinkOf; onOpen: (link: string) => void };

/** Foto oder Video eines Eintrags als kleines Bild neben dem Text (Issue 137); ohne beides oder nach dem Löschen (#43) nichts. */
function FeedEvidence({ entry, linkOf, onOpen }: EvidenceProps) {
  const { photo, seconds, taskText, expired } = entry;
  if (expired || !photo) return null;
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
