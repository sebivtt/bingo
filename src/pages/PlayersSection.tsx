import type { Game } from '../lib/gameRules';
import type { GameStore } from '../lib/gameStore';
import {
  PLAYER_MESSAGES,
  confirmRemoveText,
  leaveGame,
  readmitPlayer,
  removePlayer,
  type ListedPlayer,
} from '../lib/players';
import { ActionMessage, useAction } from './CardActions';
import { SectionTitle } from './Layout';

type ListProps = {
  label: 'Mitspieler' | 'Entfernt';
  players: ListedPlayer[];
  /** Knopf je Person, z. B. „Entfernen“, vorgelesen „Ben entfernen“; ohne `action` nur die Namen. */
  action?: { text: string; spoken: string; busy: boolean; onTap: (player: ListedPlayer) => void };
};

/** Eine Liste mit Namen und, beim Verwalten, einem Knopf je Person. */
function PlayerList({ label, players, action }: ListProps) {
  return (
    <ul className="player-list" aria-label={label}>
      {players.map((player) => (
        <li key={player.userId}>
          <span className="player-name">{player.name}</span>
          {action && (
            <button
              type="button"
              className="neutral"
              disabled={action.busy}
              aria-label={`${player.name} ${action.spoken}`}
              onClick={() => action.onTap(player)}
            >
              {action.text}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * „Mitspieler“ auf der Spielseite vor dem Start (Issue #37), für alle nur zum Lesen; verwaltet wird in den Einstellungen
 * (Issue 133). Nach dem Start stehen die Namen in der Rangliste (Issue 132).
 */
export function PlayersCard({ players }: { players: ListedPlayer[] }) {
  return (
    <>
      <SectionTitle>Mitspieler</SectionTitle>
      <section className="card">
        <PlayerList label="Mitspieler" players={players.filter((player) => !player.removed)} />
      </section>
    </>
  );
}

type ManageProps = {
  game: Game;
  /** Mitspieler und Entfernte. */
  players: ListedPlayer[];
  store: GameStore;
};

/**
 * „Mitspieler“ in den Einstellungen (Issue #37), nur für den Ersteller und bis zum Spielende (V12): Er entfernt mit
 * Rückfrage und lässt unter „Entfernt“ wieder zu. Er selbst fehlt, weil er bei sich nichts tun kann (V9). Was die
 * Datenbank ablehnt (z. B. ohne Netz, G5), ändert die Liste nicht und kommt als Meldung; sind die Einstellungen bis dahin
 * weg, weil das laufende Spiel erschien, steht sie oben im Spiel (Issue 177).
 */
export function ManagePlayers({ game, players, store }: ManageProps) {
  const { message, busy, act } = useAction(store.failedLate);
  const listed = players.filter((player) => !player.removed && player.userId !== game.creatorId);
  const removed = players.filter((player) => player.removed);
  if (listed.length + removed.length === 0) return null;

  const change = (apply: (players: ListedPlayer[]) => ListedPlayer[]) =>
    store.change((parts) => ({ ...parts, players: apply(parts.players) }));
  const without = (current: ListedPlayer[], player: ListedPlayer) => current.filter((other) => other.userId !== player.userId);
  function remove(player: ListedPlayer) {
    if (!window.confirm(confirmRemoveText(player.name))) return;
    void act(async () => {
      const { error, alreadyGone } = await removePlayer(game.id, player.userId);
      // Schon selbst ausgetreten: nur aus der Liste nehmen, nicht unter „Entfernt“ (Prüfung, B2).
      if (alreadyGone) change((current) => without(current, player));
      else if (!error) change((current) => [...without(current, player), { ...player, removed: true }]);
      // Rangliste und Verlauf ändern sich mit (#7, S19).
      if (game.startedAt !== null && (alreadyGone || !error)) void store.load();
      return error;
    });
  }
  function readmit(player: ListedPlayer) {
    void act(async () => {
      const error = await readmitPlayer(game.id, player.userId);
      // Ist die Person über ein anderes Gerät schon wieder dabei, bleibt sie in der Liste (Issue 185, S169).
      if (!error) change((current) => current.filter((other) => !other.removed || other.userId !== player.userId));
      return error;
    });
  }

  return (
    <>
      <SectionTitle>Mitspieler</SectionTitle>
      <section className="card">
        <PlayerList label="Mitspieler" players={listed} action={{ text: 'Entfernen', spoken: 'entfernen', busy, onTap: remove }} />
        {removed.length > 0 && (
          <>
            <h2 className="player-list-heading">Entfernt</h2>
            <PlayerList
              label="Entfernt"
              players={removed}
              action={{ text: 'Wieder zulassen', spoken: 'wieder zulassen', busy, onTap: readmit }}
            />
          </>
        )}
        <ActionMessage message={message} />
      </section>
    </>
  );
}

/** „Austreten“ mit Rückfrage, für alle außer dem Ersteller (M5). */
export function LeaveGame({ gameId, onLeft }: { gameId: string; onLeft: () => void }) {
  const { message, busy, act } = useAction();
  function leave() {
    if (!window.confirm(PLAYER_MESSAGES.confirmLeave)) return;
    void act(async () => {
      const error = await leaveGame(gameId);
      if (!error) onLeft();
      return error;
    });
  }
  return (
    <>
      <ActionMessage message={message} />
      <button type="button" className="danger" disabled={busy} onClick={leave}>
        Austreten
      </button>
    </>
  );
}
