import { useEffect, useRef, useState } from 'react';
import {
  TASK_MESSAGES,
  cellNumber,
  firstEmptyCell,
  isFreeCell,
  missingCount,
  missingLabel,
  nextCell,
  offBoardTasks,
  taskAt,
  type Cell,
  type Task,
} from '../lib/boardRules';
import { tasksNeeded, type Game } from '../lib/gameRules';
import { isNoLongerPreparing } from '../lib/games';
import type { PlayState } from '../lib/lastState';
import type { BoardCell } from '../lib/playRules';
import { loadCreatorName, loadTasks, placeTask, swapCells } from '../lib/tasks';
import { CellText } from './CellText';
import { CellDialog, type DialogMode } from './CellDialog';
import type { Witness } from './ConfirmationCard';
import { Eyebrow } from './Layout';
import { OwnBoard, type RankingSync } from './PlaySection';
import { ProofIcons } from './ProofIcons';
import { StartGame } from './StartGame';

type Props = {
  game: Game;
  /** Aufgaben und eigenes Brett, wie sie zusammen mit dem Spiel geladen wurden; das Brett gibt es erst nach dem Start. */
  initial: PlayState;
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
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let active = true;
    void loadTasks(game.id).then((result) => {
      if (!active) return;
      setLoadError(result.error);
      if (!result.error) setTasks(result.tasks);
    });
    return () => {
      active = false;
    };
  }, [game, attempt]);
  const reload = (failed: string | null = null) => {
    setFailure(failed === null ? null : { text: failed, settingsSaved });
    setAttempt((count) => count + 1);
  };
  /** Nach gelungenem Füllen oder Leeren. */
  const change = (next: (tasks: Task[]) => Task[]) => {
    setFailure(null);
    setTasks(next);
  };
  const failed = failure?.settingsSaved === settingsSaved ? failure.text : null;
  return { tasks, setTasks: change, error: failed ?? loadError, reload };
}

type Board = {
  tasks: Task[];
  setTasks: (change: (tasks: Task[]) => Task[]) => void;
  /** Lädt die Aufgaben neu; nur vor dem Start nötig, danach leert niemand mehr ein Feld. */
  reload?: () => void;
  size: number;
  freeCell: boolean;
};

/**
 * Welches Feld gerade im Fenster offen ist; „Speichern und weiter“ öffnet das nächste (B1). Nach dem Start lassen sich
 * nur gefüllte Felder korrigieren, deshalb springt es dann zum nächsten gefüllten. Nach dem Start (#6) bekommt es die
 * Aufgaben so, wie sie auf dem eigenen Brett liegen.
 */
export function useOpenCell({ tasks, setTasks, reload, size, freeCell }: Board, onlyFilled: boolean) {
  const [open, setOpen] = useState<Cell | null>(null);

  function following(cell: Cell): Cell | null {
    let next = nextCell(cell, size, freeCell);
    while (next && onlyFilled && !taskAt(tasks, next)) next = nextCell(next, size, freeCell);
    return next;
  }

  return {
    open,
    setOpen,
    saved: (task: Task, next: boolean) => {
      setTasks((current) => [...current.filter((entry) => entry.id !== task.id), task]);
      setOpen(next && open ? following(open) : null);
    },
    cleared: (id: string, outdated: boolean) => {
      setTasks((current) => current.filter((entry) => entry.id !== id));
      setOpen(null);
      // Auf dem anderen Gerät kann inzwischen eine neue Aufgabe auf dem Feld stehen (Issue 60).
      if (outdated) reload?.();
    },
  };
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
      if (!from || (from.row === cell.row && from.column === cell.column)) return;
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
        initial={props.initial}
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
  const { tasks, setTasks, error, reload } = useTasks(game, initial.tasks, settingsSaved);
  const mode = modeOf(game, userId);
  const { open, setOpen, saved, cleared } = useOpenCell({ tasks, setTasks, reload, size, freeCell }, mode !== 'fill');
  const foundOutdated = useOutdated(open !== null, onOutdated);
  // Nach Tauschen und Zurückholen; ist die Seite veraltet, zeigt die Spielseite die Meldung (Issue 80).
  const moved = (failed: string | null) => foundOutdated(failed) || reload(failed);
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
        onTap={(cell) => (swap.from ? void swap.with(cell) : setOpen(cell))}
      />
      {mode === 'fill' && (
        <FillStatus
          game={game}
          tasks={tasks}
          size={size}
          freeCell={freeCell}
          swapping={swap.from !== null}
          onCancelSwap={swap.cancel}
          onPlaced={moved}
          onStarted={onStarted}
        />
      )}
      {error && <BoardError text={error} />}
      {open && (
        <CellDialog
          key={`${open.row}-${open.column}`}
          gameId={game.id}
          size={size}
          freeCell={freeCell}
          tasks={tasks}
          defaultProofTypes={game.defaultProofTypes}
          cell={open}
          task={taskAt(tasks, open)}
          mode={mode}
          onSaved={saved}
          onCleared={cleared}
          onFailed={foundOutdated}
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

function BoardError({ text }: { text: string }) {
  return (
    <p className="message" role="alert">
      {text}
    </p>
  );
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
            picked={swapFrom?.row === cell.row && swapFrom.column === cell.column}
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
  swapping: boolean;
  onCancelSwap: () => void;
  /** Nach „Zurückholen“, mit der Meldung, falls es gescheitert ist. */
  onPlaced: (error: string | null) => void;
  onStarted: () => void;
};

/**
 * Für den Ersteller vor dem Start: wie viel noch fehlt oder, wenn nichts mehr fehlt, „Spiel starten“ (#6); der Hinweis
 * beim Tauschen und „Nicht mehr auf dem Brett“.
 */
function FillStatus({ game, tasks, size, freeCell, swapping, onCancelSwap, onPlaced, onStarted }: FillProps) {
  const missing = missingLabel(missingCount(tasks, size, freeCell));
  const parked = offBoardTasks(tasks, size, freeCell);
  const empty = firstEmptyCell(tasks, size, freeCell);

  async function bringBack(task: Task) {
    if (!empty) return;
    onPlaced(await placeTask(game.id, task.id, empty));
  }

  return (
    <>
      {swapping ? (
        <div className="swap-hint" role="status">
          <p>{TASK_MESSAGES.pickSwapTarget}</p>
          <button type="button" className="cancel" onClick={onCancelSwap}>
            Abbrechen
          </button>
        </div>
      ) : (
        <div className="board-status">
          <p>Nötig sind {tasksNeeded(size, freeCell)} Aufgaben.</p>
          {missing ? <p>{missing}</p> : <StartGame game={game} parkedCount={parked.length} onStarted={onStarted} />}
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
                <button type="button" className="neutral" disabled={!empty} onClick={() => void bringBack(task)}>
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
