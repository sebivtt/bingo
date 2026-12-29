import { useEffect, useState, type ComponentProps } from 'react';
import { fullLines } from '../lib/bingoRules';
import { cellNumber, isFreeCell, needsKeyword, taskAt, type Cell, type Task } from '../lib/boardRules';
import { checkCell, loadBoard, uncheckCell } from '../lib/boards';
import type { CellConfirmation } from '../lib/confirmationRules';
import { requestConfirmation, withdrawRequest } from '../lib/confirmations';
import { gameStatus, type Game } from '../lib/gameRules';
import { doneLabel, isWaiting, placeOnBoard, type BoardCell } from '../lib/playRules';
import { loadTasks } from '../lib/tasks';
import { useOpenCell } from './BoardSection';
import { CellDialog } from './CellDialog';
import type { ConfirmationActions, Witness } from './ConfirmationCard';
import { Eyebrow, WorkScreen } from './Layout';
import { PlayCard, type CardMode } from './PlayCard';
import { ProofIcons } from './ProofIcons';

/** Aufgaben und Brett einer Person, wie zuletzt geladen. */
export type PlayState = { tasks: Task[]; cells: BoardCell[] };

/**
 * Hält Aufgaben und Brett einer Person und lädt beides neu, wenn man in die App zurückkehrt; dazwischen gibt es keine
 * Live-Aktualisierung (Akzeptanzkriterium „Stand beim Öffnen bzw. beim Zurückkehren in die App“). Ohne `initial`
 * lädt es sofort (fremdes Brett, S7). `onReload` lädt mit, was sonst noch vom Stand abhängt (Rangliste, #7).
 */
function usePlay(gameId: string, ownerId: string, initial: PlayState | null, onReload?: () => void) {
  const [state, setState] = useState<PlayState | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const reload = () => {
      if (document.visibilityState !== 'visible') return;
      onReload?.();
      void Promise.all([loadTasks(gameId), loadBoard(gameId, ownerId)]).then(([tasks, board]) => {
        if (!active) return;
        const failed = tasks.error ?? board.error;
        setError(failed);
        if (!failed) setState({ tasks: tasks.tasks, cells: board.cells });
      });
    };
    if (initial === null || attempt > 0) reload();
    document.addEventListener('visibilitychange', reload);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', reload);
    };
    // `initial` zählt nur beim ersten Mal; danach hält dieser Baustein den Stand selbst. `onReload` ändert sich bei
    // jedem Zeichnen, tut aber immer dasselbe.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sonst lüde jedes Zeichnen der Spielseite neu
  }, [gameId, ownerId, attempt]);

  return { state, setState, error, retry: () => setAttempt((count) => count + 1) };
}

type CellProps = {
  cell: Cell;
  size: number;
  task: Task | undefined;
  free: boolean;
  checked: boolean;
  /** Wartet auf eine Bestätigung (#8). */
  waiting: boolean;
  /** Teil einer vollen Reihe (#7). */
  bingo: boolean;
  onTap: () => void;
};

/** Was auf einem Feld steht: bei 6×6 und 7×7 das Stichwort (SPL-06), sonst die Aufgabe; das Freifeld zeigt „Frei“. */
function cellLabel(task: Task | undefined, size: number, free: boolean): string {
  if (free) return 'Frei';
  if (!task) return '';
  return needsKeyword(size) && task.keyword ? task.keyword : task.text;
}

/** Aussehen eines Felds: Freifeld, erledigt oder offen; in einer vollen Reihe dazu der Rahmen (#7). */
function cellLook(free: boolean, checked: boolean, bingo: boolean): string {
  const look = free ? 'cell free' : checked ? 'cell done' : 'cell';
  return bingo ? `${look} bingo` : look;
}

/** Was die Vorlesefunktion hinter der Aufgabe sagt, z. B. „, erledigt, Bingo“ oder „, wartet auf Bestätigung“. */
function spokenState(done: boolean, waiting: boolean, bingo: boolean): string {
  return [done ? ', erledigt' : '', waiting ? ', wartet auf Bestätigung' : '', bingo ? ', Bingo' : ''].join('');
}

/**
 * Ein Feld nach dem Start; vorgelesen z. B. „Feld 7: Glühwein getrunken, erledigt“, in einer vollen Reihe dazu
 * „Bingo“, vor einer Bestätigung „wartet auf Bestätigung“. Das Freifeld ist immer erledigt und lässt sich antippen, damit die Karte sagt, warum (G9).
 */
function PlayCell({ cell, size, task, free, checked, waiting, bingo, onTap }: CellProps) {
  const label = cellLabel(task, size, free);
  const spoken = spokenState(free || checked, waiting, bingo);
  return (
    <button
      type="button"
      data-cell
      className={cellLook(free, checked, bingo)}
      disabled={!free && !task}
      onClick={onTap}
    >
      <span className="visually-hidden">{`Feld ${cellNumber(cell, size)}: ${task || free ? '' : 'leer'}`}</span>
      {label && <span className="cell-text">{label}</span>}
      {spoken && <span className="visually-hidden">{spoken}</span>}
      {checked && (
        <span className="cell-check" aria-hidden="true">
          ✓
        </span>
      )}
      {/* „wartet“ statt des Zeichens für die Bestätigung: Bei 7×7 ist für beides neben dem Text kein Platz. */}
      {waiting ? (
        <span className="cell-waiting" aria-hidden="true">
          wartet
        </span>
      ) : (
        task && <ProofIcons types={task.proofTypes} />
      )}
    </button>
  );
}

type GridProps = { game: Game; placed: Task[]; cells: BoardCell[]; onTap: (cell: Cell) => void };

/**
 * Das Brett nach dem Start: je Feld Aufgabe (bei 6×6 und 7×7 das Stichwort), Nachweis und, wenn erledigt, ein Haken;
 * volle Reihen sind hervorgehoben (#7).
 */
function PlayGrid({ game, placed, cells, onTap }: GridProps) {
  const { size, freeCell } = game;
  const inLine = fullLines(cells, size, freeCell).flat();
  return (
    <div
      className="board"
      data-testid="brett"
      data-size={size}
      style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: size * size }, (_, index) => {
        const cell = { row: Math.floor(index / size), column: index % size };
        const task = taskAt(placed, cell);
        const own = cells.find((entry) => entry.taskId === task?.id);
        return (
          <PlayCell
            key={index}
            cell={cell}
            size={size}
            task={task}
            free={isFreeCell(cell, size, freeCell)}
            checked={own !== undefined && own.checkedAt !== null}
            waiting={isWaiting(own)}
            bingo={inLine.some((entry) => entry.row === cell.row && entry.column === cell.column)}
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
  setState: (change: (state: PlayState | null) => PlayState | null) => void;
  /** Nach einem eigenen Haken oder dem Zurücknehmen; die Rangliste lädt dann neu (#7). */
  onChanged?: () => void;
  /** Wen man bei „Wer war dabei?“ nennen kann (#8); nur auf dem eigenen Brett. */
  witnesses?: Witness[];
  /** Der Stand hier ist veraltet, z. B. weil Carla inzwischen bestätigt hat (#8, G16): neu laden. */
  onStale: () => void;
};

/** Die Felder mit geändertem Haken einer Aufgabe; mit dem Haken geht auch die Bestätigung weg (#8, S25). */
function withChecked(cells: BoardCell[], taskId: string, checkedAt: string | null): BoardCell[] {
  return cells.map((cell) => (cell.taskId === taskId ? { ...cell, checkedAt, confirmation: null } : cell));
}

/** Die Felder mit geänderter Anfrage zu einer Aufgabe (#8). */
function withConfirmation(cells: BoardCell[], taskId: string, confirmation: CellConfirmation | null): BoardCell[] {
  return cells.map((cell) => (cell.taskId === taskId ? { ...cell, confirmation } : cell));
}

/** Was die Karte erlaubt: fremdes Brett nur lesen (V16), eigenes nach dem Ende nichts mehr (V15), sonst spielen. */
function cardModeOf(game: Game, ownerId: string, userId: string): CardMode {
  if (ownerId !== userId) return 'other';
  return gameStatus(game, new Date()) === 'ended' ? 'ended' : 'play';
}

/**
 * „Erledigt“ und „Doch nicht erledigt“: erst speichern, dann anzeigen und die Karte schließen; sonst bleibt sie mit der
 * Meldung offen und nichts ändert sich (G7). `celebrate` zählt hoch, wenn der eigene Haken eine Reihe schließt (#7, S10).
 */
function useCheck({ game, state, setState, onChanged }: BoardProps, task: Task | undefined, close: () => void) {
  const [celebrate, setCelebrate] = useState(0);
  const lines = (cells: BoardCell[]) => fullLines(cells, game.size, game.freeCell).length;
  const change = async (checked: boolean): Promise<string | null> => {
    if (!task) return null;
    const result = checked ? await checkCell(task.id) : { checkedAt: null, error: await uncheckCell(task.id) };
    if (result.error) return result.error;
    const cells = withChecked(state.cells, task.id, result.checkedAt);
    if (lines(cells) > lines(state.cells)) setCelebrate((count) => count + 1);
    setState((current) => current && { ...current, cells: withChecked(current.cells, task.id, result.checkedAt) });
    close();
    onChanged?.();
    return null;
  };
  return { change, celebrate };
}

/**
 * „Um Bestätigung bitten“ und „Anfrage zurückziehen“ (#8): wie beim Abhaken erst speichern, dann anzeigen und die Karte
 * schließen. Gilt inzwischen etwas anderes, bleibt sie mit der Meldung offen, und das Brett lädt neu (G16).
 */
function useConfirming(props: BoardProps, cell: BoardCell | undefined, close: () => void): ConfirmationActions {
  const { witnesses = [], setState, onStale } = props;
  const finish = (error: string | null, refused: boolean, confirmation: CellConfirmation | null): string | null => {
    if (refused) onStale();
    if (error || !cell) return error;
    setState((current) => current && { ...current, cells: withConfirmation(current.cells, cell.taskId, confirmation) });
    close();
    return null;
  };
  return {
    witnesses,
    onAsk: async (witnessId) => {
      if (!cell) return null;
      const { requestId, error, refused } = await requestConfirmation(cell.taskId, witnessId);
      const witness = witnesses.find((entry) => entry.userId === witnessId)?.name ?? null;
      return finish(error, refused, requestId ? { requestId, status: 'open', witness, answeredBy: null, reason: null } : null);
    },
    onWithdraw: async () => {
      if (!cell?.confirmation) return null;
      const { error, refused } = await withdrawRequest(cell.confirmation.requestId);
      return finish(error, refused, null);
    },
  };
}

/** Wie lange „Bingo!“ zu sehen ist, in Millisekunden. */
const CELEBRATION_TIME = 3000;

/**
 * „Bingo!“, kurz eingeblendet, wenn ein eigener Haken eine Reihe schließt (S10). Der Rahmen ist immer da, damit die
 * Vorlesefunktion den Text ansagt, sobald er erscheint; Tippen geht durch ihn hindurch.
 */
function Celebration({ count }: { count: number }) {
  const [hidden, setHidden] = useState(0);
  useEffect(() => {
    if (count === 0) return;
    const timer = setTimeout(() => setHidden(count), CELEBRATION_TIME);
    return () => clearTimeout(timer);
  }, [count]);
  return (
    <div className="celebration" role="status">
      {count > hidden && <p>Bingo!</p>}
    </div>
  );
}

type CorrectProps = {
  game: Game;
  placed: Task[];
  cell: Cell;
  onSaved: ComponentProps<typeof CellDialog>['onSaved'];
  onClose: () => void;
};

/** Fenster aus #33 zum Korrigieren einer Aufgabe nach dem Start (S8); leeren und tauschen geht dann nicht mehr. */
function CorrectDialog({ game, placed, cell, onSaved, onClose }: CorrectProps) {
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
      onSaved={onSaved}
      onCleared={onClose}
      onSwap={() => undefined}
      onClose={onClose}
    />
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
    setState((current) => current && { ...current, tasks: change(current.tasks) });
  const { open, setOpen, saved } = useOpenCell(
    { tasks: placed, setTasks, size: game.size, freeCell: game.freeCell },
    true,
  );
  const [correcting, setCorrecting] = useState(false);
  const mode = cardModeOf(game, ownerId, userId);
  const task = open ? taskAt(placed, open) : undefined;
  const own = state.cells.find((cell) => cell.taskId === task?.id);
  const { change, celebrate } = useCheck(props, task, () => setOpen(null));
  const confirming = useConfirming(props, own, () => setOpen(null));

  return (
    <>
      <p className="board-count">{doneLabel(state.cells, game.size, game.freeCell)}</p>
      <PlayGrid
        game={game}
        placed={placed}
        cells={state.cells}
        onTap={(cell) => {
          setCorrecting(false);
          setOpen(cell);
        }}
      />
      {mode === 'play' && <Celebration count={celebrate} />}
      {open && correcting && (
        <CorrectDialog game={game} placed={placed} cell={open} onSaved={saved} onClose={() => setOpen(null)} />
      )}
      {open && !correcting && (
        <PlayCard
          cell={open}
          size={game.size}
          task={task}
          own={own}
          confirming={confirming}
          mode={mode}
          onCorrect={game.creatorId === userId && mode === 'play' ? () => setCorrecting(true) : null}
          onCheck={() => change(true)}
          onUncheck={() => change(false)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/**
 * Neuladen eines Bretts ist gescheitert (etwa ohne Netz beim Zurückkehren in die App): Meldung mit „Nochmal
 * versuchen“. Der zuletzt geladene Stand bleibt darüber stehen; ein gelungenes Neuladen nimmt die Meldung weg.
 */
function ReloadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <p className="message" role="alert">
        {message}
      </p>
      <button type="button" onClick={onRetry}>
        Nochmal versuchen
      </button>
    </>
  );
}

/**
 * Rangliste (#7) und offene Anfragen (#8), soweit sie das Brett angehen: neu laden, und die Meldung, wenn das scheitert.
 */
export type RankingSync = { refresh: () => void; error: string | null };

type OwnProps = { game: Game; userId: string; initial: PlayState; ranking: RankingSync; witnesses: Witness[] };

/**
 * Das eigene Brett nach dem Start (Issue #6), auf der Spielseite an der Stelle des Bretts aus #33. Zeigt auch, wenn die
 * Rangliste oder die Anfragen nicht neu laden, damit ohne Netz nur eine Meldung dasteht; „Nochmal versuchen“ lädt alles.
 */
export function OwnBoard({ game, userId, initial, ranking, witnesses }: OwnProps) {
  const { state, setState, error, retry } = usePlay(game.id, userId, initial, ranking.refresh);
  const message = error ?? ranking.error;
  return (
    <section aria-labelledby="board-title">
      <Eyebrow>
        <span id="board-title">Brett</span>
      </Eyebrow>
      {state && (
        <PlayBoard
          game={game}
          ownerId={userId}
          userId={userId}
          state={state}
          setState={setState}
          onChanged={ranking.refresh}
          witnesses={witnesses}
          onStale={retry}
        />
      )}
      {message && <ReloadFailed message={message} onRetry={retry} />}
    </section>
  );
}

/** Wessen Brett man ansieht; aus der Mitspielerliste oder der Rangliste. */
export type BoardOwner = { userId: string; name: string };

type OtherProps = { game: Game; userId: string; player: BoardOwner; onBack: () => void };

/** „Brett von Ben“ (S7): nur lesen, Stand beim Öffnen und beim Zurückkehren in die App. */
export function OtherBoardScreen({ game, userId, player, onBack }: OtherProps) {
  const { state, setState, error, retry } = usePlay(game.id, player.userId, null);
  // Mit geschweiften Klammern, damit nichts zurückgegeben wird: `scrollTo` liefert in neuem Chrome einen Wert, den React
  // beim Schließen als Aufräumfunktion aufriefe; danach war die ganze App weiß (#90).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <WorkScreen>
      <button type="button" className="back" onClick={onBack}>
        Zurück
      </button>
      <h1>Brett von {player.name}</h1>
      {state && (
        <PlayBoard
          game={game}
          ownerId={player.userId}
          userId={userId}
          state={state}
          setState={setState}
          onStale={retry}
        />
      )}
      {!state && <div className="card" aria-busy={!error || undefined} />}
      {error && <ReloadFailed message={error} onRetry={retry} />}
    </WorkScreen>
  );
}
