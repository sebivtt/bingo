// Woran eine Anfrage gescheitert ist (Issue #88, F1). „Irgendein Fehler“ genügt nicht: Ein Verbot, das jemand versehentlich
// aufhebt, fiele nicht auf, solange die Anfrage noch an etwas anderem scheitert, z. B. an einem doppelten Eintrag.

type Refused = { message: string; code?: string; statusCode?: string } | null;

/**
 * Der Grund einer Ablehnung: bei einer Regel an der Tabelle ihr Name (z. B. `display_name_length`), bei einer Ablehnung aus
 * unseren Funktionen deren Wort (z. B. `cells_empty`), beim Dateispeicher dessen Nummer
 * (`403`: keine Zugriffsregel), sonst der Fehlercode (`42501`: kein Recht oder keine Zugriffsregel). `null`, wenn nichts abgelehnt wurde.
 */
export function reason(error: Refused): string | null {
  if (error === null) return null;
  const rule = /violates [\w ]+ constraint "(\w+)"/.exec(error.message)?.[1];
  if (rule) return rule;
  if (/^[a-z]+(_[a-z]+)+$/.test(error.message)) return error.message;
  return error.statusCode ?? error.code ?? error.message;
}
