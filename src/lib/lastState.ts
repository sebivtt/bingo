import type { ActionResult } from './auth';
import type { GameWinner, Standing } from './bingoRules';
import type { Task } from './boardRules';
import { loadBoard } from './boards';
import type { OpenRequest } from './confirmationRules';
import { loadNewBingos, loadOpenRequests, type Visit } from './confirmations';
import { loadDeadline, loadDeadlines, type Deadlines } from './expiry';
import { loadFeed, type FeedPage } from './feed';
import { FEED_PAGE } from './feedRules';
import type { Game } from './gameRules';
import { listGames, loadGame, run } from './games';
import { loadInviteCode } from './invites';
import { keyForQuestion, loadNotificationSettings, type NotificationSettings } from './notifications';
import { loadPlayers, type ListedPlayer } from './players';
import type { BoardCell } from './playRules';
import { SAVED, beginLoad, save, savedData, savedGameKeys, savedOwner } from './saved';
import { vanishedGames } from './savedRules';
import { sentCount } from './sent';
import { loadStandings, loadWinners } from './standings';
import { supabase } from './supabase';
import { loadTasks } from './tasks';

// Was eine Seite zusammen lädt, damit es auch zusammen auf dem Handy liegt (Issue #40): ein Stand, ein Zeitpunkt.

export type GameTitle = Pick<Game, 'id' | 'title'>;

/** Startseite: Spiele, Gewinner der beendeten (#7), offene Anfragen und neue Bingos (#8). */
export type HomeState = {
  games: Game[];
  winners: [string, GameWinner][];
  requests: OpenRequest[];
  visit: Visit;
  /** Spiele, aus denen man seit dem letzten Laden entfernt wurde (G35). */
  removedFrom: GameTitle[];
  /** Bis wann Fotos und Videos beendeter Spiele da sind (#43); fehlt in einem Stand, den eine ältere Fassung gespeichert hat. */
  deadlines?: Deadlines;
  /** Schlüssel zum Einschalten, wenn die Frage nach Mitteilungen dran ist (Issue 118); fehlt ebenso in einem älteren Stand. */
  questionKey?: string | null;
};

/**
 * Was die Spielseite neben dem Spiel selbst zeigt; eigenes Brett (#6), Rangliste (#7), Anfragen um Bestätigung (#8)
 * und Verlauf (#9) gibt es erst nach dem Start. Den Einladungscode liefert die Datenbank nur dem Ersteller.
 */
export type GameParts = {
  tasks: Task[];
  cells: BoardCell[];
  inviteCode: string | null;
  players: ListedPlayer[];
  standings: Standing[];
  requests: OpenRequest[];
  feed: FeedPage;
  /** Letzter Tag der Fotos und Videos (#43); fehlt in einem Stand, den eine ältere Fassung gespeichert hat. */
  lastDay?: string | null;
  /** „Meine Mitteilungen“ (Issue 117); fehlt ebenso in einem älteren Stand und wenn nur sie sich nicht laden ließen. */
  notifications?: NotificationSettings | null;
};

/** Ein Spiel mit allem, was die Spielseite zeigt. */
export type WholeGame = { game: Game; parts: GameParts };

/** Aufgaben und Brett einer Person. */
export type PlayState = { tasks: Task[]; cells: BoardCell[] };

type Result<T> = { data: T | null; error: ActionResult };

const firstError = (results: { error: ActionResult }[]) => results.find((result) => result.error)?.error ?? null;

/** Spiele, die auf dem Handy gespeichert sind, von der Startseite oder weil man sie geöffnet hatte. */
function savedGames(): GameTitle[] {
  const opened = savedGameKeys().flatMap((key) => savedData<WholeGame>(key)?.game ?? []);
  return [...new Map([...(savedData<HomeState>(SAVED.home)?.games ?? []), ...opened].map((game) => [game.id, game])).values()];
}

/** Die gespeicherten Spiele, aus denen man inzwischen entfernt wurde; ausgetreten oder gelöscht zählt nicht. */
async function removedSince(current: Game[]): Promise<Result<GameTitle[]>> {
  const gone = vanishedGames(savedGames(), current);
  const answers = await Promise.all(gone.map((game) => run(() => supabase.rpc('was_removed', { game: game.id }))));
  return { data: gone.filter((_, index) => answers[index]?.data === true), error: firstError(answers) };
}

/** Lädt die Startseite; was es nicht mehr gibt, löscht erst die Seite vom Handy, wenn sie die Meldung dazu zeigt (G35). */
export async function loadHome(since: string | null, userId: string): Promise<Result<HomeState>> {
  const [games, winners, requests, bingos, expiry] = await Promise.all([
    listGames(),
    loadWinners(),
    loadOpenRequests(),
    loadNewBingos(since),
    loadDeadlines(),
  ]);
  const failed = firstError([games, winners, requests, bingos, expiry]);
  if (failed) return { data: null, error: failed };
  const removed = await removedSince(games.games);
  if (removed.error) return { data: null, error: removed.error };
  return {
    data: {
      games: games.games,
      winners: [...winners.winners],
      requests: requests.requests,
      visit: bingos.visit,
      removedFrom: removed.data ?? [],
      deadlines: expiry.deadlines,
      questionKey: await keyForQuestion(userId, games.games),
    },
    error: null,
  };
}

/**
 * Lädt noch einmal, wenn inzwischen etwas Eigenes hinausging (#41): Der geladene Stand kennt es vielleicht noch nicht, und
 * das Feld sähe wieder offen aus.
 */
async function afterSending<T>(gameId: string, load: () => Promise<Result<T>>): Promise<Result<T>> {
  const before = sentCount(gameId);
  const result = await load();
  return result.error || before === sentCount(gameId) ? result : afterSending(gameId, load);
}

/**
 * Lädt alles für die Spielseite zusammen, damit sie erst erscheint, wenn alles da ist; sonst gäbe es ohne Netz mehrere
 * Meldungen auf einmal. Ohne `data` und ohne Fehler gibt es das Spiel nicht (mehr), oder man darf es nicht sehen.
 * `feedAmount`: so viele Einträge des Verlaufs.
 */
export function loadWholeGame(gameId: string, userId: string, feedAmount = FEED_PAGE): Promise<Result<WholeGame>> {
  return afterSending(gameId, async () => {
    const result = await loadWholeGameOnce(gameId, userId, feedAmount);
    return result.data && isMixed(result.data, userId) ? loadWholeGameOnce(gameId, userId, feedAmount) : result;
  });
}

/**
 * Ob das Spiel startete, während seine Teile unterwegs waren (Issue 188, V106): Reißt das Netz dabei kurz ab, holt
 * Supabase einzelne Teile von selbst noch einmal, und der Rest ist noch von vor dem Start.
 */
function isMixed({ game, parts }: WholeGame, userId: string): boolean {
  // Nach dem Start hat jeder, der das Spiel sieht, Aufgaben, ein Brett und einen Platz in der Rangliste.
  if (game.startedAt !== null) return [parts.tasks, parts.cells, parts.standings].some((part) => part.length === 0);
  const tasksHidden = game.creatorId !== userId && !game.tasksVisibleBeforeStart;
  return parts.cells.length > 0 || parts.standings.length > 0 || (tasksHidden && parts.tasks.length > 0);
}

async function loadWholeGameOnce(gameId: string, userId: string, feedAmount: number): Promise<Result<WholeGame>> {
  const [result, tasks, board, invite, players, ranking, open, feed, expiry, notifications] = await Promise.all([
    loadGame(gameId),
    loadTasks(gameId),
    loadBoard(gameId, userId),
    loadInviteCode(gameId),
    loadPlayers(gameId),
    loadStandings(gameId),
    loadOpenRequests(gameId),
    loadFeed(gameId, null, feedAmount),
    loadDeadline(gameId),
    loadNotificationSettings(gameId),
  ]);
  // Ohne `notifications`: Scheitern nur die Mitteilungen, fehlt ihr Abschnitt, aber gespielt wird weiter (Issue 117, M3).
  const failed = firstError([result, tasks, board, invite, players, ranking, open, feed, expiry]);
  if (failed || !result.game) return { data: null, error: failed };
  const parts = {
    tasks: tasks.tasks,
    cells: board.cells,
    inviteCode: invite.code,
    players: players.players,
    standings: ranking.standings,
    requests: open.requests,
    feed: feed.page,
    lastDay: expiry.lastDay,
    notifications: notifications.settings,
  };
  return { data: { game: result.game, parts }, error: null };
}

/** Lädt Aufgaben und Brett einer Person. */
export function loadPlayState(gameId: string, ownerId: string): Promise<Result<PlayState>> {
  return afterSending(gameId, async () => {
    const [tasks, board] = await Promise.all([loadTasks(gameId), loadBoard(gameId, ownerId)]);
    const error = firstError([tasks, board]);
    return { data: error ? null : { tasks: tasks.tasks, cells: board.cells }, error };
  });
}

/**
 * Lädt ein Spiel im Hintergrund und speichert es; mit `boards` auch die Bretter der anderen (S48). `false`, wenn es an
 * der Verbindung oder etwas anderem scheitert; der vorige Stand bleibt dann. Eine Meldung hülfe niemandem.
 */
export async function saveGame(gameId: string, userId: string, boards: boolean): Promise<boolean> {
  const owner = savedOwner();
  const from = beginLoad();
  const { data, error } = await loadWholeGame(gameId, userId);
  if (!data) return !error;
  save(owner, SAVED.game(gameId), data, from);
  // Bretter der anderen gibt es erst nach dem Start (#6, S7).
  if (!boards || !data.game.startedAt) return true;
  const others = data.parts.players.filter((player) => !player.removed && player.userId !== userId);
  const loaded = await Promise.all(others.map((player) => loadBoard(gameId, player.userId)));
  loaded.forEach(({ cells, error: failed }, index) => {
    if (!failed) save(owner, SAVED.board(gameId, others[index]!.userId), { tasks: data.parts.tasks, cells } satisfies PlayState, from);
  });
  return !firstError(loaded);
}

let savingAll = 0;

/**
 * Speichert alle Spiele nacheinander, damit schwaches Netz für das bleibt, was man gerade antippt. Beginnt es von vorn,
 * endet der vorige Durchgang.
 */
export async function saveGames(games: Game[], userId: string): Promise<void> {
  const owner = savedOwner();
  savingAll += 1;
  const current = savingAll;
  for (const game of games) {
    if (current !== savingAll || owner !== savedOwner() || !(await saveGame(game.id, userId, true))) return;
  }
}
