import { useEffect, useRef, useState } from 'react';
import { closeCamera, openCamera, startRecording, type Clip, type Facing, type Recording } from '../lib/recorder';
import { MAX_SECONDS, VIDEO_MESSAGES, clock } from '../lib/videoRules';
import { FullScreen } from './Photo';

type CameraProps = {
  onClip: (clip: Clip) => void;
  onClose: () => void;
  /** Die Kamera geht nicht (G28); bekommt die Meldung. */
  onFail: (problem: string) => void;
};

/** Hält die Kamera offen, solange das Fenster sie braucht, und schaltet sie danach aus. */
function useCamera(facing: Facing, onFail: (problem: string) => void): MediaStream | null {
  const [stream, setStream] = useState<MediaStream | null>(null);
  useEffect(() => {
    let active = true;
    let opened: MediaStream | null = null;
    void openCamera(facing).then((result) => {
      if ('problem' in result) {
        if (active) onFail(result.problem);
        return;
      }
      opened = result.stream;
      if (active) setStream(opened);
      else closeCamera(opened);
    });
    return () => {
      active = false;
      if (opened) closeCamera(opened);
      setStream(null);
    };
  }, [facing, onFail]);
  return stream;
}

/** Aufnahme mit laufender Zeit; `seconds` ist `null`, solange nichts aufnimmt. */
function useRecording(stream: MediaStream | null, { onClip, onFail }: CameraProps) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const recording = useRef<Recording | null>(null);
  const running = seconds !== null;
  useEffect(() => {
    if (!running) return;
    const startedAt = performance.now();
    const timer = setInterval(() => setSeconds(Math.min(MAX_SECONDS, (performance.now() - startedAt) / 1000)), 200);
    return () => clearInterval(timer);
  }, [running]);
  // Schließt man das Fenster mitten in der Aufnahme, verfällt sie.
  useEffect(() => () => recording.current?.cancel(), []);
  return {
    seconds,
    start: () => {
      if (!stream) return;
      try {
        recording.current = startRecording(stream, (clip) => {
          recording.current = null;
          setSeconds(null);
          if (clip) onClip(clip);
        });
        setSeconds(0);
      } catch {
        // Etwa wenn das Gerät der App die Kamera inzwischen weggenommen hat.
        onFail(VIDEO_MESSAGES.cannotRecord);
      }
    },
    stop: () => recording.current?.stop(),
  };
}

/** Kamerabild mit Zeit, rotem Knopf, „Kamera wechseln“ und „Abbrechen“ (S39, S40). */
function Camera(props: CameraProps) {
  const { onClose, onFail } = props;
  const [facing, setFacing] = useState<Facing>('environment');
  const stream = useCamera(facing, onFail);
  const { seconds, start, stop } = useRecording(stream, props);
  const picture = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (picture.current) picture.current.srcObject = stream;
  }, [stream]);
  const running = seconds !== null;
  return (
    <>
      <video ref={picture} className={facing === 'user' ? 'photo-full mirrored' : 'photo-full'} autoPlay muted playsInline aria-label="Kamerabild" />
      <p className="recorder-time">{`${clock(seconds ?? 0)} / ${clock(MAX_SECONDS)}`}</p>
      <button
        type="button"
        className={running ? 'record running' : 'record'}
        aria-label={running ? 'Aufnahme stoppen' : 'Aufnahme starten'}
        disabled={!stream}
        onClick={running ? stop : start}
      />
      <div className="recorder-actions">
        <button type="button" className="cancel" onClick={onClose}>
          Abbrechen
        </button>
        {/* Während der Aufnahme nicht: Der Browser kann mittendrin nicht wechseln. */}
        <button
          type="button"
          className="neutral"
          disabled={running || !stream}
          onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}
        >
          Kamera wechseln
        </button>
      </div>
    </>
  );
}

type ReviewProps = { clip: Clip; onUse: () => void; onAgain: () => void };

/** Das aufgenommene Video ansehen, dann „Verwenden“ oder „Neu aufnehmen“ (S40, S41); noch ist nichts hochgeladen. */
function Review({ clip, onUse, onAgain }: ReviewProps) {
  const picture = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(clip.file);
    // Ab einem Moment nach dem Anfang: Sonst zeigt das iPhone bis zum Abspielen eine leere Fläche.
    if (picture.current) picture.current.src = `${url}#t=0.001`;
    return () => URL.revokeObjectURL(url);
  }, [clip]);
  return (
    <>
      <video ref={picture} className="photo-full" controls playsInline aria-label="Dein Video" />
      <button type="button" className="confirm" onClick={onUse}>
        Verwenden
      </button>
      <button type="button" className="neutral" onClick={onAgain}>
        Neu aufnehmen
      </button>
    </>
  );
}

type Props = { onUse: (clip: Clip) => void; onClose: () => void; onFail: (problem: string) => void };

/** „Video aufnehmen“ (Issue #10): bildschirmfüllend aufnehmen, ansehen, verwenden. */
export function VideoRecorder({ onUse, onClose, onFail }: Props) {
  const [clip, setClip] = useState<Clip | null>(null);
  return (
    <FullScreen title="Video aufnehmen" className="recorder" onClose={onClose}>
      {clip ? (
        <Review clip={clip} onUse={() => onUse(clip)} onAgain={() => setClip(null)} />
      ) : (
        <Camera onClip={setClip} onClose={onClose} onFail={onFail} />
      )}
    </FullScreen>
  );
}
