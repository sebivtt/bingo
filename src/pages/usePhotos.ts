import { useEffect, useRef, useState } from 'react';
import type { Task } from '../lib/boardRules';
import { removePhoto, savePhoto } from '../lib/photos';
import type { BoardCell } from '../lib/playRules';
import { saveVideo } from '../lib/videos';
import type { EvidenceSource, PhotoActions, Upload } from './PhotoCard';

type Options = {
  gameId: string;
  /** Wessen Brett zu sehen ist; hochgeladen wird nur aufs eigene. */
  ownerId: string;
  ended: boolean;
  cells: BoardCell[];
  /** Speichert die geänderten Felder; `before` und `after` entscheiden über „Bingo!“. */
  onCells: (change: (cells: BoardCell[]) => BoardCell[], before: BoardCell[]) => void;
  /** Schließt die Karte dieser Aufgabe, falls sie noch offen ist. */
  onDone: (taskId: string) => void;
  /** Der Stand hier ist veraltet (G22): neu laden. */
  onStale: () => void;
};

/**
 * Hochladen, Ersetzen und Löschen von Fotos und Videos auf einem Brett (Issues #9, #10). Das Hochladen gehört zum Brett, nicht zur Karte:
 * Schließt man sie, läuft es weiter, und eine Meldung geht nicht verloren (G20).
 */
export function usePhotos({ gameId, ownerId, ended, cells, onCells, onDone, onStale }: Options) {
  const [uploads, setUploads] = useState<Record<string, Upload>>({});
  // Während eines langen Hochladens kann man weiterspielen; danach zählt der Stand von dann.
  const latest = useRef(cells);
  useEffect(() => {
    latest.current = cells;
  }, [cells]);

  const change = (taskId: string, fields: Partial<BoardCell>) =>
    onCells(
      (current) => current.map((cell) => (cell.taskId === taskId ? { ...cell, ...fields } : cell)),
      latest.current,
    );
  const setUpload = (taskId: string, upload: Upload) => setUploads((current) => ({ ...current, [taskId]: upload }));

  async function choose(cell: BoardCell, source: EvidenceSource) {
    const { taskId } = cell;
    if (uploads[taskId]?.busy) return;
    const noun = 'photo' in source ? 'Foto' : 'Video';
    // Eine Aufnahme aus der App gibt es sonst nirgends; sie bleibt auch, wenn danach etwas anderes scheitert (#50).
    const kept = uploads[taskId]?.retry;
    setUpload(taskId, { noun, busy: true, message: null });
    const target = { gameId, userId: ownerId, taskId, replaces: cell.photo ?? null };
    const { photo, seconds, checkedAt, error, refused } =
      'photo' in source
        ? await savePhoto(target, source.photo)
        : await saveVideo(target, source.video, (percent) => setUpload(taskId, { noun, busy: true, message: null, percent }));
    // Ohne Dateinamen kam es nicht bis zum Hochladen: Das Video ist zu lang, zu groß oder unbrauchbar.
    const failed = 'video' in source && photo !== '' ? source : kept;
    const retry = error ? failed : undefined;
    setUpload(taskId, { noun, busy: false, message: error, retry });
    if (refused) onStale();
    if (error) return;
    // Eine wartende oder abgelehnte Anfrage hat die Datenbank dabei gelöscht (#50, M3–M5).
    change(taskId, { photo, seconds, checkedAt, removed: null, confirmation: null });
    onDone(taskId);
  }

  async function remove(cell: BoardCell): Promise<string | null> {
    if (!cell.photo) return null;
    const { error, refused } = await removePhoto(cell.photo);
    if (refused) onStale();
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
