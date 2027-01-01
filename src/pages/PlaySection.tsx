import { useEffect, useState, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { fullLines } from '../lib/bingoRules';
import { cellNumber, isFreeCell, taskAt, type Cell, type Task } from '../lib/boardRules';
import { uncheckCell } from '../lib/boards';
import { withdrawRequest } from '../lib/confirmations';
import { onReconnect } from '../lib/connection';
import { gameStatus, type Game } from '../lib/gameRules';
import { loadPlayState, type PlayState } from '../lib/lastState';
import { PLAY_MESSAGES, doneLabel, isWaiting, placeOnBoard, type BoardCell } from '../lib/playRules';
import { useQueue } from '../lib/queue';
import { SAVED, loadOrSaved } from '../lib/saved';
import { onSent, withFields } from '../lib/sent';
import { REQUEST_WAITS, withWaiting, type EntryKind } from '../lib/waitingRules';
import { useOpenCell } from './BoardSection';
import { CellDialog } from './CellDialog';
import { CellText } from './CellText';
import type { ConfirmationActions, Witness } from './ConfirmationCard';
import { WorkScreen } from './Layout';
import { PlayCard, type CardMode } from './PlayCard';
import { ProofIcons } from './ProofIcons';
import { usePhotos } from './usePhotos';
import { useSubmit, type Submit } from './useSubmit';
import { CloudSign } from './Waiting';

/**
 * Hält Aufgaben und Brett einer Person und lädt beides neu, wenn man in die App zurückkehrt; dazwischen gibt es keine
 * Live-Aktualisierung (Akzeptanzkriterium „Stand beim Öffnen bzw. beim Zurückkehren in die App“). Ohne `own.initial`
 * lädt es sofort (Issue 156); ein fremdes Brett (`own` ist `null`, S7) ebenso, ohne Netz den gespeicherten Stand (#40).
 * `own.onReload` lädt mit, was sonst noch vom Stand abhängt (Rangliste, #7). Kommt das Netz nach einem Funkloch zurück,
 * lädt es ebenfalls neu.
 */
function usePlay(gameId: string, ownerId: string, own: { initial: PlayState | null; onReload: () => void } | null) {
  const initial = own?.initial ?? null;
  const isOwn = own !== null;
  const [state, setState] = useState<PlayState | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const load = () => loadPlayState(gameId, ownerId);
    const reload = () => {
      if (document.visibilityState !== 'visible') return;
      own?.onReload();
      // Das eigene Brett liegt mit dem ganzen Spiel auf dem Handy; hier geht es nur noch um neuere Stände.
      const show = ({ data, error: failed }: Awaited<ReturnType<typeof load>>) => {
        if (!active) return;
        setError(failed);
        if (data) setState(data);
      };
      if (!isOwn) void loadOrSaved(SAVED.board(gameId, ownerId), load, show);
      else void load().then(show);
    };
    if (initial === null || attempt > 0) reload();
    document.addEventListener('visibilitychange', reload);
    const unsubscribe = onReconnect(reload);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', reload);
    };
    // `initial` zählt nur beim ersten Mal; danach hält dieser Baustein den Stand selbst. `own` ändert sich bei
    // jedem Zeichnen, tut aber immer dasselbe.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sonst lüde jedes Zeichnen der Spielseite neu
  }, [gameId, ownerId, attempt]);

  // Was hinausgegangen ist, zeigt das eigene Brett sofort, ohne auf das Neuladen zu warten (#41).
  useEffect(() => {
    if (!isOwn) return undefined;
    return onSent((sentGame, taskId, fields) => {
      if (sentGame === gameId) setState((current) => current && { ...current, cells: withFields(current.cells, taskId, fields) });
    });
  }, [gameId, isOwn]);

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
  /** Was hier auf Netz wartet (#41); `null`, wenn nichts. */
  queued: EntryKind | null;
  /** Teil einer vollen Reihe (#7). */
  bingo: boolean;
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

/**
 * Ein Feld nach dem Start; vorgelesen z. B. „Feld 7: Glühwein getrunken, erledigt“, in einer vollen Reihe dazu
 * „Bingo“, vor einer Bestätigung „wartet auf Bestätigung“. Das Freifeld ist immer erledigt und lässt sich antippen, damit die Karte sagt, warum (G9).
 */
function PlayCell({ cell, size, task, free, checked, waiting, queued, bingo, onTap }: CellProps) {
  const spoken = spokenState({ done: free || checked, waiting, queued, bingo });
  return (
    <button
      type="button"
      data-cell
      className={cellLook(free, checked, bingo)}
      disabled={!free && !task}
      onClick={onTap}
    >
      <span className="visually-hidden">{`Feld ${cellNumber(cell, size)}: ${task || free ? '' : 'leer'}`}</span>
      {free ? <span className="cell-text">Frei</span> : <CellText task={task} size={size} />}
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
            queued={own?.waiting?.kind ?? null}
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
  /** Fremdes Brett: wie die Person heißt (#9, S34). */
  ownerName?: string;
  /** Der Stand hier ist veraltet, z. B. weil Carla inzwischen bestätigt hat (#8, G16): neu laden. */
  onStale: () => void;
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
function useCheck({ setState, onChanged, onStale }: BoardProps, task: Task | undefined, send: Submit, close: () => void) {
  const changed = (change: (cells: BoardCell[]) => BoardCell[]) => {
    setState((current) => current && { ...current, cells: change(current.cells) });
    onChanged?.();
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
    const { error, refused } = await uncheckCell(task.id);
    if (refused) onStale();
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
  const { witnesses = [], setState, onStale } = props;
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
      const { error, refused } = await withdrawRequest(own.confirmation.requestId);
      if (refused) onStale();
      if (error) return error;
      setState((current) => current && { ...current, cells: withFields(current.cells, own.taskId, { confirmation: null }) });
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
} & Pick<ComponentProps<typeof CellDialog>, 'busy' | 'lateAnswer' | 'onBusy' | 'onSaved' | 'onCleared' | 'onFailed'>;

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
  { game, ownerId, onStale }: BoardProps,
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

/**
 * Zähler, Brett und Karte eines gestarteten Spiels. Der Ersteller korrigiert von der Karte aus (S8), mit dem Fenster
 * aus #33; „Speichern und weiter“ folgt dabei den Feldern seines eigenen Bretts.
 */
function PlayBoard(props: BoardProps) {
  const { game, ownerId, userId, state, setState } = props;
  const placed = placeOnBoard(state.tasks, state.cells);
  const setTasks = (change: (tasks: Task[]) => Task[]) =>
    setState((current) => current && { ...current, tasks: change(current.tasks) });
  const { open, setOpen, tap, dialogFor, failures } = useOpenCell(
    { tasks: placed, setTasks, size: game.size, freeCell: game.freeCell },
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
  const closeCard = () => {
    photos.closed(task?.id);
    setOpen(null);
  };

  return (
    <>
      <p className="board-count">{doneLabel(cells, game.size, game.freeCell)}</p>
      <PlayGrid
        game={game}
        placed={placed}
        cells={cells}
        onTap={(cell) => {
          setCorrecting(false);
          tap(cell);
        }}
      />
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

/**
 * Neuladen ist gescheitert (etwa ohne Netz beim Zurückkehren in die App): Meldung mit „Nochmal
 * versuchen“. Der zuletzt geladene Stand bleibt darüber stehen; ein gelungenes Neuladen nimmt die Meldung weg.
 */
export function ReloadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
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
 * Rangliste (#7), offene Anfragen (#8) und Verlauf (#9), soweit sie das Brett angehen: neu laden, und die Meldung, wenn das scheitert.
 */
export type RankingSync = { refresh: () => void; error: string | null };

type OwnProps = {
  game: Game;
  userId: string;
  /** `null`: noch nicht geladen; dann lädt das Brett selbst (Issue 156). */
  initial: PlayState | null;
  ranking: RankingSync;
  witnesses: Witness[];
  /** Meldet die Felder, sooft sie sich ändern (#42). */
  onCells: (cells: BoardCell[]) => void;
};

/**
 * Das eigene Brett nach dem Start (Issue #6), im Reiter „Brett“ (Issue 132). Zeigt auch, wenn die
 * Rangliste oder die Anfragen nicht neu laden, damit ohne Netz nur eine Meldung dasteht; „Nochmal versuchen“ lädt alles.
 */
export function OwnBoard({ game, userId, initial, ranking, witnesses, onCells }: OwnProps) {
  const { state, setState, error, retry } = usePlay(game.id, userId, { initial, onReload: ranking.refresh });
  const cells = state?.cells;
  useEffect(() => {
    if (cells) onCells(cells);
  }, [cells, onCells]);
  const message = error ?? ranking.error;
  return (
    <section aria-label="Brett">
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
      {!state && <div className="card" aria-busy={!message || undefined} />}
      {message && <ReloadFailed message={message} onRetry={retry} />}
    </section>
  );
}

/** Wessen Brett man ansieht; aus der Rangliste. */
export type BoardOwner = { userId: string; name: string };

type OtherProps = {
  game: Game;
  userId: string;
  player: BoardOwner;
  /** Der Ersteller hat ein Foto entfernt (#9, S34). */
  onChanged: () => void;
  onBack: () => void;
};

/** „Brett von Ben“ (S7): nur lesen; der Ersteller kann Fotos entfernen (#9). Stand beim Öffnen und beim Zurückkehren in die App. */
export function OtherBoardScreen({ game, userId, player, onChanged, onBack }: OtherProps) {
  const { state, setState, error, retry } = usePlay(game.id, player.userId, null);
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
          setState={setState}
          ownerName={player.name}
          onChanged={onChanged}
          onStale={retry}
        />
      )}
      {!state && <div className="card" aria-busy={!error || undefined} />}
      {error && <ReloadFailed message={error} onRetry={retry} />}
    </WorkScreen>
  );
}
