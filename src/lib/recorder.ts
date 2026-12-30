import { MAX_SECONDS, VIDEO_MESSAGES } from './videoRules';

// Kamera und Aufnahme in der App (Issue #10, S39–S41, G28, G29).

/** Rück- oder Frontkamera, wie der Browser sie nennt. */
export type Facing = 'environment' | 'user';

/** Eine fertige Aufnahme. */
export type Clip = { file: Blob; seconds: number };

const FORMAT = 'video/mp4';

/** Zusammen etwa 6 MB für 30 Sekunden (Akzeptanzkriterium). */
const VIDEO_BITS = 1_500_000;
const AUDIO_BITS = 96_000;

/** Schaltet die Kamera und ihr Licht aus. */
export function closeCamera(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/** Öffnet Kamera und Mikrofon in 720p; das Gerät fragt beim ersten Mal selbst um Erlaubnis. */
export async function openCamera(facingMode: Facing): Promise<{ stream: MediaStream } | { problem: string }> {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported(FORMAT) || !navigator.mediaDevices) {
    return { problem: VIDEO_MESSAGES.cannotRecord };
  }
  try {
    const video = { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } };
    return { stream: await navigator.mediaDevices.getUserMedia({ audio: true, video }) };
  } catch (error) {
    const denied = error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name);
    return { problem: denied ? VIDEO_MESSAGES.cameraDenied : VIDEO_MESSAGES.cannotRecord };
  }
}

/** Eine laufende Aufnahme; `cancel` verwirft sie. */
export type Recording = { stop: () => void; cancel: () => void };

/**
 * Nimmt auf, bis man stoppt, 30 Sekunden um sind (S40) oder etwas unterbricht: ein Anruf oder das Verlassen der App (G29).
 * `onDone` bekommt die Aufnahme oder `null`, wenn nichts aufgenommen wurde.
 */
export function startRecording(stream: MediaStream, onDone: (clip: Clip | null) => void): Recording {
  const recorder = new MediaRecorder(stream, {
    mimeType: FORMAT,
    videoBitsPerSecond: VIDEO_BITS,
    audioBitsPerSecond: AUDIO_BITS,
  });
  const parts: Blob[] = [];
  const startedAt = performance.now();
  let stoppedAt: number | null = null;
  let cancelled = false;
  const stop = () => {
    stoppedAt ??= performance.now();
    if (recorder.state !== 'inactive') recorder.stop();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') stop();
  };
  const timer = setTimeout(stop, MAX_SECONDS * 1000);
  const interruptions = stream.getTracks().flatMap((track) => (['ended', 'mute'] as const).map((event) => ({ track, event })));
  for (const { track, event } of interruptions) track.addEventListener(event, stop);
  document.addEventListener('visibilitychange', onVisibility);

  recorder.ondataavailable = (event) => parts.push(event.data);
  recorder.onerror = stop;
  recorder.onstop = () => {
    clearTimeout(timer);
    for (const { track, event } of interruptions) track.removeEventListener(event, stop);
    document.removeEventListener('visibilitychange', onVisibility);
    if (cancelled) return;
    const file = new Blob(parts, { type: FORMAT });
    const seconds = Math.min(MAX_SECONDS, ((stoppedAt ?? performance.now()) - startedAt) / 1000);
    onDone(file.size > 0 ? { file, seconds } : null);
  };
  recorder.start();
  return {
    stop,
    cancel: () => {
      cancelled = true;
      stop();
    },
  };
}
