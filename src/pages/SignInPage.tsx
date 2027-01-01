import { useState, type FormEvent } from 'react';
import { MESSAGES, sendCode, type PendingSignIn } from '../lib/auth';
import { isValidEmail } from '../lib/email';
import { OpenInSafariHint } from './InstallHints';
import { BrandScreen, Eyebrow } from './Layout';

type Props = {
  notice: string | null;
  /** Die Adresse einer angefangenen Anmeldung, deren Code nicht mehr gilt (Issue 83, H3); sonst leer. */
  initialEmail: string;
  onSent: (pending: PendingSignIn) => void;
};

/** Startseite ohne Anmeldung: Mail-Adresse eingeben, Code anfordern (Issue #3, Bildschirm 1). */
export function SignInPage({ notice, initialEmail, onSent }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  // Verfällt die Adresse, während die Seite offen ist, leert sich das Feld, außer man hat selbst etwas eingetippt.
  const email = typed ?? initialEmail;
  const [message, setMessage] = useState<string | null>(notice);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setMessage(MESSAGES.invalidEmail);
      return;
    }
    setBusy(true);
    const { pending, error } = await sendCode(trimmed);
    setBusy(false);
    // Auch wenn der Code schon beim vorigen Tippen hinausging: Dann liegt er im Postfach und braucht ein Feld (#67, G4).
    if (pending) onSent(pending);
    else setMessage(error);
  }

  return (
    <BrandScreen withLegalLinks>
      <Eyebrow step={1}>Anmelden</Eyebrow>
      <form onSubmit={submit} noValidate>
        <label htmlFor="email">Deine Mail-Adresse</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={email}
          onChange={(event) => setTyped(event.target.value)}
        />
        {message && <p className="message" role="alert">{message}</p>}
        <button type="submit" disabled={busy}>
          Code schicken
        </button>
      </form>
      <OpenInSafariHint />
    </BrandScreen>
  );
}
