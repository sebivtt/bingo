import { useEffect, useRef, useState, type ComponentProps } from 'react';
import {
  TASK_MESSAGES,
  cellNumber,
  firstEmptyCell,
  isFreeCell,
  missingCount,
  missingLabel,
  nextCell,
  offBoardTasks,
  taskCells,
  taskAt,
  type Cell,
  type Task,
} from '../lib/boardRules';
import { answerWithin } from '../lib/connection';
import { tasksNeeded, type Game } from '../lib/gameRules';
import { isNoLongerPreparing } from '../lib/games';
import type { PlayState } from '../lib/lastState';
import type { BoardCell } from '../lib/playRules';
import { PATIENCE_MS } from '../lib/savedRules';
import { CELL_TAKEN, loadCreatorName, loadTasks, placeTask, swapCells } from '../lib/tasks';
import { CellText } from './CellText';
import { CellDialog, type DialogMode, type LateAnswer } from './CellDialog';
import type { Witness } from './ConfirmationCard';
import { Eyebrow } from './Layout';
import { OwnBoard, type RankingSync } from './PlaySection';
import { ProofIcons } from './ProofIcons';
import { StartGame } from './StartGame';

type Props = {
  game: Game;
  /** Aufgaben und eigenes Brett, wie sie zusammen mit dem Spiel geladen wurden; das Brett gibt es erst nach dem Start. */
  initial: PlayState;
  /** `initial` ist noch von vor dem Start; dann lädt das eigene Brett selbst (Issue 156). */
  startedSinceLoaded: boolean;
  userId: string;
  /** Größe und Freifeld wie gerade eingestellt, auch wenn das Speichern noch läuft; so passt das Brett sofort. */
  size: number;
  freeCell: boolean;
  /** Nach „Spiel starten“ lädt die Spielseite neu (#6). */
  onStarted: () => void;
  /**
   * Eine Änderung vor dem Start ist gescheitert, weil das Spiel inzwischen gestartet oder vorbei ist (Issue 80). Mit
   * `dialogOpen` soll die Seite noch nicht wechseln; ist das Fenster zu, kommt der Aufruf noch einmal ohne.
   */
  onOutdated: (message: string, dialogOpen: boolean) => void;
  /** Wie oft auf dieser Seite schon eine Einstellung gespeichert wurde. */
  settingsSaved: number;
  ranking: RankingSync;
  /** Nach dem Start: das eigene Brett, sooft es sich ändert (#42). */
  onCells: (cells: BoardCell[]) => void;
  /** Die anderen Mitspieler, für „Wer war dabei?“ (#8). */
  witnesses: Witness[];
};

/**
 * Was die angemeldete Person vor dem Start mit dem Brett tun darf: der Ersteller füllt, alle anderen lesen. Nach dem
 * Start korrigiert der Ersteller von der Karte seines Bretts aus (#6). Die Datenbank prüft dasselbe noch einmal selbst.
 */
function modeOf(game: Game, userId: string): DialogMode {
  return game.creatorId === userId ? 'fill' : 'read';
}

/** Folgt, sobald das Brett neu geladen ist; `loaded` ist falsch, wenn das scheiterte oder zu lange dauert. */
type AfterLoad = (loaded: boolean) => void;

/**
 * Lädt die Aufgaben neu, sobald sich das Spiel ändert (z. B. Größe oder Freifeld gespeichert, weil die Datenbank dann
 * Aufgaben nach „Nicht mehr auf dem Brett“ verschiebt) und nach Tauschen oder Zurückholen. Beim ersten Zeichnen nicht:
 * Die Aufgaben kommen dann zusammen mit dem Spiel. `reload` nimmt mit, woran eine Änderung gescheitert ist; das
 * bleibt auch nach dem Neuladen stehen, bis die nächste gelingt (Issue 80).
 */
function useTasks(game: Game, initial: Task[], settingsSaved: number) {
  const [tasks, setTasks] = useState(initial);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Gilt nur, solange seitdem keine Einstellung gespeichert wurde; auch das ist eine gelungene Änderung (G125).
  const [failure, setFailure] = useState<{ text: string; settingsSaved: number } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const first = useRef(true);
  const waiting = useRef<AfterLoad[]>([]);
  const loadingNow = useRef(false);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let active = true;
    loadingNow.current = true;
    const queue = waiting.current;
    // Nur wer vor dieser Abfrage wartete, bekommt ihre Antwort; überholt sie eine neuere, wartet er auf die.
    const mine = queue.splice(0);
    const settle = (loaded: boolean) => {
      for (const done of mine.splice(0)) done(loaded);
    };
    const loading = loadTasks(game.id).then((result) => {
      if (!active) return result;
      loadingNow.current = false;
      setLoadError(result.error);
      if (!result.error) setTasks(result.tasks);
      settle(!result.error);
      return result;
    });
    // Bei wackligem Netz wartet niemand auf alle Wiederholungen; das Brett zeigt die Antwort, sobald sie doch kommt.
    if (mine.length > 0) void answerWithin(loading, PATIENCE_MS).then((answer) => answer ?? settle(false));
    return () => {
      active = false;
      queue.push(...mine.splice(0));
    };
  }, [game, attempt]);
  const reload = (failed: string | null = null) => {
    setFailure(failed === null ? null : { text: failed, settingsSaved });
    setAttempt((count) => count + 1);
  };
  /** Nach gelungenem Füllen oder Leeren; war das Fenster schon zu, kann die Meldung neuer sein und bleibt (Issue 76). */
  const change = (next: (tasks: Task[]) => Task[], late: boolean) => {
    if (!late) setFailure(null);
    setTasks(next);
    // Was gerade lädt, kann vor dieser Änderung gelesen sein und nähme sie wieder vom Brett (Issue 168, Prüfung M2).
    if (loadingNow.current) setAttempt((count) => count + 1);
  };
  const failed = failure?.settingsSaved === settingsSaved ? failure.text : null;
  /** Lädt neu und lässt stehen, woran eine Änderung gescheitert ist; `done` folgt genau einmal, zusammen mit dem neuen Stand. */
  const refresh = (done?: AfterLoad) => {
    if (done) waiting.current.push(done);
    setAttempt((count) => count + 1);
  };
  return { tasks, setTasks: change, error: failed ?? loadError, reload, refresh };
}

type Board = {
  tasks: Task[];
  setTasks: (change: (tasks: Task[]) => Task[], late: boolean) => void;
  /** Lädt die Aufgaben neu und lässt Meldungen stehen; nur vor dem Start nötig, danach leert oder tauscht niemand mehr. */
  refresh?: (done?: AfterLoad) => void;
  size: number;
  freeCell: boolean;
};

type LateFailure = { cell: Cell; text: string; seen: boolean };

const sameCell = (a: Cell, b: Cell) => a.row === b.row && a.column === b.column;

/**
 * Speichern oder Leeren, das erst nach „Abbrechen“ gescheitert ist (Issue 76, G127): Die Meldung steht mit der Nummer des
 * Felds am Brett. Sie bleibt, bis dieses Feld gespeichert ist oder eine andere Änderung am Brett gelingt, bei der man sie
 * schon sehen konnte: Hinter einem offenen Fenster oder den Einstellungen steht sie verdeckt.
 */
function useLateFailures(size: number, freeCell: boolean) {
  const [failures, setFailures] = useState<LateFailure[]>([]);
  return {
    messages: failures
      .filter(({ cell }) => taskCells(size, freeCell).some((entry) => sameCell(entry, cell)))
      .map((failure) => `Feld ${cellNumber(failure.cell, size)}: ${failure.text}`),
    add: (cell: Cell, text: string) =>
      setFailures((current) => [...current.filter((entry) => !sameCell(entry.cell, cell)), { cell, text, seen: false }]),
    /** Jemand tippt auf das Brett; was dort steht, war also zu sehen. */
    seen: () => setFailures((current) => current.map((entry) => ({ ...entry, seen: true }))),
    /** Eine Änderung ist gelungen, bei `cell` an diesem Feld. */
    succeeded: (cell?: Cell) =>
      setFailures((current) => current.filter((entry) => !entry.seen && !(cell && sameCell(entry.cell, cell)))),
  };
}

/**
 * Welches Feld gerade im Fenster offen ist; „Speichern und weiter“ öffnet das nächste (B1). Nach dem Start lassen sich
 * nur gefüllte Felder korrigieren, deshalb springt es dann zum nächsten gefüllten. Nach dem Start (#6) bekommt es die
 * Aufgaben so, wie sie auf dem eigenen Brett liegen. `late` heißt: Das Fenster, aus dem gespeichert wurde, ist schon
 * zu; dann bleibt, was jetzt offen ist (Issue 76).
 */
export function useOpenCell({ tasks, setTasks, refresh, size, freeCell }: Board, onlyFilled: boolean) {
  const [open, setOpen] = useState<Cell | null>(null);
  const [busyCells, setBusyCells] = useState<Cell[]>([]);
  // Als Ref, weil das Brett zwischen „Speichern“ und der Antwort neu geladen haben kann (Issue 168, Prüfung M1).
  const latest = useRef(tasks);
  useEffect(() => {
    latest.current = tasks;
  }, [tasks]);
  const failures = useLateFailures(size, freeCell);
  const [lateAnswers, setLateAnswers] = useState<LateAnswer[]>([]);
  const answeredLate = (answer: LateAnswer) =>
    setLateAnswers((current) => [...current.filter((entry) => !sameCell(entry.cell, answer.cell)), answer]);

  function following(cell: Cell): Cell | null {
    let next = nextCell(cell, size, freeCell);
    while (next && onlyFilled && !taskAt(tasks, next)) next = nextCell(next, size, freeCell);
    return next;
  }

  const setBusy = (cell: Cell, busy: boolean) =>
    setBusyCells((current) => [...current.filter((entry) => !sameCell(entry, cell)), ...(busy ? [cell] : [])]);

  /**
   * Die gespeicherte Aufgabe liegt inzwischen auf einem anderen Feld als hier gezeigt (Issue 168). Was wo steht, weiß dann
   * nur die Datenbank: Bis das Brett neu geladen ist, bleibt das Fenster offen, und erst danach geht es zu oder weiter.
   * Scheitert das, geht es nur zu, damit die Meldung am Brett zu sehen ist. Ein inzwischen geöffnetes Fenster bleibt.
   */
  function reloadMoved(cell: Cell, next: boolean) {
    setBusy(cell, true);
    refresh?.((loaded) => {
      setBusy(cell, false);
      // Verglichen wird das Objekt selbst: Ist dasselbe Feld zu und wieder auf, ist es ein anderes.
      setOpen((current) => (current !== cell ? current : next && loaded ? following(cell) : null));
    });
  }

  /** Für das Fenster dieses Felds; was es meldet, gilt für dieses Feld, auch wenn inzwischen ein anderes offen ist. */
  const dialogFor = (cell: Cell) => ({
    // Geht das Fenster wieder auf, wartet „Speichern“ auf die erste Antwort; sonst könnte sie die neuere überholen (G128).
    busy: busyCells.some((entry) => sameCell(entry, cell)),
    swapBlocked: busyCells.length > 0,
    lateAnswer: lateAnswers.find((entry) => sameCell(entry.cell, cell)) ?? null,
    onBusy: (busy: boolean) => setBusy(cell, busy),
    onSaved: (task: Task, next: boolean, late: boolean) => {
      const shown = latest.current.find((entry) => entry.id === task.id) ?? cell;
      const moved = refresh !== undefined && !(shown.row === task.row && shown.column === task.column);
      // Bis neu geladen ist, bleibt die Aufgabe auf ihrem alten Platz; sonst sähe er so lange leer aus (V97).
      const entry = moved ? { ...task, row: shown.row, column: shown.column } : task;
      setTasks((current) => [...current.filter(({ id }) => id !== task.id), entry], late);
      failures.succeeded(cell);
      if (late) answeredLate({ cell, task });
      if (moved) reloadMoved(cell, next);
      else if (!late) setOpen(next ? following(cell) : null);
    },
    onCleared: (id: string, outdated: boolean, late: boolean) => {
      setTasks((current) => current.filter((entry) => entry.id !== id), late);
      failures.succeeded(cell);
      if (late) answeredLate({ cell, task: undefined });
      else setOpen(null);
      // Auf dem anderen Gerät kann inzwischen eine neue Aufgabe auf dem Feld stehen (Issue 60).
      if (outdated) refresh?.();
    },
    onFailed: (message: string, late: boolean) => {
      if (late) failures.add(cell, message);
      // Schließt man das Fenster, zeigt das Brett dann die andere Aufgabe (Issue 150); das Fenster selbst bleibt, wie es ist.
      if (message === CELL_TAKEN) refresh?.();
    },
  });

  /** Tippen auf ein Feld des Bretts. */
  const tap = (cell: Cell) => {
    failures.seen();
    setOpen(cell);
  };

  // Was Felder verschiebt oder das Spiel startet, wartet so lange: Sonst überholte eine ältere Eingabe eine neuere, oder
  // ein Scheitern bliebe nach dem Start ungesagt (Issue 76, Prüfung M1 und M2).
  return { open, setOpen, tap, dialogFor, failures, waiting: busyCells.length > 0 };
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
  if (props.game.startedAt !== null)
    return (
      <OwnBoard
        game={props.game}
        userId={props.userId}
        initial={props.startedSinceLoaded ? null : props.initial}
        ranking={props.ranking}
        onCells={props.onCells}
        witnesses={props.witnesses}
      />
    );
  return <PreparationBoard {...props} />;
}

/**
 * Liefert die Prüfung einer Meldung. Heißt sie, dass das Spiel nicht mehr in Vorbereitung ist, erfährt es die Spielseite
 * sofort. Ist noch ein Fenster offen, erfährt sie es beim Schließen noch einmal und baut das Brett erst dann neu auf: So
 * lange bleibt Eingetipptes lesbar (Issue 80, G126). Kommt die Antwort erst nach dem Neuaufbau, gilt das Fenster als zu.
 */
function useOutdated(dialogOpen: boolean, onOutdated: Props['onOutdated']) {
  const isOpen = useRef(false);
  const found = useRef<string | null>(null);
  useEffect(() => {
    isOpen.current = dialogOpen;
    if (!dialogOpen && found.current) onOutdated(found.current, false);
    return () => {
      isOpen.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onOutdated ändert sich bei jedem Zeichnen, tut aber immer dasselbe
  }, [dialogOpen]);
  return (message: string | null): boolean => {
    if (message === null || !isNoLongerPreparing(message)) return false;
    found.current = message;
    onOutdated(message, isOpen.current);
    return true;
  };
}

/** Das Brett vor dem Start (Issue #33): füllen, tauschen, zurückholen, starten (#6); Mitspieler nur lesend. */
function PreparationBoard({ game, initial, userId, size, freeCell, onStarted, onOutdated, settingsSaved, witnesses }: Props) {
  const { tasks, setTasks, error, reload, refresh } = useTasks(game, initial.tasks, settingsSaved);
  const mode = modeOf(game, userId);
  const { open, setOpen, tap, dialogFor, failures, waiting } = useOpenCell({ tasks, setTasks, refresh, size, freeCell }, mode !== 'fill');
  const foundOutdated = useOutdated(open !== null, onOutdated);
  // Nach Tauschen und Zurückholen; ist die Seite veraltet, zeigt die Spielseite die Meldung (Issue 80).
  const moved = (failed: string | null) => {
    if (failed === null) failures.succeeded();
    if (!foundOutdated(failed)) reload(failed);
  };
  const swap = useSwap(game.id, moved);
  const visible = game.creatorId === userId || game.startedAt !== null || game.tasksVisibleBeforeStart;

  if (!visible) return <Waiting creatorId={game.creatorId} players={witnesses} />;

  return (
    <section aria-labelledby="board-title">
      <Eyebrow>
        <span id="board-title">Brett</span>
      </Eyebrow>
      <BoardGrid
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
          onStarted={onStarted}
        />
      )}
      <BoardErrors texts={[...(error ? [error] : []), ...failures.messages]} />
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
  tasks: Task[];
  size: number;
  freeCell: boolean;
  mode: DialogMode;
  swapFrom: Cell | null;
  onTap: (cell: Cell) => void;
};

/** Die Felder des Bretts, zeilenweise; das Freifeld zeigt „Frei“ und lässt sich nicht antippen. */
function BoardGrid({ tasks, size, freeCell, mode, swapFrom, onTap }: GridProps) {
  return (
    <div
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
              <span className="cell-text">Frei</span>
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
  return (
    <button
      type="button"
      data-cell
      className={picked ? 'cell picked' : 'cell'}
      aria-pressed={picked || undefined}
      disabled={disabled}
      onClick={onTap}
    >
      {/* Vorgelesen wird „Feld 3: Kopfstand mit Skiern“, dann „Nachweis: Foto oder Bestätigung“ (ProofIcons). */}
      <span className="visually-hidden">{`Feld ${cellNumber(cell, size)}: ${task ? '' : 'leer'}`}</span>
      <CellText task={task} size={size} />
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
  onStarted: () => void;
};

/**
 * Für den Ersteller vor dem Start: wie viel noch fehlt oder, wenn nichts mehr fehlt, „Spiel starten“ (#6); der Hinweis
 * beim Tauschen und „Nicht mehr auf dem Brett“.
 */
function FillStatus({ game, tasks, size, freeCell, swap, waiting, ...on }: FillProps) {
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
          {missing ? <p>{missing}</p> : <StartGame game={game} parkedCount={parked.length} waiting={waiting} onStarted={on.onStarted} />}
        </div>
      )}
      {parked.length > 0 && (
        <div className="card parked">
          <Eyebrow>
            <span id={`parked-${game.id}`}>Nicht mehr auf dem Brett</span>
          </Eyebrow>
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

/**
 * Mitspieler vor dem Start bei ausgeschaltetem Schalter: „Tom bereitet das Brett noch vor.“ (V6). Lässt sich der Name
 * ohne Netz nicht laden, gilt der aus der Mitspielerliste (#40).
 */
function Waiting({ creatorId, players }: { creatorId: string; players: Witness[] }) {
  const known = players.find((player) => player.userId === creatorId)?.name ?? null;
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void loadCreatorName(creatorId).then((result) => {
      if (!active) return;
      setName(result.name ?? known);
      setError(known ? null : result.error);
    });
    return () => {
      active = false;
    };
  }, [creatorId, known]);

  return (
    <section className="card" aria-busy={(!name && !error) || undefined}>
      {name && <p>{name} bereitet das Brett noch vor.</p>}
      {error && (
        <p className="message" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
