// Impressum und Datenschutz stehen nur auf der Vereinsseite und gelten auch für Bingo (docs/entscheidungen.md,
// 2026-12-04 „Datenschutz und Impressum (#26)“). Dies ist die einzige Stelle mit den beiden Adressen.
const IMPRINT_URL = 'https://scpisteundprosecco.de/impressum';
// Direkt zum Abschnitt „Bingo“ der Datenschutzerklärung (Issue #195); gibt es ihn einmal nicht, öffnet sich die Seite oben.
const PRIVACY_URL = 'https://scpisteundprosecco.de/datenschutz#bingo';

/**
 * Fußzeile unter dem Seiteninhalt, aufgebaut wie die der Vereinsseite (Issue #26): links der Copyright-Hinweis mit
 * festem Jahr, rechts „Impressum · Datenschutz“; reicht der Platz nicht (iPhone hochkant), untereinander.
 * Anders als dort öffnen die Links ein neues Fenster, damit Bingo mit dem Eingetippten stehen bleibt; `noopener`
 * verhindert, dass die fremde Seite das Bingo-Fenster steuern kann.
 */
export function LegalLinks() {
  return (
    <footer className="legal">
      <span>© 2026 Ski Club Piste&amp;Prosecco</span>
      <span className="legal-links">
        <a href={IMPRINT_URL} target="_blank" rel="noopener noreferrer">
          Impressum
        </a>
        {' · '}
        <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">
          Datenschutz
        </a>
      </span>
    </footer>
  );
}
