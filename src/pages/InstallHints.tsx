import { useState } from 'react';
import { dismissInstallCard, hintForThisDevice, isInstallCardDismissed, linkForSafari } from '../lib/install';
import { Fold } from './Fold';
import { SectionTitle } from './Layout';

const INSTALL_TITLE = 'Leg Pisten-Bingo auf deinen Home-Bildschirm';

/** Passt zu Safari mit und ohne sichtbaren Teilen-Knopf; in iOS 27 stecken beide Punkte in Menüs (im Simulator geprüft). */
const STEPS = [
  'Auf ‚Teilen‘ tippen. Fehlt der Knopf, erst auf das Menü neben der Adresse.',
  '‚Zum Home-Bildschirm‘ wählen, wenn nötig nach ‚Mehr anzeigen‘',
  '‚Hinzufügen‘ tippen',
];

/** Warum und wie: die drei Schritte auf den Home-Bildschirm, für den Hinweis und das Profil. */
function InstallSteps() {
  return (
    <>
      <p>Dann startet es wie eine App, und du bleibst angemeldet.</p>
      {STEPS.map((step, index) => (
        <p key={step} className="install-step">
          <span className="step">{index + 1}</span> <span>{step}</span>
        </p>
      ))}
      <p>Beim ersten Öffnen meldest du dich dort noch einmal an.</p>
    </>
  );
}

/**
 * Zeile „Leg Pisten-Bingo auf deinen Home-Bildschirm“ (Issues 73 und 135) für iPhone und iPad im Browser, bis man auf diesem
 * Gerät „Verstanden“ tippt; sonst nichts. Ein Tipp klappt die Schritte auf. Steht erst dort, wo man schon in einem
 * Spiel ist: Eine offene Einladung geht beim Hinzufügen nicht mit in die App.
 */
export function InstallCard() {
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(isInstallCardDismissed);
  if (dismissed || hintForThisDevice() !== 'add-to-home-screen') return null;
  return (
    <section className="install-card" aria-label={INSTALL_TITLE}>
      <Fold label={INSTALL_TITLE} open={open} onToggle={() => setOpen(!open)}>
        <div className="card">
          <InstallSteps />
          <button
            type="button"
            onClick={() => {
              dismissInstallCard();
              setDismissed(true);
            }}
          >
            Verstanden
          </button>
        </div>
      </Fold>
    </section>
  );
}

/** Abschnitt „Auf den Home-Bildschirm“ im Profil (Issue 135), auf denselben Geräten wie die Zeile, auch nach „Verstanden“. */
export function InstallSection() {
  if (hintForThisDevice() !== 'add-to-home-screen') return null;
  return (
    <>
      <SectionTitle>Auf den Home-Bildschirm</SectionTitle>
      <section className="card install-steps">
        <InstallSteps />
      </section>
    </>
  );
}

/**
 * Hinweis auf Safari im eingebauten Browser eines Messengers (Issue #73), vor der Anmeldung; sonst nichts. Er sperrt
 * nichts, weil die Erkennung nie ganz sicher ist, und nennt weder Titel noch Namen des Spiels (V1).
 */
export function OpenInSafariHint() {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  if (hintForThisDevice() !== 'open-in-safari') return null;

  async function copy() {
    setCopied(null);
    try {
      await navigator.clipboard.writeText(linkForSafari());
      setCopied('yes');
    } catch {
      // Eingebaute Browser erlauben das Kopieren nicht immer; dann steht der Link zum Markieren da (G4).
      setCopied('failed');
    }
  }

  return (
    <div className="safari-hint">
      <p>Öffne diese Seite am besten in Safari. Hier bleibst du nicht angemeldet.</p>
      <button type="button" className="neutral" onClick={() => void copy()}>
        Link kopieren
      </button>
      {copied === 'yes' && <p role="status">Kopiert. Füge ihn in Safari ein.</p>}
      {copied === 'failed' && (
        <>
          <p className="message" role="alert">
            Kopieren ging nicht. Markiere den Link und kopiere ihn selbst:
          </p>
          <p className="link-to-copy">{linkForSafari()}</p>
        </>
      )}
    </div>
  );
}
