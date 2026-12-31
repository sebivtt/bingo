import { useRef, useState } from 'react';
import {
  PLAYER_MESSAGES,
  confirmRemoveText,
  leaveGame,
  readmitPlayer,
  removePlayer,
  type ListedPlayer,
} from '../lib/players';
import { Eyebrow } from './Layout';

type Props = {
  gameId: string;
  /** Mitspieler und, nur beim Ersteller, Entfernte, wie zuletzt geladen; ein neuerer Stand ersetzt den gezeigten. */
  initialPlayers: ListedPlayer[];
  userId: string;
  creatorId: string;
  /** Nach dem Start stehen alle Namen in der Rangliste; hier bleibt nur das Verwalten (Issue 132). */
  started: boolean;
  /** Nach dem Spielende kann niemand mehr entfernt werden oder austreten (V12). */
  ended: boolean;
  onLeft: () => void;
  /** Jemand ist nicht mehr dabei; die Rangliste lädt dann neu (#7, S19). */
  onRemoved: () => void;
};

/**
 * Hält die Liste und führt Entfernen, Wieder zulassen und Austreten aus. Was die Datenbank ablehnt (z. B. ohne Netz,
 * G5), ändert die Liste nicht und kommt als Meldung.
 */
function usePlayerActions({ gameId, initialPlayers, onLeft, onRemoved }: Props) {
  const [players, setPlayers] = useState(initialPlayers);
  const [loaded, setLoaded] = useState(initialPlayers);
  if (loaded !== initialPlayers) {
    setLoaded(initialPlayers);
    setPlayers(initialPlayers);
  }
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Ein zweiter Tipp kommt an, bevor der Knopf gesperrt ist; die Sperre greift sofort.
  const inFlight = useRef(false);

  /** Führt eine Änderung aus; `action` liefert die Meldung oder `null`, dann folgt `onSuccess`. */
  async function act(action: () => Promise<string | null>, onSuccess: () => void = () => undefined) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    const error = await action();
    inFlight.current = false;
    setBusy(false);
    if (error) setMessage(error);
    else onSuccess();
  }

  const without = (player: ListedPlayer) => (current: ListedPlayer[]) =>
    current.filter((other) => other.userId !== player.userId);

  return {
    players,
    message,
    busy,
    remove(player: ListedPlayer) {
      if (!window.confirm(confirmRemoveText(player.name))) return;
      void act(async () => {
        const { error, alreadyGone } = await removePlayer(gameId, player.userId);
        if (alreadyGone || !error) onRemoved();
        // Schon selbst ausgetreten: nur aus der Liste nehmen, nicht unter „Entfernt“ (Prüfung, B2).
        if (alreadyGone) setPlayers(without(player));
        else if (!error) setPlayers((current) => [...without(player)(current), { ...player, removed: true }]);
        return error;
      });
    },
    readmit(player: ListedPlayer) {
      void act(
        () => readmitPlayer(gameId, player.userId),
        () => setPlayers(without(player)),
      );
    },
    leave() {
      if (!window.confirm(PLAYER_MESSAGES.confirmLeave)) return;
      void act(() => leaveGame(gameId), onLeft);
    },
  };
}

type ListProps = {
  label: 'Mitspieler' | 'Mitspieler verwalten' | 'Entfernt';
  players: ListedPlayer[];
  /** Knopf je Person, z. B. „Entfernen“; ohne `action` nur die Namen. */
  action?: { text: string; spoken: (name: string) => string; allowed: (player: ListedPlayer) => boolean };
  busy: boolean;
  onAction: (player: ListedPlayer) => void;
};

/** Eine Liste mit Namen und, wo erlaubt, einem Knopf je Person; vorgelesen z. B. „Ben entfernen“. */
function PlayerList({ label, players, action, busy, onAction }: ListProps) {
  return (
    <ul className="player-list" aria-label={label}>
      {players.map((player) => (
        <li key={player.userId}>
          <span className="player-name">{player.name}</span>
          {action?.allowed(player) && (
            <button
              type="button"
              className="outline"
              disabled={busy}
              aria-label={action.spoken(player.name)}
              onClick={() => onAction(player)}
            >
              {action.text}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Wen der Abschnitt zeigt: vor dem Start alle, danach nur dem Ersteller die, bei denen er etwas tun kann. */
function shownPlayers(players: ListedPlayer[], creatorId: string, started: boolean, manage: boolean) {
  const removed = players.filter((player) => player.removed);
  const listed = players.filter((player) => !player.removed && !(started && player.userId === creatorId));
  return { listed, removed, showList: !started || (manage && listed.length + removed.length > 0) };
}

/**
 * Abschnitt „Mitspieler“ (Issue #37): Alle sehen die Anzeigenamen; der Ersteller entfernt mit Rückfrage und lässt unter
 * „Entfernt“ wieder zu, die übrigen treten mit Rückfrage aus. Nach dem Start (Issue 132) stehen die Namen in der
 * Rangliste; dann sieht nur noch der Ersteller den Abschnitt, als „Mitspieler verwalten“ und nur mit denen, bei denen er
 * etwas tun kann. Nach dem Spielende fehlt er ganz.
 */
export function PlayersSection(props: Props) {
  const { userId, creatorId, started, ended } = props;
  const { players, message, busy, remove, readmit, leave } = usePlayerActions(props);
  const manage = userId === creatorId && !ended;
  const { listed, removed, showList } = shownPlayers(players, creatorId, started, manage);
  const label = started ? 'Mitspieler verwalten' : 'Mitspieler';
  const removeAction = {
    text: 'Entfernen',
    spoken: (name: string) => `${name} entfernen`,
    // Der Ersteller kann sich nicht selbst entfernen (V9).
    allowed: (player: ListedPlayer) => player.userId !== creatorId,
  };
  const readmitAction = {
    text: 'Wieder zulassen',
    spoken: (name: string) => `${name} wieder zulassen`,
    allowed: () => true,
  };
  const error = message && (
    <p className="message" role="alert">
      {message}
    </p>
  );
  return (
    <>
      {showList && (
        <>
          <Eyebrow>{label}</Eyebrow>
          <section className="card">
            <PlayerList label={label} players={listed} action={manage ? removeAction : undefined} busy={busy} onAction={remove} />
            {removed.length > 0 && (
              <>
                <h2 className="player-list-heading">Entfernt</h2>
                <PlayerList label="Entfernt" players={removed} action={manage ? readmitAction : undefined} busy={busy} onAction={readmit} />
              </>
            )}
            {error}
          </section>
        </>
      )}
      {!showList && error}
      {userId !== creatorId && !ended && (
        <button type="button" className="danger leave" disabled={busy} onClick={leave}>
          Austreten
        </button>
      )}
    </>
  );
}
