import { useRef, useState } from 'react';
import { loadDeadline } from '../lib/expiry';
import { deadlineNotice } from '../lib/expiryRules';

/**
 * Hält den letzten Tag der Fotos und Videos eines Spiels (#43); `refresh` lädt ihn neu, denn mit dem letzten Foto
 * verschwindet der Hinweis (G47). Scheitert das, bleibt der letzte Stand; die Meldung zeigt das Brett, wie bei der Rangliste.
 */
export function useDeadline(gameId: string, initial: string | null) {
  const [lastDay, setLastDay] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  // Nur die Antwort auf die letzte Anfrage zählt, wie bei der Rangliste.
  const latest = useRef(0);

  async function refresh() {
    latest.current += 1;
    const current = latest.current;
    const result = await loadDeadline(gameId);
    if (current !== latest.current) return;
    setError(result.error);
    if (!result.error) setLastDay(result.lastDay);
  }

  return { lastDay, error, refresh };
}

/** Oben im beendeten Spiel: bis wann Fotos und Videos noch da sind (#43, S64); sonst nichts. */
export function DeadlineCard({ lastDay }: { lastDay: string | null }) {
  const notice = deadlineNotice(lastDay, new Date());
  if (!notice) return null;
  return (
    <section className="card deadline">
      <p>{notice}</p>
    </section>
  );
}
