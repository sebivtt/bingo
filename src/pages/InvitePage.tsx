import { useEffect, useRef, useState } from 'react';
import { MESSAGES } from '../lib/auth';
import { INVITE_MESSAGES, inviteLine, isCodeFormat, nameTakenText } from '../lib/inviteRules';
import { joinGame, previewInvite, type InvitePreview } from '../lib/invites';
import { loadOrder } from '../lib/loadOrder';
import { GAME_RULE } from '../lib/playRules';
import { OpenInSafariHint } from './InstallHints';
import { BrandScreen, WorkScreen } from './Layout';
import { LoadingCard } from './Loading';

type OpenInvite = Extract<InvitePreview, { status: 'ok' }>;

type State =
  | { status: 'loading' }
  | { status: 'refused'; message: string; retry: boolean }
  | { status: 'open'; invite: OpenInvite; message: string | null; askName: boolean };

/** Meldungen, bei denen „Nochmal versuchen“ nichts ändert: Die Einladung gilt nicht oder das Spiel nimmt niemanden. */
const FINAL: string[] = Object.values(INVITE_MESSAGES);

type Props = {
  code: string;
  /** Eigener Anzeigename, für den Hinweis bei gleichem Namen (E6). */
  name: string;
  onOpenGame: (gameId: string) => void;
  onChangeName: () => void;
  onBack: () => void;
};

/** Lädt die Einladung; wer schon dabei ist, geht sofort ins Spiel (E7). */
function useInvite(code: string, onMember: (gameId: string) => void) {
  const [state, setState] = useState<State>(() =>
    isCodeFormat(code) ? { status: 'loading' } : { status: 'refused', message: INVITE_MESSAGES.invalid, retry: false },
  );
  const [attempt, setAttempt] = useState(0);
  const load = useRef<(byTap: boolean) => void>(() => undefined);
  useEffect(() => {
    let active = true;
    const order = loadOrder();
    // Ein Code in falscher Form kann nicht gelten; er geht nicht an die Datenbank und zählt nicht als Fehlversuch
    // (Prüfung, Befund 4).
    if (!isCodeFormat(code)) return;
    load.current = (byTap) => {
      const from = order.begin(byTap);
      void previewInvite(code).then(({ preview, error }) => {
        const final = FINAL.includes(error ?? '');
        if (!active || !order.counts(from, preview || final ? 'fresh' : 'failed')) return;
        if (preview?.status === 'member') return onMember(preview.gameId);
        const next: State = preview
          ? { status: 'open', invite: preview, message: null, askName: false }
          : { status: 'refused', message: error ?? MESSAGES.failed, retry: !final };
        // Kommt die Antwort auf einen weiteren Versuch, während man schon beitritt, bleibt alles, wie es ist.
        setState((current) => (current.status === 'open' ? current : next));
      });
    };
    load.current(false);
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onMember ändert sich bei jedem Zeichnen, lädt aber nichts Neues
  }, [code]);
  return {
    state,
    attempt,
    setState,
    retry: () => {
      setState({ status: 'loading' });
      setAttempt((count) => count + 1);
      load.current(true);
    },
  };
}

/**
 * Einladungsseite nach der Anmeldung (Issue #36, E2, E6, E7): wer einlädt, Titel, Größe und Enddatum, die Spielregel
 * (Issue 186), „Beitreten“ und darunter der Code mit dem Satz, wozu er da ist. Ansehen allein macht nicht zum Mitspieler (V3).
 */
export function InvitePage({ code, name, onOpenGame, onChangeName, onBack }: Props) {
  const { state, attempt, setState, retry } = useInvite(code, onOpenGame);
  const [busy, setBusy] = useState(false);
  // Ein Doppeltipp kommt an, bevor der Knopf gesperrt ist; die Sperre greift sofort (G1).
  const inFlight = useRef(false);

  async function join(confirmedName: boolean) {
    if (state.status !== 'open' || inFlight.current) return;
    if (state.invite.nameTaken && !confirmedName) {
      setState({ ...state, askName: true });
      return;
    }
    inFlight.current = true;
    setBusy(true);
    const { gameId, error } = await joinGame(code);
    inFlight.current = false;
    setBusy(false);
    if (gameId) onOpenGame(gameId);
    else if (FINAL.includes(error ?? '')) setState({ status: 'refused', message: error ?? MESSAGES.failed, retry: false });
    else setState({ ...state, askName: false, message: error });
  }

  return (
    <WorkScreen>
      <button type="button" className="neutral back" onClick={onBack}>
        Zurück
      </button>
      <h1>Einladung</h1>
      {state.status === 'loading' || (state.status === 'refused' && state.retry) ? (
        <LoadingCard message={state.status === 'refused' ? state.message : null} attempt={attempt} onRetry={retry} />
      ) : (
        <section className="card">
          {state.status === 'refused' && (
            <p className="message" role="alert">
              {state.message}
            </p>
          )}
          {state.status === 'open' && (
            <OpenInviteContent state={state} code={code} name={name} busy={busy} onJoin={join} onChangeName={onChangeName} />
          )}
        </section>
      )}
    </WorkScreen>
  );
}

type OpenProps = {
  state: Extract<State, { status: 'open' }>;
  code: string;
  name: string;
  busy: boolean;
  onJoin: (confirmedName: boolean) => Promise<void>;
  onChangeName: () => void;
};

/** Inhalt einer gültigen Einladung: Zeile, „Beitreten“ und Code; bei gleichem Namen erst der Hinweis (E6). */
function OpenInviteContent({ state, code, name, busy, onJoin, onChangeName }: OpenProps) {
  if (state.askName) {
    return (
      <>
        <p>{nameTakenText(name)}</p>
        <div className="invite-actions">
          <button type="button" onClick={onChangeName}>
            Name ändern
          </button>
          <button type="button" className="neutral" disabled={busy} onClick={() => void onJoin(true)}>
            So lassen
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <p>{inviteLine(state.invite)}</p>
      <p>{GAME_RULE}</p>
      {state.message && (
        <p className="message" role="alert">
          {state.message}
        </p>
      )}
      <button type="button" disabled={busy} onClick={() => void onJoin(false)}>
        Beitreten
      </button>
      <p className="invite-app-code">
        Spielst du lieber vom Home-Bildschirm? Tippe dort auf ‚Spiel beitreten‘ und gib diesen Code ein:{' '}
        <span className="invite-code">{code}</span>
      </p>
    </>
  );
}

/** Einladungsseite ohne Anmeldung (E3, V2): bewusst ohne Titel und Namen; die Datenbank liefert sie ohnehin nicht. */
export function SignedOutInvitePage({ onSignIn }: { onSignIn: () => void }) {
  return (
    <BrandScreen>
      <p>{INVITE_MESSAGES.signedOut}</p>
      <button type="button" onClick={onSignIn}>
        Anmelden
      </button>
      <OpenInSafariHint />
    </BrandScreen>
  );
}
