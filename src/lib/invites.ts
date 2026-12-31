import { MESSAGES, type ActionResult } from './auth';
import { run, runChange } from './games';
import { INVITE_MESSAGES, codeFromPath } from './inviteRules';
import { supabase } from './supabase';

// Zugang der App zu Einladungen (Issue #36). Ob ein Code gilt und ob man beitreten darf, entscheidet die Datenbank
// selbst (supabase/migrations/20261205170000_invites.sql); die App fragt nur und zeigt die Meldungen.

/** Was die Einladungsseite angemeldet zeigt; `nameTaken`: Im Spiel heißt schon jemand so wie man selbst (E6). */
export type InvitePreview =
  | { status: 'ok'; gameId: string; title: string; size: number; endsOn: string | null; creatorName: string; nameTaken: boolean }
  | { status: 'member'; gameId: string };

type Answer = {
  status: string;
  game_id?: string;
  title?: string;
  size?: number;
  ends_on?: string | null;
  creator_name?: string;
  name_taken?: boolean;
};

/** Meldung zu einem Zustand, in dem man nicht beitreten kann. */
function refusal(status: string): string {
  switch (status) {
    case 'invalid':
      return INVITE_MESSAGES.invalid;
    case 'ended':
      return INVITE_MESSAGES.ended;
    case 'full':
      return INVITE_MESSAGES.full;
    case 'too_many_attempts':
      return INVITE_MESSAGES.tooManyAttempts;
    case 'removed':
      return INVITE_MESSAGES.removed;
    default:
      return MESSAGES.failed;
  }
}

/** Code des eigenen Spiels zum Teilen; `null` für Mitspieler, die ihn nicht lesen dürfen. */
export async function loadInviteCode(gameId: string): Promise<{ code: string | null; error: ActionResult }> {
  const { data, error } = await run(() => supabase.from('game_invites').select('code').eq('game_id', gameId).maybeSingle());
  return { code: (data as { code: string } | null)?.code ?? null, error };
}

/** Die Einladung zu einem Code ansehen, ohne beizutreten (V3). */
export async function previewInvite(code: string): Promise<{ preview: InvitePreview | null; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('invite_preview', { invite_code: code }));
  if (error) return { preview: null, error };
  const answer = data as Answer;
  if (answer.status === 'member' && answer.game_id) return { preview: { status: 'member', gameId: answer.game_id }, error: null };
  if (answer.status !== 'ok' || !answer.game_id) return { preview: null, error: refusal(answer.status) };
  return {
    preview: {
      status: 'ok',
      gameId: answer.game_id,
      title: answer.title ?? '',
      size: answer.size ?? 0,
      endsOn: answer.ends_on ?? null,
      creatorName: answer.creator_name ?? '',
      nameTaken: answer.name_taken ?? false,
    },
    error: null,
  };
}

/** Tritt dem Spiel zu einem Code bei; wer schon dabei ist, bekommt einfach die Kennung (G1). */
export async function joinGame(code: string): Promise<{ gameId: string | null; error: ActionResult }> {
  const { data, error } = await runChange(() => supabase.rpc('join_game', { invite_code: code }));
  if (error) return { gameId: null, error };
  const answer = data as Answer;
  const joined = (answer.status === 'joined' || answer.status === 'member') && answer.game_id;
  return joined ? { gameId: answer.game_id ?? null, error: null } : { gameId: null, error: refusal(answer.status) };
}

const PENDING_KEY = 'bingo.pending-invite';

/** Die gemerkte Einladung, wenn der Speicher des Geräts gesperrt ist; gilt nur, solange die App offen ist (#73). */
let unstoredInvite: string | null = null;

/**
 * Merkt sich eine geöffnete Einladung auf dem Gerät, damit es nach der Anmeldung zurück zu ihr geht (E3), auch wenn
 * das iPhone die Seite beim Wechsel in die Mail-App neu lädt oder der Link aus der Mail auf die Startseite führt.
 */
export function storePendingInvite(code: string | null) {
  unstoredInvite = null;
  try {
    if (code) localStorage.setItem(PENDING_KEY, code);
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Ohne Speicher übersteht die Einladung kein Neuladen, etwa beim Wechsel in die Mail-App.
    unstoredInvite = code;
  }
}

/** Die gemerkte Einladung, falls es eine gibt. */
export function loadPendingInvite(): string | null {
  try {
    return localStorage.getItem(PENDING_KEY) ?? unstoredInvite;
  } catch {
    // Speicher gesperrt: Dann gilt, was seit dem Öffnen gemerkt ist.
    return unstoredInvite;
  }
}

/**
 * Wurde die App über einen Einladungslink geöffnet (`/einladung/<Code>`), merkt sie sich den Code und zeigt danach die
 * normale Adresse; so führt ein späteres Neuladen nicht ein zweites Mal zur Einladung, wenn sie schon erledigt ist.
 * `true`, wenn es so war.
 */
export function takeInviteFromAddress(): boolean {
  const code = codeFromPath(window.location.pathname);
  if (!code) return false;
  storePendingInvite(code);
  window.history.replaceState(null, '', '/');
  return true;
}
