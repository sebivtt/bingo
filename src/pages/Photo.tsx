import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useOffline } from '../lib/connection';
import { OFFLINE_EVIDENCE, PHOTO_MESSAGES } from '../lib/photoRules';
import { forgetLink, photoLinks } from '../lib/photos';
import { SaveButton } from './Saving';
import { useHeldPage } from './useHeldPage';

/** Stand der Links zu Fotos: `undefined` heißt, die App holt ihn noch; `null`, er ließ sich nicht holen. */
export type LinkOf = (photo: string) => string | null | undefined;

/**
 * Holt Links zu diesen Fotos und noch einmal, sobald sich `photos` oder `renew` ändert: die, die vorher scheiterten, und
 * die, die bald ablaufen. `renew` ist der zuletzt geladene Stand, zu dem die Fotos gehören.
 */
export function usePhotoLinks(photos: string[], renew?: unknown): LinkOf {
  const [links, setLinks] = useState<{ known: Map<string, string>; asked: Set<string> }>({
    known: new Map(),
    asked: new Set(),
  });
  const wanted = photos.join(' ');
  // Kommt das Netz zurück, holt er sie auch noch einmal (#40).
  const offline = useOffline();
  useEffect(() => {
    const paths = wanted === '' ? [] : wanted.split(' ');
    if (paths.length === 0) return;
    let active = true;
    void photoLinks(paths).then((known) => {
      if (active) setLinks({ known, asked: new Set(paths) });
    });
    return () => {
      active = false;
    };
  }, [wanted, renew, offline]);
  return (photo) => links.known.get(photo) ?? (links.asked.has(photo) ? null : undefined);
}

type PhotoProps = {
  link: string | null | undefined;
  label: string;
  className: string;
  /** Satz, wenn es nicht lädt; beim Vorschaubild eines Videos ein anderer. */
  missing?: string;
};

/**
 * Ein Foto; bis es da ist, ein leerer Rahmen, und statt eines kaputten Bilds ein Satz. Ohne Netz bleibt ein schon
 * geladenes stehen; sonst steht auf grauer Fläche, dass es nicht verfügbar ist (#40, G34).
 */
export function Photo({ link, label, className, missing = PHOTO_MESSAGES.unavailable }: PhotoProps) {
  const [broken, setBroken] = useState<string | null>(null);
  const offline = useOffline();
  const failed = link === null || (link !== undefined && broken === link);
  if (offline && (failed || link === undefined)) {
    return <span className={`${className} photo-loading photo-offline`}>{OFFLINE_EVIDENCE}</span>;
  }
  if (failed) {
    return <span className="photo-missing">{missing}</span>;
  }
  if (link === undefined) return <span className={`${className} photo-loading`} aria-busy="true" />;
  const onError = () => {
    forgetLink(link);
    setBroken(link);
  };
  return <img src={link} alt={label} className={className} loading="lazy" onError={onError} />;
}

type FullScreenProps = { title: string; className?: string; onClose: () => void; children: ReactNode };

/**
 * Ein Fenster über den ganzen Bildschirm, als echtes Fenster des Browsers; auch über der Karte eines Felds. Es liegt
 * außerhalb der Reiter: In einem ausgeblendeten wäre es unsichtbar und sperrte trotzdem die ganze App (Issue 132, M1).
 */
export function FullScreen({ title, className = '', onClose, children }: FullScreenProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useHeldPage('window');
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      className={`photo-viewer ${className}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}

type ViewerProps = { photo: string; link: string; label: string; title: string; onClose: () => void };

/** Ein Foto bildschirmfüllend (S36) mit „Sichern“ (#42); `title` ist die Zeile aus dem Verlauf. */
export function PhotoViewer({ photo, link, label, title, onClose }: ViewerProps) {
  return (
    <FullScreen title={title} onClose={onClose}>
      <Photo link={link} label={label} className="photo-full" />
      <SaveButton path={photo} />
      <button type="button" className="neutral" onClick={onClose}>
        Schließen
      </button>
    </FullScreen>
  );
}
