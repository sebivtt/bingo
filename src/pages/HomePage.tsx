import { useEffect, useId, useState } from 'react';
import { winnerSummary, type GameWinner } from '../lib/bingoRules';
import { bingoLine, type NewBingo, type OpenRequest } from '../lib/confirmationRules';
import { loadNewBingos, loadOpenRequests, markVisit } from '../lib/confirmations';
import { listGames } from '../lib/games';
import { deleteLeftovers } from '../lib/photos';
import { sortGames, summaryLine, type Game } from '../lib/gameRules';
import { loadWinners } from '../lib/standings';
import { ConfirmationRequests } from './ConfirmationRequests';
import { InstallCard } from './InstallHints';
import { Eyebrow, WorkScreen } from './Layout';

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

type GamesState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; games: Game[]; winners: Map<string, GameWinner>; requests: OpenRequest[]; bingos: NewBingo[] };

/**
 * Lädt die Spiele, in denen man mitspielt, die Gewinner der beendeten (#7), offene Anfragen und neue Bingos (#8);
 * `retry` lädt nach einer Meldung neu.
 * Beim Zurückkehren in die App lädt es neu (Prüfung zu #7, Befund 4). Scheitert das, bleibt die Liste ohne Meldung
 * stehen: Angetippt hat man nichts, und das nächste Zurückkehren versucht es wieder. Der Besuch ist erst vermerkt, wenn
 * die Seite geladen ist; sonst ginge ein neues Bingo im Funkloch verloren. Danach räumt die App liegen gebliebene
 * Dateien aus dem Speicher (#9, G44).
 */
function useMyGames(visit: VisitMemory) {
  const [state, setState] = useState<GamesState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    // Überholen sich zwei Ladevorgänge, zählt der zuletzt begonnene (Prüfung zu #8, Befund 3).
    let begun = 0;
    let shown = 0;
    const load = (background: boolean) => {
      begun += 1;
      const current = begun;
      void Promise.all([listGames(), loadWinners(), loadOpenRequests(), loadNewBingos(visit.since())]).then((parts) => {
        const message = parts.find((part) => part.error)?.error;
        if (!active || current < shown || (message && background)) return;
        shown = current;
        if (message) return setState({ status: 'error', message });
        const [{ games }, { winners }, { requests }, { visit: found }] = parts;
        setState({ status: 'loaded', games, winners, requests, bingos: found.bingos });
        visit.setSince(found.since);
        if (found.until) void markVisit(found.until);
        void deleteLeftovers();
      });
    };
    const returned = () => {
      if (document.visibilityState !== 'visible') return;
      // Zurückkehren ist ein neuer Besuch.
      visit.setSince(null);
      load(true);
    };
    load(false);
    document.addEventListener('visibilitychange', returned);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', returned);
    };
    // `visit` ändert sich bei jedem Zeichnen, meint aber immer denselben Speicher.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sonst lüde jedes Zeichnen neu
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

/**
 * Startseite nach der Anmeldung (Issue #3, Bildschirm 4) mit „Meine Spiele“ (Issue #32), als Arbeitsbildschirm (#38);
 * „Spiel beitreten“ neben „Neues Spiel“ (Issue #36). Ganz oben der Hinweis zum Home-Bildschirm, sobald man in einem Spiel
 * ist (#73), darunter offene Anfragen und neue Bingos, falls es welche gibt (#8).
 */
export function HomePage(props: Props) {
  const { name, userId, visit, onNewGame, onJoinGame, onOpenGame, onChangeName, onSignOut } = props;
  const { state, retry } = useMyGames(visit);
  return (
    <WorkScreen>
      <h1>Hallo {name}</h1>
      {state.status === 'loaded' && (
        <>
          {state.games.length > 0 && <InstallCard />}
          <ConfirmationRequests requests={state.requests} showGame />
          <NewBingos bingos={state.bingos} />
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
