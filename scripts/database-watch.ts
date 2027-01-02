// Merkt beim Zurückspielen einer Sicherung, dass die Datenbank verstummt ist, ohne dass jemand einen Abriss meldet, zum
// Beispiel bei einem ausgefallenen WLAN (Issue #180). Gemessen wird, ob sie noch antwortet, nie, wie lange ein Schritt dauert.
import pg from 'pg';

/**
 * Die Zeiten in Millisekunden. `silentAfter` zählt ab dem letzten Lebenszeichen; mit einer Nachfrage, die kurz davor beginnt,
 * bleibt es unter zwei Minuten. Die Tests teilen alle Zeiten über `RESTORE_TIME_LAPSE` durch dieselbe Zahl.
 */
export function limits(env: NodeJS.ProcessEnv) {
  const given = Number(env.RESTORE_TIME_LAPSE);
  const lapse = given >= 1 ? given : 1;
  return {
    askEvery: 10_000 / lapse,
    answerWithin: 12_000 / lapse,
    silentAfter: 80_000 / lapse,
    connectWithin: 45_000 / lapse,
    /** So lange wartet die Datenbank auf den nächsten Befehl, bevor sie selbst aufgibt und alles freigibt. */
    giveUpAfter: 120_000 / lapse,
    /** So lange wartet ein Versuch darauf, dass ein früherer die Tabellen freigibt. */
    waitForOthers: 240_000 / lapse,
  };
}
type Limits = ReturnType<typeof limits>;

/**
 * Was die Datenbank über die Verbindung `pid` sagt: ob sie gerade an etwas arbeitet, statt auf uns zu warten, und eine Marke,
 * die sich mit jedem neuen Befehl ändert.
 */
const ASK = `select coalesce(bool_or(state = 'active' and wait_event is distinct from 'ClientRead'), false) as working,
  coalesce(max(concat_ws('|', query_start, state_change)), '') as mark from pg_stat_activity where pid = $1`;

/** Fragt über eine eigene, neue Verbindung nach; `null`, wenn keine Antwort kam. */
async function ask(config: pg.ClientConfig, pid: number, within: number): Promise<{ working: boolean; mark: string } | null> {
  const probe = new pg.Client({ ...config, connectionTimeoutMillis: within, query_timeout: within });
  // Der Fehler kommt schon über `connect` oder `query`; ohne diese Zeile stürzte das Programm zusätzlich ab.
  probe.on('error', () => undefined);
  try {
    await probe.connect();
    return (await probe.query<{ working: boolean; mark: string }>(ASK, [pid])).rows[0]!;
  } catch (error) {
    // Auch eine Ablehnung ist eine Antwort, zum Beispiel, wenn gerade zu viele verbunden sind.
    return error instanceof pg.DatabaseError ? { working: true, mark: '' } : null;
  } finally {
    void probe.end().catch(() => undefined);
  }
}

/**
 * Fragt regelmäßig nach, weil die eigentliche Verbindung `pid` während eines langen Schritts nichts sagen kann. Ein
 * Lebenszeichen ist, dass die Datenbank an ihr arbeitet oder seit der letzten Nachfrage ein neuer Befehl ankam. Wartet sie
 * dagegen auf uns, während wir auf sie warten, ist nur diese eine Verbindung tot. Ruft `onSilent` einmal auf, wenn zu lange
 * kein Lebenszeichen kam. Die Rückgabe beendet das Nachfragen.
 */
export function watchDatabase(config: pg.ClientConfig, pid: number, { askEvery, answerWithin, silentAfter }: Limits, onSilent: () => void): () => void {
  let lastSign = Date.now();
  let lastMark = '';
  let stopped = false;
  let timer: NodeJS.Timeout;
  const check = async () => {
    const answer = await ask(config, pid, answerWithin);
    if (stopped) return;
    if (answer && (answer.working || answer.mark !== lastMark)) lastSign = Date.now();
    if (answer) lastMark = answer.mark;
    if (Date.now() - lastSign >= silentAfter) onSilent();
    else timer = setTimeout(() => void check(), askEvery);
  };
  timer = setTimeout(() => void check(), askEvery);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
