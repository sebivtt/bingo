// Sieht nach, ob die letzte Sicherung frisch und in Ordnung ist (Issue #116). Läuft jeden Morgen auf GitHub
// (.github/workflows/sicherung.yml). Endet sonst mit einem Fehler; dann bekommt Sebastian Bescheid.
import { checkLastRun } from './last-run.ts';
import { BACKUP_START, isUpToDate } from './reminder-schedule.ts';

await checkLastRun('backup', 'Sicherung', ({ ranAt, ok, shown }) => {
  if (!isUpToDate(ranAt, new Date(), BACKUP_START)) throw new Error(`Die letzte war am ${shown} Uhr, danach ist eine ausgefallen.`);
  if (!ok) throw new Error(`Der letzte Lauf am ${shown} Uhr ist gescheitert.`);
});
