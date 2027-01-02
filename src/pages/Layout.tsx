import type { ReactNode } from 'react';
import { useOffline } from '../lib/connection';
import { SAVED, savedTime } from '../lib/saved';
import { offlineLine } from '../lib/savedRules';
import { LegalLinks } from './LegalLinks';
import { QueueNews, QueueStrip } from './Waiting';

/** Der Name der App (NFA-05); im Browser-Titel und unter dem Symbol steht er in index.html und im Manifest. */
export const APP_NAME = 'Pisten-Bingo';

/**
 * „Ohne Netz · Stand von heute 14:32“ oben in der App (#40), solange kein Netz da ist. `stand` ist der Name des gezeigten
 * Stands (`SAVED`). Auf dunklem Grund, damit er sich vom Kopf wie vom Inhalt abhebt.
 */
function OfflineNotice({ stand }: { stand: string }) {
  const offline = useOffline();
  return (
    <div className="offline-notice" aria-live="polite">
      {offline && <p>{offlineLine(savedTime(stand), new Date())}</p>}
    </div>
  );
}

/** Bergkette als unterer Abschluss der blauvioletten Seiten (Issue #38); nur Schmuck, deshalb für Vorleser verborgen. */
function Mountains() {
  return (
    <svg className="mountains" data-testid="bergkette" viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true">
      <path className="mountains-back" d="M0 80 L0 46 L52 18 L96 40 L150 6 L214 44 L262 22 L318 50 L360 28 L400 44 L400 80 Z" />
      <path className="mountains-front" d="M0 80 L0 62 L64 36 L118 58 L182 26 L246 60 L300 40 L352 62 L400 50 L400 80 Z" />
    </svg>
  );
}

type BrandProps = {
  children?: ReactNode;
  /**
   * Ob „Pisten-Bingo“ die Überschrift der Seite ist. Auf der Namensseite ist die Frage die Überschrift; dort steht der
   * Name nur als Schriftzug.
   */
  titleIsHeading?: boolean;
  /** Fußzeile mit Impressum und Datenschutz (#26), nur auf den Seiten, die das Issue #26 nennt. */
  withLegalLinks?: boolean;
  /** Es lädt noch, und zu sehen ist nichts außer dem Hintergrund. */
  busy?: boolean;
};

/**
 * Blauviolette Seite (Startseite, Anmeldung, Meldungen beim Start): Logo, „Pisten-Bingo“ in Anton, darunter der Inhalt
 * auf einer Karte und die Bergkette als Abschluss. Das Logo ist eine einzige Datei,
 * die beim Austausch ersetzt wird (docs/gestaltung.md, „Logo“).
 */
export function BrandScreen({ children, titleIsHeading = true, withLegalLinks = false, busy = false }: BrandProps) {
  const Title = titleIsHeading ? 'h1' : 'p';
  return (
    <>
      <main className="screen-brand" aria-busy={busy || undefined}>
        <OfflineNotice stand={SAVED.home} />
        {!busy && (
          <div className="brand-head">
            <img className="logo" src="/logo.svg" alt="SC Piste & Prosecco" />
            <Title className="brand-title">{APP_NAME}</Title>
          </div>
        )}
        {/* Auch solange noch nichts zu sehen ist: Was hier erscheint, meldet die Vorlesefunktion nur in einem vorhandenen Bereich (Issue 83). */}
        <div className="brand-body">
          <div className={busy ? 'empty-card' : 'card'}>{children}</div>
        </div>
        <Mountains />
      </main>
      {withLegalLinks && <LegalLinks />}
    </>
  );
}

/**
 * Arbeitsbildschirm: blauvioletter Kopf mit dem Namen der App, darunter der Inhalt auf hellem Grund (Issue #38). `stand`
 * sagt, von welchem gespeicherten Stand der Hinweis ohne Netz spricht (#40); ohne Angabe dem der Startseite. Darunter, was
 * auf Netz wartet, und Meldungen zu dem, was nicht angenommen wurde (#41).
 */
export function WorkScreen({ children, stand = SAVED.home }: { children: ReactNode; stand?: string }) {
  return (
    <>
      <header className="topbar">
        <p className="topbar-title">{APP_NAME}</p>
      </header>
      <OfflineNotice stand={stand} />
      <QueueStrip />
      <main className="screen-work">
        <QueueNews />
        {children}
      </main>
      <LegalLinks />
    </>
  );
}

/** Überschrift eines Abschnitts; sieht aus wie `Eyebrow`, VoiceOver springt aber von einer zur nächsten (Issue 87, D6). */
export function SectionTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="eyebrow">
      {children}
    </h2>
  );
}

/**
 * Kleine, gesperrte Großbuchstaben, auf Wunsch mit nummeriertem Kreis davor. Nur Text: für Schritte wie „1 Anmelden“, bei
 * denen schon eine Überschrift steht; über einem Abschnitt `SectionTitle`.
 */
export function Eyebrow({ step, children }: { step?: number; children: ReactNode }) {
  return (
    <p className="eyebrow">
      {step !== undefined && (
        <span className="step" aria-hidden="true">
          {step}
        </span>
      )}
      {children}
    </p>
  );
}
