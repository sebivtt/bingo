import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  cellNumber,
  checkTask,
  duplicateHint,
  needsKeyword,
  proofLabel,
  suggestKeyword,
  type Cell,
  type Task,
} from '../lib/boardRules';
import { PROOF_TYPE_LABELS, toggleProofType, type ProofType } from '../lib/gameRules';
import { canCheckHere } from '../lib/playRules';
import { changedFields, correctTask, deleteTask, saveTask } from '../lib/tasks';
import { CardTitle, cardTitleIds, openCard } from './CardTitle';
import { useClosed, useHeldPage } from './useHeldPage';

/**
 * Was das Fenster erlaubt: vor dem Start alles (`fill`), nach dem Start nur Text und Stichwort (`correct`, BRT-05),
 * für Mitspieler und nach dem Ende nur lesen (`read`).
 */
export type DialogMode = 'fill' | 'correct' | 'read';

type Board = { gameId: string; size: number; freeCell: boolean; tasks: Task[]; defaultProofTypes: ProofType[] };

/** Was eine eigene späte Antwort auf einem Feld hinterließ: die gespeicherte Aufgabe oder, nach dem Leeren, keine. */
export type LateAnswer = { cell: Cell; task: Task | undefined };

type Props = Board & {
  cell: Cell;
  task: Task | undefined;
  /** Die letzte späte Antwort zu diesem Feld (Issue 76). */
  lateAnswer: LateAnswer | null;
  mode: DialogMode;
  /** Dieses Feld wird gerade gespeichert oder geleert, vielleicht noch aus einem schon geschlossenen Fenster (Issue 76). */
  busy: boolean;
  onBusy: (busy: boolean) => void;
  // `late` heißt bei allen dreien: Die Antwort kam erst, nachdem dieses Fenster geschlossen war (Issue 76).
  /** Gespeichert; `next` heißt „Speichern und weiter“. */
  onSaved: (task: Task, next: boolean, late: boolean) => void;
  /** „Speichern“, ohne dass etwas geändert war: Gespeichert ist nichts (Issue 185, S171). */
  onUnchanged: (next: boolean) => void;
  /** Geleert; `place`: wo die Aufgabe zuletzt lag, `null`, wenn sie schon weg war. Dann ist das Brett hier veraltet. */
  onCleared: (id: string, place: Pick<Task, 'row' | 'column'> | null, late: boolean) => void;
  /** Speichern oder Leeren ist gescheitert; ist das Fenster noch offen, bleibt es das, mit der Meldung. */
  onFailed: (message: string, late: boolean) => void;
  /** Irgendein Feld wird noch gespeichert; Tauschen wartet so lange (Issue 76). */
  swapBlocked?: boolean;
  onSwap: () => void;
  onClose: () => void;
};

/**
 * Fenster eines Felds (Issue #33). Ein echtes Fenster des Browsers (`dialog`): Es liegt über der Seite, die Seite
 * dahinter lässt sich so lange nicht bedienen, und „Escape“ oder die Zurück-Geste schließen es.
 */
export function CellDialog(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const reading = props.mode === 'read';
  const edited = useEditedTask(props);
  useHeldPage('window');
  useHeldPage('input', !reading);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    if (reading) openCard(dialog);
    else dialog.showModal();
  }, [reading]);
  // Wird das Brett dahinter kleiner, heißt das Fenster weiter wie beim Öffnen.
  const [number] = useState(() => cellNumber(props.cell, props.size));

  return (
    <dialog
      ref={ref}
      className="cell-dialog"
      aria-labelledby={reading ? cardTitleIds('cell-dialog-title') : 'cell-dialog-title'}
      onCancel={(event) => {
        event.preventDefault();
        props.onClose();
      }}
    >
      {reading ? (
        <CardTitle id="cell-dialog-title" title={props.task?.text ?? ''} number={number} />
      ) : (
        <h2 id="cell-dialog-title">Feld {number}</h2>
      )}
      {reading ? <ReadOnly task={props.task} onClose={props.onClose} /> : <TaskForm {...props} task={edited.task} taskId={edited.id} />}
    </dialog>
  );
}

/** Für Mitspieler unter der Aufgabe: „Nachweis: Foto oder Bestätigung“ (M6); ohne Nachweis nichts (Issue 136, G112). */
function ReadOnly({ task, onClose }: { task: Task | undefined; onClose: () => void }) {
  return (
    <>
      {task && !canCheckHere(task.proofTypes) && <p>{proofLabel(task.proofTypes)}</p>}
      <button type="button" className="neutral" onClick={onClose}>
        Schließen
      </button>
    </>
  );
}

type Message = { field: 'text' | 'keyword' | 'form'; text: string } | null;

/**
 * Aufgabe, Stichwort und Nachweis im Fenster. Was Tom nicht angefasst hat, folgt dem Feld: Kommt eine späte Antwort an,
 * steht das eben Gespeicherte da, und „Speichern“ überschreibt es nicht mit dem alten Stand (Issue 76, G128). Das
 * Stichwort folgt dem ersten Wort der Aufgabe, bis Tom es selbst ändert (B3).
 */
function useInputs(task: Task | undefined, defaultProofTypes: ProofType[]) {
  const [typedText, setText] = useState<string | null>(null);
  const [typedKeyword, setKeyword] = useState<string | null>(null);
  const [chosenTypes, setProofTypes] = useState<ProofType[] | null>(null);
  const text = typedText ?? task?.text ?? '';
  const ownKeyword = task && task.keyword !== suggestKeyword(task.text) ? task.keyword : null;
  return {
    text,
    setText,
    keyword: typedKeyword ?? ownKeyword ?? suggestKeyword(text),
    setKeyword,
    proofTypes: chosenTypes ?? task?.proofTypes ?? defaultProofTypes,
    setProofTypes,
  };
}

/**
 * Die Aufgabe, die dieses Fenster bearbeitet: die vom Öffnen oder aus einer eigenen späten Antwort (Issue 76, G128). Lädt
 * das Brett dahinter neu und steht dort jetzt eine andere, bleibt es trotzdem dabei; sonst überschriebe „Speichern“ sie
 * ungefragt (Issue 150, V91). Ändert ein anderes Gerät dieselbe Aufgabe, zeigt das Fenster weiter deren neuen Stand.
 * `id` gilt auch für ein leeres Feld: Kam dessen neue Aufgabe an und nur die Antwort ging verloren, findet das Fenster sie so.
 */
function useEditedTask({ task, tasks, lateAnswer }: Props): { id: string; task: Task | undefined } {
  const [opened] = useState(() => ({ task, lateAnswer, newId: task?.id ?? crypto.randomUUID() }));
  const edited = lateAnswer && lateAnswer !== opened.lateAnswer ? lateAnswer.task : opened.task;
  const id = edited?.id ?? opened.newId;
  return { id, task: tasks.find((entry) => entry.id === id) ?? edited };
}

/** `task` und `taskId` aus `useEditedTask`. */
type FormProps = Props & { taskId: string };

/** Zustand und Speichern des Fensters; ohne Netz bleibt alles Eingetippte samt Häkchen stehen (G6, M10). */
function useTaskForm(props: FormProps) {
  const { cell, task, taskId: id, mode, size, onBusy } = props;
  const inputs = useInputs(task, props.defaultProofTypes);
  const { text, keyword, proofTypes } = inputs;
  const [message, setMessage] = useState<Message>(null);
  const closed = useClosed();

  function fail(text: string) {
    setMessage({ field: 'form', text });
    props.onFailed(text, closed.current);
  }

  async function save(next: boolean) {
    const checked = checkTask(text, keyword, size);
    if (!checked.ok) {
      setMessage({ field: checked.field, text: checked.message });
      return;
    }
    // Bis 5×5 bleibt ein früher eingegebenes Stichwort unberührt, falls das Brett wieder größer wird.
    const input = { text: checked.text, keyword: needsKeyword(size) ? checked.keyword : (task?.keyword ?? null), proofTypes };
    if (task && Object.keys(changedFields(task, input)).length === 0) return props.onUnchanged(next);
    onBusy(true);
    const result = task && mode === 'correct' ? await correctTask(task, input) : await saveTask(props.gameId, cell, id, task, input);
    onBusy(false);
    if (result.task) props.onSaved(result.task, next, closed.current);
    else fail(result.error ?? '');
  }

  async function clear() {
    onBusy(true);
    const { error, place } = await deleteTask(props.gameId, id);
    onBusy(false);
    if (error) fail(error);
    else props.onCleared(id, place, closed.current);
  }

  return { ...inputs, message, save, clear };
}

/** Eingaben eines Felds: Aufgabe, bei 6×6 und 7×7 das Stichwort, die Häkchen für den Nachweis und die Knöpfe. */
function TaskForm(props: FormProps) {
  const form = useTaskForm(props);
  // Nach dem Start darf auch das Stichwort nicht leer werden (unabhängige Prüfung, Befund 1).
  const keywordMissing = props.mode === 'correct' && needsKeyword(props.size) && form.keyword.trim() === '';
  const blocked = props.busy || form.text.trim() === '' || keywordMissing;
  const messageAt = (field: NonNullable<Message>['field']) => (form.message?.field === field ? form.message.text : null);
  const formMessage = messageAt('form');
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!blocked) void form.save(false);
      }}
    >
      <TaskText
        value={form.text}
        onChange={form.setText}
        message={messageAt('text')}
        hint={duplicateHint(form.text, props.tasks, props.size, props.freeCell, props.task?.id ?? null)}
      />
      {needsKeyword(props.size) && (
        <KeywordField
          value={form.keyword}
          onChange={form.setKeyword}
          message={messageAt('keyword')}
        />
      )}
      <ProofTypeChecks value={form.proofTypes} disabled={props.mode !== 'fill'} onChange={form.setProofTypes} />
      {formMessage && <Alert id="task-form-message">{formMessage}</Alert>}
      <button type="submit" className="confirm" disabled={blocked}>
        Speichern
      </button>
      <button type="button" className="confirm" disabled={blocked} onClick={() => void form.save(true)}>
        Speichern und weiter
      </button>
      {props.mode === 'fill' && props.task && (
        <FillButtons busy={props.busy} swapBlocked={props.swapBlocked ?? false} onSwap={props.onSwap} onClear={() => void form.clear()} />
      )}
      <button type="button" className="cancel" onClick={props.onClose}>
        Abbrechen
      </button>
    </form>
  );
}

/** Feld „Stichwort“, nur bei 6×6 und 7×7 (SPL-06). */
function KeywordField({ value, onChange, message }: { value: string; onChange: (value: string) => void; message: string | null }) {
  return (
    <>
      <label htmlFor="task-keyword">Stichwort</label>
      <input
        id="task-keyword"
        value={value}
        autoCapitalize="sentences"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-describedby={message ? 'task-keyword-message' : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {message && <Alert id="task-keyword-message">{message}</Alert>}
    </>
  );
}

/** „Tauschen“ und „Feld leeren“; beides nur vor dem Start und nur bei einem gefüllten Feld. */
function FillButtons({ busy, swapBlocked, onSwap, onClear }: { busy: boolean; swapBlocked: boolean; onSwap: () => void; onClear: () => void }) {
  return (
    <>
      <button type="button" className="neutral" disabled={busy || swapBlocked} onClick={onSwap}>
        Tauschen
      </button>
      <button type="button" className="danger" disabled={busy} onClick={onClear}>
        Feld leeren
      </button>
    </>
  );
}

type TaskTextProps = { value: string; onChange: (value: string) => void; message: string | null; hint: string | null };

/** Feld „Aufgabe“ mit Meldung und dem Hinweis auf eine gleiche Aufgabe („Steht schon auf Feld 7.“, B7). */
function TaskText({ value, onChange, message, hint }: TaskTextProps) {
  return (
    <>
      <label htmlFor="task-text">Aufgabe</label>
      <textarea
        id="task-text"
        rows={3}
        value={value}
        autoCapitalize="sentences"
        enterKeyHint="done"
        aria-describedby={message ? 'task-text-message' : hint ? 'task-text-hint' : undefined}
        // Eine Aufgabe ist eine Zeile; die Eingabetaste speichert, statt eine neue Zeile anzufangen.
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, ' '))}
      />
      {message && <Alert id="task-text-message">{message}</Alert>}
      {/* Immer da, damit die Vorlesefunktion den Hinweis ansagt, sobald er erscheint (Issue 87, D5). */}
      <div role="status" className="hint-place">
        {hint && (
          <p id="task-text-hint" className="hint">
            {hint}
          </p>
        )}
      </div>
    </>
  );
}

/** Die vier Häkchen „Keiner“, „Foto“, „Video“, „Bestätigung“ mit denselben Regeln wie die Voreinstellung (#32). */
function ProofTypeChecks({ value, disabled, onChange }: { value: ProofType[]; disabled: boolean; onChange: (types: ProofType[]) => void }) {
  return (
    <fieldset className="proof-types" disabled={disabled}>
      <legend>Nachweis</legend>
      {(Object.entries(PROOF_TYPE_LABELS) as [ProofType, string][]).map(([type, label]) => (
        <label key={type} className="switch">
          <input
            type="checkbox"
            checked={value.includes(type)}
            onChange={(event) => onChange(toggleProofType(value, type, event.target.checked))}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}

function Alert({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="message" role="alert">
      {children}
    </p>
  );
}
