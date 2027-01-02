import { useEffect, useRef, useState, type ComponentProps, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { fullLines } from '../lib/bingoRules';
import { cellNumber, isFreeCell, needsKeyword, spokenKeywordCell, taskAt, type Cell, type Task } from '../lib/boardRules';
import { uncheckCell } from '../lib/boards';
import { withdrawRequest } from '../lib/confirmations';
import { onReconnect } from '../lib/connection';
import { gameStatus, type Game } from '../lib/gameRules';
import type { GameStore } from '../lib/gameStore';
import { loadPlayState, type GameParts, type PlayState } from '../lib/lastState';
import { loadOrder, outcomeOf } from '../lib/loadOrder';
import { GAME_RULE, PLAY_MESSAGES, doneLabel, hasBegun, isWaiting, placeOnBoard, signsHint, type BoardCell } from '../lib/playRules';
import { useQueue } from '../lib/queue';
import { SAVED, loadOrSaved } from '../lib/saved';
import { withFields } from '../lib/sent';
import { REQUEST_WAITS, withWaiting, type EntryKind } from '../lib/waitingRules';
import { useOpenCell } from './BoardSection';
import { CellDialog } from './CellDialog';
import { CellText, TaskText } from './CellText';
import type { ConfirmationActions, Witness } from './ConfirmationCard';
import { WorkScreen } from './Layout';
import { LoadStatus, LoadingCard } from './Loading';
import { PlayCard, type CardMode } from './PlayCard';
import { ProofIcons } from './ProofIcons';
import { usePhotos } from './usePhotos';
import { useSubmit, type Submit } from './useSubmit';
import { CloudSign } from './Waiting';

/**
 * Hält Aufgaben und Brett eines anderen Mitspielers (S7), ohne Netz den gespeicherten Stand (#40). Lädt beim Öffnen, beim
 * Zurückkehren in die App und nach einem Funkloch. Das eigene Brett liest dagegen aus dem gemeinsamen Stand (Issue 185).
 * `retry` ist „Nochmal versuchen“, `reload` sieht ohne Anzeige nach.
 */
function useOtherBoard(gameId: string, ownerId: string) {
  const [state, setState] = useState<PlayState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const load = useRef<(byTap: boolean) => void>(() => undefined);

  useEffect(() => {
    let active = true;
    const order = loadOrder();
    load.current = (byTap) => {
      const from = order.begin(byTap);
      void loadOrSaved(SAVED.board(gameId, ownerId), () => loadPlayState(gameId, ownerId), (loaded) => {
        if (!active || !order.counts(from, outcomeOf(loaded))) return;
        setError(loaded.error);
        // Auch mit der Antwort auf einen anderen Versuch: Was man sehen wollte, steht dann da.
        setRetrying(false);
        if (loaded.data) setState(loaded.data);
      });
    };
    const reload = () => {
      if (document.visibilityState === 'visible') load.current(false);
    };
    reload();
    document.addEventListener('visibilitychange', reload);
    const unsubscribe = onReconnect(reload);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', reload);
    };
  }, [gameId, ownerId]);

  const change = (apply: (state: PlayState) => PlayState) => setState((current) => current && apply(current));
  const retry = () => {
    setError(null);
    setRetrying(true);
    setAttempt((count) => count + 1);
    load.current(true);
  };
  return { state, change, status: { loading: retrying, message: error, attempt, onRetry: retry }, reload: () => load.current(false) };
}

type CellProps = {
  cell: Cell;
  size: number;
  task: Task | undefined;
  free: boolean;
  checked: boolean;
  /** Wartet auf eine Bestätigung (#8). */
  waiting: boolean;
  /** Was hier auf Netz wartet (#41); `null`, wenn nichts. */
  queued: EntryKind | null;
  /** Teil einer vollen Reihe (#7). */
  bingo: boolean;
  /** Ob kurze Aufgaben in größerer Schrift stehen: nur auf dem eigenen Brett (Issue 186). */
  own: boolean;
  onTap: () => void;
};

/** Aussehen eines Felds: Freifeld, erledigt oder offen; in einer vollen Reihe dazu der Rahmen (#7). */
function cellLook(free: boolean, checked: boolean, bingo: boolean): string {
  const look = free ? 'cell free' : checked ? 'cell done' : 'cell';
  return bingo ? `${look} bingo` : look;
}

type Spoken = { done: boolean; waiting: boolean; queued: EntryKind | null; bingo: boolean };

/** Was die Vorlesefunktion hinter der Aufgabe sagt, z. B. „, erledigt, Bingo“ oder „, erledigt, wartet auf Netz“ (#41). */
function spokenState({ done, waiting, queued, bingo }: Spoken): string {
  const net = queued === 'request' ? `, ${REQUEST_WAITS}` : ', wartet auf Netz';
  return [done ? ', erledigt' : '', queued ? net : waiting ? ', wartet auf Bestätigung' : '', bingo ? ', Bingo' : ''].join('');
}

/** Unten im Feld „wartet“ (#8), oben rechts die Wolke (#41) oder die Zeichen für den Nachweis. */
function CellSigns({ task, waiting, queued }: Pick<CellProps, 'task' | 'waiting' | 'queued'>) {
  return (
    <>
      {queued && <CloudSign />}
      {/* „wartet“ statt des Zeichens für die Bestätigung: Bei 7×7 ist für beides neben dem Text kein Platz. */}
      {(waiting || queued === 'request') && (
        <span className="cell-waiting" aria-hidden="true">
          wartet
        </span>
      )}
      {!waiting && !queued && task && <ProofIcons types={task.proofTypes} />}
    </>
  );
}

/** Zeigt das Feld nur das Stichwort, hört man trotzdem die ganze Aufgabe (Issue 87, D10); den Nachweis nur, wenn seine Zeichen da sind. */
function spokenWhole({ cell, size, task, waiting, queued }: CellProps, state: string): string | undefined {
  if (!task || !needsKeyword(size)) return undefined;
  return spokenKeywordCell(cellNumber(cell, size), task.text, state, waiting || queued ? [] : task.proofTypes);
}

/** Der Text eines Felds; kurze Aufgaben wachsen nur auf dem eigenen Brett (Issue 186). */
function PlayText({ size, task, free, own }: Pick<CellProps, 'size' | 'task' | 'free' | 'own'>) {
  if (free) return <CellText text="Frei" grows={own && !needsKeyword(size)} />;
  return task && <TaskText task={task} size={size} grows={own} />;
}

/**
 * Ein Feld nach dem Start; vorgelesen z. B. „Feld 7: Glühwein getrunken, erledigt“, in einer vollen Reihe dazu
 * „Bingo“, vor einer Bestätigung „wartet auf Bestätigung“. Das Freifeld ist immer erledigt und lässt sich antippen, damit die Karte sagt, warum (G9).
 */
function PlayCell(props: CellProps) {
  const { cell, size, task, free, checked, waiting, queued, bingo, onTap } = props;
  const spoken = spokenState({ done: free || checked, waiting, queued, bingo });
  return (
    <button
      type="button"
      data-cell
      className={cellLook(free, checked, bingo)}
      disabled={!free && !task}
      aria-label={spokenWhole(props, spoken)}
      onClick={onTap}
    >
      <span className="visually-hidden">{`Feld ${cellNumber(cell, size)}: ${task || free ? '' : 'leer'}`}</span>
      <PlayText {...props} />
      {spoken && <span className="visually-hidden">{spoken}</span>}
      {checked && (
        <span className="cell-check" aria-hidden="true">
          ✓
        </span>
      )}
      <CellSigns task={task} waiting={waiting} queued={queued} />
    </button>
  );
}

type GridProps = {
  /** Für den Fokus nach dem Schließen eines Fensters (`useReturnFocus`). */
  ref: Ref<HTMLDivElement>;
  game: Game;
  placed: Task[];
  cells: BoardCell[];
  own: boolean;
  onTap: (cell: Cell) => void;
};

/**
 * Das Brett nach dem Start: je Feld Aufgabe (bei 6×6 und 7×7 das Stichwort), Nachweis und, wenn erledigt, ein Haken;
 * volle Reihen sind hervorgehoben (#7).
 */
function PlayGrid({ ref, game, placed, cells, own, onTap }: GridProps) {
  const { size, freeCell } = game;
  const inLine = fullLines(cells, size, freeCell).flat();
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label="Brett"
      className="board"
      data-testid="brett"
      data-size={size}
      style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: size * size }, (_, index) => {
        const cell = { row: Math.floor(index / size), column: index % size };
        const task = taskAt(placed, cell);
        const state = cells.find((entry) => entry.taskId === task?.id);
        return (
          <PlayCell
            key={index}
            cell={cell}
            size={size}
            task={task}
            free={isFreeCell(cell, size, freeCell)}
            checked={state !== undefined && state.checkedAt !== null}
            waiting={isWaiting(state)}
            queued={state?.waiting?.kind ?? null}
            bingo={inLine.some((entry) => entry.row === cell.row && entry.column === cell.column)}
            own={own}
            onTap={() => onTap(cell)}
          />
        );
      })}
    </div>
  );
}

type BoardProps = {
  game: Game;
  ownerId: string;
  /** Wer zusieht; nur auf dem eigenen Brett lässt sich abhaken (V16). */
  userId: string;
  state: PlayState;
  /** Trägt eine angenommene Änderung nach. */
  setState: (change: (state: PlayState) => PlayState) => void;
  /** Wen man bei „Wer war dabei?“ nennen kann (#8); nur auf dem eigenen Brett. */
  witnesses?: Witness[];
  /** Fremdes Brett: wie die Person heißt (#9, S34). */
  ownerName?: string;
  /**
   * Fremdes Brett: Der Stand hier ist veraltet, neu laden. Das eigene lädt nach jeder Ablehnung von selbst (`gameStore`), z. B.
   * weil Carla inzwischen bestätigt hat (#8, G16).
   */
  onStale?: () => void;
  /** Eigenes Brett: Meldungen, die einen Neuaufbau der Seite überstehen sollen, etwa wenn das Spiel inzwischen vorbei ist. */
  onFailedLate?: (message: string) => void;
};

const hasEnded = (game: Game) => gameStatus(game, new Date()) === 'ended';

/** Was die Karte erlaubt: fremdes Brett nur lesen (V16), eigenes nach dem Ende nichts mehr (V15), sonst spielen. */
function cardModeOf(game: Game, ownerId: string, userId: string): CardMode {
  if (ownerId !== userId) return 'other';
  return hasEnded(game) ? 'ended' : 'play';
}

/**
 * „Erledigt“ und „Doch nicht erledigt“: erst speichern oder auf Netz warten lassen (#41), dann die Karte schließen; sonst
 * bleibt sie mit der Meldung offen und nichts ändert sich (G7). Zurücknehmen geht nur mit Netz. `changed` übernimmt den
 * neuen Stand, auch nach dem Löschen eines Fotos (#9). Gilt inzwischen etwas anderes, lädt das Brett neu.
 */
function useCheck({ setState }: BoardProps, task: Task | undefined, send: Submit, close: () => void) {
  const changed = (change: (cells: BoardCell[]) => BoardCell[]) => {
    setState((current) => ({ ...current, cells: change(current.cells) }));
  };
  const check = async (): Promise<string | null> => {
    if (!task) return null;
    const result = await send({ task, kind: 'check' });
    // Auf dem zweiten Handy schon abgehakt (#41): Genau das wollte man.
    if ('error' in result && result.error !== PLAY_MESSAGES.alreadyDone) return result.error;
    close();
    return null;
  };
  const uncheck = async (): Promise<string | null> => {
    if (!task) return null;
    const { error } = await uncheckCell(task.id);
    if (error) return error;
    // Mit dem Haken geht auch die Bestätigung weg (#8, S25).
    changed((cells) => withFields(cells, task.id, { checkedAt: null, confirmation: null }));
    close();
    return null;
  };
  return { check, uncheck, changed };
}

/**
 * „Um Bestätigung bitten“ und „Anfrage zurückziehen“ (#8): wie beim Abhaken erst speichern oder, bei einer neuen Anfrage,
 * auf Netz warten lassen (#41, S54), dann die Karte schließen. Gilt inzwischen etwas anderes, bleibt sie mit der Meldung
 * offen, und das Brett lädt neu (G16).
 */
function useConfirming(props: BoardProps, task: Task | undefined, own: BoardCell | undefined, send: Submit, close: () => void): ConfirmationActions {
  const { witnesses = [], setState } = props;
  return {
    witnesses,
    onAsk: async (witnessId) => {
      if (!task) return null;
      const witness = witnesses.find((entry) => entry.userId === witnessId);
      const result = await send({ task, kind: 'request', witness: witness && { userId: witness.userId, name: witness.name } });
      if ('error' in result) return result.error;
      close();
      return null;
    },
    onWithdraw: async () => {
      if (!own?.confirmation) return null;
      const { error } = await withdrawRequest(own.confirmation.requestId);
      if (error) return error;
      setState((current) => ({ ...current, cells: withFields(current.cells, own.taskId, { confirmation: null }) }));
      close();
      return null;
    },
  };
}

/** Wie lange „Bingo!“ zu sehen ist, in Millisekunden. */
const CELEBRATION_TIME = 3000;

/**
 * „Bingo!“, kurz eingeblendet, wenn ein eigener Haken eine Reihe schließt (S10). Der Rahmen ist immer da, damit die
 * Vorlesefunktion den Text ansagt, sobald er erscheint; Tippen geht durch ihn hindurch. Er liegt außerhalb des Bretts,
 * damit er auch erscheint, wenn beim Ende des Hochladens ein anderer Reiter offen ist (Issue 132).
 */
function Celebration({ count }: { count: number }) {
  const [hidden, setHidden] = useState(0);
  useEffect(() => {
    if (count === 0) return;
    const timer = setTimeout(() => setHidden(count), CELEBRATION_TIME);
    return () => clearTimeout(timer);
  }, [count]);
  return createPortal(
    <div className="celebration" role="status">
      {count > hidden && <p>Bingo!</p>}
    </div>,
    document.body,
  );
}

type CorrectProps = {
  game: Game;
  placed: Task[];
  cell: Cell;
  onClose: () => void;
} & Pick<ComponentProps<typeof CellDialog>, 'busy' | 'lateAnswer' | 'onBusy' | 'onSaved' | 'onUnchanged' | 'onCleared' | 'onFailed'>;

/** Fenster aus #33 zum Korrigieren einer Aufgabe nach dem Start (S8); leeren und tauschen geht dann nicht mehr. */
function CorrectDialog({ game, placed, cell, ...rest }: CorrectProps) {
  return (
    <CellDialog
      key={`${cell.row}-${cell.column}`}
      gameId={game.id}
      size={game.size}
      freeCell={game.freeCell}
      tasks={placed}
      defaultProofTypes={game.defaultProofTypes}
      cell={cell}
      task={taskAt(placed, cell)}
      mode="correct"
      onSwap={() => undefined}
      {...rest}
    />
  );
}

/** Wie der Ersteller heißt und, auf einem fremden Brett, wem es gehört und ob man dort Fotos entfernen darf (#9). */
function cardNames({ game, ownerId, userId, witnesses = [], ownerName = '–' }: BoardProps) {
  return {
    creatorName: witnesses.find((player) => player.userId === game.creatorId)?.name ?? 'Der Ersteller',
    other: ownerId === userId ? null : { name: ownerName, ended: hasEnded(game), mayRemove: game.creatorId === userId },
  };
}

/** Die Fotos dieses Bretts (#9); ein fertiges Hochladen schließt nur die Karte seines eigenen Felds. */
function useBoardPhotos(
  { game, ownerId, onStale, onFailedLate }: BoardProps,
  { placed, cells }: { placed: Task[]; cells: BoardCell[] },
  send: Submit,
  onCells: Parameters<typeof usePhotos>[0]['onCells'],
  setOpen: (change: (open: Cell | null) => Cell | null) => void,
) {
  return usePhotos({
    gameId: game.id,
    ownerId,
    ended: hasEnded(game),
    tasks: placed,
    cells,
    send,
    onCells,
    // Nach langem Hochladen kann inzwischen eine andere Karte offen sein; die bleibt.
    onDone: (taskId) => setOpen((current) => (current && taskAt(placed, current)?.id === taskId ? null : current)),
    onStale,
    onFailedLate,
  });
}

/** Die Felder, wie sie zu sehen sind: auf dem eigenen Brett samt dem, was auf Netz wartet (#41, S51). */
function useShownCells({ game, ownerId, userId, state }: BoardProps): BoardCell[] {
  const { waiting } = useQueue();
  return ownerId === userId ? withWaiting(state.cells, waiting.filter((entry) => entry.gameId === game.id)) : state.cells;
}

/** Meldungen zu gescheitertem Hochladen (#9, G20) und Korrigieren (Issue 76, G127), wenn das Fenster des Felds schon zu ist. */
function LateMessages({ messages }: { messages: string[] }) {
  return messages.map((message) => (
    <p key={message} className="message" role="alert">
      {message}
    </p>
  ));
}

/** Worum es geht, für alle, die noch kein Feld haben (Issue 186, S187); danach nähme es am Berg nur Platz weg. */
function Rules({ tasks }: { tasks: Task[] }) {
  const signs = signsHint(tasks);
  return (
    <div className="board-rules">
      <p>{GAME_RULE}</p>
      {signs && <p>{signs}</p>}
    </div>
  );
}

/**
 * Zähler, Brett und Karte eines gestarteten Spiels. Der Ersteller korrigiert von der Karte aus (S8), mit dem Fenster
 * aus #33; „Speichern und weiter“ folgt dabei den Feldern seines eigenen Bretts.
 */
function PlayBoard(props: BoardProps) {
  const { game, ownerId, userId, state, setState } = props;
  const placed = placeOnBoard(state.tasks, state.cells);
  const setTasks = (change: (tasks: Task[]) => Task[]) =>
    setState((current) => ({ ...current, tasks: change(current.tasks) }));
  const { open, setOpen, tap, dialogFor, failures, board } = useOpenCell(
    { tasks: placed, setTasks, size: game.size, freeCell: game.freeCell, onFailedLate: props.onFailedLate },
    true,
  );
  const [correcting, setCorrecting] = useState(false);
  const mode = cardModeOf(game, ownerId, userId);
  const task = open ? taskAt(placed, open) : undefined;
  const cells = useShownCells(props);
  const own = cells.find((cell) => cell.taskId === task?.id);
  const close = () => setOpen(null);
  const { send, celebrate } = useSubmit({ ...props, shown: cells, onAccepted: failures.succeeded });
  const { check, uncheck, changed } = useCheck(props, task, send, close);
  const confirming = useConfirming(props, task, own, send, close);
  const photos = useBoardPhotos(props, { placed, cells }, send, changed, setOpen);
  const tapCell = (cell: Cell) => {
    setCorrecting(false);
    tap(cell);
  };
  const closeCard = () => {
    photos.closed(task?.id);
    setOpen(null);
  };

  return (
    <>
      {mode === 'play' && !hasBegun(cells) && <Rules tasks={placed} />}
      <p className="board-count">{doneLabel(cells, game.size, game.freeCell)}</p>
      <PlayGrid ref={board} game={game} placed={placed} cells={cells} own={mode !== 'other'} onTap={tapCell} />
      <LateMessages messages={[...photos.messages(placed, task?.id), ...failures.messages]} />
      {mode === 'play' && <Celebration count={celebrate} />}
      {open && correcting && (
        <CorrectDialog game={game} placed={placed} cell={open} {...dialogFor(open)} onClose={close} />
      )}
      {open && !correcting && (
        <PlayCard
          cell={open}
          size={game.size}
          task={task}
          own={own}
          confirming={confirming}
          photos={photos.actionsFor(own)}
          {...cardNames(props)}
          mode={mode}
          onCorrect={game.creatorId === userId && mode === 'play' ? () => setCorrecting(true) : null}
          onCheck={check}
          onUncheck={uncheck}
          onDiscarded={close}
          onClose={closeCard}
        />
      )}
    </>
  );
}

/** Was `LoadStatus` über das Nachladen wissen muss. */
export type Reloading = ComponentProps<typeof LoadStatus>;

type OwnProps = {
  game: Game;
  userId: string;
  /** `null`: Aufgaben und Brett sind noch von vor dem Start und werden gerade geladen (Issue 156). */
  parts: GameParts | null;
  store: GameStore;
  /** Nachladen gescheitert, oder „Nochmal versuchen“ läuft; das Brett bleibt darüber stehen. */
  reloading: Reloading;
};

/** Das eigene Brett nach dem Start (Issue #6), im Reiter „Brett“ (Issue 132). „Nochmal versuchen“ lädt die ganze Spielseite. */
export function OwnBoard({ game, userId, parts, store, reloading }: OwnProps) {
  return (
    <section aria-label="Brett">
      {parts && (
        <PlayBoard
          game={game}
          ownerId={userId}
          userId={userId}
          state={parts}
          setState={(change) => store.change((current) => ({ ...current, ...change(current) }))}
          witnesses={parts.players.filter((player) => !player.removed && player.userId !== userId)}
          onFailedLate={store.failedLate}
        />
      )}
      {parts ? <LoadStatus {...reloading} /> : <LoadingCard {...reloading} />}
    </section>
  );
}

/** Wessen Brett man ansieht; aus der Rangliste. */
export type BoardOwner = { userId: string; name: string };

type OtherProps = {
  game: Game;
  userId: string;
  player: BoardOwner;
  onBack: () => void;
};

/** „Brett von Ben“ (S7): nur lesen; der Ersteller kann Fotos entfernen (#9). Stand beim Öffnen und beim Zurückkehren in die App. */
export function OtherBoardScreen({ game, userId, player, onBack }: OtherProps) {
  const { state, change, status, reload } = useOtherBoard(game.id, player.userId);
  // Mit geschweiften Klammern, damit nichts zurückgegeben wird: `scrollTo` liefert in neuem Chrome einen Wert, den React
  // beim Schließen als Aufräumfunktion aufriefe; danach war die ganze App weiß (#90).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <WorkScreen stand={SAVED.board(game.id, player.userId)}>
      <button type="button" className="neutral back" onClick={onBack}>
        Zurück
      </button>
      <h1>Brett von {player.name}</h1>
      {state && (
        <PlayBoard
          game={game}
          ownerId={player.userId}
          userId={userId}
          state={state}
          setState={change}
          ownerName={player.name}
          onStale={reload}
        />
      )}
      {state ? <LoadStatus {...status} /> : <LoadingCard {...status} />}
    </WorkScreen>
  );
}
