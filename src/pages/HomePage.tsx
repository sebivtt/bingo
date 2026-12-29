import { useEffect, useState } from 'react';
import { winnerSummary, type GameWinner } from '../lib/bingoRules';
import { listGames } from '../lib/games';
import { sortGames, summaryLine, type Game } from '../lib/gameRules';
import { loadWinners } from '../lib/standings';
import { Eyebrow, WorkScreen } from './Layout';

type Props = {
  name: string;
  userId: string;
  onNewGame: () => void;
  onJoinGame: () => void;
  onOpenGame: (id: string) => void;
  onChangeName: () => void;
  onSignOut: () => void;
};

type GamesState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; games: Game[]; winners: Map<string, GameWinner> };

/**
 * Lädt die Spiele, in denen man mitspielt, und die Gewinner der beendeten (#7); `retry` lädt nach einer Meldung neu.
 * Beim Zurückkehren in die App lädt es neu (Prüfung zu #7, Befund 4). Scheitert das, bleibt die Liste ohne Meldung
 * stehen: Angetippt hat man nichts, und das nächste Zurückkehren versucht es wieder.
 */
function useMyGames(): { state: GamesState; retry: () => void } {
  const [state, setState] = useState<GamesState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const load = (background: boolean) =>
      void Promise.all([listGames(), loadWinners()]).then(([{ games, error }, { winners, error: winnersError }]) => {
        const message = error ?? winnersError;
        if (!active || (message && background)) return;
        setState(message ? { status: 'error', message } : { status: 'loaded', games, winners });
      });
    const returned = () => {
      if (document.visibilityState === 'visible') load(true);
    };
    load(false);
    document.addEventListener('visibilitychange', returned);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', returned);
    };
  }, [attempt]);
  return {
    state,
    retry: () => {
      setState({ status: 'loading' });
      setAttempt((count) => count + 1);
    },
  };
}

type ListProps = {
  games: Game[];
  winners: Map<string, GameWinner>;
  userId: string;
  onOpenGame: (id: string) => void;
};

/**
 * Liste „Meine Spiele“ (Issue #32): Titel und eine Zeile mit Zustand, bei beendeten dem Gewinner (#7), Größe und „Du
 * leitest“, sortiert nach A8.
 */
function GameList({ games, winners, userId, onOpenGame }: ListProps) {
  const now = new Date();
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
              {summaryLine(game, userId, now, winnerSummary(game, winners.get(game.id), now))}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Startseite nach der Anmeldung (Issue #3, Bildschirm 4) mit „Meine Spiele“ (Issue #32), als Arbeitsbildschirm (#38);
 * „Spiel beitreten“ neben „Neues Spiel“ (Issue #36).
 */
export function HomePage({ name, userId, onNewGame, onJoinGame, onOpenGame, onChangeName, onSignOut }: Props) {
  const { state, retry } = useMyGames();
  return (
    <WorkScreen>
      <h1>Hallo {name}</h1>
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
        <GameList games={state.games} winners={state.winners} userId={userId} onOpenGame={onOpenGame} />
      )}
      <button type="button" className="secondary" onClick={onChangeName}>
        Name ändern
      </button>
      <button type="button" className="secondary" onClick={onSignOut}>
        Abmelden
      </button>
    </WorkScreen>
  );
}
