import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { canEnd, isProvisional } from '../lib/bingoRules';
import { onReconnect, reloadOpenPages } from '../lib/connection';
import { canCopy } from '../lib/copyRules';
import { deleteGame, loadGame, onChange, updateGame } from '../lib/games';
import {
  GAME_MESSAGES,
  checkTitle,
  editableParts,
  firstAllowedEndDate,
  gameStatus,
  isEndDateValid,
  type Game,
  type GameSettings,
  type GameStatus,
} from '../lib/gameRules';
import { loadWholeGame, saveGame, type GameParts } from '../lib/lastState';
import { loadPlayers } from '../lib/players';
import { SAVED, loadOrSaved } from '../lib/saved';
import { BoardSection } from './BoardSection';
import { ConfirmationRequests, useOpenRequests } from './ConfirmationRequests';
import { CopiedNotice, CopyGame } from './CopyGame';
import { DeadlineCard, useDeadline } from './Deadline';
import { EndGame } from './EndGame';
import { FeedCard, useFeed } from './FeedSection';
import { GameSettingsFields, type FieldMessage } from './GameSettingsFields';
import { GameTabs, useGameTab, type GameTab } from './GameTabs';
import { InstallCard } from './InstallHints';
import { InviteCard } from './InviteCard';
import { Eyebrow, WorkScreen } from './Layout';
import { OtherBoardScreen, ReloadFailed, type BoardOwner } from './PlaySection';
import { NotificationsSection } from './NotificationsSection';
import { PlayersSection } from './PlayersSection';
import { SaveOwn } from './Saving';
import { RankingCard, ResultCard, useStandings } from './Ranking';

type Props = {
  gameId: string;
  userId: string;
  /** Gerade als Kopie angelegt (#13); dann steht oben der Hinweis dazu. */
  justCopied: boolean;
  /** Die Anfrage aus der Mitteilung, auf die jemand getippt hat (Issue 118). */
  tappedRequest: string | null;
  onBack: () => void;
  onDeleted: () => void;
  onCopied: (gameId: string) => void;
};

/** Das Feld, unter dem eine Meldung zu dieser Änderung steht. */
function fieldOf(change: Partial<GameSettings>): NonNullable<FieldMessage>['field'] {
  if ('title' in change) return 'title';
  if ('endsOn' in change) return 'endsOn';
  return 'settings';
}

/** Prüft eine Änderung vor dem Speichern; liefert die Meldung oder die bereinigte Änderung. */
function validate(change: Partial<GameSettings>): { message: string } | { valid: Partial<GameSettings> } {
  if (change.title !== undefined) {
    const title = checkTitle(change.title);
    return title.ok ? { valid: { title: title.title } } : { message: title.message };
  }
  if (change.endsOn && !isEndDateValid(change.endsOn, new Date())) return { message: GAME_MESSAGES.endDateNotFuture };
  return { valid: change };
}

/**
 * Speichert jede Änderung sofort und nacheinander, damit die zuletzt getippte gilt (Szenario G4). Scheitert das
 * Speichern, bleibt Eingetipptes (Titel, Enddatum) stehen, Schalter und Auswahl springen auf den zuletzt
 * gespeicherten Stand zurück, damit nichts gespeichert aussieht, was es nicht ist.
 */
function useAutoSave(game: Game, onSaved: (game: Game) => void) {
  const [draft, setDraft] = useState<GameSettings>(game);
  const [message, setMessage] = useState<FieldMessage>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // Der zuletzt gespeicherte Stand; `game` aus dem Zeichnen beim Antippen kann älter sein, wenn ein früheres
  // Speichern noch unterwegs war (unabhängige Prüfung V2).
  const saved = useRef(game);
  // Neu geladen, etwa nach einem Funkloch (#40): übernehmen, was hier nicht gerade anders eingegeben ist.
  useEffect(() => {
    const old = saved.current;
    // Was diese Seite selbst gespeichert hat, steht schon da.
    if (old === game) return;
    saved.current = game;
    setDraft((current) => ({ ...current, ...newValues(old, game, current) }));
  }, [game]);

  /** Speichert eine Änderung; das Ergebnis sagt, ob sie geprüft und gespeichert ist. */
  function save(change: Partial<GameSettings>): Promise<boolean> {
    const field = fieldOf(change);
    const checked = validate(change);
    if ('message' in checked) {
      setMessage({ field, text: checked.message });
      return Promise.resolve(false);
    }
    const result = queue.current.then(async () => {
      const { game: stored, error } = await updateGame(game.id, checked.valid);
      if (stored) {
        saved.current = stored;
        onSaved(stored);
        setMessage((current) => (current?.field === field ? null : current));
        return true;
      }
      setMessage({ field, text: error ?? '' });
      if (field === 'settings') setDraft((current) => ({ ...current, ...pick(saved.current, change) }));
      return false;
    });
    queue.current = result;
    return result;
  }

  function change(next: Partial<GameSettings>) {
    setDraft((current) => ({ ...current, ...next }));
    void save(next);
  }

  function titleDone() {
    if (draft.title !== saved.current.title) void save({ title: draft.title });
  }

  /**
   * Wartet, bis alles gespeichert ist, und speichert Titel und Enddatum noch einmal, falls sie vom gespeicherten
   * Stand abweichen: etwa nach einem Funkloch oder wenn das Titelfeld beim Antippen von „Zurück“ nicht verlassen
   * wurde (Prüfung B1, V1). Ein abgelehnter Schalter ist schon zurückgesprungen und hält nichts auf.
   */
  async function saveTyped(): Promise<boolean> {
    await queue.current;
    const results = [
      draft.title !== saved.current.title ? save({ title: draft.title }) : true,
      draft.endsOn !== saved.current.endsOn ? save({ endsOn: draft.endsOn }) : true,
    ];
    return (await Promise.all(results)).every(Boolean);
  }

  return { draft, setDraft, message, setMessage, change, titleDone, saveTyped };
}

/** Werte aus `next` für die Felder, in denen noch der alte Stand steht. */
function newValues(old: Game, next: Game, draft: GameSettings): Partial<GameSettings> {
  const untouched = (Object.keys(draft) as (keyof GameSettings)[]).filter(
    (key) => JSON.stringify(draft[key]) === JSON.stringify(old[key]),
  );
  return Object.fromEntries(untouched.map((key) => [key, next[key]]));
}

/** Die gespeicherten Werte genau der Felder, die eine Änderung betrifft. */
function pick(game: Game, change: Partial<GameSettings>): Partial<GameSettings> {
  return Object.fromEntries(Object.keys(change).map((key) => [key, game[key as keyof GameSettings]]));
}

type SectionsProps = {
  game: Game;
  loaded: GameParts;
  userId: string;
  /** Größe und Freifeld, wie gerade eingestellt, auch wenn noch nicht gespeichert. */
  draft: GameSettings;
  ended: boolean;
  onInviteRenewed: (code: string) => void;
  onLeft: () => void;
  /** Nach „Spiel starten“ und „Spiel beenden“ lädt die Seite neu. */
  onStatusChanged: () => void;
  onShowBoard: (player: BoardOwner) => void;
  /** Zählt hoch, wenn man auf einem fremden Brett etwas geändert hat (#9, S34). */
  otherChanges: number;
  tappedRequest: Props['tappedRequest'];
  /** Nach dem Start: der gewählte Reiter (Issue 132). */
  tab: GameTab;
  onSelectTab: (tab: GameTab) => void;
  /** Einstellungen samt Mitteilungen und Knöpfen; sie stehen ganz unten. */
  children: ReactNode;
};

/**
 * Rangliste, offene Anfragen (#8), Verlauf (#9), Frist der Fotos und Videos (#43) und Mitspieler; `refreshAll` lädt
 * alles neu, auch wenn man auf einem fremden Brett etwas geändert hat. `error` zeigen alle Reiter.
 */
function useSections(game: Game, loaded: GameParts, otherChanges: number) {
  const { standings, error, refresh } = useStandings(game.id, loaded.standings);
  const open = useOpenRequests(game.id, loaded.requests);
  const feed = useFeed(game.id, loaded.feed);
  const deadline = useDeadline(game.id, loaded.lastDay ?? null);
  // Für „Wer war dabei?“ und den Abschnitt „Mitspieler“.
  const [players, setPlayers] = useState(loaded.players);
  const refreshResults = () => {
    void refresh();
    void feed.refresh();
  };
  const refreshAll = () => {
    refreshResults();
    void open.refresh();
    void deadline.refresh();
    // Scheitert das, bleibt der letzte Stand; wer nicht mehr dabei ist, den lehnt die Datenbank ab (V31).
    void loadPlayers(game.id).then((result) => {
      if (!result.error) setPlayers(result.players);
    });
  };
  useEffect(() => {
    if (otherChanges > 0) refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refreshAll ändert sich bei jedem Zeichnen, tut aber immer dasselbe
  }, [otherChanges]);
  const started = game.startedAt !== null;
  useEffect(() => {
    // Nach dem Start lädt das Brett alles mit; davor holt nur dies neue Mitspieler nach einem Funkloch (#40).
    return started ? undefined : onReconnect(refreshAll);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wie oben
  }, [started]);
  const { lastDay } = deadline;
  const failed = error ?? open.error ?? feed.error ?? deadline.error;
  return { standings, open, feed, lastDay, players, refreshResults, refreshAll, error: failed };
}

/**
 * Alles zwischen Titel und Fußzeile. Vor dem Start untereinander: Einladen, Brett, Mitspieler, Einstellungen. Nach dem
 * Start in drei Reitern (Issue 132): „Brett“ mit allem, was man beim Öffnen sehen soll, und darunter dem Verwalten,
 * „Rangliste“ und „Verlauf“.
 */
function GameSections(props: SectionsProps) {
  const { game, loaded, userId, draft, ended, onStatusChanged, onShowBoard, tab, onSelectTab, children } = props;
  const { standings, open, feed, lastDay, players, refreshResults, refreshAll, error } = useSections(game, loaded, props.otherChanges);
  const started = game.startedAt !== null;
  // Das eigene Brett, wie es gerade zu sehen ist; daraus ergibt sich, was es zu sichern gibt (#42).
  const [ownCells, setOwnCells] = useState(loaded.cells);
  // Einladen nur der Ersteller und nur, solange man noch beitreten kann (Issue #36).
  const invite = loaded.inviteCode && !ended && (
    <InviteCard gameId={game.id} code={loaded.inviteCode} title={game.title} onRenewed={props.onInviteRenewed} />
  );
  const board = (
    <>
      {started && <ResultCard game={game} standings={standings} />}
      <DeadlineCard lastDay={lastDay} />
      <ConfirmationRequests requests={open.requests} showGame={false} onDone={refreshResults} tapped={props.tappedRequest} />
      {!started && invite}
      <BoardSection
        game={game}
        initial={{ tasks: loaded.tasks, cells: loaded.cells }}
        userId={userId}
        size={draft.size}
        freeCell={draft.freeCell}
        onStarted={onStatusChanged}
        ranking={{ refresh: refreshAll, error }}
        onCells={setOwnCells}
        witnesses={players.filter((player) => !player.removed && player.userId !== userId)}
      />
      {started && invite}
      <PlayersSection
        gameId={game.id}
        initialPlayers={players}
        userId={userId}
        creatorId={game.creatorId}
        started={started}
        ended={ended}
        onLeft={props.onLeft}
        onRemoved={() => {
          if (started) refreshAll();
        }}
      />
      {children}
    </>
  );
  if (!started) return board;
  // Das Brett zeigt die Meldung selbst; sie soll auch sehen, wer beim Zurückkehren einen anderen Reiter offen hat.
  // „Nochmal versuchen“ lädt in jedem Reiter alles, auch das Brett.
  const failed = error && <ReloadFailed message={error} onRetry={reloadOpenPages} />;
  const ranking = (
    <>
      <RankingCard standings={standings} userId={userId} onShowBoard={onShowBoard} />
      {failed}
    </>
  );
  const history = (
    <>
      <FeedCard page={feed.page} onMore={feed.more}>
        <SaveOwn gameId={game.id} userId={userId} cells={ownCells} />
      </FeedCard>
      {failed}
    </>
  );
  return <GameTabs selected={tab} onSelect={onSelectTab} panels={{ board, ranking, feed: history }} />;
}

type DeleteProps = { game: Game; onDeleted: () => void; onError: (message: string) => void };

/** „Spiel löschen“ mit Rückfrage; nur für den Ersteller und nur vor dem Start. */
function DeleteGame({ game, onDeleted, onError }: DeleteProps) {
  async function remove() {
    if (!window.confirm(`Spiel ‚${game.title}‘ wirklich löschen?`)) return;
    const error = await deleteGame(game.id);
    if (error) onError(error);
    else onDeleted();
  }
  return (
    <button type="button" className="danger" onClick={() => void remove()}>
      Spiel löschen
    </button>
  );
}

type FormProps = { editable: ReturnType<typeof editableParts>; autoSave: ReturnType<typeof useAutoSave> };

/** Abschnitt „Einstellungen“; was `editable` nicht erlaubt, ist gesperrt. */
function SettingsForm({ editable, autoSave }: FormProps) {
  const { draft, setDraft, message, change, titleDone } = autoSave;
  return (
    <>
      <Eyebrow>Einstellungen</Eyebrow>
      <form
        className="card"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          titleDone();
        }}
      >
        <GameSettingsFields
          settings={draft}
          editable={editable}
          message={message}
          onChange={change}
          onTitleInput={(title) => setDraft((current) => ({ ...current, title }))}
          onTitleDone={titleDone}
          minEndDate={firstAllowedEndDate(new Date())}
          showBoardPreview={false}
        />
      </form>
    </>
  );
}

type CardProps = Omit<Props, 'gameId'> & {
  game: Game;
  loaded: GameParts;
  onSaved: (game: Game) => void;
  onInviteRenewed: (code: string) => void;
  onStatusChanged: () => void;
};

/**
 * Titel, Reiter bzw. Brett und Einstellungen eines geladenen Spiels; nur der Ersteller ändert, Mitspieler sehen die
 * Einstellungen gesperrt (Szenario V1) und das Brett vor dem Start nur lesend (#33).
 */
function GameSettingsCard(props: CardProps & Pick<SectionsProps, 'onShowBoard' | 'otherChanges'>) {
  const { game, loaded, userId, onSaved, onInviteRenewed, onStatusChanged, onShowBoard, onBack, onDeleted } = props;
  const now = new Date();
  const editable = editableParts(game, userId, now);
  const ended = gameStatus(game, now) === 'ended';
  const autoSave = useAutoSave(game, onSaved);
  const { draft, setMessage, saveTyped } = autoSave;
  const { tab, selectTab } = useGameTab(ended);

  async function back() {
    if (await saveTyped()) return onBack();
    // Scheitert das Speichern von Titel oder Enddatum, bleibt die Seite stehen; Meldung und Eingetipptes sind bei „Brett“.
    selectTab('board');
  }

  const started = game.startedAt !== null;
  // Bis zum Ende der Nachfrist können noch Bestätigungen und Bingos kommen (Issue 118, G70), danach nichts mehr.
  const notifications = loaded.notifications && (!ended || isProvisional(game, now)) && (
    <NotificationsSection gameId={game.id} userId={userId} settings={loaded.notifications} />
  );

  return (
    <WorkScreen stand={SAVED.game(game.id)}>
      <button type="button" className="back" onClick={() => void back()}>
        Zurück
      </button>
      <h1>{game.title}</h1>
      {props.justCopied && <CopiedNotice game={game} />}
      <InstallCard />
      <GameSections
        game={game}
        loaded={loaded}
        userId={userId}
        draft={draft}
        ended={ended}
        onInviteRenewed={onInviteRenewed}
        onLeft={onDeleted}
        onStatusChanged={onStatusChanged}
        onShowBoard={onShowBoard}
        otherChanges={props.otherChanges}
        tappedRequest={props.tappedRequest}
        tab={tab}
        onSelectTab={selectTab}
      >
        {started && notifications}
        <SettingsForm editable={editable} autoSave={autoSave} />
        {!started && notifications}
        {canCopy(game, userId) && <CopyGame game={game} beforeAsking={saveTyped} onCopied={props.onCopied} />}
        {canEnd(game, userId, now) && <EndGame game={game} onEnded={onStatusChanged} />}
        {editable.delete && (
          <DeleteGame game={game} onDeleted={onDeleted} onError={(text) => setMessage({ field: 'settings', text })} />
        )}
      </GameSections>
    </WorkScreen>
  );
}

/** Die Spielseite und, darüber, „Brett von Ben“ (S7); die Spielseite bleibt darunter erhalten, samt Brett und Eingaben. */
function GameScreen(props: CardProps) {
  const [viewing, setViewing] = useState<BoardOwner | null>(null);
  const [otherChanges, setOtherChanges] = useState(0);
  return (
    <>
      {viewing && (
        <OtherBoardScreen
          game={props.game}
          userId={props.userId}
          player={viewing}
          onChanged={() => setOtherChanges((count) => count + 1)}
          onBack={() => setViewing(null)}
        />
      )}
      <div hidden={viewing !== null}>
        <GameSettingsCard {...props} onShowBoard={setViewing} otherChanges={otherChanges} />
      </div>
    </>
  );
}

type WhileAway = {
  /** Gestartet oder zu Ende. */
  onChanged: () => void;
  /** Sonst: das Spiel, wie es jetzt gespeichert ist, z. B. mit neuem Titel. */
  onStored: (game: Game) => void;
  /** Es gibt das Spiel nicht mehr, oder man darf es nicht mehr sehen. */
  onMissing: () => void;
};

/**
 * Hat jemand das Spiel offen und kehrt in die App zurück, nachdem es gestartet wurde oder zu Ende ist, lädt die Seite
 * neu, damit das eigene Brett (unabhängige Prüfung zu #6, B-4) bzw. das Ende (#7) erscheint; auch wenn nur das Enddatum
 * verstrichen ist (Prüfung zu #7, Befund 2). Sonst halten Brett, Rangliste und Mitspielerliste ihren Stand selbst.
 * Scheitert das Nachsehen ohne Netz, bleibt die Seite, wie sie ist; das nächste Zurückkehren sieht wieder nach. Eine
 * Meldung gäbe es hier nur für etwas, das man gar nicht angetippt hat. Ebenso, wenn nach einem Funkloch das Netz zurück
 * ist (#40): Wer inzwischen entfernt wurde, landet auf „Meine Spiele“ (G35).
 */
function useStatusWhileAway(gameId: string, game: Game | null, actions: WhileAway) {
  // Der Zustand, als die Seite dieses Spiel bekam; mit der Uhr allein ändert er sich hier nicht.
  const shown = useRef<GameStatus | null>(null);
  useEffect(() => {
    shown.current = game && gameStatus(game, new Date());
  }, [game]);

  useEffect(() => {
    let active = true;
    const check = () => {
      // Ein beendetes Spiel ändert seinen Zustand nicht mehr.
      if (document.visibilityState !== 'visible' || !shown.current || shown.current === 'ended') return;
      void loadGame(gameId).then(({ game: stored, error }) => {
        if (!active || error) return;
        if (!stored) actions.onMissing();
        else if (gameStatus(stored, new Date()) !== shown.current) actions.onChanged();
        else actions.onStored(stored);
      });
    };
    document.addEventListener('visibilitychange', check);
    const unsubscribe = onReconnect(check);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', check);
    };
    // actions ändert sich bei jedem Zeichnen, tut aber immer dasselbe.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sonst meldete sich der Baustein bei jedem Zeichnen neu an
  }, [gameId]);
}

/**
 * Speichert das offene Spiel neu, wann immer die Seite etwas Neues zeigt: nach jeder eigenen Änderung, beim Zurückkehren
 * und wenn das Netz zurück ist. Sonst fehlte ohne Netz, was man schon gesehen hat (#40).
 */
function useSaveOnChange(gameId: string, userId: string) {
  useEffect(() => {
    let running = false;
    let again = false;
    const keep = async () => {
      again = running;
      if (running) return;
      running = true;
      await saveGame(gameId, userId, false);
      running = false;
      if (again) void keep();
    };
    const returned = () => {
      if (document.visibilityState === 'visible') void keep();
    };
    document.addEventListener('visibilitychange', returned);
    const unsubscribe = [onChange(() => void keep()), onReconnect(() => void keep())];
    return () => {
      document.removeEventListener('visibilitychange', returned);
      for (const stop of unsubscribe) stop();
    };
  }, [gameId, userId]);
}

/**
 * Lädt alles für die Spielseite, ohne Netz den gespeicherten Stand (#40); `reload` lädt neu, `onMissing` folgt, wenn man
 * das Spiel nicht (mehr) sehen darf.
 */
function useLoadedGame(gameId: string, userId: string, onMissing: () => void) {
  const [game, setGame] = useState<Game | null>(null);
  const [loaded, setLoaded] = useState<GameParts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void loadOrSaved(SAVED.game(gameId), () => loadWholeGame(gameId, userId), ({ data, error: failed, late }) => {
      if (!active) return;
      // Die Seite steht schon da: Sie lädt ihre Teile selbst neu, damit Eingetipptes und offene Fenster bleiben.
      if (late && data) return reloadOpenPages();
      setGame(data?.game ?? null);
      setLoaded(data?.parts ?? null);
      // Ein Spiel, das es nicht (mehr) gibt oder das man nicht sehen darf, führt zurück zu „Meine Spiele“.
      if (!data && !failed) onMissing();
      setError(failed);
    });
    return () => {
      active = false;
    };
    // Nur bei einem anderen Spiel, „Nochmal versuchen“ oder nach Start und Ende neu laden.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onMissing ändert sich bei jedem Zeichnen, lädt aber nichts Neues
  }, [gameId, attempt]);

  const reload = () => setAttempt((count) => count + 1);
  // Steht nur die Meldung da, holt die Seite das Laden nach, sobald das Netz zurück ist (#40, S49).
  const failed = error !== null;
  useEffect(() => (failed ? onReconnect(() => setAttempt((count) => count + 1)) : undefined), [failed]);
  return { game, setGame, loaded, setLoaded, error, reload };
}

/**
 * Ein Spiel (Issues #32, #33, #36, #37, #6, #7, #8, #9): laden, dann Reiter bzw. Brett und Mitspieler, dazu die Einstellungen; ohne Netz
 * Meldung mit „Nochmal versuchen“.
 */
export function GamePage({ gameId, ...props }: Props) {
  const { game, setGame, loaded, setLoaded, error, reload } = useLoadedGame(gameId, props.userId, props.onBack);
  useStatusWhileAway(gameId, game, { onChanged: reload, onStored: setGame, onMissing: props.onBack });
  useSaveOnChange(gameId, props.userId);

  if (game && loaded) {
    return (
      <GameScreen
        // Nach Start (#6) und Ende (#7) neu aufbauen, damit alles mit dem frisch geladenen Stand erscheint.
        key={`${game.id}-${game.startedAt ?? ''}-${game.endedAt ?? ''}`}
        game={game}
        loaded={loaded}
        onSaved={setGame}
        onInviteRenewed={(inviteCode) => setLoaded((current) => current && { ...current, inviteCode })}
        onStatusChanged={reload}
        {...props}
      />
    );
  }
  return (
    <WorkScreen stand={SAVED.game(gameId)}>
      <button type="button" className="back" onClick={props.onBack}>
        Zurück
      </button>
      <div className="card" aria-busy={!error || undefined}>
        {error && (
          <>
            <p className="message" role="alert">
              {error}
            </p>
            <button type="button" onClick={reload}>
              Nochmal versuchen
            </button>
          </>
        )}
      </div>
    </WorkScreen>
  );
}
