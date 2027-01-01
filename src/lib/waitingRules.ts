import type { BoardCell } from './playRules';

// Regeln der Warteschlange ohne Netz (Issue #41, OFF-01), ohne Browser und Datenbank: Wortlaut, Reihenfolge und was das
// eigene Brett schon zeigt. Was der Server annimmt, prüft die Datenbank (supabase/migrations/20261230190000_waiting_entries.sql).

/** Was warten kann: ein Haken ohne Nachweis (#6), Foto (#9), Video (#10) oder eine Anfrage um Bestätigung (#8). */
export type EntryKind = 'check' | 'photo' | 'video' | 'request';

/** Warum der Server einen Eintrag nicht annimmt; `gone`: Man spielt aus anderem Grund nicht mehr mit, z. B. ausgetreten. */
export type Problem = 'late' | 'removed' | 'done' | 'gone';

/** Ein Eintrag in der Warteschlange. */
export type WaitingEntry = {
  /** Feste Kennung: Noch einmal gesendet, trägt der Server ihn trotzdem nur einmal ein (G36). */
  id: string;
  userId: string;
  gameId: string;
  taskId: string;
  /** Für die Meldungen, auch wenn das Spiel nicht mehr zu sehen ist. */
  taskText: string;
  kind: EntryKind;
  /** Wann man „Verwenden“, „Erledigt“ oder „Um Bestätigung bitten“ getippt hat; das zählt (#7). */
  phoneTime: string;
  /** Wer bei einer Anfrage als Zeuge genannt ist. */
  witness: { userId: string; name: string } | null;
  /** Gesetzt, sobald der Server ihn abgelehnt hat; dann wartet er nur noch darauf, dass man die Meldung liest. */
  problem: Problem | null;
  /** Name der eigenen Datei im Speicher; nur bei Foto und Video. */
  fileName?: string;
  /** Dateien, an deren Stelle er wartend getreten ist; vielleicht kam eine an, und nur die Antwort ging verloren (S56). */
  replacedFiles?: string[];
  /** Kennung des angefangenen Hochladens beim Speicher, nur bei Videos; damit geht es weiter statt von vorn (#74). */
  upload?: string;
};

/** Kurz zu sehen, wenn alles angekommen ist (S52). */
export const ALL_SENT = 'Alles gesendet.';

/** Auf der Karte eines wartenden Felds (S53). */
export const WAITS = 'Wartet auf Netz. Wird automatisch gesendet, sobald du Empfang hast und die App offen ist.';

/** Stand einer wartenden Anfrage auf der Karte (S54). */
export const REQUEST_WAITS = 'Anfrage wartet auf Netz';

/** „3 Einträge warten auf Netz“ (S51). */
export function waitingLine(count: number): string {
  return count === 1 ? '1 Eintrag wartet auf Netz' : `${count} Einträge warten auf Netz`;
}

/** „Wird gesendet … 2 von 3“ (S52). */
export function sendingLine(position: number, total: number): string {
  return `Wird gesendet … ${position} von ${total}`;
}

/** Ob zu einem Eintrag eine Datei gehört, die sonst nirgends liegt. */
export function hasFile({ kind }: Pick<WaitingEntry, 'kind'>): boolean {
  return kind === 'photo' || kind === 'video';
}

/** Rückfrage vor „Nicht senden“ (S57). */
export function discardQuestion(taskText: string, kind: EntryKind): string {
  const question = `‚${taskText}‘ nicht senden? Das Feld ist dann wieder offen.`;
  if (kind === 'photo') return `${question} Das Foto wird gelöscht.`;
  return kind === 'video' ? `${question} Das Video wird gelöscht.` : question;
}

/** Meldung zu einem Eintrag, den der Server nicht annimmt (V46, V47, G37). */
export function problemLine(problem: Problem, taskText: string): string {
  switch (problem) {
    case 'late':
      return `‚${taskText}‘ kam zu spät an und zählt nicht.`;
    case 'removed':
      return `Du wurdest aus diesem Spiel entfernt. ‚${taskText}‘ wurde nicht gesendet.`;
    case 'gone':
      return `Du spielst hier nicht mehr mit. ‚${taskText}‘ wurde nicht gesendet.`;
    case 'done':
      return `‚${taskText}‘ war schon erledigt.`;
  }
}

const THINGS: Record<EntryKind, string> = { check: 'Der Haken', photo: 'Das Foto', video: 'Das Video', request: 'Die Anfrage' };

/** Kein Platz auf dem Handy (G40). */
export function noSpaceMessage(kind: EntryKind): string {
  return `Auf dem Handy ist nicht genug Platz. ${THINGS[kind]} konnte nicht gespeichert werden.`;
}

/** Senden scheitert wiederholt, obwohl Netz da ist (G41). */
export function tryingLine(taskText: string): string {
  return `‚${taskText}‘ konnte noch nicht gesendet werden. Die App versucht es weiter.`;
}

/** Rückfrage vor dem Abmelden (G39); `null`, wenn dabei nichts verloren geht. */
export function signOutQuestion(entries: WaitingEntry[]): string | null {
  const waiting = entries.filter((entry) => !entry.problem).length;
  const unsaved = entries.filter((entry) => entry.problem && hasFile(entry)).length;
  const parts = [];
  if (waiting === 1) parts.push('1 Eintrag wartet noch auf Netz und geht dann verloren.');
  if (waiting > 1) parts.push(`${waiting} Einträge warten noch auf Netz und gehen dann verloren.`);
  if (unsaved === 1) parts.push('1 Foto oder Video ist noch nicht gesichert und geht dann verloren.');
  if (unsaved > 1) parts.push(`${unsaved} Fotos oder Videos sind noch nicht gesichert und gehen dann verloren.`);
  return parts.length === 0 ? null : `Abmelden? ${parts.join(' ')}`;
}

const PROBLEMS: Record<string, Problem> = {
  game_ended: 'late',
  not_allowed: 'gone',
  already_done: 'done',
  photo_changed: 'done',
  video_changed: 'done',
  already_confirmed: 'done',
};

/**
 * Ordnet eine Ablehnung der Datenbank zu; `null` heißt, die App versucht es weiter. Ob `gone` in Wahrheit „entfernt“ ist,
 * sagt erst eine zweite Frage an die Datenbank (`was_removed`).
 */
export function problemOf(reason: string | null): Problem | null {
  return reason !== null && Object.hasOwn(PROBLEMS, reason) ? PROBLEMS[reason]! : null;
}

/** Was noch zu senden ist, das Älteste zuerst. */
export function toSend(entries: WaitingEntry[]): WaitingEntry[] {
  return entries.filter((entry) => !entry.problem).sort((a, b) => a.phoneTime.localeCompare(b.phoneTime));
}

/**
 * Die eigenen Felder samt dem, was noch wartet (S51, S55): wirkt erledigt, außer bei einer Anfrage. Ist ein Feld beim
 * Server schon erledigt, gilt das.
 */
export function withWaiting(cells: BoardCell[], entries: WaitingEntry[]): BoardCell[] {
  return cells.map((cell) => {
    const waiting = entries.find((entry) => entry.taskId === cell.taskId && !entry.problem);
    if (!waiting || cell.checkedAt !== null) return cell;
    return { ...cell, checkedAt: waiting.kind === 'request' ? null : waiting.phoneTime, waiting };
  });
}
