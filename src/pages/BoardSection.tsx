import { useEffect, useRef, useState, type ComponentProps, type Ref } from 'react';
import {
  TASK_MESSAGES,
  cellNumber,
  firstEmptyCell,
  isFreeCell,
  missingCount,
  missingLabel,
  needsKeyword,
  nextCell,
  offBoardTasks,
  spokenKeywordCell,
  taskCells,
  taskAt,
  type Cell,
  type Task,
} from '../lib/boardRules';
import { answerWithin } from '../lib/connection';
import { tasksNeeded, type Game } from '../lib/gameRules';
import { isNoLongerPreparing } from '../lib/games';
import type { GameStore } from '../lib/gameStore';
import type { GameParts } from '../lib/lastState';
import { PATIENCE_MS } from '../lib/savedRules';
import { CELL_GONE, placeTask, swapCells } from '../lib/tasks';
import { CellText, TaskText } from './CellText';
import { CellDialog, type DialogMode, type LateAnswer } from './CellDialog';
import { SectionTitle } from './Layout';
import { LoadStatus } from './Loading';
import { OwnBoard, type Reloading } from './PlaySection';
import { ProofIcons } from './ProofIcons';
import { StartGame } from './StartGame';
import { useCarryOver } from './useCarryOver';
import { useReturnFocus } from './useReturnFocus';

type Props = {
  game: Game;
  parts: GameParts;
  /** `parts` ist noch von vor dem Start; dann wartet das eigene Brett auf seine Aufgaben (Issue 156). */
  partsOutdated: boolean;
  store: GameStore;
  /** Ob und woran das Nachladen scheiterte, mit „Nochmal versuchen“. */
  reloading: Reloading;
  userId: string;
  /** Größe und Freifeld wie gerade eingestellt, auch wenn das Speichern noch läuft; so passt das Brett sofort. */
  size: number;
  freeCell: boolean;
  /** Eine Änderung vor dem Start ist gescheitert, weil das Spiel inzwischen gestartet oder vorbei ist (Issue 80). */
  onOutdated: (message: string) => void;
  /** Wie oft auf dieser Seite schon eine Einstellung gespeichert wurde. */
  settingsSaved: number;
};

/**
 * Was die angemeldete Person vor dem Start mit dem Brett tun darf: der Ersteller füllt, alle anderen lesen. Nach dem
 * Start korrigiert der Ersteller von der Karte seines Bretts aus (#6). Die Datenbank prüft dasselbe noch einmal selbst.
 */
function modeOf(game: Game, userId: string): DialogMode {
  return game.creatorId === userId ? 'fill' : 'read';
}

/**
 * Woran eine Änderung am Brett gescheitert ist; das bleibt auch nach dem Neuladen stehen, bis die nächste gelingt (Issue 80),
 * auch das Speichern einer Einstellung (G125).
 */
function useFailure(settingsSaved: number) {
  const [failure, setFailure] = useState<{ text: string; settingsSaved: number } | null>(null);
  return {
    failed: failure?.settingsSaved === settingsSaved ? failure.text : null,
    setFailed: (text: string | null) => setFailure(text === null ? null : { text, settingsSaved }),
  };
}

type Board = {
  tasks: Task[];
  setTasks: (change: (tasks: Task[]) => Task[], late: boolean) => void;
  /** Sieht nach, was wo liegt; `true`, sobald es dasteht. Nur vor dem Start nötig, danach leert oder tauscht niemand mehr. */
  reload?: () => Promise<boolean>;
  size: number;
  freeCell: boolean;
  /** Nach dem Start: bekommt die Meldung, wenn sich die Seite inzwischen neu aufgebaut hat (Issue 185). */
  onFailedLate?: (message: string) => void;
};

type LateFailure = { cell: Cell; text: string; seen: boolean };

const sameCell = (a: Cell, b: Cell) => a.row === b.row && a.column === b.column;

/**
 * Speichern oder Leeren, das erst nach „Abbrechen“ gescheitert ist (Issue 76, G127): Die Meldung steht mit der Nummer des
 * Felds am Brett. Sie bleibt, bis dieses Feld gespeichert ist oder eine andere Änderung am Brett gelingt, bei der man sie
 * schon sehen konnte: Hinter einem offenen Fenster oder den Einstellungen steht sie verdeckt.
 */
function useLateFailures({ size, freeCell, onFailedLate }: Board) {
  const unread = useCarryOver(onFailedLate);
  const keyOf = (cell: Cell) => `${cell.row}-${cell.column}`;
  const [failures, setFailures] = useState<LateFailure[]>([]);
  return {
    // Ein Feld, das es nicht mehr gibt, hat auch keine Nummer mehr (Issue 185, G177).
    messages: failures
      .filter(({ cell, text }) => text === CELL_GONE || taskCells(size, freeCell).some((entry) => sameCell(entry, cell)))
      .map(({ cell, text }) => (text === CELL_GONE ? text : `Feld ${cellNumber(cell, size)}: ${text}`)),
    add: (cell: Cell, text: string) => {
      unread.add(keyOf(cell), `Feld ${cellNumber(cell, size)}: ${text}`);
      setFailures((current) => [...current.filter((entry) => !sameCell(entry.cell, cell)), { cell, text, seen: false }]);
    },
    /** Jemand tippt auf das Brett; was dort steht, war also zu sehen. */
    seen: () => {
      unread.remove();
      setFailures((current) => current.map((entry) => ({ ...entry, seen: true })));
    },
    /** Eine Änderung ist gelungen, bei `cell` an diesem Feld. */
    succeeded: (cell?: Cell) => {
      if (cell) unread.remove(keyOf(cell));
      setFailures((current) => current.filter((entry) => !entry.seen && !(cell && sameCell(entry.cell, cell))));
    },
  };
}

/** Das nächste Feld, mit `onlyFilled` das nächste gefüllte; `null` nach dem letzten. */
function cellAfter(cell: Cell, { tasks, size, freeCell }: Pick<Board, 'tasks' | 'size' | 'freeCell'>, onlyFilled: boolean): Cell | null {
  let next = nextCell(cell, size, freeCell);
  while (next && onlyFilled && !taskAt(tasks, next)) next = nextCell(next, size, freeCell);
  return next;
}

/** Das Brett, wie es jetzt ist: Zwischen „Speichern“ und der Antwort kann es neu geladen haben (Issue 168, Prüfung M1). */
function useLatest(tasks: Task[], size: number, freeCell: boolean) {
  const latest = useRef({ tasks, size, freeCell });
  useEffect(() => {
    latest.current = { tasks, size, freeCell };
  }, [tasks, size, freeCell]);
  return latest;
}

/** Felder, die gerade speichern oder leeren. */
function useBusyCells() {
  const [cells, setCells] = useState<Cell[]>([]);
  return {
    any: cells.length > 0,
    has: (cell: Cell) => cells.some((entry) => sameCell(entry, cell)),
    set: (cell: Cell, busy: boolean) =>
      setCells((current) => [...current.filter((entry) => !sameCell(entry, cell)), ...(busy ? [cell] : [])]),
  };
}

/** Antworten, die erst ankamen, als das Fenster schon zu war, je Feld die letzte. */
function useLateAnswers() {
  const [answers, setAnswers] = useState<LateAnswer[]>([]);
  return {
    of: (cell: Cell) => answers.find((entry) => sameCell(entry.cell, cell)) ?? null,
    add: (answer: LateAnswer) =>
      setAnswers((current) => [...current.filter((entry) => !sameCell(entry.cell, answer.cell)), answer]),
  };
}

/**
 * Welches Feld gerade im Fenster offen ist; „Speichern und weiter“ öffnet das nächste (B1). Nach dem Start lassen sich
 * nur gefüllte Felder korrigieren, deshalb springt es dann zum nächsten gefüllten. Nach dem Start (#6) bekommt es die
 * Aufgaben so, wie sie auf dem eigenen Brett liegen. `late` heißt: Das Fenster, aus dem gespeichert wurde, ist schon
 * zu; dann bleibt, was jetzt offen ist (Issue 76).
 */
export function useOpenCell(board: Board, onlyFilled: boolean) {
  const { tasks, setTasks, reload, size, freeCell } = board;
  const [open, setOpen] = useState<Cell | null>(null);
  const busyCells = useBusyCells();
  const latest = useLatest(tasks, size, freeCell);
  const failures = useLateFailures(board);
  const lateAnswers = useLateAnswers();

  const following = (cell: Cell) => cellAfter(cell, latest.current, onlyFilled);

  /** Ob die Aufgabe woanders liegt, als das Brett hier sie zeigt; `place` kommt aus der Datenbank. */
  function isMoved(id: string, cell: Cell, place: Pick<Task, 'row' | 'column'>): boolean {
    const shown = latest.current.tasks.find((entry) => entry.id === id) ?? cell;
    return reload !== undefined && !(shown.row === place.row && shown.column === place.column);
  }

  /**
   * Die gespeicherte oder gelöschte Aufgabe lag inzwischen auf einem anderen Feld als hier gezeigt (Issues 168 und 173).
   * Was wo steht, weiß dann nur die Datenbank: Bis das Brett neu geladen ist, bleibt das Fenster offen, und erst danach geht
   * es zu oder weiter. Scheitert das oder dauert es zu lange, geht es nur zu, damit die Meldung am Brett zu sehen ist. Ein
   * inzwischen geöffnetes Fenster bleibt. Liefert, ob neu geladen ist.
   */
  async function reloadMoved(cell: Cell, next: boolean): Promise<boolean> {
    busyCells.set(cell, true);
    const loaded = reload !== undefined && (await answerWithin(reload(), PATIENCE_MS)) === true;
    busyCells.set(cell, false);
    // Verglichen wird das Objekt selbst: Ist dasselbe Feld zu und wieder auf, ist es ein anderes.
    setOpen((current) => (current !== cell ? current : next && loaded ? following(cell) : null));
    return loaded;
  }

  /** Für das Fenster dieses Felds; was es meldet, gilt für dieses Feld, auch wenn inzwischen ein anderes offen ist. */
  const dialogFor = (cell: Cell) => ({
    // Geht das Fenster wieder auf, wartet „Speichern“ auf die erste Antwort; sonst könnte sie die neuere überholen (G128).
    busy: busyCells.has(cell),
    swapBlocked: busyCells.any,
    lateAnswer: lateAnswers.of(cell),
    onBusy: (busy: boolean) => busyCells.set(cell, busy),
    onSaved: (task: Task, next: boolean, late: boolean) => {
      const moved = isMoved(task.id, cell, task);
      const shown = latest.current.tasks.find((entry) => entry.id === task.id) ?? cell;
      // Bis neu geladen ist, bleibt die Aufgabe auf ihrem alten Platz; sonst sähe er so lange leer aus (V97).
      const entry = moved ? { ...task, row: shown.row, column: shown.column } : task;
      setTasks((current) => [...current.filter(({ id }) => id !== task.id), entry], late);
      failures.succeeded(cell);
      if (late) lateAnswers.add({ cell, task });
      if (moved) void reloadMoved(cell, next);
      else if (!late) setOpen(next ? following(cell) : null);
    },
    onUnchanged: (next: boolean) => setOpen(next ? following(cell) : null),
    onCleared: (id: string, place: Pick<Task, 'row' | 'column'> | null, late: boolean) => {
      const remove = () => setTasks((current) => current.filter((entry) => entry.id !== id), late);
      failures.succeeded(cell);
      if (late) lateAnswers.add({ cell, task: undefined });
      if (place && isMoved(id, cell, place)) {
        // Bis neu geladen ist, sähe sonst das falsche Feld leer aus; gelingt das nicht, ist die Aufgabe trotzdem weg (Issue 173).
        void reloadMoved(cell, false).then((loaded) => !loaded && remove());
        return;
      }
      remove();
      if (!late) setOpen(null);
      // Auf dem anderen Gerät kann inzwischen eine neue Aufgabe auf dem Feld stehen (Issue 60).
      if (!place) void reload?.();
    },
    onFailed: (message: string, late: boolean) => {
      if (late) failures.add(cell, message);
    },
  });

  /** Tippen auf ein Feld des Bretts. */
  const tap = (cell: Cell) => {
    failures.seen();
    setOpen(cell);
  };

  // Was Felder verschiebt oder das Spiel startet, wartet so lange: Sonst überholte eine ältere Eingabe eine neuere, oder
  // ein Scheitern bliebe nach dem Start ungesagt (Issue 76, Prüfung M1 und M2).
  return { open, setOpen, tap, dialogFor, failures, waiting: busyCells.any, board: useReturnFocus(open, size) };
}

/** Tauschen (B4): erst „Tauschen“ im Fenster, dann das andere Feld antippen; dasselbe Feld noch einmal bricht ab. */
function useSwap(gameId: string, onDone: (error: string | null) => void) {
  const [from, setFrom] = useState<Cell | null>(null);
  return {
    from,
    start: setFrom,
    cancel: () => setFrom(null),
    with: async (cell: Cell) => {
      setFrom(null);
      if (!from || sameCell(from, cell)) return;
      onDone(await swapCells(gameId, from, cell));
    },
  };
}

/**
 * Das Brett eines Spiels: vor dem Start füllt es der Ersteller (Issue #33) und startet das Spiel; Mitspieler sehen es
 * dann nur lesend und nur bei eingeschaltetem Schalter. Nach dem Start hat jeder sein eigenes Brett (#6).
 */
export function BoardSection(props: Props) {
  const { game, parts, store, userId } = props;
  if (game.startedAt !== null)
    return <OwnBoard game={game} parts={props.partsOutdated ? null : parts} store={store} reloading={props.reloading} userId={userId} />;
  return <PreparationBoard {...props} />;
}

/** Was sich am Brett vor dem Start ändern lässt, und woran es zuletzt scheiterte. */
function usePreparation({ game, parts, store, userId, size, freeCell, onOutdated, settingsSaved }: Props) {
  const { failed, setFailed } = useFailure(settingsSaved);
  /** Nach gelungenem Füllen oder Leeren; war das Fenster schon zu, kann die Meldung neuer sein und bleibt (Issue 76). */
  const setTasks = (change: (tasks: Task[]) => Task[], late: boolean) => {
    if (!late) setFailed(null);
    store.change((current) => ({ ...current, tasks: change(current.tasks) }));
  };
  const mode = modeOf(game, userId);
  const cells = useOpenCell(
    { tasks: parts.tasks, setTasks, reload: store.load, size, freeCell },
    mode !== 'fill',
  );
  /**
   * Heißt eine Meldung, dass das Spiel nicht mehr in Vorbereitung ist, sagt es die Spielseite. Ist noch ein Fenster offen,
   * wechselt sie erst nach dem Schließen: So lange bleibt Eingetipptes lesbar (Issue 80, G126).
   */
  const foundOutdated = (message: string | null): boolean => {
    if (message === null || !isNoLongerPreparing(message)) return false;
    onOutdated(message);
    void store.load();
    return true;
  };
  // Nach Tauschen und Zurückholen; ist die Seite veraltet, zeigt die Spielseite die Meldung (Issue 80).
  const moved = (message: string | null) => {
    if (message === null) cells.failures.succeeded();
    if (foundOutdated(message)) return;
    setFailed(message);
    void store.load();
  };
  return { ...cells, mode, failed, moved, foundOutdated, swap: useSwap(game.id, moved) };
}

/** Das Brett vor dem Start (Issue #33): füllen, tauschen, zurückholen, starten (#6); Mitspieler nur lesend. */
function PreparationBoard(props: Props) {
  const { game, parts, store, reloading, userId, size, freeCell } = props;
  const { tasks } = parts;
  const { open, setOpen, tap, dialogFor, failures, waiting, board, mode, failed, moved, foundOutdated, swap } = usePreparation(props);
  const visible = game.creatorId === userId || game.startedAt !== null || game.tasksVisibleBeforeStart;

  // Blendet der Ersteller die Aufgaben aus, während jemand eine liest, geht die Karte zu und später nicht von selbst wieder auf.
  if (!visible && open) setOpen(null);
  if (!visible) {
    const creator = parts.players.find((player) => player.userId === game.creatorId)?.name ?? 'Der Ersteller';
    return <Waiting name={creator} reloading={reloading} />;
  }

  return (
    <section aria-labelledby="board-title">
      <SectionTitle id="board-title">Brett</SectionTitle>
      <BoardGrid
        ref={board}
        tasks={tasks}
        size={size}
        freeCell={freeCell}
        mode={mode}
        swapFrom={swap.from}
        onTap={(cell) => (swap.from ? void swap.with(cell) : tap(cell))}
      />
      {mode === 'fill' && (
        <FillStatus
          game={game}
          tasks={tasks}
          size={size}
          freeCell={freeCell}
          swap={swap}
          waiting={waiting}
          onPlace={failures.seen}
          onPlaced={moved}
          store={store}
        />
      )}
      <BoardErrors texts={[...new Set([failed ?? reloading.message, ...failures.messages])].filter((text) => text !== null)} />
      {open && (
        <PreparationDialog
          key={`${open.row}-${open.column}`}
          game={game}
          size={size}
          freeCell={freeCell}
          tasks={tasks}
          cell={open}
          mode={mode}
          {...dialogFor(open)}
          foundOutdated={foundOutdated}
          onSwap={() => {
            swap.start(open);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

type PreparationDialogProps = Omit<ComponentProps<typeof CellDialog>, 'gameId' | 'defaultProofTypes' | 'task'> & {
  game: Game;
  foundOutdated: (message: string) => boolean;
};

/** Das Fenster eines Felds vor dem Start; ist das Spiel inzwischen gestartet, sagt es die Spielseite und nicht das Brett (Issue 80). */
function PreparationDialog({ game, foundOutdated, onFailed, ...rest }: PreparationDialogProps) {
  return (
    <CellDialog
      {...rest}
      gameId={game.id}
      defaultProofTypes={game.defaultProofTypes}
      task={taskAt(rest.tasks, rest.cell)}
      onFailed={(message, late) => {
        if (!foundOutdated(message)) onFailed(message, late);
      }}
    />
  );
}

function BoardErrors({ texts }: { texts: string[] }) {
  return texts.map((text) => (
    <p key={text} className="message" role="alert">
      {text}
    </p>
  ));
}

type GridProps = {
  /** Für den Fokus nach dem Schließen eines Fensters (`useReturnFocus`). */
  ref: Ref<HTMLDivElement>;
  tasks: Task[];
  size: number;
  freeCell: boolean;
  mode: DialogMode;
  swapFrom: Cell | null;
  onTap: (cell: Cell) => void;
};

/** Die Felder des Bretts, zeilenweise; das Freifeld zeigt „Frei“ und lässt sich nicht antippen. */
function BoardGrid({ ref, tasks, size, freeCell, mode, swapFrom, onTap }: GridProps) {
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
        if (isFreeCell(cell, size, freeCell)) {
          return (
            <span key={index} data-cell className="cell free">
              <CellText text="Frei" grows={!needsKeyword(size)} />
            </span>
          );
        }
        const task = taskAt(tasks, cell);
        return (
          <BoardCell
            key={index}
            cell={cell}
            size={size}
            task={task}
            // Leere Felder füllt nur der Ersteller vor dem Start; Tauschen geht auch mit einem leeren Feld.
            disabled={mode !== 'fill' && task === undefined}
            picked={swapFrom !== null && sameCell(swapFrom, cell)}
            onTap={() => onTap(cell)}
          />
        );
      })}
    </div>
  );
}

type CellProps = {
  cell: Cell;
  size: number;
  task: Task | undefined;
  disabled: boolean;
  picked: boolean;
  onTap: () => void;
};

/** Ein Feld: Aufgabe (bei 6×6 und 7×7 das Stichwort) und in der Ecke die Zeichen für den Nachweis. */
function BoardCell({ cell, size, task, disabled, picked, onTap }: CellProps) {
  const number = cellNumber(cell, size);
  return (
    <button
      type="button"
      data-cell
      className={picked ? 'cell picked' : 'cell'}
      aria-pressed={picked || undefined}
      disabled={disabled}
      // Zeigt das Feld nur das Stichwort, hört man trotzdem die ganze Aufgabe (Issue 87, D10).
      aria-label={task && needsKeyword(size) ? spokenKeywordCell(number, task.text, '', task.proofTypes) : undefined}
      onClick={onTap}
    >
      {/* Vorgelesen wird „Feld 3: Kopfstand mit Skiern“, dann „Nachweis: Foto oder Bestätigung“ (ProofIcons). */}
      <span className="visually-hidden">{`Feld ${number}: ${task ? '' : 'leer'}`}</span>
      {task && <TaskText task={task} size={size} grows />}
      {task && <ProofIcons types={task.proofTypes} />}
    </button>
  );
}

type FillProps = {
  game: Game;
  tasks: Task[];
  size: number;
  freeCell: boolean;
  swap: ReturnType<typeof useSwap>;
  /** Ein Feld wird noch gespeichert oder geleert (Issue 76). */
  waiting: boolean;
  /** Beim Antippen von „Zurückholen“. */
  onPlace: () => void;
  /** Nach „Zurückholen“, mit der Meldung, falls es gescheitert ist. */
  onPlaced: (error: string | null) => void;
  store: GameStore;
};

/**
 * Für den Ersteller vor dem Start: wie viel noch fehlt oder, wenn nichts mehr fehlt, „Spiel starten“ (#6); der Hinweis
 * beim Tauschen und „Nicht mehr auf dem Brett“.
 */
function FillStatus({ game, tasks, size, freeCell, swap, waiting, store, ...on }: FillProps) {
  const missing = missingLabel(missingCount(tasks, size, freeCell));
  const parked = offBoardTasks(tasks, size, freeCell);
  const empty = firstEmptyCell(tasks, size, freeCell);

  async function bringBack(task: Task) {
    if (!empty) return;
    on.onPlace();
    on.onPlaced(await placeTask(game.id, task.id, empty));
  }

  return (
    <>
      {swap.from ? (
        <div className="swap-hint" role="status">
          <p>{TASK_MESSAGES.pickSwapTarget}</p>
          <button type="button" className="cancel" onClick={swap.cancel}>
            Abbrechen
          </button>
        </div>
      ) : (
        <div className="board-status">
          <p>Nötig sind {tasksNeeded(size, freeCell)} Aufgaben.</p>
          <StartGame
            game={game}
            missing={missing}
            parkedCount={parked.length}
            waiting={waiting}
            onStarted={store.reload}
            onRefresh={store.load}
          />
        </div>
      )}
      {parked.length > 0 && (
        <div className="card parked">
          <SectionTitle id={`parked-${game.id}`}>Nicht mehr auf dem Brett</SectionTitle>
          <ul aria-labelledby={`parked-${game.id}`}>
            {parked.map((task) => (
              <li key={task.id}>
                <span>{task.text}</span>
                <button type="button" className="neutral" disabled={!empty || waiting} onClick={() => void bringBack(task)}>
                  Zurückholen
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** Mitspieler vor dem Start bei ausgeschaltetem Schalter: „Tom bereitet das Brett noch vor.“ (V6). */
function Waiting({ name, reloading }: { name: string; reloading: Reloading }) {
  return (
    <section className="card">
      <p>{name} bereitet das Brett noch vor.</p>
      <LoadStatus {...reloading} />
    </section>
  );
}
