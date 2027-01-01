import { useEffect, useRef, useState } from 'react';
import type { Task } from '../lib/boardRules';
import { shrinkPhoto } from '../lib/photoFile';
import { PHOTO_MESSAGES } from '../lib/photoRules';
import { removePhoto, sendEvidence } from '../lib/photos';
import type { BoardCell } from '../lib/playRules';
import { notSending } from '../lib/queue';
import type { EvidenceFile } from '../lib/queueStore';
import { prepareVideo } from '../lib/videoFile';
import type { EvidenceSource, PhotoActions, Upload } from './PhotoCard';
import { useClosed } from './useHeldPage';
import type { Submit } from './useSubmit';

type Options = {
  gameId: string;
  /** Wessen Brett zu sehen ist; hochgeladen wird nur aufs eigene. */
  ownerId: string;
  ended: boolean;
  tasks: Task[];
  cells: BoardCell[];
  /** Schickt ein neues Foto oder Video ab, oder es wartet auf Netz (#41). */
  send: Submit;
  /** Übernimmt die geänderten Felder. */
  onCells: (change: (cells: BoardCell[]) => BoardCell[]) => void;
  /** Schließt die Karte dieser Aufgabe, falls sie noch offen ist. */
  onDone: (taskId: string) => void;
  /** Fremdes Brett: Der Stand hier ist veraltet (G22), neu laden; das eigene lädt von selbst (`gameStore`). */
  onStale?: () => void;
  /** Bekommt die Meldung, wenn sich die Seite während des Hochladens neu aufgebaut hat (Issue 185). */
  onFailedLate?: (message: string) => void;
};

/** Macht aus der Auswahl eine Datei zum Hochladen, ohne Ortsangaben; oder die Meldung, warum das nicht geht. */
async function prepare(source: EvidenceSource): Promise<EvidenceFile | { problem: string }> {
  if ('video' in source) return prepareVideo(source.video);
  const file = await shrinkPhoto(source.photo);
  return file ? { file, ending: 'jpg', seconds: null, thumbnail: null } : { problem: PHOTO_MESSAGES.notAPhoto };
}

type SaveOptions = Pick<Options, 'gameId' | 'ownerId' | 'tasks' | 'cells' | 'send'>;

/** Speichert ein vorbereitetes Foto oder Video zu einem eigenen Feld; `change` übernimmt ein ersetztes. */
function useSave({ gameId, ownerId, tasks, cells, send }: SaveOptions, change: (taskId: string, fields: Partial<BoardCell>) => void) {
  const latest = useRef(cells);
  useEffect(() => {
    latest.current = cells;
  }, [cells]);

  /** Tauscht ein schon gesendetes Foto oder Video aus; das geht nur mit Netz (#41). Liefert die Meldung. */
  async function replace(taskId: string, replaces: string, evidence: EvidenceFile, onProgress: (percent: number) => void) {
    const phoneTime = new Date().toISOString();
    const entry = { id: crypto.randomUUID(), gameId, userId: ownerId, taskId, phoneTime, evidence, replaces };
    const { photo, seconds, checkedAt, error } = await sendEvidence(entry, onProgress);
    if (!error) change(taskId, { photo, seconds, checkedAt, removed: null, confirmation: null });
    return error;
  }

  /** Neu oder an Stelle des bisherigen; liefert die Meldung. */
  return async function save(cell: BoardCell, phoneTime: string, evidence: EvidenceFile, onProgress: (percent: number) => void) {
    // Geht das Wartende gerade hinaus, ist das neue danach ein gewöhnliches Ersetzen.
    if (cell.waiting) await notSending(cell.waiting.id);
    const { photo, waiting } = latest.current.find(({ taskId }) => taskId === cell.taskId) ?? cell;
    if (photo && !waiting) return replace(cell.taskId, photo, evidence, onProgress);
    const task = tasks.find(({ id }) => id === cell.taskId);
    if (!task) return null;
    const kind = evidence.thumbnail ? 'video' : 'photo';
    const result = await send({ task, kind, phoneTime, evidence, onProgress });
    return 'error' in result ? result.error : null;
  };
}

/**
 * Hochladen, Ersetzen und Löschen von Fotos und Videos auf einem Brett (Issues #9, #10). Das Hochladen gehört zum Brett, nicht zur Karte:
 * Schließt man sie, läuft es weiter, und eine Meldung geht nicht verloren (G20).
 */
export function usePhotos({ gameId, ownerId, ended, tasks, cells, send, onCells, onDone, onStale, onFailedLate }: Options) {
  const pageClosed = useClosed();
  const [uploads, setUploads] = useState<Record<string, Upload>>({});
  const change = (taskId: string, fields: Partial<BoardCell>) =>
    onCells((current) => current.map((cell) => (cell.taskId === taskId ? { ...cell, ...fields } : cell)));
  const setUpload = (taskId: string, upload: Upload) => setUploads((current) => ({ ...current, [taskId]: upload }));

  /** Gibt es dieses Brett nicht mehr, zeigt auch niemand mehr seine Meldungen. */
  const failed = (taskId: string, error: string) => {
    if (pageClosed.current) onFailedLate?.(`${tasks.find(({ id }) => id === taskId)?.text}: ${error}`);
  };

  const save = useSave({ gameId, ownerId, tasks, cells, send }, change);

  async function choose(cell: BoardCell, source: EvidenceSource) {
    const { taskId } = cell;
    if (uploads[taskId]?.busy) return;
    const noun = 'photo' in source ? 'Foto' : 'Video';
    const phoneTime = source.phoneTime ?? new Date().toISOString();
    // Eine Aufnahme aus der App gibt es sonst nirgends; sie bleibt auch, wenn danach etwas anderes scheitert (#50).
    const kept = uploads[taskId]?.retry;
    setUpload(taskId, { noun, busy: true, message: null });
    const evidence = await prepare(source);
    if ('problem' in evidence) return setUpload(taskId, { noun, busy: false, message: evidence.problem, retry: kept });
    const error = await save(cell, phoneTime, evidence, (percent) => {
      if (noun === 'Video') setUpload(taskId, { noun, busy: true, message: null, percent });
    });
    const retry = 'video' in source ? { ...source, phoneTime } : kept;
    setUpload(taskId, { noun, busy: false, message: error, retry: error ? retry : undefined });
    if (!error) onDone(taskId);
    else failed(taskId, error);
  }

  async function remove(cell: BoardCell): Promise<string | null> {
    if (!cell.photo) return null;
    const { error, refused } = await removePhoto(cell.photo);
    if (refused) onStale?.();
    if (error) return error;
    change(cell.taskId, ended ? { photo: null, seconds: null } : { photo: null, seconds: null, checkedAt: null });
    onDone(cell.taskId);
    return null;
  }

  return {
    /** Was die Karte dieses Felds tun kann. */
    actionsFor: (cell: BoardCell | undefined): PhotoActions => ({
      upload: cell && uploads[cell.taskId],
      onChoose: (source) => {
        if (cell) void choose(cell, source);
      },
      onRemove: () => (cell ? remove(cell) : Promise.resolve(null)),
    }),
    /** Meldungen zu Feldern, deren Karte nicht offen ist, mit der Aufgabe davor. */
    messages: (tasks: Task[], openTaskId: string | undefined): string[] =>
      tasks.flatMap((task) => {
        const message = task.id === openTaskId ? null : uploads[task.id]?.message;
        return message ? [`${task.text}: ${message}`] : [];
      }),
    /** Die Karte geht zu: Ihre Meldung ist gelesen; ein laufendes Hochladen und ein gescheitertes Video bleiben. */
    closed: (taskId: string | undefined) =>
      setUploads((current) =>
        taskId && current[taskId] && !current[taskId].busy ? { ...current, [taskId]: { ...current[taskId], message: null } } : current,
      ),
  };
}
