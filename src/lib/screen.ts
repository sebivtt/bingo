// Lässt den Bildschirm an, solange ein Foto oder Video wirklich hochlädt (Issue #74): Geht er aus, hält das iPhone die App
// an und damit das Hochladen. Kommt nichts voran, darf er ausgehen, sonst leerte ein Hänger am Berg den Akku.

/** So lange bleibt er nach dem letzten Fortschritt an, in Millisekunden. */
const QUIET_MS = 10_000;

/**
 * Nach einem Abbruch zählt Fortschritt erst ab so viel Zeit, in Millisekunden: Den ersten Schwung nimmt auch ohne Netz das
 * Gerät selbst an, und der Browser meldet ihn schon als gesendet.
 */
const BUFFER_MS = 3000;

/** So lange fragt die App nach einem Nein des Geräts nicht wieder, in Millisekunden. */
const REFUSED_MS = 5000;

/** Was gerade wirklich hochlädt. */
const moving = new Set<object>();
let lock: WakeLockSentinel | null = null;
let asking = false;
let refusedAt = -Infinity;
/** Ob das letzte Hochladen scheiterte; dann ist Fortschritt noch kein Beweis, dass etwas ankommt. */
let doubtful = false;

function release() {
  const held = lock;
  lock = null;
  // Gab das Gerät ihn schon selbst frei, ist nichts zu tun.
  held?.release().catch(() => undefined);
}

/** Bittet das Gerät; lehnt es ab (altes iOS, Stromsparmodus), läuft alles wie ohne (G196). */
async function hold() {
  if (lock || asking || document.visibilityState !== 'visible' || Date.now() - refusedAt < REFUSED_MS) return;
  asking = true;
  try {
    const given = await navigator.wakeLock.request('screen');
    // Beim Wechsel in eine andere App nimmt das Gerät ihn zurück; der nächste Fortschritt fragt neu (S184).
    given.addEventListener('release', () => {
      if (lock === given) lock = null;
    });
    lock = given;
  } catch {
    refusedAt = Date.now();
  } finally {
    asking = false;
  }
  // Inzwischen fertig.
  if (moving.size === 0) release();
}

/** Begleitet ein Hochladen; gehört zu genau einem Versuch. */
export function screenDuringUpload() {
  const upload = {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstMove: number | null = null;
  const rest = () => {
    clearTimeout(timer);
    moving.delete(upload);
    if (moving.size === 0) release();
  };
  const stayOn = () => {
    clearTimeout(timer);
    timer = setTimeout(rest, QUIET_MS);
    moving.add(upload);
    void hold();
  };
  return {
    /** Der Browser meldet Fortschritt. */
    moved: () => {
      firstMove ??= Date.now();
      if (doubtful && Date.now() - firstMove < BUFFER_MS) return;
      doubtful = false;
      stayOn();
    },
    /** Der Speicher hat bestätigt, dass etwas angekommen ist. */
    arrived: () => {
      doubtful = false;
      stayOn();
    },
    /** Fertig oder gescheitert. */
    ended: (complete: boolean) => {
      doubtful = !complete;
      rest();
    },
  };
}
