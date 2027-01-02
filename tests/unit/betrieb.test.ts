// Betrieb (NFA-02, NFA-03, Issue #21): Vorschau je Pull Request gegen die Testdatenbank,
// Veröffentlichen nach dem Übernehmen in main, Schlüssel nie in der App. Wo was läuft: docs/betrieb.md.
// Die Abläufe laufen nur auf GitHub mit echten Schlüsseln; hier wird geprüft, was in den Dateien steht.
// Ausnahme: Den Wächter „Ist das noch der neueste Stand von main?“ führt ein Test wirklich aus (Issue #62).
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const preview = () => read('.github/workflows/vorschau.yml');
const publish = () => read('.github/workflows/veroeffentlichen.yml');

/** Die Datei als Zeilen ohne reine Kommentarzeilen, damit Erklärungen nicht mitzählen. */
const withoutComments = (text: string) =>
  text
    .split('\n')
    .filter((line) => !/^\s*(#|\/\/)/.test(line))
    .join('\n');

/** Stelle von `needle` im Text; schlägt fehl, wenn sie fehlt, damit ein Reihenfolge-Vergleich nicht mit -1 rechnet. */
function positionOf(text: string, needle: string) {
  const position = withoutComments(text).indexOf(needle);
  expect(position, `„${needle}“ kommt vor`).toBeGreaterThanOrEqual(0);
  return position;
}

type Route = { pattern: string; custom_domain?: boolean };
type WranglerConfig = {
  name: string;
  workers_dev: boolean;
  preview_urls: boolean;
  routes: Route[];
  assets: { directory: string; not_found_handling: string };
};
const wrangler = () => JSON.parse(withoutComments(read('wrangler.jsonc'))) as WranglerConfig;

describe('Vorschau je Pull Request', () => {
  it('läuft bei jedem Pull Request', () => {
    expect(withoutComments(preview())).toMatch(/^on:\s*\n\s+pull_request:/m);
  });

  it('nutzt nur die Testumgebung, nie die echte', () => {
    expect(withoutComments(preview())).toContain('environment: preview');
    expect(withoutComments(preview())).not.toContain('production');
  });

  it('bringt Datenbankänderungen in die Testdatenbank, bevor die App hochgeladen wird', () => {
    expect(positionOf(preview(), 'supabase db push')).toBeLessThan(positionOf(preview(), 'versions upload'));
  });

  it('lädt die App nur als Vorschau mit fester Adresse je Pull Request hoch, ohne sie zu veröffentlichen', () => {
    expect(withoutComments(preview())).toContain('--preview-alias pr-${{ github.event.pull_request.number }}');
    expect(withoutComments(preview())).not.toMatch(/wrangler deploy|command: deploy/);
    // Auch nicht auf einem anderen Weg, z. B. `versions deploy` (Issue #88, G2).
    expect(withoutComments(preview())).not.toMatch(/\bdeploy\b/);
    expect(withoutComments(preview()).match(/^\s+command: .*$/gm)?.map((line) => line.trim())).toEqual([
      'command: versions upload --preview-alias pr-${{ github.event.pull_request.number }}',
    ]);
  });

  it('bestätigt die Übertragung in die Testdatenbank selbst, weil auf GitHub niemand nachgefragt werden kann', () => {
    expect(withoutComments(preview())).toContain('supabase db push --yes --remote=');
  });

  it('meldet einen Fehler, wenn die Vorschau-Adresse nach dem Hochladen nicht die App zeigt', () => {
    const address = 'https://pr-${{ github.event.pull_request.number }}-bingo.scpisteundprosecco.workers.dev/';
    expect(positionOf(preview(), 'versions upload')).toBeLessThan(positionOf(preview(), address));
    expect(withoutComments(preview())).toContain('<title>Pisten-Bingo</title>');
  });

  it('hängt die Vorschau-Adresse, wartet die Prüfung nicht endlos (Issue #63, G7)', () => {
    for (const call of withoutComments(preview()).match(/^.*\bcurl .*$/gm) ?? []) expect(call).toContain('--max-time 20 ');
    expect(withoutComments(preview())).toContain('curl ');
  });

  it('meldet einen Fehler, wenn die Sicherheitsregeln an der Vorschau-Adresse nicht ankommen (Issue #63, G6)', () => {
    const step = preview().slice(preview().indexOf('- name: Sicherheitsregeln an der Vorschau-Adresse prüfen'));
    for (const rule of Object.entries(SECURITY_HEADERS)) expect(step).toContain(rule.join(': ').toLowerCase());
    // Die Seite, der Service Worker und ein unbekannter Pfad, der ebenfalls die App zeigt.
    for (const path of ["''", 'sw.js', 'spiel/unbekannt']) expect(step).toContain(path);
  });

  it('läuft nicht für Pull Requests aus fremden Kopien des Repos', () => {
    expect(withoutComments(preview())).toContain('github.event.pull_request.head.repo.full_name == github.repository');
  });
});

describe('Veröffentlichen nach dem Übernehmen in main', () => {
  it('startet erst, wenn die Prüfungen auf main grün sind', () => {
    const text = withoutComments(publish());
    expect(text).toMatch(/workflow_run:\s*\n\s+workflows: \[Prüfungen\]/);
    expect(text).toContain('branches: [main]');
    expect(text).toContain("github.event.workflow_run.conclusion == 'success'");
  });

  it('baut genau den geprüften Stand', () => {
    expect(withoutComments(publish())).toContain('ref: ${{ github.event.workflow_run.head_sha }}');
  });

  it('nutzt die echte Umgebung, nie die Testumgebung', () => {
    expect(withoutComments(publish())).toContain('environment: production');
    expect(withoutComments(publish())).not.toContain('environment: preview');
  });

  it('bringt Datenbankänderungen in die echte Datenbank, bevor die App veröffentlicht wird', () => {
    expect(positionOf(publish(), 'supabase db push')).toBeLessThan(positionOf(publish(), 'command: deploy'));
  });

  it('bestätigt die Übertragung in die echte Datenbank selbst, weil auf GitHub niemand nachgefragt werden kann', () => {
    expect(withoutComments(publish())).toContain('supabase db push --yes --remote=');
  });

  it('veröffentlicht keinen älteren Stand, wenn main inzwischen weiter ist', () => {
    const text = withoutComments(publish());
    expect(positionOf(publish(), 'git ls-remote origin refs/heads/main')).toBeLessThan(positionOf(publish(), 'supabase db push'));
    expect(text).toContain('if: steps.current.outputs.latest == \'true\'');
    // Jeder Schritt nach der Prüfung, der etwas ändert, hängt an ihrem Ergebnis.
    const guarded = text.split('steps.current.outputs.latest').length - 1;
    expect(guarded, 'Datenbank, Bauen und Veröffentlichen sind an die Prüfung gebunden').toBeGreaterThanOrEqual(3);
    // Nicht nur gezählt (Issue #88, G2): Nach der Prüfung darf allein das Einrichten von Node ohne sie laufen.
    const steps = text.slice(text.indexOf(`- name: ${GUARD_NAME}`)).split(/^ {6}- /m).slice(1);
    const unguarded = steps.filter((step) => !/^ {8}if: steps\.current\.outputs\.latest == 'true'$/m.test(step));
    expect(unguarded.map((step) => step.split('\n')[0])).toEqual(['uses: actions/setup-node@v7']);
    expect(steps.map((step) => step.split('\n')[0])).toContain('name: App veröffentlichen');
  });

  it('veröffentlicht nie zwei Fassungen gleichzeitig', () => {
    expect(withoutComments(publish())).toMatch(/concurrency:\s*\n\s+group: production\s*\n\s+cancel-in-progress: false/);
  });
});

const CHECKED_SHA = 'a'.repeat(40);
const NEWER_SHA = 'b'.repeat(40);
const GUARD_NAME = 'Ist das noch der neueste Stand von main?';

/** Die Zeilen eines Schritts aus dem Ablauf „Veröffentlichen“, vom Namen bis zum nächsten Schritt. */
function publishStep(name: string) {
  const lines = publish().split('\n');
  const start = lines.indexOf(`      - name: ${name}`);
  expect(start, `Schritt „${name}“ kommt vor`).toBeGreaterThanOrEqual(0);
  const length = lines.slice(start + 1).findIndex((line) => /^ {6}\S/.test(line));
  return lines.slice(start, length < 0 ? undefined : start + 1 + length);
}

/** Wie GitHub einen Schritt startet: ohne `shell:` nur mit `-e`, mit `shell: bash` zusätzlich mit `pipefail`. */
function shellOptions(step: string[]) {
  const shell = step.find((line) => line.startsWith('        shell:'))?.replace('shell:', '').trim();
  if (shell === undefined) return ['-e'];
  expect(shell, 'nur diese Angabe bildet der Test nach').toBe('bash');
  return ['--noprofile', '--norc', '-eo', 'pipefail'];
}

/** Führt den Wächter mit einem nachgestellten `git` aus, das `gitOutput` ausgibt und mit `gitExit` endet. */
function runGuard({ gitOutput, gitExit }: { gitOutput: string; gitExit: number }) {
  const step = publishStep(GUARD_NAME);
  const scriptStart = step.indexOf('        run: |');
  expect(scriptStart, 'der Schritt hat ein Skript').toBeGreaterThanOrEqual(0);
  const dir = mkdtempSync(join(tmpdir(), 'bingo-waechter-'));
  try {
    const script = join(dir, 'step.sh');
    const output = join(dir, 'output');
    writeFileSync(script, step.slice(scriptStart + 1).map((line) => line.slice(10)).join('\n'));
    writeFileSync(output, '');
    writeFileSync(
      join(dir, 'git'),
      '#!/bin/sh\n[ "$*" = "ls-remote origin refs/heads/main" ] || exit 64\nprintf "%s" "$FAKE_OUTPUT"\nexit "$FAKE_EXIT"\n',
    );
    chmodSync(join(dir, 'git'), 0o755);
    const result = spawnSync('bash', [...shellOptions(step), script], {
      encoding: 'utf8',
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        GITHUB_OUTPUT: output,
        CHECKED_SHA,
        FAKE_OUTPUT: gitOutput,
        FAKE_EXIT: String(gitExit),
      },
    });
    return { exitCode: result.status, log: result.stdout, output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Wächter vor dem Veröffentlichen (Issue #62)', () => {
  it.each([
    ['GitHub nicht erreichbar ist', { gitOutput: '', gitExit: 128 }],
    ['GitHub keine Kennung liefert', { gitOutput: '', gitExit: 0 }],
    ['die Abfrage erst nach der Antwort abbricht', { gitOutput: `${NEWER_SHA}\trefs/heads/main\n`, gitExit: 128 }],
  ])('endet rot und gibt nichts zum Veröffentlichen frei, wenn %s', (_case, git) => {
    const result = runGuard(git);
    expect(result.exitCode).toBe(1);
    expect(result.output).toBe('');
    expect(result.log).toContain('::error::');
    expect(result.log).not.toContain('Übersprungen');
  });

  it('endet grün mit dem Hinweis „Übersprungen“, wenn main nachweislich weiter ist', () => {
    const result = runGuard({ gitOutput: `${NEWER_SHA}\trefs/heads/main\n`, gitExit: 0 });
    expect(result.exitCode).toBe(0);
    expect(result.output).toBe('latest=false\n');
    expect(result.log).toContain(`::notice::Übersprungen: main ist inzwischen bei ${NEWER_SHA}`);
  });

  it('gibt das Veröffentlichen frei, wenn der geprüfte Stand der neueste ist', () => {
    const result = runGuard({ gitOutput: `${CHECKED_SHA}\trefs/heads/main\n`, gitExit: 0 });
    expect(result.exitCode).toBe(0);
    expect(result.output).toBe('latest=true\n');
  });

  it('kein Schritt läuft nach einem Fehler weiter, sonst bliebe ein roter Wächter ohne Wirkung', () => {
    expect(withoutComments(publish())).not.toMatch(/continue-on-error|always\(\)|failure\(\)|cancelled\(\)/);
  });
});

/** Führt die Meldung eines Ablaufs mit einem nachgestellten `gh` aus; liefert dessen Aufrufe, je Zeile einen. */
function report(openIssue: string, workflow = 'loeschen.yml') {
  const lines = read(`.github/workflows/${workflow}`).split('\n');
  const script = lines.slice(lines.lastIndexOf('        run: |') + 1).map((line) => line.slice(10)).join('\n');
  const dir = mkdtempSync(join(tmpdir(), 'bingo-meldung-'));
  try {
    writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "$*" >> "$CALLS"\n[ "$2" = list ] && printf "%s" "$OPEN_ISSUE"\nexit 0\n');
    chmodSync(join(dir, 'gh'), 0o755);
    const result = spawnSync('bash', ['-e', '-c', script], {
      encoding: 'utf8',
      env: { PATH: `${dir}:${process.env.PATH}`, CALLS: join(dir, 'calls'), OPEN_ISSUE: openIssue, OWNER: 'sebivtt', RUN_URL: 'https://example.org/lauf' },
    });
    expect(result.status).toBe(0);
    return readFileSync(join(dir, 'calls'), 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Nächtliches Löschen der Fotos und Videos (Issue #43)', () => {
  const cleanUp = () => withoutComments(read('.github/workflows/loeschen.yml'));

  it('läuft jede Nacht nach Mitternacht deutscher Zeit, im Sommer wie im Winter', () => {
    // GitHub rechnet in Weltzeit: 1 Uhr dort ist 2 Uhr (Winter) bzw. 3 Uhr (Sommer) hier.
    const [, minute, hour] = /cron: '(\d+) (\d+) \* \* \*'/.exec(cleanUp()) ?? [];
    expect(Number(hour)).toBeGreaterThanOrEqual(0);
    expect(Number(hour)).toBeLessThanOrEqual(4);
    // Zur vollen Stunde ist GitHub oft überlastet und lässt Läufe aus.
    expect(Number(minute)).toBeGreaterThan(0);
  });

  it('löscht in der echten Datenbank, mit dem Programm, das die Tests prüfen', () => {
    expect(cleanUp()).toContain('environment: production');
    expect(cleanUp()).toContain('run: node scripts/delete-expired.ts');
  });

  it('braucht keinen geheimen Supabase-Schlüssel, nur die drei vorhandenen Angaben', () => {
    const names = [...cleanUp().matchAll(/secrets\.(\w+)/g)].map((match) => match[1]);
    expect(names.sort()).toEqual(['SUPABASE_DB_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_URL']);
  });

  it('G49 endet rot, wenn das Löschen scheitert', () => {
    expect(cleanUp()).not.toMatch(/continue-on-error|\|\| true/);
  });

  it('G49 scheitert es, meldet ein eigener Schritt das, ohne Zugang zur Datenbank', () => {
    const report = cleanUp().split('\n  melden:')[1] ?? '';
    expect(report).toContain('needs: loeschen');
    expect(report).toContain("if: always() && needs.loeschen.result != 'success'");
    expect(report).toContain('issues: write');
    expect(report).not.toMatch(/secrets\.|environment:/);
  });

  it('G49 Sebastian bekommt ein Issue zugewiesen, dazu schickt GitHub eine Mail', () => {
    const calls = report('');
    expect(calls).toMatch(/^issue create .*--assignee sebivtt/m);
    expect(calls).toContain('https://example.org/lauf');
  });

  it('G49 scheitert es mehrere Nächte, kommt ein Kommentar ins offene Issue statt eines neuen', () => {
    const calls = report('123');
    expect(calls).toMatch(/^issue comment 123 /m);
    expect(calls).not.toContain('issue create');
  });
});

describe('Erinnerungsmails (Issue #115)', () => {
  const check = () => withoutComments(read('.github/workflows/erinnerungen.yml'));

  it('GitHub sieht jeden Tag nach dem letzten Lauf nach, mit dem Programm, das die Tests prüfen', () => {
    // Der letzte Lauf beginnt um 11:07 Uhr Weltzeit (tests/db/erinnerungen-start.test.ts).
    const [, hour] = /cron: '\d+ (\d+) \* \* \*'/.exec(check()) ?? [];
    expect(Number(hour)).toBe(12);
    expect(check()).toContain('run: node scripts/check-reminders.ts');
    expect(check()).not.toMatch(/continue-on-error|\|\| true/);
  });

  it('GitHub bekommt dafür nur die öffentlichen Angaben der App, keinen Zugang zu Mail-Adressen', () => {
    const names = [...check().matchAll(/secrets\.(\w+)/g)].map((match) => match[1]);
    expect(names.sort()).toEqual(['VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_URL']);
  });

  it('kein Ablauf auf GitHub kennt den Schlüssel für Resend oder das Geheimnis zum Starten', () => {
    for (const name of readdirSync(new URL('.github/workflows', root))) {
      expect(read(`.github/workflows/${name}`), name).not.toMatch(/RESEND|REMINDER_SECRET|due_reminders/);
    }
  });

  it('scheitert es, bekommt Sebastian ein Issue zugewiesen, ab dem zweiten Mal einen Kommentar', () => {
    const job = check().split('\n  melden:')[1] ?? '';
    expect(job).toContain("if: always() && needs.nachsehen.result != 'success'");
    expect(job).not.toMatch(/secrets\.|environment:/);
    expect(report('', 'erinnerungen.yml')).toMatch(/^issue create .*Erinnerungsmails.*--assignee sebivtt/m);
    expect(report('123', 'erinnerungen.yml')).toMatch(/^issue comment 123 /m);
  });
});

describe('Nächtliche Sicherung (Issue #116)', () => {
  const check = () => withoutComments(read('.github/workflows/sicherung.yml'));

  it('GitHub sieht jeden Morgen nach, so spät, dass eine ausgefallene Nacht älter als 26 Stunden ist', () => {
    const [, minute, hour] = /cron: '(\d+) (\d+) \* \* \*'/.exec(check()) ?? [];
    // Die Sicherung beginnt um 1:47 Uhr Weltzeit (tests/db/sicherung-start.test.ts).
    const sinceStart = Number(hour) * 60 + Number(minute) - (60 + 47);
    expect(sinceStart).toBeGreaterThan(2 * 60);
    expect(Number(hour)).toBeLessThan(8);
    expect(check()).toContain('run: node scripts/check-backup.ts');
    expect(check()).not.toMatch(/continue-on-error|\|\| true/);
  });

  it('läuft nur auf main, nie für Pull Requests', () => {
    const triggers = /^on:\n([\s\S]*?)\n\S/m.exec(check())?.[1] ?? '';
    expect([...triggers.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1])).toEqual(['schedule', 'workflow_dispatch']);
    const jobs = check().split('\njobs:')[1]!.split(/\n {2}(?=\w+:\n)/).slice(1);
    expect(jobs).toHaveLength(2);
    for (const job of jobs) expect(job).toContain("github.ref == 'refs/heads/main'");
    expect(check()).toContain('environment: production');
  });

  it('V4 GitHub bekommt nur die öffentlichen Angaben der App', () => {
    const names = [...check().matchAll(/secrets\.(\w+)/g)].map((match) => match[1]);
    expect(names.sort()).toEqual(['VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_URL']);
  });

  it('V4 kein Ablauf auf GitHub kennt den Zugang zum Speicher, das Geheimnis zum Starten oder die Sicherung selbst', () => {
    for (const name of readdirSync(new URL('.github/workflows', root))) {
      expect(withoutComments(read(`.github/workflows/${name}`)), name).not.toMatch(/R2_|r2 object|BACKUP_SECRET|create_backup|db:backup/);
    }
    // Auch die App hat keine Verbindung zu einem Speicher.
    expect(read('wrangler.jsonc')).not.toContain('r2_buckets');
  });

  it('G1 fällt sie aus, bekommt Sebastian ein Issue zugewiesen, ab dem zweiten Mal einen Kommentar', () => {
    const job = check().split('\n  melden:')[1] ?? '';
    expect(job).toContain("needs.nachsehen.result != 'success'");
    expect(job).toContain('always()');
    expect(job).not.toMatch(/secrets\.|environment:/);
    expect(report('', 'sicherung.yml')).toMatch(/^issue create .*Sicherung.*--assignee sebivtt/m);
    expect(report('123', 'sicherung.yml')).toMatch(/^issue comment 123 /m);
  });
});

describe('Hosting bei Cloudflare', () => {
  it('läuft unter bingo.scpisteundprosecco.de; die Hauptadresse bleibt frei', () => {
    expect(wrangler().routes).toEqual([{ pattern: 'bingo.scpisteundprosecco.de', custom_domain: true }]);
  });

  it('ist im Betrieb nur unter der eigenen Adresse erreichbar, Vorschauen unter eigenen Adressen', () => {
    expect(wrangler().workers_dev).toBe(false);
    expect(wrangler().preview_urls).toBe(true);
  });

  it('liefert die gebaute App aus und zeigt bei unbekannten Pfaden die App statt eines Fehlers', () => {
    expect(wrangler().assets).toEqual({ directory: './dist', not_found_handling: 'single-page-application' });
  });
});

/** Die Sicherheitsregeln, die jede Antwort mitbekommt (Issue #63, G6). */
const SECURITY_HEADERS = {
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

describe('Sicherheitsregeln der ausgelieferten App (Issue #63, G6)', () => {
  it('gelten für jede Adresse; mehr steht nicht darin, damit Fotos, Videos und der Start ohne Netz weiter gehen', () => {
    const [path, ...rules] = read('public/_headers')
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.startsWith('#'));
    expect(path).toBe('/*');
    expect(rules).toEqual(Object.entries(SECURITY_HEADERS).map(([name, value]) => `  ${name}: ${value}`));
  });
});

/** Alle Dateien unter einem Ordner, rekursiv. */
function filesBelow(dir: string): string[] {
  const url = new URL(dir, root);
  if (!existsSync(url)) return [];
  return readdirSync(url).flatMap((name) => {
    const path = `${dir}/${name}`;
    return statSync(new URL(path, root)).isDirectory() ? filesBelow(path) : [path];
  });
}

describe('Zugangsschlüssel', () => {
  it('.env.example nennt nur öffentliche Werte, und die sind erkennbar erfunden', () => {
    const entries = read('.env.example')
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.startsWith('#'));
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const [key, value] = entry.split('=');
      expect(['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']).toContain(key);
      expect(value, key).toMatch(/beispiel|example/i);
    }
  });

  it('der geheime Supabase-Schlüssel und die Datenbank-Verbindung kommen nie in die App', () => {
    const appFiles = ['index.html', '.env.example', 'wrangler.jsonc', ...filesBelow('src'), ...filesBelow('public')];
    for (const file of appFiles.filter((name) => !name.endsWith('.png'))) {
      expect(read(file), file).not.toMatch(/service_role|sb_secret_|SUPABASE_DB_URL|SUPABASE_ACCESS_TOKEN/i);
    }
  });

  it('die App bekommt beim Bauen nur die öffentlichen Werte', () => {
    for (const workflow of [preview(), publish()]) {
      const names = [...workflow.matchAll(/secrets\.(VITE_\w+)/g)].map((match) => match[1]);
      expect(names.length).toBeGreaterThan(0);
      expect(new Set(names)).toEqual(new Set(['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']));
    }
  });
});

describe('Migrationen', () => {
  it('jede hat einen eigenen Zeitstempel, sonst überspringt Supabase eine davon (Prüfung zu #7, Befund 1)', () => {
    const versions = readdirSync(new URL('supabase/migrations', root)).map((name) => name.split('_')[0]);
    expect(versions.filter((version, index) => versions.indexOf(version) !== index)).toEqual([]);
  });
});
