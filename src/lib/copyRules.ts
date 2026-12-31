import type { Game } from './gameRules';

// Gerüst zu Issue #13; die Regeln folgen nach den Tests.

export const COPY_MESSAGES = { copied: '' } as const;

export function copyTitle(title: string): string {
  return title;
}

export function copyQuestion(title: string): string {
  return title;
}

export function canCopy(_game: Pick<Game, 'creatorId' | 'startedAt' | 'tasksVisibleBeforeStart'>, _userId: string): boolean {
  return false;
}
