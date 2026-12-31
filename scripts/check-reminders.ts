// Sieht nach, ob die Erinnerungsmails heute verschickt wurden (Issue #115). Läuft jeden Tag auf GitHub
// (.github/workflows/erinnerungen.yml). Endet sonst mit einem Fehler; dann bekommt Sebastian Bescheid.
import { checkLastRun } from './last-run.ts';
import { isUpToDate } from './reminder-schedule.ts';

await checkLastRun('reminders', 'Erinnerungsmails', ({ ranAt, ok, shown }) => {
  if (!isUpToDate(ranAt, new Date())) throw new Error(`Der letzte Lauf war am ${shown} Uhr, danach ist einer ausgefallen.`);
  if (!ok) throw new Error('Beim letzten Lauf gingen nicht alle Mails hinaus.');
});
