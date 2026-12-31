import { useRef, useState } from 'react';
import { COPY_MESSAGES, copyQuestion } from '../lib/copyRules';
import type { Game } from '../lib/gameRules';
import { copyGame } from '../lib/games';
import { ConfirmDialog } from './ConfirmDialog';

/** Hinweis oben in einer gerade angelegten Kopie, bis man sie verlässt oder startet. */
export function CopiedNotice({ game }: { game: Game }) {
  if (game.startedAt !== null) return null;
  return (
    <section className="card copied">
      <p role="status">{COPY_MESSAGES.copied}</p>
    </section>
  );
}

type Props = {
  game: Game;
  /** Speichert Eingetipptes, bevor kopiert wird; `false`, wenn das scheitert. Die Meldung am Feld ist dann im Bild. */
  beforeAsking: () => Promise<boolean>;
  onCopied: (gameId: string) => void;
};

/**
 * „Als Vorlage kopieren“ (Issue #13): Rückfrage mit „Kopieren“ und „Abbrechen“, danach öffnet sich das neue Spiel. Ohne
 * Netz bleibt sie mit der Meldung offen (G55).
 */
export function CopyGame({ game, beforeAsking, onCopied }: Props) {
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Bleibt gleich, bis es gelungen ist, auch nach „Abbrechen“: Ging nur die Antwort verloren, gibt es die Kopie schon (G54).
  const [id] = useState(() => crypto.randomUUID());
  // Ein zweiter Tipp kommt an, bevor der Knopf gesperrt ist; die Sperre greift sofort.
  const inFlight = useRef(false);

  async function ask() {
    if (await beforeAsking()) setAsking(true);
  }

  async function copy() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const error = await copyGame(game, id);
    if (!error) return onCopied(id);
    inFlight.current = false;
    setBusy(false);
    setMessage(error);
  }

  return (
    <>
      <button type="button" className="neutral" onClick={() => void ask()}>
        Als Vorlage kopieren
      </button>
      {asking && (
        <ConfirmDialog
          lines={[copyQuestion(game.title)]}
          confirmLabel="Kopieren"
          look="confirm"
          busy={busy}
          message={message}
          onConfirm={() => void copy()}
          onCancel={() => {
            setAsking(false);
            setMessage(null);
          }}
        />
      )}
    </>
  );
}
