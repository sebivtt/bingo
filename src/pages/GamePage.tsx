import { useEffect, useRef, useState } from 'react';
import { onReconnect, reloadOpenPages } from '../lib/connection';
import { afterPendingChanges, lastChange, loadAfterChanges, loadGame, onChange } from '../lib/games';
import { GAME_MESSAGES, editableParts, gameStatus, type Game, type GameSettings, type GameStatus } from '../lib/gameRules';
import { INVITE_MESSAGES } from '../lib/inviteRules';
import { loadWholeGame, saveGame, type GameParts, type WholeGame } from '../lib/lastState';
import { SAVED, loadOrSaved, savedAfter } from '../lib/saved';
import { BoardSection } from './BoardSection';
import { ConfirmationRequests, useOpenRequests } from './ConfirmationRequests';
import { CopiedNotice } from './CopyGame';
import { DeadlineCard, useDeadline } from './Deadline';
import { FeedCard, useFeed } from './FeedSection';
import { SettingsButton, SettingsPage, useAutoSave, useSettingsPage } from './GameSettings';
import { GameTabs, useGameTab, type GameTab } from './GameTabs';
import { InstallCard } from './InstallHints';
import { InviteCard } from './InviteCard';
import { WorkScreen } from './Layout';
import { OtherBoardScreen, ReloadFailed, type BoardOwner } from './PlaySection';
import { PlayersCard, usePlayers } from './PlayersSection';
import { SaveOwn } from './Saving';
import { RankingCard, ResultCard, useStandings } from './Ranking';
import { useStartAtTop } from './useStartAtTop';

type Props = {
  gameId: string;
  userId: string;
  /** Gerade als Kopie angelegt (#13); dann steht oben der Hinweis dazu. */
  justCopied: boolean;
  /** Eingetipptes fiel gerade weg, weil das Spiel vorbei ist (Issue 79); dann steht das oben. */
  foundOver: boolean;
  /** Die Anfrage aus der Mitteilung, auf die jemand getippt hat (Issue 118). */
  tappedRequest: string | null;
  onBack: () => void;
  onDeleted: () => void;
  onCopied: (gameId: string) => void;
};

type SectionsProps = {
  game: Game;
  loaded: GameParts;
  startedSinceLoaded: boolean;
  userId: string;
  /** Größe und Freifeld, wie gerade eingestellt, auch wenn noch nicht gespeichert. */
  draft: GameSettings;
  sections: ReturnType<typeof useSections>;
  onInviteRenewed: (code: string) => void;
  /** Nach „Spiel starten“ lädt die Seite neu. */
  onStatusChanged: () => void;
  onOutdated: CardProps['onOutdated'];
  settingsSaved: number;
  onShowBoard: (player: BoardOwner) => void;
  tappedRequest: Props['tappedRequest'];
  /** Nach dem Start: der gewählte Reiter (Issue 132). */
  tab: GameTab;
  onSelectTab: (tab: GameTab) => void;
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
  const { players, change: changePlayers, refresh: refreshPlayers } = usePlayers(game.id, loaded.players);
  const refreshResults = () => {
    void refresh();
    void feed.refresh();
  };
  const refreshAll = () => {
    refreshResults();
    void open.refresh();
    void deadline.refresh();
    void refreshPlayers();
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
  return { standings, open, feed, lastDay, players, changePlayers, refreshResults, refreshAll, error: failed };
}

/**
 * Alles zwischen Titel und Fußzeile. Vor dem Start untereinander: Einladen, Brett, Mitspieler. Nach dem Start in drei
 * Reitern (Issue 132): „Brett“ mit allem, was man beim Öffnen sehen soll, „Rangliste“ und „Verlauf“. Verwaltet wird nur in
 * den Einstellungen (Issue 133).
 */
function GameSections(props: SectionsProps) {
  const { game, loaded, userId, draft, onStatusChanged, onShowBoard, tab, onSelectTab } = props;
  const { standings, open, feed, lastDay, players, refreshResults, refreshAll, error } = props.sections;
  const started = game.startedAt !== null;
  // Das eigene Brett, wie es gerade zu sehen ist; daraus ergibt sich, was es zu sichern gibt (#42).
  const [ownCells, setOwnCells] = useState(loaded.cells);
  const board = (
    <>
      {started && <ResultCard game={game} standings={standings} />}
      <DeadlineCard lastDay={lastDay} />
      <ConfirmationRequests requests={open.requests} inGame onDone={refreshResults} tapped={props.tappedRequest} />
      {/* Den Code bekommt nur der Ersteller (Issue #36). */}
      {!started && loaded.inviteCode && (
        <InviteCard gameId={game.id} code={loaded.inviteCode} title={game.title} onRenewed={props.onInviteRenewed} />
      )}
      <BoardSection
        game={game}
        initial={{ tasks: loaded.tasks, cells: loaded.cells }}
        startedSinceLoaded={props.startedSinceLoaded}
        userId={userId}
        size={draft.size}
        freeCell={draft.freeCell}
        onStarted={onStatusChanged}
        onOutdated={props.onOutdated}
        settingsSaved={props.settingsSaved}
        ranking={{ refresh: refreshAll, error }}
        onCells={setOwnCells}
        witnesses={players.filter((player) => !player.removed && player.userId !== userId)}
      />
      {!started && <PlayersCard players={players} />}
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

/**
 * Was sich inzwischen anderswo geändert hat, bis man das Spiel verlässt: Es ist vorbei, und Eingetipptes fiel weg (Issue
 * 79, S123), oder eine Änderung am Brett kam erst nach dem Start (Issue 80). Rollt nach oben, weil man vorher weiter unten
 * getippt haben kann.
 */
function Notice({ text }: { text: string }) {
  useStartAtTop();
  return (
    <section className="card notice">
      <p role="status">{text}</p>
    </section>
  );
}

type CardProps = Omit<Props, 'gameId' | 'foundOver'> & {
  /** Steht oben auf der Spielseite (`Notice`). */
  notice: string | null;
  game: Game;
  loaded: GameParts;
  /**
   * Das Spiel wurde auf einem anderen Gerät gestartet, und das kam erst mit der Antwort auf eine hier gespeicherte
   * Einstellung an: `loaded` ist noch von vor dem Start (Issue 156).
   */
  startedSinceLoaded: boolean;
  onSaved: (game: Game) => void;
  onInviteRenewed: (code: string) => void;
  onStatusChanged: () => void;
  /** Die Seite zeigt einen veralteten Stand: oben sagen, was los ist, und neu laden, sobald kein Fenster mehr offen ist. */
  onOutdated: (message: string, dialogOpen: boolean) => void;
};

/** Ganz oben im Spiel: „Zurück“ und das Zahnrad. */
function PageNav({ onBack, onSettings }: { onBack: () => void; onSettings: () => void }) {
  return (
    <div className="page-nav">
      <button type="button" className="neutral back" onClick={onBack}>
        Zurück
      </button>
      <SettingsButton onClick={onSettings} />
    </div>
  );
}

/**
 * Ein geladenes Spiel: Titel, Reiter bzw. Brett, und hinter dem Zahnrad die Einstellungen (Issue 133). Beide Seiten bleiben
 * aufgebaut, nur eine ist zu sehen: So läuft Hochladen weiter, und das Brett folgt der eingestellten Größe (S103, G97).
 */
function GameContent(props: CardProps & Pick<SectionsProps, 'onShowBoard'> & { otherChanges: number }) {
  const { game, loaded, userId, onInviteRenewed, onStatusChanged } = props;
  const now = new Date();
  const ended = gameStatus(game, now) === 'ended';
  const autoSave = useAutoSave(game, props.onSaved);
  const { tab, selectTab } = useGameTab(ended);
  const sections = useSections(game, loaded, props.otherChanges);
  const settings = useSettingsPage(game.id, autoSave, {
    onFoundOver: () => props.onOutdated(INVITE_MESSAGES.ended, false),
    onFoundGone: props.onDeleted,
  });
  return (
    <WorkScreen stand={SAVED.game(game.id)}>
      <div hidden={settings.isOpen}>
        <PageNav onBack={props.onBack} onSettings={settings.open} />
        <h1>{game.title}</h1>
        {props.notice && <Notice text={props.notice} />}
        {props.justCopied && <CopiedNotice game={game} />}
        <InstallCard />
        <GameSections
          game={game}
          loaded={loaded}
          startedSinceLoaded={props.startedSinceLoaded}
          userId={userId}
          draft={autoSave.draft}
          sections={sections}
          onInviteRenewed={onInviteRenewed}
          onStatusChanged={onStatusChanged}
          onOutdated={props.onOutdated}
          settingsSaved={autoSave.savedCount}
          onShowBoard={props.onShowBoard}
          tappedRequest={props.tappedRequest}
          tab={tab}
          onSelectTab={selectTab}
        />
      </div>
      <div hidden={!settings.isOpen}>
        <SettingsPage
          game={game}
          loaded={loaded}
          userId={userId}
          ended={ended}
          editable={editableParts(game, userId, now)}
          autoSave={autoSave}
          saving={settings.saving}
          onSave={settings.save}
          players={sections.players}
          onPlayers={sections.changePlayers}
          onRemoved={sections.refreshAll}
          onInviteRenewed={onInviteRenewed}
          onEnded={onStatusChanged}
          onGone={props.onDeleted}
          onCopied={props.onCopied}
          onBack={settings.close}
        />
      </div>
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
        <GameContent {...props} onShowBoard={setViewing} otherChanges={otherChanges} />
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
    // Wie oft hier inzwischen etwas gespeichert wurde. Ein Stand, der vorher gelesen wurde, setzte es sonst zurück (Issue 82).
    let changes = 0;
    const check = () => {
      // Ein beendetes Spiel ändert seinen Zustand nicht mehr.
      if (document.visibilityState !== 'visible' || !shown.current || shown.current === 'ended') return;
      const before = changes;
      void loadGame(gameId).then(({ game: stored, error }) => {
        if (!active || error) return;
        if (changes !== before) return check();
        if (!stored) actions.onMissing();
        else if (gameStatus(stored, new Date()) !== shown.current) actions.onChanged();
        else actions.onStored(stored);
      });
    };
    document.addEventListener('visibilitychange', check);
    const unsubscribe = [onReconnect(check), onChange(() => (changes += 1))];
    return () => {
      active = false;
      for (const stop of unsubscribe) stop();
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
 * das Spiel nicht (mehr) sehen darf. Steht das Spiel schon da, etwa nach „Spiel starten“, ersetzt es kein Stand von vor
 * einer eigenen Änderung (Issue 166).
 */
function useLoadedGame(gameId: string, userId: string, onMissing: () => void) {
  const [game, setGame] = useState<Game | null>(null);
  const [loaded, setLoaded] = useState<GameParts | null>(null);
  // Das Spiel, zu dem `loaded` gehört; `game` kann durch eine gespeicherte Einstellung schon neuer sein (Issue 156).
  const [loadedFor, setLoadedFor] = useState<Game | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const shown = useRef(false);
  useEffect(() => {
    shown.current = game !== null;
  }, [game]);

  function show(whole: WholeGame | null, failed: string | null) {
    setGame(whole?.game ?? null);
    setLoaded(whole?.parts ?? null);
    setLoadedFor(whole?.game ?? null);
    // Ein Spiel, das es nicht (mehr) gibt oder das man nicht sehen darf, führt zurück zu „Meine Spiele“.
    if (!whole && !failed) onMissing();
    setError(failed);
  }

  useEffect(() => {
    let active = true;
    const reloading = shown.current;
    const loadAll = () => loadWholeGame(gameId, userId);
    const load = reloading ? () => loadAfterChanges(loadAll) : loadAll;
    let savedShown = false;
    void loadOrSaved(SAVED.game(gameId), load, ({ data, error: failed, old, late }) => {
      if (!active) return;
      // Ein gespeicherter Stand von vor der letzten Änderung ersetzt das offene Spiel nicht. Die Anzeige bleibt dann, bis die
      // Antwort doch noch kommt oder die Seite beim nächsten Netz selbst nachsieht (`useStatusWhileAway`).
      if (old && reloading && !savedAfter(SAVED.game(gameId), lastChange())) return;
      // Zu sehen ist schon der gespeicherte Stand: Die Seite lädt ihre Teile selbst neu, damit Eingetipptes und offene
      // Fenster bleiben.
      if (late && data && savedShown) return reloadOpenPages();
      savedShown = old;
      show(data, failed);
      // Ist noch eine Änderung unterwegs, kommt ihre Antwort auf der alten Seite an. Warten hieße, dass eine hängende
      // Antwort das laufende Spiel aufhält; stattdessen laden die Teile der neuen Seite nach, sobald sie gelungen ist.
      if (reloading) afterPendingChanges(() => active && reloadOpenPages());
    });
    return () => {
      active = false;
    };
    // Nur bei einem anderen Spiel, „Nochmal versuchen“ oder nach Start und Ende neu laden.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- show ändert sich bei jedem Zeichnen, tut aber immer dasselbe
  }, [gameId, attempt]);

  const reload = () => setAttempt((count) => count + 1);
  // Steht nur die Meldung da, holt die Seite das Laden nach, sobald das Netz zurück ist (#40, S49).
  const failed = error !== null;
  useEffect(() => (failed ? onReconnect(() => setAttempt((count) => count + 1)) : undefined), [failed]);
  return { game, setGame, loaded, setLoaded, loadedFor, error, reload };
}

/**
 * Ein Spiel (Issues #32, #33, #36, #37, #6, #7, #8, #9): laden, dann Reiter bzw. Brett und Mitspieler, hinter dem Zahnrad die Einstellungen; ohne Netz
 * Meldung mit „Nochmal versuchen“.
 */
export function GamePage({ gameId, ...props }: Props) {
  // Hier oben, weil sich die Spielseite nach Start und Ende neu aufbaut.
  const [notice, setNotice] = useState<string | null>(props.foundOver ? INVITE_MESSAGES.ended : null);
  const { game, setGame, loaded, setLoaded, loadedFor, error, reload } = useLoadedGame(gameId, props.userId, props.onBack);
  // Solange ein Fenster mit Meldung und Eingetipptem offen ist, baut auch das Zurückkehren in die App nichts neu auf (Issue 80).
  const dialogOpen = useRef(false);
  const reloadUnlessOpen = () => {
    if (!dialogOpen.current) reload();
  };
  // Als Ref, weil eine späte Ablehnung noch vom Brett vor dem Start kommen kann; das kennt nur den Stand von damals.
  const started = useRef(false);
  useEffect(() => {
    started.current = Boolean(game?.startedAt);
  }, [game]);
  useStatusWhileAway(gameId, game, { onChanged: reloadUnlessOpen, onStored: setGame, onMissing: props.onBack });
  useSaveOnChange(gameId, props.userId);

  if (game && loaded && loadedFor) {
    return (
      <GameScreen
        // Nach Start (#6) und Ende (#7) neu aufbauen, damit alles mit dem frisch geladenen Stand erscheint. Nicht schon nach
        // einer gespeicherten Einstellung: Sonst gingen die Einstellungen zu, während man noch tippt (Issue 156).
        key={`${loadedFor.id}-${loadedFor.startedAt ?? ''}-${loadedFor.endedAt ?? ''}`}
        game={game}
        loaded={loaded}
        startedSinceLoaded={game.startedAt !== loadedFor.startedAt}
        onSaved={setGame}
        onInviteRenewed={(inviteCode) => setLoaded((current) => current && { ...current, inviteCode })}
        onStatusChanged={reload}
        onOutdated={(message, isOpen) => {
          setNotice(message);
          dialogOpen.current = isOpen;
          // Weiß die Seite schon vom Start, genügt die Meldung; ein Neuaufbau schlösse offene Einstellungen (Issue 156).
          if (message !== GAME_MESSAGES.alreadyStarted || !started.current) reloadUnlessOpen();
        }}
        {...props}
        notice={notice}
      />
    );
  }
  return (
    <WorkScreen stand={SAVED.game(gameId)}>
      <button type="button" className="neutral back" onClick={props.onBack}>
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
