import type { ActionResult } from './auth';
import { run } from './games';
import { supabase } from './supabase';

// Zugang der App zur Frist für Fotos und Videos (Issue #43). Gerechnet wird sie in der Datenbank
// (`evidence_deadlines` in supabase/migrations/20261231010000_delete_evidence.sql).

/** Letzter Tag der Fotos und Videos als `JJJJ-MM-TT` je Spiel; nur beendete eigene Spiele, in denen es noch welche gibt. */
export type Deadlines = [gameId: string, lastDay: string][];

/** Lädt die Fristen der eigenen Spiele. */
export async function loadDeadlines(): Promise<{ deadlines: Deadlines; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('evidence_deadlines'));
  const rows = (data ?? []) as { game_id: string; last_day: string }[];
  return { deadlines: rows.map((row) => [row.game_id, row.last_day]), error };
}

/** Der letzte Tag für ein Spiel; `null`, wenn dort nichts mehr zu sichern ist. */
export async function loadDeadline(gameId: string): Promise<{ lastDay: string | null; error: ActionResult }> {
  const { deadlines, error } = await loadDeadlines();
  return { lastDay: new Map(deadlines).get(gameId) ?? null, error };
}
