import { useId, useState } from 'react';
import { dismissInstallCard, hintForThisDevice, isInstallCardDismissed, linkForSafari } from '../lib/install';

/** Passt zu Safari mit und ohne sichtbaren Teilen-Knopf; in iOS 27 stecken beide Punkte in Menüs (im Simulator geprüft). */
const STEPS = [
  'Auf ‚Teilen‘ tippen. Fehlt der Knopf, erst auf das Menü neben der Adresse.',
  '‚Zum Home-Bildschirm‘ wählen, wenn nötig nach ‚Mehr anzeigen‘',
  '‚Hinzufügen‘ tippen',
];

/**
 * Karte „Leg Pisten-Bingo auf deinen Home-Bildschirm“ (Issue #73) für iPhone und iPad im Browser, bis man auf diesem
 * Gerät „Verstanden“ tippt; sonst nichts. Steht erst dort, wo man schon in einem Spiel ist: Eine offene Einladung geht
 * beim Hinzufügen nicht mit in die App.
 */
export function InstallCard() {
  const titleId = useId();
  const [dismissed, setDismissed] = useState(isInstallCardDismissed);
  if (dismissed || hintForThisDevice() !== 'add-to-home-screen') return null;
  return (
    <section className="card install-card" aria-labelledby={titleId}>
      <h2 id={titleId}>Leg Pisten-Bingo auf deinen Home-Bildschirm</h2>
      <p>Dann startet es wie eine App, und du bleibst angemeldet.</p>
      {STEPS.map((step, index) => (
        <p key={step} className="install-step">
          <span className="step">{index + 1}</span> <span>{step}</span>
        </p>
      ))}
      <p>Beim ersten Öffnen meldest du dich dort noch einmal an.</p>
      <button
        type="button"
        onClick={() => {
          dismissInstallCard();
          setDismissed(true);
        }}
      >
        Verstanden
      </button>
    </section>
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
      <button type="button" className="outline" onClick={() => void copy()}>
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
