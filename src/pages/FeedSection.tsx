import { useRef, useState } from 'react';
import { FEED_PAGE, loadFeed, type FeedPage } from '../lib/feed';
import { FEED_MESSAGES, feedLine, feedTime, type FeedEntry } from '../lib/feedRules';
import { photoLabel } from '../lib/photoRules';
import { ActionMessage, useAction } from './CardActions';
import { Eyebrow } from './Layout';
import { Photo, PhotoViewer, usePhotoLinks } from './Photo';

/**
 * Hält den Verlauf; `refresh` lädt ihn neu (nach einem eigenen Haken und beim Zurückkehren in die App), so weit er schon
 * aufgeklappt war. Scheitert das, bleibt der letzte Stand; die Meldung zeigt das Brett, wie bei der Rangliste. `more`
 * hängt die nächsten Einträge an und liefert die Meldung selbst.
 */
export function useFeed(gameId: string, initial: FeedPage) {
  const [page, setPage] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  // Nur die Antwort auf die letzte Anfrage zählt, wie bei der Rangliste.
  const latest = useRef(0);
  const shown = useRef(initial.entries.length);

  function show(next: FeedPage) {
    shown.current = next.entries.length;
    setPage(next);
  }

  async function refresh() {
    latest.current += 1;
    const current = latest.current;
    const result = await loadFeed(gameId, null, Math.max(FEED_PAGE, shown.current));
    if (current !== latest.current) return;
    setError(result.error);
    if (!result.error) show(result.page);
  }

  async function more(): Promise<string | null> {
    latest.current += 1;
    const current = latest.current;
    const result = await loadFeed(gameId, page.entries.at(-1));
    if (result.error) return result.error;
    if (current === latest.current) show({ entries: [...page.entries, ...result.page.entries], more: result.page.more });
    return null;
  }

  return { page, error, refresh, more };
}

type Props = { page: FeedPage; onMore: () => Promise<string | null> };

/** Abschnitt „Verlauf“ (Issue #9, NAW-05): was alle geschafft haben, neueste zuerst; ein Tipp aufs Foto zeigt es groß. */
export function FeedSection({ page, onMore }: Props) {
  const { message, busy, act } = useAction();
  const [viewing, setViewing] = useState<{ entry: FeedEntry; link: string } | null>(null);
  const linkOf = usePhotoLinks(page.entries.flatMap((entry) => entry.photo ?? []));
  const now = new Date();
  return (
    <section aria-labelledby="feed-title">
      <Eyebrow>
        <span id="feed-title">Verlauf</span>
      </Eyebrow>
      <div className="card">
        {page.entries.length === 0 && <p>{FEED_MESSAGES.empty}</p>}
        <ul className="feed">
          {page.entries.map((entry) => (
            <li key={entry.key}>
              <p>{feedLine(entry)}</p>
              <p className="feed-time">{feedTime(entry.happenedAt, now)}</p>
              {entry.photo && (
                <FeedPhoto entry={entry} link={linkOf(entry.photo)} onOpen={(link) => setViewing({ entry, link })} />
              )}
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
      {viewing && (
        <PhotoViewer
          link={viewing.link}
          label={photoLabel(viewing.entry.taskText ?? '')}
          title={feedLine(viewing.entry)}
          onClose={() => setViewing(null)}
        />
      )}
    </section>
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
