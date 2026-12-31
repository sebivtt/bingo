import { useEffect, useRef, useState } from 'react';
import { useOffline } from '../lib/connection';
import { OFFLINE_EVIDENCE, photoLabel } from '../lib/photoRules';
import { forgetLink } from '../lib/photos';
import { VIDEO_MESSAGES, clock, thumbnailOf } from '../lib/videoRules';
import { FullScreen, Photo, type LinkOf } from './Photo';
import { SaveButton } from './Saving';

/** Die Dateien, für die ein Video Links braucht: Vorschaubild und Video. */
export const filesOfVideo = (video: string) => [thumbnailOf(video), video];

type ViewerProps = { video: string; link: string; title: string; onClose: () => void };

/** Spielt ein Video bildschirmfüllend mit Ton (S47), mit „Sichern“ (#42). */
function VideoViewer({ video, link, title, onClose }: ViewerProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const [broken, setBroken] = useState(false);
  const offline = useOffline();
  useEffect(() => {
    // Lehnt das Gerät das Abspielen ab, startet man es mit den Knöpfen am Video; eine Meldung hülfe da nicht.
    ref.current?.play().catch(() => undefined);
  }, []);
  return (
    <FullScreen title={title} onClose={onClose}>
      {broken ? (
        <p className="photo-full">{offline ? OFFLINE_EVIDENCE : VIDEO_MESSAGES.unavailable}</p>
      ) : (
        <video
          ref={ref}
          src={link}
          className="photo-full"
          controls
          playsInline
          onError={() => {
            forgetLink(link);
            setBroken(true);
          }}
        />
      )}
      <SaveButton path={video} />
      <button type="button" className="secondary" onClick={onClose}>
        Schließen
      </button>
    </FullScreen>
  );
}

type ButtonProps = {
  video: string;
  seconds: number;
  /** Die Aufgabe, für die Vorlesefunktion. */
  text: string;
  /** Titel des Fensters beim Abspielen. */
  title: string;
  linkOf: LinkOf;
  className: string;
};

/**
 * Vorschaubild mit ▶ und Länge; erst ein Tipp lädt und spielt das Video (S47). Die Links holt der umgebende Baustein
 * (`filesOfVideo`), damit das Abspielen direkt mit dem Tipp beginnt; sonst bliebe das iPhone stumm oder stünde still.
 */
export function VideoButton({ video, seconds, text, title, linkOf, className }: ButtonProps) {
  const [playing, setPlaying] = useState<string | null>(null);
  const label = photoLabel(text, 'Video');
  const link = linkOf(video);
  const picture = <Photo link={linkOf(thumbnailOf(video))} label={label} className={className} missing={VIDEO_MESSAGES.unavailable} />;
  const button = link && (
    <button type="button" className="photo-button video-button" aria-label={`${label} abspielen`} onClick={() => setPlaying(link)}>
      {picture}
      <span className="video-length" aria-hidden="true">
        ▶ {clock(seconds)}
      </span>
    </button>
  );
  return (
    <>
      {button || picture}
      {/* Unabhängig vom Link: Geht er im Funkloch verloren, bliebe sonst auch die Meldung beim Sichern nicht stehen (#42, G44). */}
      {playing && <VideoViewer video={video} link={playing} title={title} onClose={() => setPlaying(null)} />}
    </>
  );
}
