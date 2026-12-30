import type { ActionResult } from './auth';
import { FEED_PAGE, type FeedEntry } from './feedRules';
import { run } from './games';
import { supabase } from './supabase';

// Zugang der App zum Verlauf (Issue #9). Was drinsteht und wer ihn sieht, entscheidet die Datenbank selbst
// (`game_feed` in supabase/migrations/20261231010000_delete_evidence.sql).

type FeedRow = {
  kind: FeedEntry['kind'];
  entry_key: string;
  happened_at: string;
  player_name: string | null;
  task_text: string | null;
  confirmed: boolean;
  confirmed_by: string | null;
  photo: string | null;
  seconds: number | null;
  expired: 'photo' | 'video' | null;
};

/** Ein Stück des Verlaufs; `more`: Darunter gibt es noch ältere Einträge. */
export type FeedPage = { entries: FeedEntry[]; more: boolean };

/**
 * Der Verlauf eines Spiels, neueste zuerst, ab dem Eintrag nach `after`; leer vor dem Start oder wenn man nicht
 * mitspielt. Fragt nach einem mehr, um zu wissen, ob es weitergeht.
 */
export async function loadFeed(
  gameId: string,
  after: FeedEntry | null = null,
  amount = FEED_PAGE,
): Promise<{ page: FeedPage; error: ActionResult }> {
  const { data, error } = await run(() =>
    supabase.rpc('game_feed', {
      game: gameId,
      before_time: after?.happenedAt ?? null,
      before_key: after?.key ?? null,
      amount: amount + 1,
    }),
  );
  const rows = (data ?? []) as FeedRow[];
  const entries = rows.slice(0, amount).map((row) => ({
    key: row.entry_key,
    kind: row.kind,
    happenedAt: row.happened_at,
    playerName: row.player_name ?? '–',
    taskText: row.task_text,
    confirmed: row.confirmed,
    confirmedBy: row.confirmed_by,
    photo: row.photo,
    seconds: row.seconds,
    expired: row.expired && (row.expired === 'video' ? ('Video' as const) : ('Foto' as const)),
  }));
  return { page: { entries, more: rows.length > amount }, error };
}
