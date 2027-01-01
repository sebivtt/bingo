import { MESSAGES, type ActionResult } from './auth';
import { onReconnect } from './connection';
import { loadFeed } from './feed';
import { FEED_PAGE, refreshAmount } from './feedRules';
import { gameStatus, type Game, type GameSettings } from './gameRules';
import { lastChange, onChange } from './games';
import { isHeld, onRelease } from './heldPage';
import { loadWholeGame, type GameParts, type WholeGame } from './lastState';
import { SAVED, beginLoad, loadOrSaved, save, savedNumber, savedOwner } from './saved';
import { PATIENCE_MS } from './savedRules';
import { onSent, withFields } from './sent';

// Der eine Stand eines offenen Spiels (Issue 185): Alle Teile der Spielseite lesen nur daraus, keiner hält einen eigenen.
// Nachgesehen wird beim Zurückkehren in die App, wenn das Netz zurück ist, nach jeder Antwort auf eine Änderung und beim
// Antippen eines Reiters, nie in festen Abständen. Es wird immer alles zusammen geladen, damit nichts von vor und nach
// einer Änderung nebeneinandersteht. Eine ältere Antwort ersetzt nie etwas Neueres; gezählt wird mit `beginLoad`.

/** Was die Spielseite gerade zeigt. */
export type GameView = {
  /** `null`: noch nichts geladen. */
  game: Game | null;
  parts: GameParts | null;
  /**
   * `parts` ist noch von vor dem Start: Dass das Spiel läuft, kam erst mit der Antwort auf eine hier gespeicherte
   * Einstellung an (Issue 156). Dann wartet das Brett auf seine Aufgaben, statt leer dazustehen.
   */
  partsOutdated: boolean;
  /** Zählt hoch, wenn sich die Seite neu aufbauen soll: nach Start (#6) und Ende (#7). */
  screen: number;
  /** Warum das letzte Nachsehen scheiterte; der Stand darunter bleibt stehen. */
  error: ActionResult;
  /** Zählt jedes „Nochmal versuchen“ (Issue 83). */
  attempt: number;
  /** „Nochmal versuchen“ läuft noch, unter dem Stand, der stehen bleibt. */
  retrying: boolean;
  /** Woran eine Änderung scheiterte, deren Seite es beim Ankommen der Antwort nicht mehr gab (Issue 177). */
  lateFailure: string | null;
  /** Es gibt das Spiel nicht mehr, oder man darf es nicht mehr sehen. */
  isGone: boolean;
};

/** Ein geladener Stand und der Ladevorgang, von dem er ist. */
type Loaded = { whole: WholeGame; from: number };
type Answer = { data: WholeGame | null; error: ActionResult; from: number };

const sameStatus = (one: Game, other: Game) => one.startedAt === other.startedAt && one.endedAt === other.endedAt;

/** Ob dieselben Teile der Seite zu sehen sind: gleicher Zustand, auch nach dem Enddatum, und derselbe Ersteller. */
function sameLayout(one: Game, other: Game): boolean {
  const now = new Date();
  return sameStatus(one, other) && gameStatus(one, now) === gameStatus(other, now) && one.creatorId === other.creatorId;
}

/** Der Stand eines Spiels samt Laden und Ändern; geladen wird erst mit `open`. */
export type GameStore = ReturnType<typeof gameStore>;

// eslint-disable-next-line max-lines-per-function -- ein Stand, den nur diese Funktionen gemeinsam ändern dürfen
export function gameStore(gameId: string, userId: string) {
  const key = SAVED.game(gameId);
  const watchers = new Set<() => void>();
  let view: GameView = {
    game: null,
    parts: null,
    partsOutdated: false,
    screen: 0,
    error: null,
    attempt: 0,
    retrying: false,
    lateFailure: null,
    isGone: false,
  };
  /** Zu welchem Spiel `view.parts` gehört; `view.game` kann durch eine gespeicherte Einstellung schon neuer sein. */
  let partsOf: Game | null = null;
  let shownFrom = 0;
  let failedFrom = 0;
  /** Was vor dem letzten „Nochmal versuchen“ begann, meldet kein Scheitern mehr (Issue 83). */
  let retriedFrom = 0;
  /** Ein neuer Stand, der die Seite wechselt, sobald nichts mehr offen ist. */
  let held: Loaded | null = null;
  let goneWhileHeld = false;
  /** Beim nächsten Wechsel gehen auch offene Einstellungen zu: nach Start und Ende von hier, Zurückkehren und Funkloch (Issue 156, Nr. 4). */
  let closesSettings = false;
  /** Nach Start und Ende entscheidet allein `reload`, was erscheint; was nebenher fürs Handy lädt, hält sich zurück. */
  let reloading = false;
  let isOpen = false;

  function set(next: Partial<GameView>) {
    view = { ...view, ...next };
    for (const watcher of watchers) watcher();
  }

  const entriesShown = () => view.parts?.feed.entries.length ?? 0;
  let feedWanted = FEED_PAGE;

  async function readOnce(): Promise<Answer & { stale: boolean }> {
    const owner = savedOwner();
    const from = beginLoad();
    const amount = refreshAmount(feedWanted);
    const { data, error } = await loadWholeGame(gameId, userId, amount);
    if (data) save(owner, key, data, from);
    // Inzwischen kam eine Antwort auf eine Änderung oder „Mehr laden“ dazu; das Geladene kennt sie vielleicht nicht.
    return { data, error, from, stale: from < lastChange() || amount < refreshAmount(feedWanted) };
  }

  /** Liest, bis der Stand alles kennt, was inzwischen geändert wurde (Issue 166). */
  async function read(): Promise<Answer> {
    const answer = await readOnce();
    return answer.error || !answer.stale || !isOpen ? answer : read();
  }

  /**
   * Ob ein neuer Stand auf etwas Offenes wartet, weil sich mit ihm die Seite ändert, und ob sie sich neu aufbaut: nur nach
   * Start und Ende; ist bloß das Enddatum verstrichen, bleiben auch offene Einstellungen offen.
   */
  function switchTo(game: Game): { rebuilds: boolean; waits: boolean } {
    const changes = partsOf !== null && !sameLayout(partsOf, game);
    const startsOrEnds = partsOf !== null && !sameStatus(partsOf, game);
    // Wusste die Seite schon vom Start, lädt sie nur ihre Teile nach.
    const switches = changes && (closesSettings || (view.game !== null && !sameLayout(view.game, game)));
    // In offenen Einstellungen ginge sonst die Meldung verloren, warum die Datenbank etwas ablehnte.
    const keepsSettings = isHeld('settings') && !closesSettings;
    return {
      rebuilds: switches && startsOrEnds,
      waits: (startsOrEnds && isHeld('window')) || (switches && (isHeld('typing') || keepsSettings)),
    };
  }

  /** Zeigt einen neuen Stand, außer er ist älter als der gezeigte oder etwas Offenes soll erst fertig werden. */
  function take(loaded: Loaded) {
    const { whole, from } = loaded;
    if (view.game && from <= Math.max(shownFrom, held?.from ?? 0)) return;
    goneWhileHeld = false;
    const { rebuilds, waits } = switchTo(whole.game);
    held = waits ? loaded : null;
    const error = from > failedFrom ? null : view.error;
    // „Nochmal versuchen“ ist damit beantwortet, auch wenn der Stand von einem anderen Nachsehen kommt (Issue 83).
    const retrying = false;
    if (waits) return set({ error, retrying });
    closesSettings = false;
    shownFrom = from;
    partsOf = whole.game;
    feedWanted = whole.parts.feed.entries.length;
    set({
      game: whole.game,
      // Ließen sich nur die Mitteilungen nicht laden, gelten die bisherigen.
      parts: { ...whole.parts, notifications: whole.parts.notifications ?? view.parts?.notifications },
      partsOutdated: false,
      screen: view.screen + (rebuilds ? 1 : 0),
      error,
      retrying,
    });
  }

  function gone(returned: boolean) {
    goneWhileHeld = !returned && isHeld('input');
    if (!goneWhileHeld) set({ isGone: true });
  }

  function fail({ error, from }: Answer) {
    if (from <= shownFrom || from < retriedFrom) return;
    failedFrom = from;
    set({ error });
  }

  /** Zeigt eine Antwort; `quiet`: Scheitert sie, bleibt die Seite ohne Meldung, wie sie ist. */
  function show(answer: Answer, { quiet = false, returned = false } = {}): boolean {
    const { data, error, from } = answer;
    if (!isOpen) return false;
    if (data) take({ whole: data, from });
    else if (!error) gone(returned);
    else if (!quiet) fail(answer);
    return data !== null;
  }

  /** Sieht sofort nach, was gespeichert ist; `true`, sobald es dasteht. */
  const load = async (): Promise<boolean> => show(await read());

  /**
   * Ob es ohne Meldung bleibt, wenn ein Nachsehen scheitert, das niemand angetippt hat: vor dem Start, denn das nächste Mal
   * sieht wieder nach. Wer auf das Brett wartet („Tom bereitet das Brett noch vor.“), bekommt die Meldung samt Knopf (Issue 83, H2).
   */
  function staysQuiet(): boolean {
    const { game } = view;
    return game?.startedAt === null && (game.creatorId === userId || game.tasksVisibleBeforeStart);
  }

  /** Nach dem Zurückkehren und einem Funkloch. */
  async function returned() {
    closesSettings = true;
    show(await read(), { quiet: staysQuiet(), returned: true });
  }

  let runs = 0;
  let keeping = false;
  let again = false;
  /**
   * Lädt nach jeder Antwort auf eine Änderung, für die Anzeige und für den Stand ohne Netz (#40); immer nur einmal
   * zugleich, außer eine Antwort hängt. Scheitert es vor dem Start, gibt es keine Meldung: Die eigene Änderung steht schon da.
   */
  async function keep() {
    again = keeping;
    if (keeping || !isOpen) return;
    keeping = true;
    runs += 1;
    const run = runs;
    const giveWay = setTimeout(() => {
      keeping = false;
      if (again) void keep();
    }, PATIENCE_MS);
    const answer = await readOnce();
    clearTimeout(giveWay);
    // Hing die Antwort und lief inzwischen ein neuerer Durchgang, gilt das Nachladen dort; `take` verwirft Überholtes.
    if (run === runs) {
      keeping = false;
      if (again || (answer.stale && !answer.error)) return void keep();
    } else if (answer.stale) return;
    if (!reloading) show(answer, { quiet: !view.game || staysQuiet() });
  }

  /**
   * Lädt beim Öffnen und nach Start und Ende, ohne Netz den gespeicherten Stand (#40). Steht das Spiel schon da, ersetzt es
   * kein gespeicherter Stand von vor der letzten Änderung (Issue 166).
   */
  function reload() {
    closesSettings = true;
    reloading = true;
    set({ error: null, lateFailure: null });
    let from = 0;
    const readNow = async () => {
      const answer = await read();
      from = answer.from;
      // Erst jetzt, auch wenn inzwischen der gespeicherte Stand einsprang: Sonst wechselte die Seite mitten im Tippen.
      reloading = false;
      return answer;
    };
    return loadOrSaved(key, readNow, ({ data, error, old }) => {
      if (!old) return show({ data, error, from });
      const number = savedNumber(key);
      if (data && isOpen && (!view.game || number > lastChange())) take({ whole: data, from: number });
    });
  }

  /** „Nochmal versuchen“: Was schon dasteht, bleibt stehen; die Meldung geht sofort weg (Issue 83, H1). */
  async function retry() {
    const attempt = view.attempt + 1;
    retriedFrom = beginLoad();
    set({ attempt, error: null, retrying: true });
    await (view.game ? load() : reload());
    if (view.attempt === attempt) set({ retrying: false });
  }

  function released() {
    if (held && !isHeld('window')) {
      const loaded = held;
      held = null;
      // Seitdem wurde etwas geändert: Dann gilt ein neuerer Stand.
      if (loaded.from < lastChange()) void load();
      else take(loaded);
    }
    if (goneWhileHeld && !isHeld('input')) void load();
  }

  /** Trägt eine eigene Änderung nach, die die Datenbank angenommen hat. */
  function patch(apply: (parts: GameParts) => GameParts) {
    if (view.parts) set({ parts: apply(view.parts) });
  }

  return {
    get: () => view,
    watch(watcher: () => void): () => void {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },

    /** Lädt das Spiel und sieht ab jetzt nach, sobald sich etwas geändert haben kann; liefert das Beenden, passend für `useEffect`. */
    open(): () => void {
      isOpen = true;
      void reload();
      const back = () => {
        if (document.visibilityState !== 'visible') return;
        // Beide, obwohl sie dasselbe laden: `returned` meldet sich auch bei hängendem `keep`. Tests halten die Zahl fest.
        void keep();
        void returned();
      };
      document.addEventListener('visibilitychange', back);
      const stops = [
        onReconnect(back),
        onChange(() => void keep()),
        onRelease(() => isOpen && released()),
        // Was aus der Warteschlange hinausging, steht sofort da (#41).
        onSent((sentGame, taskId, fields) => {
          if (sentGame === gameId) patch((parts) => ({ ...parts, cells: withFields(parts.cells, taskId, fields) }));
        }),
      ];
      return () => {
        isOpen = false;
        for (const stop of stops) stop();
        document.removeEventListener('visibilitychange', back);
      };
    },

    load,
    reload,
    retry,

    /** Eine eigene Änderung ist gelungen: Sie steht sofort da, und eine Meldung zu einer früheren ist überholt (Issue 177). */
    change(apply: (parts: GameParts) => GameParts) {
      set({ lateFailure: null });
      patch(apply);
    },

    /**
     * Eine Einstellung ist gespeichert; `stored` ist das Spiel, wie es die Datenbank dabei zurückgab. Kam die Antwort erst an,
     * als die Seite schon vom Start oder Ende wusste, zählt daraus nur die Einstellung selbst.
     */
    changeGame(stored: Game, change: Partial<GameSettings>) {
      const { game } = view;
      if (!game || !partsOf) return;
      const isOlder = (game.startedAt !== null && !stored.startedAt) || (game.endedAt !== null && !stored.endedAt);
      const fields = Object.fromEntries(Object.keys(change).map((name) => [name, stored[name as keyof GameSettings]]));
      const next = isOlder ? { ...game, ...fields } : stored;
      set({ game: next, partsOutdated: !sameStatus(partsOf, next), lateFailure: null });
    },

    /** Meldet, woran eine Änderung scheiterte, deren Seite es nicht mehr gibt. */
    failedLate: (message: string) => isOpen && set({ lateFailure: message }),

    /** Hängt die nächsten Einträge an den Verlauf; liefert die Meldung, falls es scheitert. */
    async moreFeed(): Promise<ActionResult> {
      const before = shownFrom;
      const shown = entriesShown();
      const result = await loadFeed(gameId, view.parts?.feed.entries.at(-1));
      if (result.error) return result.error;
      feedWanted = shown + FEED_PAGE;
      if (before !== shownFrom) return (await load()) ? null : (view.error ?? MESSAGES.failed);
      patch((parts) => ({ ...parts, feed: { entries: [...parts.feed.entries, ...result.page.entries], more: result.page.more } }));
      return null;
    },
  };
}
