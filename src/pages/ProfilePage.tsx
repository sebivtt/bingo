import { useState } from 'react';
import { useQueue } from '../lib/queue';
import { signOutQuestion } from '../lib/waitingRules';
import { ConfirmDialog } from './ConfirmDialog';
import { InstallSection } from './InstallHints';
import { SectionTitle, WorkScreen } from './Layout';

/** „Abmelden“; wartet noch etwas auf Netz, erst nach einer Rückfrage, denn es ginge verloren (#41, G39). */
function SignOut({ onSignOut }: { onSignOut: () => void }) {
  const question = signOutQuestion(useQueue().all);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button type="button" className="neutral" onClick={() => (question ? setAsking(true) : onSignOut())}>
        Abmelden
      </button>
      {asking && question && (
        <ConfirmDialog
          lines={[question]}
          confirmLabel="Abmelden"
          look="danger"
          busy={false}
          message={null}
          onConfirm={onSignOut}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}

type Props = { name: string; onChangeName: () => void; onSignOut: () => void; onBack: () => void };

/**
 * Das Profil (Issue 134): der eigene Name, „Name ändern“, auf iPhone und iPad im Browser die Schritte zum Home-Bildschirm
 * (Issue 135) und „Abmelden“, was man selten braucht. Die Mail-Adresse steht
 * bewusst nicht da (V73).
 */
export function ProfilePage({ name, onChangeName, onSignOut, onBack }: Props) {
  return (
    <WorkScreen>
      <button type="button" className="neutral back" onClick={onBack}>
        Zurück
      </button>
      <h1>Profil</h1>
      <SectionTitle>Dein Name</SectionTitle>
      <section className="card">
        <p className="profile-name">{name}</p>
        <button type="button" className="neutral" onClick={onChangeName}>
          Name ändern
        </button>
      </section>
      <InstallSection />
      <SignOut onSignOut={onSignOut} />
    </WorkScreen>
  );
}

/** Das Personen-Zeichen oben rechts auf der Startseite. Selbst gezeichnet, wie das Zahnrad im Spiel. */
export function ProfileButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="neutral icon-button" aria-label="Profil" onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="9.5" r="3.5" />
        <path d="M5.5 19.5C6.5 16.5 9 15.5 12 15.5C15 15.5 17.5 16.5 18.5 19.5" />
      </svg>
    </button>
  );
}
