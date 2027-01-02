// Bausteine der Abläufe auf GitHub (Issue #29): aktuelle Fassungen, damit GitHub sie nicht kurz vor oder
// im Urlaub abschaltet, und Bausteine mit Zugangsschlüsseln fest über die Commit-Kennung (docs/entscheidungen.md).
// Dazu die Aufteilung der Prüfungen auf gleichzeitige Teile (Issue #182) und die Anschlüsse der Testdatenbank (Issue #189),
// Zeitgrenzen und eindeutige Namen (Issue #63) und das Bereitstellen der Testbrowser (Issue #192).
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const folder = new URL('../../.github/workflows/', import.meta.url);
const workflows = readdirSync(folder)
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, text: readFileSync(new URL(name, folder), 'utf8') }));

/**
 * Erste Hauptversion je Baustein, die mit Node.js 24 läuft (Stand 04.12.2026). Ein neuer Baustein muss hier
 * eingetragen werden, damit jemand bewusst prüft, mit welcher Node.js-Fassung er läuft.
 */
const firstNode24Major: Record<string, number> = {
  'actions/checkout': 5,
  'actions/setup-node': 5,
  'actions/upload-artifact': 6,
  'cloudflare/wrangler-action': 4,
};

type Step = { workflow: string; action: string; ref: string; comment: string; text: string };

/** Alle Schritte mit `uses:` aus allen Abläufen, je mit ihrem ganzen Text (für die Frage nach Schlüsseln). */
function actionSteps(): Step[] {
  const steps: Step[] = [];
  for (const { name, text } of workflows) {
    for (const block of text.split(/\n(?=\s*- )/)) {
      const [, action, ref, comment = ''] = /uses:\s*([^@\s]+)@(\S+)\s*(?:#\s*(.*))?/.exec(block) ?? [];
      if (action && ref) steps.push({ workflow: name, action, ref, comment, text: block });
    }
  }
  return steps;
}

/** Hauptversion aus `v7` oder `v4.1.3`; bei einer Commit-Kennung aus dem Kommentar dahinter, sonst 0. */
function majorVersion(step: Step) {
  const version = /^[0-9a-f]{40}$/.test(step.ref) ? step.comment : step.ref;
  return Number(/^v(\d+)/.exec(version.trim())?.[1] ?? 0);
}

describe('Bausteine der Abläufe', () => {
  it('es gibt Bausteine zu prüfen', () => {
    expect(actionSteps().length).toBeGreaterThan(0);
  });

  it('alle Bausteine laufen mit Node.js 24, nicht mehr mit dem abgekündigten Node.js 20', () => {
    for (const step of actionSteps()) {
      expect(Object.keys(firstNode24Major), `${step.workflow}: ${step.action} ist bekannt`).toContain(step.action);
      expect(majorVersion(step), `${step.workflow}: ${step.action}@${step.ref}`).toBeGreaterThanOrEqual(
        firstNode24Major[step.action] ?? Infinity,
      );
    }
  });

  it('Bausteine, die Zugangsschlüssel bekommen, sind fest über die volle Commit-Kennung angegeben', () => {
    const withSecrets = actionSteps().filter((step) => step.text.includes('secrets.'));
    expect(withSecrets.length).toBeGreaterThan(0);
    for (const step of withSecrets) {
      expect(step.ref, `${step.workflow}: ${step.action}`).toMatch(/^[0-9a-f]{40}$/);
    }
  });
});

/** Die Teile eines Ablaufs ohne Kommentarzeilen: Name des Teils und sein Text. */
function jobsOf(workflow: string): Map<string, string> {
  const text = workflow
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');
  const jobs = text.slice(text.indexOf('\njobs:\n') + '\njobs:\n'.length);
  return new Map(jobs.split(/^(?= {2}\w[\w-]*:$)/m).map((job) => [/^ {2}([\w-]+):/.exec(job)?.[1] ?? '', job]));
}

/** Die Teile von „Prüfungen“. */
const checkJobs = () => jobsOf(workflows.find(({ name }) => name === 'pruefungen.yml')?.text ?? '');

/** Führt den Schritt aus, der das Gesamtergebnis bildet, mit diesen Ergebnissen der Teile. */
function overallResult(...results: string[]) {
  const script = /run: \|\n([\s\S]*)$/.exec(checkJobs().get('pruefen') ?? '')?.[1];
  expect(script, 'das Gesamtergebnis hat einen Schritt').toBeTruthy();
  // `bash -e` wie auf GitHub.
  return spawnSync('bash', ['-e', '-c', script!], { encoding: 'utf8', env: { PATH: process.env.PATH, RESULTS: results.join(' ') } }).status;
}

describe('Prüfungen laufen gleichzeitig in Teilen', () => {
  it('die Pflichtprüfung „pruefen“ wartet auf jeden anderen Teil und läuft auch, wenn einer scheitert', () => {
    const jobs = checkJobs();
    const overall = jobs.get('pruefen') ?? '';
    const needs = /^ {4}needs: \[(.*)\]$/m.exec(overall)?.[1]?.split(', ') ?? [];
    expect(needs.sort()).toEqual([...jobs.keys()].filter((name) => name !== 'pruefen').sort());
    // Ohne das gälte „pruefen“ nach einem roten Teil als übersprungen, und das zählt auf GitHub wie grün.
    expect(overall).toMatch(/^ {4}if: always\(\)$/m);
    // Alle Ergebnisse auf einmal, damit ein später ergänzter Teil nicht vergessen wird.
    expect(overall).toContain("RESULTS: ${{ join(needs.*.result, ' ') }}");
    // Ein eigener Anzeigename würde die Pflichtprüfung umbenennen.
    expect(overall).not.toMatch(/^ {4}name:/m);
  });

  it('„pruefen“ ist nur grün, wenn alle Teile grün sind', () => {
    expect(overallResult('success', 'success')).toBe(0);
    expect(overallResult('success', 'success', 'success')).toBe(0);
    for (const result of ['failure', 'cancelled', 'skipped', '']) {
      expect(overallResult(result, 'success'), `erster Teil: „${result}“`).toBe(1);
      expect(overallResult('success', result), `zweiter Teil: „${result}“`).toBe(1);
      expect(overallResult('success', 'success', result), `dritter Teil: „${result}“`).toBe(1);
    }
    expect(overallResult(), 'ohne jedes Ergebnis').toBe(1);
  });

  it('jeder Rauchtest läuft in genau einem Teil: Die Teile sind lückenlos gezählt, und ihre Anzahl ergibt sich daraus', () => {
    const smokeTests = checkJobs().get('rauchtests') ?? '';
    const parts = /^ {8}teil: \[(.*)\]$/m.exec(smokeTests)?.[1]?.split(', ').map(Number) ?? [];
    expect(parts.length).toBeGreaterThan(1);
    expect(parts).toEqual(parts.map((_, index) => index + 1));
    // Bis zum Zeilenende: Ein Filter dahinter würde Tests weglassen.
    expect(smokeTests).toContain('run: npm run test:e2e -- --shard=${{ matrix.teil }}/${{ strategy.job-total }}\n');
  });

  it('scheitert ein Teil der Rauchtests, laufen die anderen zu Ende', () => {
    expect(checkJobs().get('rauchtests')).toMatch(/^ {6}fail-fast: false$/m);
  });

  it('es fällt keine Prüfung weg, und keine darf scheitern, ohne dass es auffällt', () => {
    const jobs = checkJobs();
    for (const command of ['npm audit --audit-level=low', 'npm run typecheck', 'npm run lint', 'npm test']) {
      expect(jobs.get('grundpruefungen')).toContain(`run: ${command}\n`);
    }
    expect([...jobs.values()].join('')).not.toContain('continue-on-error');
    // Bedingungen würden eine Prüfung still überspringen; erlaubt sind nur der Bericht und das Gesamtergebnis.
    const conditions = [...jobs].flatMap(([name, job]) => [...job.matchAll(/\bif: (.*)$/gm)].map((match) => `${name}: ${match[1]}`));
    expect(conditions).toEqual(['rauchtests: failure()', 'pruefen: always()']);
  });
});

/** Aus diesem Bereich vergibt Linux, auch auf GitHub, freie Anschlüsse für ausgehende Verbindungen. */
const HANDED_OUT = { from: 32768, to: 60999 };

/** Die Anschlüsse der Testdatenbank, die eine ausgehende Verbindung belegen könnte. */
function portsAtRisk(): number[] {
  const config = readFileSync(new URL('../../supabase/config.jsonc', import.meta.url), 'utf8');
  return [...config.matchAll(/^\s*"\w*port": (\d+)/gm)]
    .map((match) => Number(match[1]))
    .filter((port) => port >= HANDED_OUT.from && port <= HANDED_OUT.to);
}

/** Welche dieser Anschlüsse der allererste Schritt eines Teils nicht reserviert. */
function unreserved(job: string, ports: number[]): number[] {
  const firstStep = job.slice(job.indexOf('    steps:\n')).split(/^ {6}- /m)[1] ?? '';
  const ranges = /run: sudo sysctl -w net\.ipv4\.ip_local_reserved_ports=([\d,-]+)$/m.exec(firstStep)?.[1]?.split(',') ?? [];
  return ports.filter(
    (port) =>
      !ranges.some((range) => {
        const [from, to = from] = range.split('-').map(Number);
        return port >= from! && port <= to!;
      }),
  );
}

describe('Anschlüsse der Testdatenbank', () => {
  it('jeder Teil, der die Testdatenbank startet, reserviert als Erstes ihre Anschlüsse', () => {
    const ports = portsAtRisk();
    expect(ports).toContain(54324);
    const starting = workflows.flatMap(({ name, text }) =>
      [...jobsOf(text)].filter(([, job]) => /db:start|supabase (db )?start/.test(job)).map(([part, job]) => ({ part: `${name}: ${part}`, job })),
    );
    expect(starting.map(({ part }) => part)).toEqual(
      expect.arrayContaining(['pruefungen.yml: grundpruefungen', 'pruefungen.yml: rauchtests']),
    );
    for (const { part, job } of starting) expect(unreserved(job, ports), `${part}: nicht reserviert`).toEqual([]);
  });
});

describe('Zeitgrenzen und Namen (Issue #63)', () => {
  const allJobs = workflows.flatMap(({ name, text }) => [...jobsOf(text)].map(([part, job]) => ({ workflow: name, part, job })));
  const limitOf = (job: string) => Number(/^ {4}timeout-minutes: (\d+)$/m.exec(job)?.[1] ?? NaN);

  it('G7 kein Teil eines Ablaufs kann stundenlang hängen', () => {
    expect(allJobs.length).toBeGreaterThan(workflows.length);
    for (const { workflow, part, job } of allJobs) expect(limitOf(job), `${workflow}: ${part}`).toBeLessThanOrEqual(60);
  });

  it('G7 das Veröffentlichen hat reichlich Zeit, damit keine Datenbankänderung mittendrin abgebrochen wird', () => {
    const publishing = allJobs.find(({ part }) => part === 'veroeffentlichen');
    // Gemessen wurden höchstens 62 Sekunden (Stand 02.01.2027).
    expect(limitOf(publishing?.job ?? '')).toBeGreaterThanOrEqual(30);
  });

  it('G9 nur das Gesamtergebnis der Prüfungen heißt wie die Pflichtprüfung', () => {
    expect(allJobs.filter(({ part }) => part === 'pruefen').map(({ workflow }) => workflow)).toEqual(['pruefungen.yml']);
  });
});

/** Führt den Schritt, der die Testbrowser bereitstellt, mit nachgestellten Programmen aus; `broken` scheitert. */
function provideBrowsers(broken: 'nichts' | 'docker pull' | 'docker run' | 'curl') {
  const step = /- name: WebKit und Chromium für Playwright\n {8}run: \|\n((?: {10}.*\n)+)/.exec(checkJobs().get('rauchtests') ?? '')?.[1];
  expect(step, 'der Schritt hat ein Skript').toBeTruthy();
  const dir = mkdtempSync(join(tmpdir(), 'bingo-browser-'));
  try {
    const fake = (name: string, body: string) => {
      writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(dir, name), 0o755);
    };
    const log = (name: string) => `echo "${name} $*" >> "$CALLS"`;
    fake('docker', `${log('docker')}\ncase "docker $1" in "$BROKEN") exit 1;; esac`);
    fake('curl', '[ "$BROKEN" != curl ]');
    fake('npx', log('npx'));
    const calls = join(dir, 'calls');
    const env = join(dir, 'env');
    writeFileSync(env, '');
    const result = spawnSync('bash', ['-e', '-c', step!.replace(/^ {10}/gm, '')], {
      encoding: 'utf8',
      env: { PATH: `${dir}:${process.env.PATH}`, CALLS: calls, GITHUB_ENV: env, BROKEN: broken },
    });
    return { exitCode: result.status, log: result.stdout, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '', env: readFileSync(env, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Testbrowser der Rauchtests (Issue #192)', () => {
  it('kommen fertig im Abbild von Playwright, in genau der Fassung aus package-lock.json, ohne Ubuntu-Pakete zu laden', () => {
    const lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8')) as { packages: Record<string, { version: string }> };
    const version = lock.packages['node_modules/@playwright/test']!.version;
    const run = provideBrowsers('nichts');
    expect(run.exitCode, run.log).toBe(0);
    const images = [...run.calls.matchAll(/mcr\.microsoft\.com\/playwright:\S+/g)].map(([image]) => image);
    expect(images).toEqual([`mcr.microsoft.com/playwright:v${version}-noble`, `mcr.microsoft.com/playwright:v${version}-noble`]);
    expect(run.calls).not.toContain('npx');
    // Mit dieser Angabe startet Playwright die Browser dort statt auf dem Rechner selbst.
    expect(run.env).toBe('PW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:3000/\n');
  });

  it.each(['docker pull', 'docker run', 'curl'] as const)('scheitert „%s“, werden sie wie früher geladen, und der Lauf bleibt grün', (broken) => {
    const run = provideBrowsers(broken);
    expect(run.exitCode, run.log).toBe(0);
    expect(run.calls).toContain('npx playwright install --with-deps webkit chromium');
    expect(run.env).toBe('');
    expect(run.log).toContain('::warning::');
  });
});
