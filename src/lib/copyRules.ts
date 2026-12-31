import { textLength } from './displayName';
import { TITLE_MAX, type Game } from './gameRules';

// Regeln für „Als Vorlage kopieren“, die ohne Datenbank gelten (Issue #13). Wer kopieren darf und was mitkommt, prüft
// die Datenbank selbst (supabase/migrations/20261231060000_copy_game.sql).

/** Wortlaut aus dem Issue #13, „Beispiel“; wo man beides ändert, steht seit Issue 133 dabei. */
export const COPY_MESSAGES = { copied: 'Kopie angelegt. Pass Titel und Enddatum in den Einstellungen an.' } as const;

const SUFFIX = ' (Kopie)';

/** So viele interne Zeichen erlaubt die Datenbank (`title_length`); ein Emoji besteht oft aus mehreren davon. */
const STORED_MAX = 240;

/** Titel der Kopie: „<Titel> (Kopie)“; ein langer Titel wird zwischen zwei sichtbaren Zeichen gekürzt, damit alles passt (G52). */
export function copyTitle(title: string): string {
  const characters = [...new Intl.Segmenter('de', { granularity: 'grapheme' }).segment(title)].map(({ segment }) => segment);
  const kept = characters.slice(0, TITLE_MAX - textLength(SUFFIX));
  while ([...kept.join(''), ...SUFFIX].length > STORED_MAX) kept.pop();
  return kept.join('').trimEnd() + SUFFIX;
}

/** Rückfrage vor dem Kopieren. */
export function copyQuestion(title: string): string {
  return `Neues Spiel aus ‚${title}‘ anlegen? Aufgaben und Einstellungen werden übernommen, Mitspieler, Haken und Fotos nicht.`;
}

/** Ob der Knopf da ist: beim Ersteller immer, bei Mitspielern, sobald sie die Aufgaben sehen dürfen (V55). */
export function canCopy(game: Pick<Game, 'creatorId' | 'startedAt' | 'tasksVisibleBeforeStart'>, userId: string): boolean {
  return game.creatorId === userId || game.startedAt !== null || game.tasksVisibleBeforeStart;
}
