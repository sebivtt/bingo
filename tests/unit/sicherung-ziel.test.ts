// Wohin eine Sicherung zurückgespielt werden darf (Issue #23): eine echte nie in die Testdatenbank oder auf den Mac, eine mit
// erfundenen Konten nie in eine echte. Kennungen und Passwörter sind erfunden.
import { describe, expect, it } from 'vitest';
import { isAllowedTarget } from '../../scripts/restore-target';

const LOCAL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const REAL = 'echteechteechteechte';
const TEST = 'testtesttesttesttest';
const pooler = (project: string) => `postgresql://postgres.${project}:erfunden@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;

describe('Ziel beim Zurückspielen', () => {
  it('eine lokale Sicherung mit erfundenen Konten darf in eine lokale Datenbank', () => {
    expect(isAllowedTarget('lokal', LOCAL)).toBe(true);
    expect(isAllowedTarget('lokal', LOCAL.replace('127.0.0.1', 'localhost'))).toBe(true);
  });

  it('eine echte Sicherung darf nur in das Projekt zurück, aus dem sie stammt', () => {
    expect(isAllowedTarget(REAL, pooler(REAL))).toBe(true);
    expect(isAllowedTarget(REAL, `postgresql://postgres:erfunden@db.${REAL}.supabase.co:5432/postgres`)).toBe(true);
  });

  it('eine echte Sicherung kommt nie in die Testdatenbank und nie in die lokale', () => {
    expect(isAllowedTarget(REAL, pooler(TEST))).toBe(false);
    expect(isAllowedTarget(REAL, `postgresql://postgres:erfunden@db.${TEST}.supabase.co:5432/postgres`)).toBe(false);
    expect(isAllowedTarget(REAL, LOCAL)).toBe(false);
    // Steht die Kennung nur im Passwort oder im Namen eines fremden Rechners, zählt das nicht.
    expect(isAllowedTarget(REAL, `postgresql://postgres.${TEST}:${REAL}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`)).toBe(false);
    expect(isAllowedTarget(REAL, `postgresql://postgres.${REAL}:erfunden@example.org:5432/postgres`)).toBe(false);
  });

  it('erfundene Konten kommen nie in eine Datenbank im Internet, und ohne lesbare Adresse geht nichts', () => {
    expect(isAllowedTarget('lokal', pooler(REAL))).toBe(false);
    for (const project of ['', 'lokal', REAL]) expect(isAllowedTarget(project, 'keine Adresse')).toBe(false);
    expect(isAllowedTarget('', LOCAL)).toBe(false);
  });
});
