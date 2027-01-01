import { useRef, useState } from 'react';
import type { Game } from '../lib/gameRules';
import {
  PLAYER_MESSAGES,
  confirmRemoveText,
  leaveGame,
  loadPlayers,
  readmitPlayer,
  removePlayer,
  type ListedPlayer,
} from '../lib/players';
import { ActionMessage, useAction } from './CardActions';
import { Eyebrow } from './Layout';

/** Ändert die Liste der Mitspieler, die Spielseite und Einstellungen gemeinsam zeigen. */
export type ChangePlayers = (change: (players: ListedPlayer[]) => ListedPlayer[]) => void;

/**
 * Mitspieler und Entfernte für „Wer war dabei?“, die Liste „Mitspieler“ und das Verwalten; `refresh` lädt sie neu.
 * Eine Liste, die vor der letzten eigenen Änderung angefordert wurde, zeigte einen alten Stand (Issue 147): Sie wird
 * verworfen und neu geholt, damit auch ankommt, wer inzwischen beigetreten ist (G145).
 */
export function usePlayers(gameId: string, initial: ListedPlayer[]) {
  const [players, setPlayers] = useState(initial);
  // Nur die Antwort auf die letzte Anfrage zählt, wie bei der Rangliste.
  const latest = useRef(0);
  const changes = useRef(0);

  async function refresh(): Promise<void> {
    latest.current += 1;
    const current = latest.current;
    const before = changes.current;
    const result = await loadPlayers(gameId);
    // Scheitert das, bleibt der letzte Stand; wer nicht mehr dabei ist, den lehnt die Datenbank ab (V31).
    if (current !== latest.current || result.error) return;
    if (before !== changes.current) return refresh();
    setPlayers(result.players);
  }

  const change: ChangePlayers = (apply) => {
    changes.current += 1;
    setPlayers(apply);
  };

  return { players, change, refresh };
}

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
      <Eyebrow>Mitspieler</Eyebrow>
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
  onPlayers: ChangePlayers;
  /** Jemand ist nicht mehr dabei; nach dem Start lädt dann alles neu (#7, S19). */
  onRemoved: () => void;
};

/**
 * „Mitspieler“ in den Einstellungen (Issue #37), nur für den Ersteller und bis zum Spielende (V12): Er entfernt mit
 * Rückfrage und lässt unter „Entfernt“ wieder zu. Er selbst fehlt, weil er bei sich nichts tun kann (V9). Was die
 * Datenbank ablehnt (z. B. ohne Netz, G5), ändert die Liste nicht und kommt als Meldung.
 */
export function ManagePlayers({ game, players, onPlayers, onRemoved }: ManageProps) {
  const { message, busy, act } = useAction();
  const listed = players.filter((player) => !player.removed && player.userId !== game.creatorId);
  const removed = players.filter((player) => player.removed);
  if (listed.length + removed.length === 0) return null;

  const without = (current: ListedPlayer[], player: ListedPlayer) => current.filter((other) => other.userId !== player.userId);
  function remove(player: ListedPlayer) {
    if (!window.confirm(confirmRemoveText(player.name))) return;
    void act(async () => {
      const { error, alreadyGone } = await removePlayer(game.id, player.userId);
      // Schon selbst ausgetreten: nur aus der Liste nehmen, nicht unter „Entfernt“ (Prüfung, B2).
      if (alreadyGone) onPlayers((current) => without(current, player));
      else if (!error) onPlayers((current) => [...without(current, player), { ...player, removed: true }]);
      if (game.startedAt !== null && (alreadyGone || !error)) onRemoved();
      return error;
    });
  }
  function readmit(player: ListedPlayer) {
    void act(async () => {
      const error = await readmitPlayer(game.id, player.userId);
      if (!error) onPlayers((current) => without(current, player));
      return error;
    });
  }

  return (
    <>
      <Eyebrow>Mitspieler</Eyebrow>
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
