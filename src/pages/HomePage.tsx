import { useEffect, useId, useState } from 'react';
import { winnerSummary, type GameWinner } from '../lib/bingoRules';
import { bingoLine, type NewBingo } from '../lib/confirmationRules';
import { markVisit } from '../lib/confirmations';
import { onReconnect } from '../lib/connection';
import type { Deadlines } from '../lib/expiry';
import { deadlineNotice } from '../lib/expiryRules';
import { onChange } from '../lib/games';
import { INVITE_MESSAGES } from '../lib/inviteRules';
import { loadHome, saveGames, type GameTitle, type HomeState } from '../lib/lastState';
import { newerVersionReady } from '../registerServiceWorker';
import { deleteLeftovers } from '../lib/photos';
import { sortGames, summaryLine, type Game } from '../lib/gameRules';
import { useQueue } from '../lib/queue';
import { SAVED, keepOnlyGames, loadOrSaved } from '../lib/saved';
import { signOutQuestion } from '../lib/waitingRules';
import { ConfirmationRequests } from './ConfirmationRequests';
import { ConfirmDialog } from './ConfirmDialog';
import { InstallCard } from './InstallHints';
import { Eyebrow, WorkScreen } from './Layout';
import { NotificationQuestion } from './NotificationQuestion';

/**
 * Seit wann „Neu seit deinem letzten Besuch“ zählt, solange die App offen ist (S28): `since` ist der Besuch davor oder
 * `null`, wenn die App gerade erst geöffnet wurde; `setSince` merkt ihn sich, damit die Liste nach einem Blick ins Spiel
 * noch dasteht.
 */
export type VisitMemory = { since: () => string | null; setSince: (since: string | null) => void };

type Props = {
  name: string;
  userId: string;
  visit: VisitMemory;
  onNewGame: () => void;
  onJoinGame: () => void;
  onOpenGame: (id: string) => void;
  onChangeName: () => void;
  onSignOut: () => void;
};

type GamesState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'loaded'; home: HomeState };

/**
 * Lädt die Spiele, in denen man mitspielt, die Gewinner der beendeten (#7), offene Anfragen und neue Bingos (#8);
 * `retry` lädt nach einer Meldung neu.
 * Beim Zurückkehren in die App lädt es neu (Prüfung zu #7, Befund 4). Scheitert das, bleibt die Liste ohne Meldung
 * stehen: Angetippt hat man nichts, und das nächste Zurückkehren versucht es wieder. Der Besuch ist erst vermerkt, wenn
 * die Seite geladen ist; sonst ginge ein neues Bingo im Funkloch verloren. Danach räumt die App liegen gebliebene
 * Dateien aus dem Speicher (#9, G44) und speichert alle Spiele auf dem Handy.
 * Ohne Netz zeigt sie den gespeicherten Stand und lädt neu, sobald das Netz zurück ist (#40). `removedFrom` sind Spiele,
 * aus denen man entfernt wurde; sie bleiben stehen, bis man die Startseite verlässt, auch wenn inzwischen neu geladen ist.
 */
function useMyGames(userId: string, visit: VisitMemory) {
  const [state, setState] = useState<GamesState>({ status: 'loading' });
  const [removedFrom, setRemovedFrom] = useState<GameTitle[]>([]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    // Überholen sich zwei Ladevorgänge, zählt der zuletzt begonnene (Prüfung zu #8, Befund 3).
    let begun = 0;
    let shown = 0;
    const load = (background: boolean) => {
      begun += 1;
      const current = begun;
      void loadOrSaved(SAVED.home, () => loadHome(visit.since(), userId), ({ data: home, error, old }) => {
        if (!active || current < shown || (background && (error || old))) return;
        shown = current;
        if (!home) return setState({ status: 'error', message: error ?? '' });
        setState({ status: 'loaded', home });
        if (old) return;
        // Zwei Ladevorgänge zugleich können dasselbe Spiel melden.
        setRemovedFrom((shownBefore) => [
          ...shownBefore,
          ...home.removedFrom.filter((game) => !shownBefore.some((other) => other.id === game.id)),
        ]);
        keepOnlyGames(home.games.map((game) => game.id));
        visit.setSince(home.visit.since);
        if (home.visit.until) void markVisit(home.visit.until);
        void deleteLeftovers();
        void saveGames(sortGames(home.games, new Date()), userId);
      });
    };
    const returned = () => {
      if (document.visibilityState !== 'visible') return;
      // Eine neue Fassung der App liegt bereit: Zurückkehren ist wie neu öffnen, und hier geht nichts Eingetipptes verloren.
      if (newerVersionReady()) return window.location.reload();
      // Zurückkehren ist ein neuer Besuch.
      visit.setSince(null);
      load(true);
    };
    load(false);
    document.addEventListener('visibilitychange', returned);
    const unsubscribe = [onReconnect(() => load(true)), onChange(() => load(true))];
    return () => {
      active = false;
      for (const stop of unsubscribe) stop();
      document.removeEventListener('visibilitychange', returned);
    };
    // `visit` ändert sich bei jedem Zeichnen, meint aber immer denselben Speicher.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sonst lüde jedes Zeichnen neu
  }, [attempt]);
  return {
    state,
    removedFrom,
    retry: () => {
      setState({ status: 'loading' });
      setAttempt((count) => count + 1);
    },
  };
}

/** Zweite Zeile eines beendeten Spiels: bis wann Fotos und Videos noch da sind (#43, S64); sonst nichts. */
function DeadlineLine({ lastDay, now }: { lastDay: string | undefined; now: Date }) {
  const notice = deadlineNotice(lastDay, now);
  return notice && <span className="game-summary">{notice}</span>;
}

type ListProps = {
  games: Game[];
  winners: [string, GameWinner][];
  deadlines: Deadlines;
  userId: string;
  onOpenGame: (id: string) => void;
};

/**
 * Liste „Meine Spiele“ (Issue #32): Titel und eine Zeile mit Zustand, bei beendeten dem Gewinner (#7), Größe und „Du
 * leitest“, sortiert nach A8; bei beendeten darunter, bis wann Fotos und Videos noch da sind (#43).
 */
function GameList({ games, winners, deadlines, userId, onOpenGame }: ListProps) {
  const now = new Date();
  const winnerOf = new Map(winners);
  const lastDayOf = new Map(deadlines);
  if (games.length === 0) {
    return (
      <section className="card">
        <p>Noch keine Spiele. Leg eins an oder lass dich einladen.</p>
      </section>
    );
  }
  return (
    <ul className="game-list">
      {sortGames(games, now).map((game) => (
        <li key={game.id}>
          <button type="button" className="game-entry" onClick={() => onOpenGame(game.id)}>
            <span className="game-title">{game.title}</span>
            <span className="game-summary">
              {summaryLine(game, userId, now, winnerSummary(game, winnerOf.get(game.id), now))}
            </span>
            <DeadlineLine lastDay={lastDayOf.get(game.id)} now={now} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Abschnitt „Neu seit deinem letzten Besuch“ (S28); ohne neue Bingos nichts. */
function NewBingos({ bingos }: { bingos: NewBingo[] }) {
  const titleId = useId();
  if (bingos.length === 0) return null;
  return (
    <section aria-labelledby={titleId}>
      <Eyebrow>
        <span id={titleId}>Neu seit deinem letzten Besuch</span>
      </Eyebrow>
      <ul className="card news-list">
        {bingos.map((bingo) => (
          <li key={`${bingo.gameId}-${bingo.userId}`}>{bingoLine(bingo)}</li>
        ))}
      </ul>
    </section>
  );
}

/** Spiele, aus denen man entfernt wurde, seit die App sie zuletzt geladen hat (#40, G35). */
function RemovedFrom({ games }: { games: GameTitle[] }) {
  return games.map(({ id, title }) => (
    <section key={id} className="card removed-card" role="alert">
      <h2>{title}</h2>
      <p>{INVITE_MESSAGES.removed}</p>
    </section>
  ));
}

/** „Abmelden“; wartet noch etwas auf Netz, erst nach einer Rückfrage, denn es ginge verloren (#41, G39). */
function SignOut({ onSignOut }: { onSignOut: () => void }) {
  const question = signOutQuestion(useQueue().all);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button type="button" className="secondary" onClick={() => (question ? setAsking(true) : onSignOut())}>
        Abmelden
      </button>
      {asking && question && (
        <ConfirmDialog
          lines={[question]}
          confirmLabel="Abmelden"
          busy={false}
          message={null}
          onConfirm={onSignOut}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}

/**
 * Startseite nach der Anmeldung (Issue #3, Bildschirm 4) mit „Meine Spiele“ (Issue #32), als Arbeitsbildschirm (#38);
 * „Spiel beitreten“ neben „Neues Spiel“ (Issue #36). Ganz oben der Hinweis zum Home-Bildschirm, sobald man in einem Spiel
 * ist (#73), oder dort die Frage nach Mitteilungen (Issue 118), darunter offene Anfragen und neue Bingos, falls es welche
 * gibt (#8).
 */
export function HomePage(props: Props) {
  const { name, userId, visit, onNewGame, onJoinGame, onOpenGame, onChangeName, onSignOut } = props;
  const { state, removedFrom, retry } = useMyGames(userId, visit);
  return (
    <WorkScreen>
      <h1>Hallo {name}</h1>
      <RemovedFrom games={removedFrom} />
      {state.status === 'loaded' && (
        <>
          {state.home.games.length > 0 && <InstallCard />}
          {state.home.questionKey && <NotificationQuestion userId={userId} publicKey={state.home.questionKey} />}
          <ConfirmationRequests requests={state.home.requests} showGame />
          <NewBingos bingos={state.home.visit.bingos} />
        </>
      )}
      <Eyebrow>Meine Spiele</Eyebrow>
      <div className="home-actions">
        <button type="button" onClick={onNewGame}>
          Neues Spiel
        </button>
        <button type="button" className="outline" onClick={onJoinGame}>
          Spiel beitreten
        </button>
      </div>
      {state.status === 'loading' && <div className="card" aria-busy="true" />}
      {state.status === 'error' && (
        <section className="card">
          <p className="message" role="alert">
            {state.message}
          </p>
          <button type="button" onClick={retry}>
            Nochmal versuchen
          </button>
        </section>
      )}
      {state.status === 'loaded' && (
        <GameList
          games={state.home.games}
          winners={state.home.winners}
          deadlines={state.home.deadlines ?? []}
          userId={userId}
          onOpenGame={onOpenGame}
        />
      )}
      <button type="button" className="secondary" onClick={onChangeName}>
        Name ändern
      </button>
      <SignOut onSignOut={onSignOut} />
    </WorkScreen>
  );
}
