// Sieht nach, ob die letzte Sicherung frisch und in Ordnung ist (Issue #116). Läuft jeden Morgen auf GitHub
// (.github/workflows/sicherung.yml). Endet sonst mit einem Fehler; dann bekommt Sebastian Bescheid.
import { checkLastRun } from './last-run.ts';

/** Eine Nacht und zwei Stunden Spielraum: Fällt eine Nacht aus, ist die Sicherung davor am Morgen älter. */
const MAX_AGE_MS = 26 * 60 * 60_000;

await checkLastRun('backup', 'Sicherung', ({ ranAt, ok, shown }) => {
  if (Date.now() - ranAt.getTime() > MAX_AGE_MS) throw new Error(`Die letzte war am ${shown} Uhr, danach ist eine ausgefallen.`);
  if (!ok) throw new Error(`Der letzte Lauf am ${shown} Uhr ist gescheitert.`);
});
