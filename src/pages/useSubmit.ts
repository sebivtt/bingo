import { useEffect, useRef, useState } from 'react';
import { fullLines } from '../lib/bingoRules';
import type { Game } from '../lib/gameRules';
import type { BoardCell } from '../lib/playRules';
import { submit, type Submitted } from '../lib/queue';
import type { EvidenceFile } from '../lib/queueStore';
import type { EntryKind, WaitingEntry } from '../lib/waitingRules';

type Options = {
  game: Game;
  userId: string;
  /** Die Felder, wie sie zu sehen sind, samt Wartendem. */
  shown: BoardCell[];
  /** Gesendet, oder es wartet auf Netz: Eine gesehene Meldung zu einem anderen Feld ist damit überholt (Issue 76). */
  onAccepted: () => void;
  /** Der Server hat es angenommen: Rangliste und Verlauf laden neu. */
  onChanged?: () => void;
  /** Inzwischen gilt etwas anderes: Brett neu laden. */
  onStale: () => void;
};

/** Was man auf der Karte eines Felds abschickt. */
export type Submission = {
  task: { id: string; text: string };
  kind: EntryKind;
  /** Wann man getippt hat, falls das nicht gerade eben war. */
  phoneTime?: string;
  witness?: WaitingEntry['witness'];
  evidence?: EvidenceFile;
  onProgress?: (percent: number) => void;
};

export type Submit = (submission: Submission) => Promise<Submitted>;

/** Ob das Abhaken dieses Felds eine Reihe schließt. */
function closesLine(cells: BoardCell[], taskId: string, { size, freeCell }: Game): boolean {
  const lines = (checkedAt: string | null) =>
    fullLines(cells.map((cell) => (cell.taskId === taskId ? { ...cell, checkedAt } : cell)), size, freeCell).length;
  return lines(new Date().toISOString()) > lines(null);
}

/**
 * Schickt Haken, Fotos, Videos und Anfragen vom eigenen Brett ab (#41): sofort oder, ohne Netz, sobald es zurück ist.
 * `celebrate` zählt hoch, wenn das eine Reihe schließt (#7, S10), auch solange es noch wartet (S55); beim späteren Senden
 * nicht noch einmal.
 */
export function useSubmit({ game, userId, shown, onAccepted, onChanged, onStale }: Options): { send: Submit; celebrate: number } {
  const [celebrate, setCelebrate] = useState(0);
  // Während eines langen Hochladens kann man weiterspielen; danach zählt der Stand von dann.
  const latest = useRef(shown);
  useEffect(() => {
    latest.current = shown;
  }, [shown]);

  const send: Submit = async ({ task, kind, phoneTime, witness, evidence, onProgress }) => {
    const wasDone = latest.current.some((cell) => cell.taskId === task.id && cell.checkedAt !== null);
    const entry: WaitingEntry = {
      id: crypto.randomUUID(),
      userId,
      gameId: game.id,
      taskId: task.id,
      taskText: task.text,
      kind,
      phoneTime: phoneTime ?? new Date().toISOString(),
      witness: witness ?? null,
      problem: null,
    };
    const result = await submit(entry, evidence ?? null, onProgress);
    if ('error' in result) {
      if (result.stale) onStale();
      return result;
    }
    onAccepted();
    if (kind !== 'request' && !wasDone && closesLine(latest.current, task.id, game)) setCelebrate((count) => count + 1);
    if (result.status === 'sent') onChanged?.();
    return result;
  };
  return { send, celebrate };
}
