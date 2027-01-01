// Fehlversuche mit Einladungscodes verschwinden von selbst (Issue #59, Szenarien S134, V83, G133, G134).
// Läuft gegen die lokale Supabase (`npm run db:start`); Anna und alle Adressen sind erfunden.
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminClient, anonymousClient, createAccount, localSupabase, signedInClient, uniqueEmail } from '../support/local-supabase';

const db = new pg.Client({ connectionString: localSupabase().DB_URL });
beforeAll(() => db.connect());
afterAll(() => db.end());

/** Ein frisch angemeldetes Konto namens Anna; liefert Zugang und Kennung. */
async function newAnna(): Promise<{ anna: SupabaseClient; annaId: string }> {
  const email = uniqueEmail('anna');
  const annaId = await createAccount(email, 'Anna');
  return { anna: await signedInClient(email), annaId };
}

/** Was der Zeitplan der Datenbank ausführt; die Tests starten genau das von Hand, statt Minuten zu warten. */
async function scheduledCleanUp(): Promise<{ schedule: string; command: string }> {
  const { rows } = await db.query<{ schedule: string; command: string }>("select schedule, command from cron.job where jobname = 'fehlversuche' and active");
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

/** Tippt einen Code, den es nie gibt (0 und 1 kommen in Codes nicht vor). */
async function wrongCode(client: SupabaseClient): Promise<string> {
  const { data, error } = await client.rpc('invite_preview', { invite_code: '010101' });
  if (error) throw error;
  return (data as { status: string }).status;
}

async function addAttempts(userId: string, minutesAgo: number, count = 1) {
  await db.query('insert into public.invite_attempts (user_id, attempted_at) select $1, now() - make_interval(mins => $2) from generate_series(1, $3)', [userId, minutesAgo, count]);
}

describe('Aufräumen der Fehlversuche', () => {
  it('S134 läuft alle 5 Minuten, so ist ein Fehlversuch spätestens nach 20 Minuten weg', async () => {
    expect((await scheduledCleanUp()).schedule).toBe('*/5 * * * *');
  });

  it('S134 ein Fehlversuch, der älter als 15 Minuten ist, verschwindet, ohne dass jemand einen Code prüft', async () => {
    const { annaId } = await newAnna();
    const { command } = await scheduledCleanUp();
    // In einer Transaktion sieht kein gleichzeitig laufender Test die Zeile; nur das Aufräumen kann sie löschen.
    await db.query('begin');
    try {
      await addAttempts(annaId, 16);
      await db.query(command);
      const { rows } = await db.query('select 1 from public.invite_attempts where user_id = $1', [annaId]);
      expect(rows).toHaveLength(0);
    } finally {
      await db.query('rollback');
    }
  });

  it('G133 Fehlversuche von vor 14 Minuten bleiben und zählen für die Sperre', async () => {
    const { anna, annaId } = await newAnna();
    await addAttempts(annaId, 14, 9);
    await db.query((await scheduledCleanUp()).command);
    expect(await wrongCode(anna)).toBe('invalid');
    expect(await wrongCode(anna)).toBe('too_many_attempts');
  });

  it('G134 läuft das Aufräumen, während Anna Codes ausprobiert, ist sie nach 10 falschen Codes trotzdem gesperrt', async () => {
    const { anna } = await newAnna();
    const { command } = await scheduledCleanUp();
    const cleanUps = (async () => {
      for (let run = 0; run < 20; run += 1) await db.query(command);
    })();
    const [results] = await Promise.all([Promise.all(Array.from({ length: 20 }, () => wrongCode(anna))), cleanUps]);
    expect(results.filter((status) => status === 'invalid')).toHaveLength(10);
    await db.query(command);
    expect(await wrongCode(anna)).toBe('too_many_attempts');
  });

  it('V83 niemand löst das Aufräumen über die Schnittstelle aus, auch nicht angemeldet', async () => {
    const { anna } = await newAnna();
    for (const client of [anonymousClient(), anna, adminClient()]) {
      expect((await client.rpc('delete_old_invite_attempts')).error?.code).toBe('42501');
    }
  });

  it('V83 niemand liest Fehlversuche über die Schnittstelle, auch nicht die eigenen', async () => {
    const { anna } = await newAnna();
    await wrongCode(anna);
    for (const client of [anonymousClient(), anna]) {
      expect((await client.from('invite_attempts').select('user_id')).error?.code).toBe('42501');
    }
  });
});
