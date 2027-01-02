import { useEffect, useState, useSyncExternalStore } from 'react';
import { editableParts, gameStatus, type Game, type GameSettings } from '../lib/gameRules';
import { gameStore, type GameStore, type GameView } from '../lib/gameStore';
import { INVITE_MESSAGES } from '../lib/inviteRules';
import type { GameParts } from '../lib/lastState';
import { SAVED } from '../lib/saved';
import { BoardSection } from './BoardSection';
import { ConfirmationRequests } from './ConfirmationRequests';
import { CopiedNotice } from './CopyGame';
import { DeadlineCard } from './Deadline';
import { FeedCard } from './FeedSection';
import { SettingsButton, SettingsPage, useAutoSave, useSettingsPage } from './GameSettings';
import { GameTabs, useGameTab, type GameTab } from './GameTabs';
import { InstallCard } from './InstallHints';
import { InviteCard } from './InviteCard';
import { WorkScreen } from './Layout';
import { OtherBoardScreen, ReloadFailed, type BoardOwner } from './PlaySection';
import { PlayersCard } from './PlayersSection';
import { RankingCard, ResultCard } from './Ranking';
import { SaveOwn } from './Saving';
import { useTitleFocus } from './useReturnFocus';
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

/** Ein geladenes Spiel, wie es alle Teile der Seite zeigen; sie halten nichts davon selbst (Issue 185). */
type Shown = { game: Game; parts: GameParts; store: GameStore };

type SectionsProps = Shown & {
  /** Siehe `GameView.partsOutdated`. */
  partsOutdated: boolean;
  error: string | null;
  userId: string;
  /** Größe und Freifeld, wie gerade eingestellt, auch wenn noch nicht gespeichert. */
  draft: GameSettings;
  onOutdated: CardProps['onOutdated'];
  settingsSaved: number;
  onShowBoard: (player: BoardOwner) => void;
  tappedRequest: Props['tappedRequest'];
  /** Nach dem Start: der gewählte Reiter (Issue 132). */
  tab: GameTab;
  onSelectTab: (tab: GameTab) => void;
};

/**
 * Alles zwischen Titel und Fußzeile. Vor dem Start untereinander: Einladen, Brett, Mitspieler. Nach dem Start in drei
 * Reitern (Issue 132): „Brett“ mit allem, was man beim Öffnen sehen soll, „Rangliste“ und „Verlauf“. Verwaltet wird nur in
 * den Einstellungen (Issue 133).
 */
function GameSections(props: SectionsProps) {
  const { game, parts, store, error, userId, draft, onShowBoard, tab, onSelectTab } = props;
  const started = game.startedAt !== null;
  const board = (
    <>
      {started && <ResultCard game={game} standings={parts.standings} />}
      <DeadlineCard lastDay={parts.lastDay ?? null} />
      <ConfirmationRequests requests={parts.requests} inGame tapped={props.tappedRequest} />
      {/* Den Code bekommt nur der Ersteller (Issue #36). */}
      {!started && parts.inviteCode && <InviteCard game={game} code={parts.inviteCode} store={store} />}
      <BoardSection
        game={game}
        parts={parts}
        partsOutdated={props.partsOutdated}
        store={store}
        error={error}
        userId={userId}
        size={draft.size}
        freeCell={draft.freeCell}
        onOutdated={props.onOutdated}
        settingsSaved={props.settingsSaved}
      />
      {!started && <PlayersCard players={parts.players} />}
    </>
  );
  if (!started) return board;
  // Das Brett zeigt die Meldung selbst; sie soll auch sehen, wer beim Zurückkehren einen anderen Reiter offen hat.
  const failed = error && <ReloadFailed message={error} onRetry={() => void store.load()} />;
  const ranking = (
    <>
      <RankingCard standings={parts.standings} userId={userId} onShowBoard={onShowBoard} />
      {failed}
    </>
  );
  const history = (
    <>
      <FeedCard page={parts.feed} onMore={store.moreFeed}>
        <SaveOwn cells={parts.cells} onRefresh={store.load} />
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

/**
 * Oben im Spiel: woran eine Änderung scheiterte, die man gleich nach „Spiel starten“ angetippt hat (Issue 177). Bleibt, bis
 * die nächste gelingt oder man das Spiel verlässt.
 */
function LateFailure({ text }: { text: string }) {
  useStartAtTop();
  return (
    <section className="card notice">
      <p className="message" role="alert">
        {text}
      </p>
    </section>
  );
}

type CardProps = Omit<Props, 'gameId' | 'foundOver'> &
  Shown &
  Pick<GameView, 'partsOutdated' | 'error' | 'lateFailure'> & {
    /** Steht oben auf der Spielseite (`Notice`). */
    notice: string | null;
    /** Die Seite hat sich nach Start oder Ende gerade neu aufgebaut. */
    rebuilt: boolean;
    /** Eine Änderung kam zu spät, weil das Spiel inzwischen gestartet oder vorbei ist: oben sagen, was los ist (Issue 80). */
    onOutdated: (message: string) => void;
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
function GameContent(props: CardProps & Pick<SectionsProps, 'onShowBoard'>) {
  const { game, parts, store, userId } = props;
  const now = new Date();
  const ended = gameStatus(game, now) === 'ended';
  const autoSave = useAutoSave(game, store);
  const { tab, selectTab } = useGameTab(ended);
  const settings = useSettingsPage(game, userId, autoSave, {
    onFoundOver: () => {
      props.onOutdated(INVITE_MESSAGES.ended);
      void store.load();
    },
    onFoundGone: props.onDeleted,
  });
  return (
    <WorkScreen stand={SAVED.game(game.id)}>
      <div hidden={settings.isOpen}>
        <PageNav onBack={props.onBack} onSettings={settings.open} />
        <h1 {...useTitleFocus(props.rebuilt)}>{game.title}</h1>
        {props.lateFailure && <LateFailure text={props.lateFailure} />}
        {props.notice && <Notice text={props.notice} />}
        {props.justCopied && <CopiedNotice game={game} />}
        <InstallCard />
        <GameSections
          game={game}
          parts={parts}
          partsOutdated={props.partsOutdated}
          store={store}
          error={props.error}
          userId={userId}
          draft={autoSave.draft}
          onOutdated={props.onOutdated}
          settingsSaved={autoSave.savedCount}
          onShowBoard={props.onShowBoard}
          tappedRequest={props.tappedRequest}
          tab={tab}
          onSelectTab={(next) => {
            // Der Reiter steht sofort da und ändert sich, sobald die Antwort da ist (S172).
            selectTab(next);
            void store.load();
          }}
        />
      </div>
      <div hidden={!settings.isOpen}>
        <SettingsPage
          game={game}
          parts={parts}
          store={store}
          userId={userId}
          ended={ended}
          editable={editableParts(game, userId, now)}
          autoSave={autoSave}
          saving={settings.saving}
          onSave={settings.save}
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
  return (
    <>
      {viewing && <OtherBoardScreen game={props.game} userId={props.userId} player={viewing} onBack={() => setViewing(null)} />}
      <div hidden={viewing !== null}>
        <GameContent {...props} onShowBoard={setViewing} />
      </div>
    </>
  );
}

/** Öffnet den Stand dieses Spiels (`gameStore`), solange die Seite da ist; `onGone` folgt, wenn es das Spiel nicht mehr gibt. */
function useGameStore(gameId: string, userId: string, onGone: () => void) {
  const [store] = useState(() => gameStore(gameId, userId));
  const view = useSyncExternalStore(store.watch, store.get);
  useEffect(() => store.open(), [store]);
  const { isGone } = view;
  useEffect(() => {
    if (isGone) onGone();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onGone ändert sich bei jedem Zeichnen, tut aber immer dasselbe
  }, [isGone]);
  return { store, ...view };
}

/**
 * Ein Spiel (Issues #32, #33, #36, #37, #6, #7, #8, #9): laden, dann Reiter bzw. Brett und Mitspieler, hinter dem Zahnrad die Einstellungen; ohne Netz
 * Meldung mit „Nochmal versuchen“. Ein anderes Spiel braucht eine neue Seite (`key` in App.tsx).
 */
export function GamePage({ gameId, ...props }: Props) {
  // Hier oben, weil sich die Spielseite nach Start und Ende neu aufbaut.
  const [notice, setNotice] = useState<string | null>(props.foundOver ? INVITE_MESSAGES.ended : null);
  const { store, game, parts, screen, error, ...view } = useGameStore(gameId, props.userId, props.onBack);

  if (game && parts) {
    return (
      <GameScreen
        // Nach Start (#6) und Ende (#7) neu aufbauen, damit alles mit dem frisch geladenen Stand erscheint und die
        // Einstellungen zugehen.
        key={screen}
        rebuilt={screen > 0}
        game={game}
        parts={parts}
        store={store}
        partsOutdated={view.partsOutdated}
        error={error}
        lateFailure={view.lateFailure}
        {...props}
        notice={notice}
        onOutdated={setNotice}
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
            <button type="button" onClick={store.reload}>
              Nochmal versuchen
            </button>
          </>
        )}
      </div>
    </WorkScreen>
  );
}
