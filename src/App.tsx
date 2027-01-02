import { useEffect, useRef, useState } from 'react';
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import {
  codeStillCounts,
  consumeSignInLink,
  forgetPendingSignIn,
  hasSignInLink,
  loadDisplayName,
  loadPendingSignIn,
  MESSAGES,
  signOutThisDevice,
  type PendingSignIn,
} from './lib/auth';
import { loadPendingInvite, storePendingInvite, takeInviteFromAddress } from './lib/invites';
import { leaveSafely } from './lib/leaving';
import { loadOrder, outcomeOf } from './lib/loadOrder';
import { loadPendingGame, storePendingGame, takeGameFromAddress } from './lib/gameLink';
import { connectionSlow, onReconnect, useConnectionWatch } from './lib/connection';
import { clearQueue, startQueue } from './lib/queue';
import { forgetDevice, onNotificationTap, refreshDevice } from './lib/notifications';
import { SAVED, forgetSaved, loadOrSaved, rememberFor, save, savedOwner } from './lib/saved';
import { PATIENCE_MS } from './lib/savedRules';
import { supabase } from './lib/supabase';
import { CodePage } from './pages/CodePage';
import { GamePage } from './pages/GamePage';
import { HomePage, type VisitMemory } from './pages/HomePage';
import { InvitePage, SignedOutInvitePage } from './pages/InvitePage';
import { JoinPage } from './pages/JoinPage';
import { StartLoading } from './pages/Loading';
import { NamePage } from './pages/NamePage';
import { NewGamePage } from './pages/NewGamePage';
import { ProfilePage } from './pages/ProfilePage';
import { SignInPage } from './pages/SignInPage';

/**
 * Anmeldung dieses Geräts: `undefined`, solange sie noch gelesen wird; `'offline'`, wenn eine gespeicherte Anmeldung
 * ohne Netz nicht erneuert werden kann und kein Stand auf dem Handy liegt. Sie gilt dann weiter, man ist nicht abgemeldet
 * (Befund der unabhängigen Prüfung). Liegt einer dort, reicht für ihn, wem er gehört (#40).
 */
type SessionState = { userId: string } | null | undefined | 'offline';

/**
 * Merkt sich, wessen Stand ab jetzt gespeichert wird; ohne Anmeldung verschwindet alles Gespeicherte (#40, V45), und auf
 * diesem Gerät kommen keine Mitteilungen für jemand anderen mehr an (Issue 117, V59, G63).
 */
function stateOf(session: Session | null): SessionState {
  if (session) rememberFor(session.user.id);
  else forgetSaved();
  void forgetDevice(session?.user.id);
  return session && { userId: session.user.id };
}

/** Ohne Netz: der Stand auf dem Handy, falls dort noch jemand angemeldet ist. */
function offlineState(): SessionState {
  const userId = savedOwner();
  return userId === null ? 'offline' : { userId };
}

/**
 * Liest die Anmeldung dieses Geräts und hält sie aktuell; wertet zuerst einen Link aus der Mail aus. `linkError` ist die
 * Meldung dazu; sie gilt, bis man angemeldet ist oder `dismissLinkError` sie verwirft. `checksLink`: Er wird noch geprüft.
 */
function useSession() {
  const [session, setSession] = useState<SessionState>(undefined);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [checksLink, setChecksLink] = useState(hasSignInLink);

  useEffect(() => {
    let active = true;
    // Bis der Link ausgewertet ist, zählt keine Meldung; sonst blitzte kurz das Mail-Feld auf.
    let linkHandled = false;
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (!active || !linkHandled) return;
      setSession(stateOf(next));
      if (next) setLinkError(null);
    });
    let patience: ReturnType<typeof setTimeout> | undefined;
    void consumeSignInLink().then(async (error) => {
      if (active) setChecksLink(false);
      // Eine abgelaufene Anmeldung zu erneuern versucht die Bibliothek ohne Netz rund 26 Sekunden lang; so lange wartet
      // niemand am Lift, wenn ein Stand auf dem Handy liegt (#40).
      if (active && savedOwner() !== null) {
        const giveUp = () => {
          // Ab hier wartet nichts mehr noch einmal auf dasselbe Netz.
          connectionSlow();
          setSession((current) => current ?? offlineState());
        };
        patience = setTimeout(giveUp, navigator.onLine ? PATIENCE_MS : 0);
      }
      const { data: current, error: sessionError } = await supabase.auth.getSession();
      linkHandled = true;
      clearTimeout(patience);
      if (!active) return;
      if (isAuthRetryableFetchError(sessionError)) {
        // Wer sich inzwischen abgemeldet hat, bleibt es.
        setSession((current) => (current === undefined ? offlineState() : current));
        return;
      }
      // Ist das Gerät schon angemeldet, stört ein alter Link nicht weiter.
      if (!current.session) setLinkError(error);
      setSession(stateOf(current.session));
    });
    return () => {
      active = false;
      clearTimeout(patience);
      data.subscription.unsubscribe();
    };
  }, []);

  /** Meldet ab, auch ohne Netz sofort: erst Warteschlange (#41) und Gespeichertes löschen, dann die Anmeldung (V45). */
  const signOut = async () => {
    await clearQueue();
    setSession(stateOf(null));
    void signOutThisDevice();
  };
  return { session, linkError, checksLink, dismissLinkError: () => setLinkError(null), signOut };
}

/**
 * Ohne Anmeldung: Mail-Adresse eingeben oder, wenn schon ein Code unterwegs ist, den Code. Kam man über einen
 * Einladungslink, steht davor die Einladungsseite ohne Titel und Namen (Issue #36, E3). `notice` ist die Meldung zu einem
 * Link aus der Mail; `onCodeUnderWay` verwirft sie, denn ihr „Fordere einen neuen an“ ist dann erledigt (Issue 106).
 * Gilt der Code beim Öffnen oder Zurückkehren nicht mehr, steht wieder das Mail-Feld da, mit der Adresse (Issue 83, H3).
 */
function SignedOut({ notice, onCodeUnderWay }: { notice: string | null; onCodeUnderWay: () => void }) {
  const [{ pending, email }, setSignIn] = useState(loadPendingSignIn);
  const [invited, setInvited] = useState(() => loadPendingInvite() !== null);

  useEffect(() => {
    const returned = () => {
      if (document.visibilityState !== 'visible') return;
      setSignIn((current) => {
        const stillCounts = current.pending ? codeStillCounts(current.pending) : current.email === '';
        return stillCounts ? current : loadPendingSignIn();
      });
    };
    document.addEventListener('visibilitychange', returned);
    return () => document.removeEventListener('visibilitychange', returned);
  }, []);

  const codeUnderWay = (next: PendingSignIn) => {
    onCodeUnderWay();
    setSignIn({ pending: next, email: next.email });
  };

  if (invited && !pending) return <SignedOutInvitePage onSignIn={() => setInvited(false)} />;

  if (pending) {
    return (
      <CodePage
        pending={pending}
        notice={notice}
        onResent={codeUnderWay}
        onOtherEmail={() => {
          forgetPendingSignIn();
          setSignIn({ pending: null, email: '' });
        }}
      />
    );
  }
  return <SignInPage notice={notice} initialEmail={email} onSent={codeUnderWay} />;
}

/**
 * Solange die Anmeldung dieses Geräts noch gelesen wird (`offline`: sie ließ sich ohne Netz nicht erneuern). „Nochmal
 * versuchen“ lädt die App neu; bis das wirkt, steht „Lädt …“ da. Solange ein Link aus der Mail geprüft wird (`checksLink`),
 * gibt es den Knopf nicht: Der Link gilt nur einmal und ginge dabei verloren.
 */
function SessionLoading({ offline, checksLink }: { offline: boolean; checksLink: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setAttempt((count) => count + 1);
    window.location.reload();
  };
  return <StartLoading message={offline && attempt === 0 ? MESSAGES.offline : null} attempt={attempt} onRetry={retry} patient={checksLink} />;
}

type NameState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'loaded'; name: string | null };

/**
 * Welche Seite nach der Anmeldung offen ist. Bewusst ohne eigene Adressen: Nach dem Neuladen steht man wieder auf
 * „Meine Spiele“, außer eine Einladung (Issue #36) oder ein Link zu einem Spiel (Issue 115) ist noch offen. Die Namensseite weiß, wohin es danach zurückgeht.
 */
type View =
  | { page: 'home' }
  | { page: 'name'; returnTo: View }
  | { page: 'profile' }
  | { page: 'new-game' }
  | { page: 'game'; gameId: string; justCopied?: boolean; requestId?: string | null; tap?: number; foundOver?: boolean }
  | { page: 'join'; code: string }
  | { page: 'invite'; code: string; from: 'link' | 'join' };

/**
 * Erste Seite nach der Anmeldung: ein über eine Erinnerungsmail (Issue 115) oder Mitteilung geöffnetes Spiel, eine über einen Link
 * geöffnete Einladung (E3), sonst „Meine Spiele“.
 */
function firstView(): View {
  const link = loadPendingGame();
  if (link) return { page: 'game', ...link };
  const code = loadPendingInvite();
  return code ? { page: 'invite', code, from: 'link' } : { page: 'home' };
}

/**
 * Hält die offene Seite; wer eine Einladung verlässt (nicht nur kurz zum Namen), braucht sie nicht mehr. `go` wechselt nur
 * von der Seite aus, zu der es gehört: Hat man sie schon verlassen, öffnet eine späte Antwort nichts mehr (Issue 78, V86).
 */
function useView() {
  const [view, setView] = useState<View>(firstView);
  const open = useRef(view);
  // Der Link zum Spiel gilt nur einmal; danach führt Neuladen wie immer zu „Meine Spiele“.
  useEffect(() => storePendingGame(null), []);
  const go = (next: View) => {
    if (next.page !== 'invite' && next.page !== 'name') storePendingInvite(null);
    open.current = next;
    setView(next);
  };
  const goFromHere = (next: View) => {
    if (open.current === view) go(next);
  };
  // Tipp auf eine Mitteilung bei offener App (Issue 117). Die Zahl lädt das Spiel auch dann neu, wenn es schon offen ist.
  // Halb Getipptes in den Einstellungen wird vorher gespeichert (Issue 133, G96) oder, ist das Spiel vorbei, verworfen; das
  // sagt nur dieses Spiel selbst, nicht ein anderes (Issue 79).
  useEffect(
    () =>
      onNotificationTap((link) =>
        leaveSafely((ended) => go({ page: 'game', ...link, tap: Date.now(), foundOver: ended === link.gameId })),
      ),
    [],
  );
  return { view, go: goFromHere };
}

/** Einladungsseite und Codeeingabe (Issue #36). */
function InviteViews({ view, name, go }: { view: Extract<View, { page: 'join' | 'invite' }>; name: string; go: (next: View) => void }) {
  if (view.page === 'join') {
    return (
      <JoinPage
        initialCode={view.code}
        onFound={(code) => go({ page: 'invite', code, from: 'join' })}
        onBack={() => go({ page: 'home' })}
      />
    );
  }
  return (
    <InvitePage
      key={view.code}
      code={view.code}
      name={name}
      onOpenGame={(gameId) => go({ page: 'game', gameId })}
      onChangeName={() => go({ page: 'name', returnTo: view })}
      onBack={() => go(view.from === 'join' ? { page: 'join', code: view.code } : { page: 'home' })}
    />
  );
}

/** Ein Spiel; von dort geht es zurück zur Startseite oder direkt zu einer Kopie (#13). */
function GameView({ view, userId, go }: { view: Extract<View, { page: 'game' }>; userId: string; go: (next: View) => void }) {
  const home = () => go({ page: 'home' });
  return (
    <GamePage
      // Von einem Spiel direkt zu seiner Kopie (#13): Die Seite beginnt neu.
      key={`${view.gameId}-${view.tap ?? ''}`}
      gameId={view.gameId}
      userId={userId}
      justCopied={view.justCopied ?? false}
      foundOver={view.foundOver ?? false}
      tappedRequest={view.requestId ?? null}
      onBack={home}
      onDeleted={home}
      onCopied={(gameId) => go({ page: 'game', gameId, justCopied: true })}
    />
  );
}

type ProfileViewsProps = {
  view: Extract<View, { page: 'name' | 'profile' }>;
  name: string;
  userId: string;
  go: (next: View) => void;
  onNamed: (name: string) => void;
  onSignOut: () => void;
};

/** Das Profil (Issue 134) und „Name ändern“; das führt danach dorthin zurück, woher man kam: ins Profil oder zur Einladung. */
function ProfileViews({ view, name, userId, go, onNamed, onSignOut }: ProfileViewsProps) {
  if (view.page === 'profile') {
    return (
      <ProfilePage
        name={name}
        onChangeName={() => go({ page: 'name', returnTo: view })}
        onSignOut={onSignOut}
        onBack={() => go({ page: 'home' })}
      />
    );
  }
  return (
    <NamePage
      userId={userId}
      initialName={name}
      onSaved={(next) => {
        onNamed(next);
        go(view.returnTo);
      }}
      onCancel={() => go(view.returnTo)}
    />
  );
}

/**
 * Merkt sich den letzten Besuch, solange die App offen ist (#8, S28). Wer in die App zurückkehrt, während ein Spiel offen
 * ist, beginnt ebenfalls einen neuen; auf der Startseite macht sie das selbst.
 */
function useVisitMemory(): VisitMemory {
  const since = useRef<string | null>(null);
  useEffect(() => {
    // „hidden“: beim Verlassen, damit es vor dem Laden der Startseite beim Zurückkehren feststeht.
    const left = () => {
      if (document.visibilityState === 'hidden') since.current = null;
    };
    document.addEventListener('visibilitychange', left);
    return () => document.removeEventListener('visibilitychange', left);
  }, []);
  return {
    since: () => since.current,
    setSince: (next) => {
      since.current = next;
    },
  };
}

/**
 * Lädt den eigenen Namen, ohne Netz den zuletzt gespeicherten (#40), und noch einmal, wenn das Netz zurückkommt. `named`
 * übernimmt einen gerade gespeicherten.
 */
function useOwnName(userId: string) {
  const [state, setState] = useState<NameState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const load = useRef<(byTap: boolean) => void>(() => undefined);

  useEffect(() => {
    let active = true;
    const order = loadOrder();
    const read = async () => {
      const { name, error } = await loadDisplayName(userId);
      return { data: error ? null : { name }, error };
    };
    load.current = (byTap) => {
      const from = order.begin(byTap);
      void loadOrSaved(SAVED.name, read, (loaded) => {
        const { data, error } = loaded;
        if (!active || !order.counts(from, outcomeOf(loaded))) return;
        if (data) setState({ status: 'loaded', name: data.name });
        // Scheitert das Neuladen, bleibt der Name, der schon dasteht.
        else setState((current) => (current.status === 'loaded' ? current : { status: 'error', message: error ?? '' }));
      });
    };
    load.current(false);
    const unsubscribe = onReconnect(() => load.current(false));
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId]);

  const named = (name: string) => {
    save(savedOwner(), SAVED.name, { name });
    setState({ status: 'loaded', name });
  };
  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((count) => count + 1);
    load.current(true);
  };
  return { state, attempt, named, retry };
}

/** Angemeldet: beim ersten Mal nach dem Namen fragen (auch nach einem Neustart, S17), sonst die Startseite. */
function SignedIn({ userId, onSignOut }: { userId: string; onSignOut: () => void }) {
  const { state, attempt, named, retry } = useOwnName(userId);
  const { view, go } = useView();
  const visit = useVisitMemory();
  useEffect(() => startQueue(userId), [userId]);
  useEffect(() => void refreshDevice(userId), [userId]);

  if (state.status !== 'loaded') {
    return <StartLoading message={state.status === 'error' ? state.message : null} attempt={attempt} onRetry={retry} />;
  }
  const home = () => go({ page: 'home' });
  // Beim ersten Mal geht es danach weiter, wohin man wollte, z. B. zur Einladung (E3).
  if (state.name === null) return <NamePage userId={userId} initialName="" onSaved={named} />;
  switch (view.page) {
    case 'name':
    case 'profile':
      return <ProfileViews view={view} name={state.name} userId={userId} go={go} onNamed={named} onSignOut={onSignOut} />;
    case 'new-game':
      return <NewGamePage onBack={home} onCreated={(game) => go({ page: 'game', gameId: game.id })} />;
    case 'game':
      return <GameView view={view} userId={userId} go={go} />;
    case 'join':
    case 'invite':
      return <InviteViews view={view} name={state.name} go={go} />;
    default:
      return (
        <HomePage
          name={state.name}
          userId={userId}
          visit={visit}
          onNewGame={() => go({ page: 'new-game' })}
          onJoinGame={() => go({ page: 'join', code: '' })}
          onOpenGame={(gameId) => go({ page: 'game', gameId })}
          onOpenProfile={() => go({ page: 'profile' })}
        />
      );
  }
}

/** Merkt sich eine Einladung oder ein Spiel aus der Adresse; der zuletzt geöffnete Link gilt, der andere ist vergessen. */
function takeLinkFromAddress() {
  if (takeInviteFromAddress()) storePendingGame(null);
  else if (takeGameFromAddress()) storePendingInvite(null);
}

/** Die App: je nach Anmeldung die Startseite mit Mail-Feld oder die eigene Startseite (Issue #3), dazu Einladungen (#36). */
export function App() {
  // Vor allem anderen, damit Einladung (E3) und Link zum Spiel (Issue 115) auch die Anmeldung überstehen.
  useState(takeLinkFromAddress);
  useConnectionWatch();
  const { session, linkError, checksLink, dismissLinkError, signOut } = useSession();
  if (session === undefined || session === 'offline') {
    return <SessionLoading offline={session === 'offline'} checksLink={checksLink} />;
  }
  if (session === null) return <SignedOut notice={linkError} onCodeUnderWay={dismissLinkError} />;
  // Der Schlüssel sorgt dafür, dass ein anderes Konto nie den Namen des vorigen sieht.
  return <SignedIn key={session.userId} userId={session.userId} onSignOut={() => void signOut()} />;
}
