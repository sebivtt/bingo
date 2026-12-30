import type { ActionResult } from './auth';
import type { GameWinner, Standing } from './bingoRules';
import { run, runChange } from './games';
import { supabase } from './supabase';

// Zugang der App zu Rangliste, Gewinnern und Spielende (Issue #7). Gerechnet und geprüft wird in der Datenbank
// (supabase/migrations/20261229150000_bingo.sql); die App fragt nur und zeigt das Ergebnis.

type StandingRow = {
  user_id: string;
  display_name: string | null;
  place: number;
  bingos: number;
  done: number;
  won: boolean;
};

type WinnerRow = { game_id: string; display_name: string | null; by_points: boolean };

/** Rangliste eines Spiels in ihrer Reihenfolge; leer vor dem Start oder wenn man nicht mitspielt. */
export async function loadStandings(gameId: string): Promise<{ standings: Standing[]; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('leaderboard', { game: gameId }));
  const standings = ((data ?? []) as StandingRow[]).map(({ user_id, display_name, ...row }) => ({
    ...row,
    userId: user_id,
    name: display_name ?? '–',
  }));
  return { standings, error };
}

/** Gewinner der eigenen beendeten Spiele nach Kennung des Spiels, für „Meine Spiele“ (S20). */
export async function loadWinners(): Promise<{ winners: Map<string, GameWinner>; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('game_winners'));
  const winners = new Map<string, GameWinner>();
  for (const row of (data ?? []) as WinnerRow[]) {
    const names = winners.get(row.game_id)?.names ?? [];
    winners.set(row.game_id, { names: [...names, row.display_name ?? '–'], byPoints: row.by_points });
  }
  return { winners, error };
}

/** „Spiel beenden“: endgültig, nur für den Ersteller. War es schon vorbei, ist das kein Fehler. */
export async function endGame(gameId: string): Promise<ActionResult> {
  return (await runChange(() => supabase.rpc('end_game', { game: gameId }))).error;
}
