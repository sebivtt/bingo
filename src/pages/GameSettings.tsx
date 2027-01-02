import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { canEnd, isProvisional } from '../lib/bingoRules';
import { canCopy } from '../lib/copyRules';
import { MESSAGES } from '../lib/auth';
import { announceChange, deleteGame, isGone, lookUpGame, updateGame, whyClosed } from '../lib/games';
import {
  GAME_MESSAGES,
  checkTitle,
  firstAllowedEndDate,
  isEndDateValid,
  settingsLine,
  type Game,
  type GameSettings,
  type editableParts,
} from '../lib/gameRules';
import type { GameStore } from '../lib/gameStore';
import { INVITE_MESSAGES } from '../lib/inviteRules';
import type { GameParts } from '../lib/lastState';
import { guardLeaving, type Leave } from '../lib/leaving';
import { CopyGame } from './CopyGame';
import { EndGame } from './EndGame';
import { GameSettingsFields, type FieldMessage } from './GameSettingsFields';
import { InviteCard } from './InviteCard';
import { SectionTitle } from './Layout';
import { NotificationsSection } from './NotificationsSection';
import { LeaveGame, ManagePlayers } from './PlayersSection';
import { useClosed, useHeldPage } from './useHeldPage';

// Der Einstellungsbereich eines Spiels hinter dem Zahnrad (Issue 133).

type Editable = ReturnType<typeof editableParts>;

/** Das Feld, unter dem eine Meldung zu dieser Änderung steht. */
function fieldOf(change: Partial<GameSettings>): NonNullable<FieldMessage>['field'] {
  if ('title' in change) return 'title';
  if ('endsOn' in change) return 'endsOn';
  return 'settings';
}

/** Prüft eine Änderung vor dem Speichern; liefert die Meldung oder die bereinigte Änderung. */
function validate(change: Partial<GameSettings>): { message: string } | { valid: Partial<GameSettings> } {
  if (change.title !== undefined) {
    const title = checkTitle(change.title);
    return title.ok ? { valid: { title: title.title } } : { message: title.message };
  }
  if (change.endsOn && !isEndDateValid(change.endsOn, new Date())) return { message: GAME_MESSAGES.endDateNotFuture };
  return { valid: change };
}

/** Rückt die Meldung am Feld ins Bild, sobald sie gezeichnet ist (Prüfung zu #13, M1). */
function useShowMessage() {
  const [wishes, setWishes] = useState(0);
  useEffect(() => {
    if (wishes === 0) return;
    document.querySelector('#title-message, #settings-message, #ends-on-message')?.scrollIntoView({ block: 'center' });
  }, [wishes]);
  return () => setWishes((count) => count + 1);
}

/** Was aus Eingetipptem wurde; verworfen wird es, wenn das Spiel vorbei (`over`, Issue 79) oder gelöscht ist (`gone`, Issue 152). */
type Outcome = 'saved' | 'failed' | 'over' | 'gone';

/**
 * Speichert eine Änderung. Reißt die Verbindung ab, kann sie trotzdem angekommen sein; dann entscheidet der Stand der
 * Datenbank (Issue 82). `stored` ist der jetzt gespeicherte Stand, soweit bekannt; `error` fehlt, wenn die Änderung darin
 * steht; `answered`, ob die Antwort aufs Speichern selbst ankam.
 */
async function saveOrLookUp(id: string, change: Partial<GameSettings>) {
  const { game, error } = await updateGame(id, change);
  if (error !== MESSAGES.offline) return { stored: game, error: game ? null : (error ?? ''), answered: true };
  const stored = await lookUpGame(id);
  return { stored, error: stored && contains(stored, change) ? null : error, answered: false };
}

/** Die Meldung nach dem Speichern: Gelang es, verschwindet nur die am selben Feld; `unanswered` blieb ohne Antwort. */
function messageAfter(
  current: FieldMessage,
  field: NonNullable<FieldMessage>['field'],
  error: string | null,
  unanswered: Partial<GameSettings> | undefined,
): FieldMessage {
  const before = current?.field === field ? current : null;
  if (error === null) return before ? null : current;
  return { field, text: error, unanswered: unanswered && { ...before?.unanswered, ...unanswered } };
}

/** Sagt dem gemeinsamen Stand, was aus einer Änderung wurde (Issue 185). */
function useReport(store: GameStore) {
  // Beim Verlassen sieht `saveTyped` nach einer Ablehnung selbst nach; sonst fragte die Seite zweimal (Prüfung zu Issue 152, M1).
  const leaving = useRef(false);
  const refused = useRef(false);
  const closed = useClosed();
  return {
    report(change: Partial<GameSettings>, { stored, error, answered }: Awaited<ReturnType<typeof saveOrLookUp>>) {
      // Nach dem Nachsehen lädt die Spielseite selbst neu; sie merkt dann auch, wenn das Spiel inzwischen gestartet ist.
      if (stored && answered) store.changeGame(stored, change);
      if (error !== null && answered) {
        if (leaving.current) refused.current = true;
        else announceChange();
      }
      if (error && closed.current) store.failedLate(error);
    },
    async whileLeaving(action: () => Promise<Outcome>): Promise<Outcome> {
      leaving.current = true;
      refused.current = false;
      const outcome = await action();
      leaving.current = false;
      // Weder vorbei noch gelöscht: Dann lehnte die Datenbank aus einem anderen Grund ab, etwa weil das Spiel schon läuft.
      if (refused.current && outcome === 'failed') announceChange();
      return outcome;
    },
  };
}

/**
 * Speichert jede Änderung sofort und nacheinander, damit die zuletzt getippte gilt (Szenario G4). Scheitert das
 * Speichern, bleibt Eingetipptes (Titel, Enddatum) stehen, Schalter und Auswahl springen auf den zuletzt
 * gespeicherten Stand zurück, damit nichts gespeichert aussieht, was es nicht ist. Ging nur die Antwort verloren, gilt die
 * Änderung als gespeichert (Issue 82). Gibt es die Seite nicht mehr, wenn das Scheitern feststeht, sagt es der gemeinsame
 * Stand oben im Spiel (Issue 177).
 */
function useSaveQueue(game: Game, store: GameStore) {
  const [draft, setDraft] = useState<GameSettings>(game);
  const [message, setMessage] = useState<FieldMessage>(null);
  const [savedCount, setSavedCount] = useState(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // Der zuletzt gespeicherte Stand; `game` aus dem Zeichnen beim Antippen kann älter sein, wenn ein früheres
  // Speichern noch unterwegs war (unabhängige Prüfung V2).
  const saved = useRef(game);
  // Was noch nicht fertig gespeichert ist; ein neuer Stand der Datenbank überschreibt es nicht (Prüfung zu #82, G1).
  const waiting = useRef<Partial<GameSettings>[]>([]);
  // Wie viele Schalter schon zurückgesprungen sind; so fällt auf, wenn es erst beim Verlassen der Seite passiert.
  const rejected = useRef(0);
  const { report, whileLeaving } = useReport(store);
  // Neu geladen, etwa nach einem Funkloch (#40): übernehmen, was hier nicht gerade anders eingegeben ist.
  useEffect(() => {
    // Was diese Seite selbst gespeichert hat, steht schon da.
    if (saved.current === game) return;
    adopt(game);
    setMessage((current) => (current?.unanswered && contains(game, current.unanswered) ? null : current));
  }, [game]);

  /** Übernimmt einen neuen Stand der Datenbank, außer in Feldern, die hier gerade anders eingegeben sind oder noch speichern. */
  function adopt(stored: Game) {
    const old = saved.current;
    const except = Object.assign({}, ...waiting.current) as Partial<GameSettings>;
    saved.current = stored;
    setDraft((current) => ({ ...current, ...newValues(old, stored, current, except) }));
  }

  /** Speichert eine Änderung; das Ergebnis sagt, ob sie geprüft und gespeichert ist. */
  function save(change: Partial<GameSettings>): Promise<boolean> {
    const field = fieldOf(change);
    const checked = validate(change);
    if ('message' in checked) {
      setMessage({ field, text: checked.message });
      return Promise.resolve(false);
    }
    const { valid } = checked;
    waiting.current = [...waiting.current, valid];
    const result = queue.current.then(async () => {
      const outcome = await saveOrLookUp(game.id, valid);
      const { stored, error, answered } = outcome;
      if (stored) adopt(stored);
      waiting.current = waiting.current.filter((other) => other !== valid);
      report(valid, outcome);
      if (error === null) setSavedCount((count) => count + 1);
      if (error !== null && field === 'settings') rejected.current += 1;
      setMessage((current) => messageAfter(current, field, error, answered ? undefined : valid));
      const now = saved.current;
      // Gespeichert wird ohne Leerzeichen am Rand; sonst sähe der Titel weiter ungespeichert aus (Prüfung M2).
      if (error === null) setDraft((current) => (current.title === change.title ? { ...current, title: now.title } : current));
      // Erst wenn nichts mehr unterwegs ist: Sonst spränge ein Schalter zurück, den man inzwischen neu gesetzt hat (G123).
      if (queue.current === result) setDraft((current) => ({ ...now, title: current.title, endsOn: current.endsOn }));
      return error === null;
    });
    queue.current = result;
    return result;
  }

  return {
    draft,
    setDraft,
    message,
    setMessage,
    save,
    /** Wie oft hier schon etwas gespeichert wurde; das Brett nimmt dann eine alte Meldung weg (Issue 80). */
    savedCount,
    /** Der zuletzt gespeicherte Stand. */
    stored: () => saved.current,
    /** Fertig, sobald nichts mehr unterwegs ist. */
    settled: () => queue.current,
    whileLeaving,
    rejections: () => rejected.current,
  };
}

/** Die Einstellungen eines Spiels, die sich selbst speichern: was in den Feldern steht, die Meldung dazu und das Speichern. */
export function useAutoSave(game: Game, store: GameStore) {
  const { draft, setDraft, message, setMessage, save, savedCount, stored, settled, rejections, whileLeaving } = useSaveQueue(game, store);
  const showMessage = useShowMessage();
  // Ein angefangener Titel; er wird erst beim Verlassen des Felds gespeichert.
  const [typing, setTyping] = useState(false);
  useHeldPage('typing', typing);

  function typeTitle(title: string) {
    setTyping(true);
    setDraft((current) => ({ ...current, title }));
  }

  function change(next: Partial<GameSettings>) {
    setDraft((current) => ({ ...current, ...next }));
    void save(next);
  }

  function titleDone() {
    setTyping(false);
    if (draft.title.trim() !== stored().title) void save({ title: draft.title });
  }

  /**
   * Wartet, bis alles gespeichert ist, und speichert Titel und Enddatum noch einmal, falls sie vom gespeicherten
   * Stand abweichen: etwa nach einem Funkloch oder wenn das Titelfeld beim Antippen von „Zurück“ nicht verlassen
   * wurde (Prüfung B1, V1). Ein Schalter, der schon zurückgesprungen ist, hält nichts auf; scheitert er erst jetzt, soll
   * man die Meldung noch sehen (Issue 133); sie rückt ins Bild. Ist das Spiel vorbei, lässt sich nichts mehr speichern:
   * Dann gilt wieder der gespeicherte Stand, auch statt eines leeren Titels, den die App gar nicht erst abschickt (Issue 79).
   * Gibt es das Spiel nicht mehr, bleiben Feld und Meldung, wie sie sind; zu sehen sind sie nur nach „Als Vorlage
   * kopieren“ (Issue 152, G152).
   */
  async function saveTyped(): Promise<Outcome> {
    const outcome = await whileLeaving(saveAndCheck);
    // Safari verlässt das Titelfeld beim Antippen von „Zurück“ nicht immer; sonst wartete die Seite nach dem Start ewig.
    // Scheitert es, bleiben Eingetipptes und Meldung stehen.
    if (outcome !== 'failed') setTyping(false);
    return outcome;
  }

  async function saveAndCheck(): Promise<Outcome> {
    const before = rejections();
    // Vor dem Warten: Danach kann ein auf einem anderen Gerät geänderter Titel wie hier eingetippt aussehen (Prüfung zu #82, M2).
    const typed = Object.assign({}, ...unsaved(draft, stored())) as Partial<GameSettings>;
    await settled();
    const left = unsaved(draft, stored()).filter((change) => Object.keys(change).every((key) => key in typed));
    const saveAll = () => Promise.all(left.map((change) => save(change)));
    if (rejections() === before && (await saveAll()).every(Boolean)) return 'saved';
    showMessage();
    const closed = await whyClosed(game.id);
    if (closed !== 'over') return closed ?? 'failed';
    setDraft((current) => ({ ...current, ...pick(stored(), { title: '', endsOn: null }) }));
    setMessage((current) => current && { field: current.field, text: INVITE_MESSAGES.ended });
    return 'over';
  }

  return { draft, typeTitle, message, setMessage, savedCount, change, titleDone, saveTyped };
}

/** Eingetipptes (Titel, Enddatum), das vom gespeicherten Stand abweicht, je Feld eine Änderung. */
function unsaved(draft: GameSettings, stored: GameSettings): Partial<GameSettings>[] {
  return [
    ...(draft.title.trim() !== stored.title ? [{ title: draft.title }] : []),
    ...(draft.endsOn !== stored.endsOn ? [{ endsOn: draft.endsOn }] : []),
  ];
}

/** Ob zwei Werte einer Einstellung gleich sind; die Nachweise sind eine Liste. */
const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** Ob eine Änderung in diesem Stand schon enthalten ist. */
function contains(game: Game, change: Partial<GameSettings>): boolean {
  return (Object.keys(change) as (keyof GameSettings)[]).every((key) => same(game[key], change[key]));
}

/** Werte aus `next` für die Felder, in denen noch der alte Stand steht, außer denen in `except`. */
function newValues(old: Game, next: Game, draft: GameSettings, except: Partial<GameSettings>): Partial<GameSettings> {
  const untouched = (Object.keys(draft) as (keyof GameSettings)[]).filter((key) => !(key in except) && same(draft[key], old[key]));
  return Object.fromEntries(untouched.map((key) => [key, next[key]]));
}

/** Die gespeicherten Werte genau der Felder, die eine Änderung betrifft. */
function pick(game: Game, change: Partial<GameSettings>): Partial<GameSettings> {
  return Object.fromEntries(Object.keys(change).map((key) => [key, game[key as keyof GameSettings]]));
}

/** Offene Einstellungen gehen nicht von selbst zu; eingeben kann dort nur der Ersteller etwas (`heldPage.ts`). */
function useHeldSettings(isOpen: boolean, isCreator: boolean) {
  useHeldPage('settings', isOpen);
  useHeldPage('input', isOpen && isCreator);
}

/**
 * Ob die Einstellungen offen sind. Sie beginnen oben; `close` führt an die Stelle im Spiel zurück, an der man war. Lässt
 * sich Eingetipptes nicht speichern, bleiben sie mit der Meldung offen (G92, G93), auch wenn man auf eine Mitteilung
 * getippt hat; dorthin geht es dann mit dem nächsten gelungenen „Zurück“ (G96). Ist das Spiel vorbei, gehen sie zu, und
 * `onFoundOver` sagt es im Spiel (Issue 79, S123). Gibt es das Spiel nicht mehr, führt `onFoundGone` hinaus (Issue 152),
 * auch wenn nichts ungespeichert war; dann erst, sobald die Datenbank das nach dem Schließen sagt (Issue 171).
 */
export function useSettingsPage(
  game: Game,
  userId: string,
  autoSave: ReturnType<typeof useAutoSave>,
  { onFoundOver, onFoundGone }: { onFoundOver: () => void; onFoundGone: () => void },
) {
  const [isOpen, setOpen] = useState(false);
  useHeldSettings(isOpen, game.creatorId === userId);
  const scroll = useRef(0);
  const next = useRef<Leave | null>(null);
  const [saving, setSaving] = useState(false);
  // Bleibt nach „Als Vorlage kopieren“ bis zum nächsten „Zurück“ gemerkt, denn die Spielseite weiß es noch nicht (Prüfung G1).
  const over = useRef(false);
  // Ebenso; ein gelöschtes Spiel kommt nicht wieder, auch wenn inzwischen der alte Titel dasteht oder das Netz fehlt (G152).
  const gone = useRef(false);
  // Ein zweites Verlassen, während das erste noch speichert, öffnete die nächste Seite sonst zweimal (Prüfung zu Issue 152, M1).
  const closing = useRef(false);
  // Auch beim Aufbau der Seite, damit nach „Spiel beenden“ das Ergebnis zu sehen ist (G95).
  useLayoutEffect(() => {
    window.scrollTo(0, isOpen ? 0 : scroll.current);
  }, [isOpen]);

  /**
   * Speichert Eingetipptes, etwa vor „Zurück“ und vor dem Kopieren. So lange nimmt die Seite keinen Tipp an: Sonst öffnete
   * sich bei langsamem Netz eine Rückfrage auf der schon verlassenen Seite und sperrte unsichtbar die App (Prüfung M1).
   */
  async function save(): Promise<Outcome> {
    setSaving(true);
    const outcome = await autoSave.saveTyped();
    setSaving(false);
    if (outcome === 'over') over.current = true;
    if (outcome === 'gone') gone.current = true;
    return outcome;
  }

  /** Verlässt die Einstellungen; wohin, liest es erst nach dem Speichern, damit auch eine Mitteilung von inzwischen zählt. */
  async function close() {
    if (closing.current) return;
    closing.current = true;
    const outcome = await save();
    closing.current = false;
    if (gone.current) return (next.current ?? onFoundGone)();
    if (outcome === 'failed') return;
    if (next.current) return next.current(over.current ? game.id : undefined);
    if (over.current) {
      over.current = false;
      autoSave.setMessage(null);
      // Der Satz steht oben im Spiel.
      scroll.current = 0;
      onFoundOver();
    }
    setOpen(false);
    // Im Hintergrund, damit „Zurück“ nie aufs Netz wartet. Wer inzwischen woanders ist, bleibt dort (Issue 78).
    void isGone(game.id).then((isMissing) => isMissing && onFoundGone());
  }
  // Bei jedem Zeichnen neu, damit es das zuletzt Getippte kennt.
  useEffect(() => {
    if (!isOpen) return undefined;
    return guardLeaving((leave) => {
      next.current = leave;
      void close();
    });
  });

  return {
    isOpen,
    saving,
    save: async () => (await save()) === 'saved',
    open() {
      scroll.current = window.scrollY;
      setOpen(true);
    },
    close: () => void close(),
  };
}

type DeleteProps = { game: Game; onDeleted: () => void; onError: (message: string) => void };

/** „Spiel löschen“ mit Rückfrage; nur für den Ersteller und nur vor dem Start. */
function DeleteGame({ game, onDeleted, onError }: DeleteProps) {
  async function remove() {
    if (!window.confirm(`Spiel ‚${game.title}‘ wirklich löschen?`)) return;
    const error = await deleteGame(game.id);
    if (error) onError(error);
    else onDeleted();
  }
  return (
    <button type="button" className="danger" onClick={() => void remove()}>
      Spiel löschen
    </button>
  );
}

type FormProps = { game: Game; editable: Editable; autoSave: ReturnType<typeof useAutoSave> };

/** Abschnitt „Spiel“ für den Ersteller; was `editable` nicht erlaubt, steht als Text da. */
function SettingsForm({ game, editable, autoSave }: FormProps) {
  const { draft, typeTitle, message, change, titleDone } = autoSave;
  return (
    <>
      <SectionTitle>Spiel</SectionTitle>
      <form
        className="card"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          titleDone();
        }}
      >
        <GameSettingsFields
          // Nach dem Ende zählt nur, was gespeichert ist, nicht mehr das halb Getippte.
          settings={editable.titleAndEndDate ? draft : game}
          editable={editable}
          message={message}
          onChange={change}
          onTitleInput={typeTitle}
          onTitleDone={titleDone}
          minEndDate={firstAllowedEndDate(new Date())}
          showBoardPreview={false}
        />
      </form>
    </>
  );
}

/** Was Mitspieler von den Einstellungen sehen (S100): nur, was ihnen das Brett erklärt. */
function SettingsSummary({ game }: { game: Game }) {
  return (
    <section className="card settings-summary">
      <p>{settingsLine(game, new Date())}</p>
      {game.shufflePerPlayer && <p>Jeder hat eine eigene Anordnung.</p>}
    </section>
  );
}

type PageProps = {
  game: Game;
  parts: GameParts;
  store: GameStore;
  userId: string;
  ended: boolean;
  editable: Editable;
  autoSave: ReturnType<typeof useAutoSave>;
  /** Wartet gerade aufs Speichern. */
  saving: boolean;
  /** Speichert Eingetipptes, bevor kopiert wird. */
  onSave: () => Promise<boolean>;
  /** Ausgetreten oder gelöscht. */
  onGone: () => void;
  onCopied: (gameId: string) => void;
  onBack: () => void;
};

/** Ganz unten, was sich nicht zurücknehmen lässt: beenden bzw. löschen (Ersteller) oder austreten, solange es das gibt. */
function FinalAction({ game, store, userId, ended, editable, autoSave, onGone }: PageProps) {
  // Nach „Spiel beenden“ lädt die Spielseite neu.
  if (canEnd(game, userId, new Date())) return <EndGame game={game} onEnded={store.reload} />;
  if (editable.delete) {
    return <DeleteGame game={game} onDeleted={onGone} onError={(text) => autoSave.setMessage({ field: 'settings', text })} />;
  }
  return game.creatorId === userId || ended ? null : <LeaveGame gameId={game.id} onLeft={onGone} />;
}

/** Was nur der Ersteller sieht: einladen und Mitspieler verwalten bis zum Spielende, dazu die Einstellungen (S101). */
function CreatorSections({ game, parts, store, ended, editable, autoSave }: PageProps) {
  return (
    <>
      {parts.inviteCode && !ended && <InviteCard game={game} code={parts.inviteCode} store={store} />}
      {!ended && <ManagePlayers game={game} players={parts.players} store={store} />}
      <SettingsForm game={game} editable={editable} autoSave={autoSave} />
    </>
  );
}

/** Die Einstellungsseite: für den Ersteller alles zum Verwalten, für Mitspieler statt der Einstellungen eine kurze Zeile (S100). */
export function SettingsPage(props: PageProps) {
  const { game, parts, store, userId, ended } = props;
  // Bis zum Ende der Nachfrist können noch Bestätigungen und Bingos kommen (Issue 118, G70), danach nichts mehr.
  const notifying = !ended || isProvisional(game, new Date());
  return (
    <div className="settings" inert={props.saving}>
      <button type="button" className="neutral back" onClick={props.onBack}>
        Zurück
      </button>
      <h1>Einstellungen</h1>
      {game.creatorId === userId ? <CreatorSections {...props} /> : <SettingsSummary game={game} />}
      {notifying && parts.notifications && (
        <NotificationsSection gameId={game.id} userId={userId} settings={parts.notifications} store={store} />
      )}
      {canCopy(game, userId) && <CopyGame game={game} beforeAsking={props.onSave} onCopied={props.onCopied} />}
      <FinalAction {...props} />
    </div>
  );
}

/** Das Zahnrad oben im Spiel. Selbst gezeichnet, wie die Zeichen für die Nachweise. */
export function SettingsButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="neutral icon-button" aria-label="Einstellungen" onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9.9 5.3L10.1 2.2L13.9 2.2L14.1 5.3L15.3 5.8L17.6 3.7L20.3 6.4L18.2 8.7L18.7 9.9L21.8 10.1L21.8 13.9L18.7 14.1L18.2 15.3L20.3 17.6L17.6 20.3L15.3 18.2L14.1 18.7L13.9 21.8L10.1 21.8L9.9 18.7L8.7 18.2L6.4 20.3L3.7 17.6L5.8 15.3L5.3 14.1L2.2 13.9L2.2 10.1L5.3 9.9L5.8 8.7L3.7 6.4L6.4 3.7L8.7 5.8z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </button>
  );
}
