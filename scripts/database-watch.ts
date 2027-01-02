// Merkt beim Zurückspielen einer Sicherung, dass die Datenbank verstummt ist, ohne dass jemand einen Abriss meldet, zum
// Beispiel bei einem ausgefallenen WLAN (Issue #180). Gemessen wird, ob sie noch antwortet, nie, wie lange ein Schritt dauert.
import pg from 'pg';

/**
 * Die Zeiten in Millisekunden. `silentAfter` zählt ab der letzten Antwort; mit einer Nachfrage, die kurz davor beginnt, bleibt
 * es unter zwei Minuten. Die Tests teilen alle Zeiten über `RESTORE_TIME_LAPSE` durch dieselbe Zahl.
 */
export function limits(env: NodeJS.ProcessEnv) {
  const given = Number(env.RESTORE_TIME_LAPSE);
  const lapse = given >= 1 ? given : 1;
  return {
    askEvery: 10_000 / lapse,
    answerWithin: 20_000 / lapse,
    silentAfter: 80_000 / lapse,
    connectWithin: 60_000 / lapse,
    /** So lange wartet die Datenbank auf den nächsten Befehl, bevor sie selbst aufgibt und alles freigibt. */
    giveUpAfter: 120_000 / lapse,
  };
}

/** Ob die Datenbank auf eine neue Verbindung antwortet; auch eine Ablehnung ist eine Antwort. */
async function answers(config: pg.ClientConfig, within: number): Promise<boolean> {
  const probe = new pg.Client({ ...config, connectionTimeoutMillis: within });
  // Der Fehler kommt schon über `connect`; ohne diese Zeile stürzte das Programm zusätzlich ab.
  probe.on('error', () => undefined);
  try {
    await probe.connect();
    return true;
  } catch (error) {
    return error instanceof pg.DatabaseError;
  } finally {
    void probe.end().catch(() => undefined);
  }
}

/**
 * Fragt regelmäßig über eine eigene Verbindung nach, weil die eigentliche während eines langen Schritts nichts sagen kann.
 * Ruft `onSilent` einmal auf, wenn zu lange keine Antwort kam. Die Rückgabe beendet das Nachfragen.
 */
export function watchDatabase(config: pg.ClientConfig, { askEvery, answerWithin, silentAfter }: ReturnType<typeof limits>, onSilent: () => void): () => void {
  let lastAnswer = Date.now();
  let stopped = false;
  let timer: NodeJS.Timeout;
  const ask = async () => {
    if (await answers(config, answerWithin)) lastAnswer = Date.now();
    if (stopped) return;
    if (Date.now() - lastAnswer >= silentAfter) onSilent();
    else timer = setTimeout(() => void ask(), askEvery);
  };
  timer = setTimeout(() => void ask(), askEvery);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
