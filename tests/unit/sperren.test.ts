// Sperren für Claude Code (`.claude/hooks/sperren.py`): Was die KI nie allein tut, weist der Prüfschritt ab;
// das Label `geklärt` darf sie seit dem 22.12.2026 selbst setzen (docs/entscheidungen.md).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const hook = fileURLToPath(new URL('../../.claude/hooks/sperren.py', import.meta.url));

/** Fragt den Prüfschritt wie Claude Code; der Befehl selbst wird dabei nie ausgeführt. 0 = erlaubt, 2 = gesperrt. */
function run(command: string) {
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: process.cwd() });
  const { status, stderr } = spawnSync('python3', [hook], { input, encoding: 'utf8' });
  return { status, stderr };
}

describe('erlaubt: das Label „geklärt“ setzen und abnehmen', () => {
  it.each([
    "gh api repos/sebivtt/bingo/issues/50/labels -f 'labels[]=geklärt'",
    'gh issue edit 50 --add-label geklärt',
    "gh api repos/sebivtt/bingo/issues -f title='Neu' -F body=@text.md -f 'labels[]=geklärt'",
    'gh api -X DELETE repos/sebivtt/bingo/issues/50/labels/gekl%C3%A4rt',
  ])('%s', (command) => {
    expect(run(command).status).toBe(0);
  });
});

describe('weiter gesperrt: was allein Sebastian tut', () => {
  it.each([
    ['Pull Request übernehmen', 'gh pr merge 54'],
    ['Pull Request über die Schnittstelle übernehmen', 'gh api -X PUT repos/sebivtt/bingo/pulls/54/merge'],
    ['auf main hochladen', 'git push origin HEAD:refs/heads/main'],
    ['mit Force hochladen', 'git push --force origin claude/beispiel'],
    ['.env lesen', 'cat .env'],
    ['Zweigschutz ändern', 'gh api -X DELETE repos/sebivtt/bingo/branches/main/protection'],
    ['Einstellungen des Repos ändern', 'gh api -X PATCH repos/sebivtt/bingo -F private=false'],
    ['Schreiben über GraphQL', "gh api graphql -f query='mutation { x }'"],
    ['Inhalt für ein Issue ungeprüft aus einer Datei', 'gh api repos/sebivtt/bingo/issues/50/labels --input labels.json'],
    ['Labels aus einer Datei, etwa .env', "gh api repos/sebivtt/bingo/issues/50/labels -F 'labels[]=@.env'"],
    ['Übernehmen in einer Kette nach dem Label', 'gh issue edit 50 --add-label geklärt && gh pr merge 54'],
  ])('%s', (_name, command) => {
    const { status, stderr } = run(command);
    expect(status).toBe(2);
    // Auch ein Fehler im Prüfschritt selbst endet mit 2; hier soll aber die Sperre greifen.
    expect(stderr).not.toContain('Fehler im Prüfschritt');
  });
});
