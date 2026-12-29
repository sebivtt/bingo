// Anmelden per Mail wie in der App und Eingriffe direkt in der lokalen Datenbank, für Tests rund um die Anmeldung
// (Issues #56 und #92).
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { expect } from 'vitest';
import { anonymousClient, latestMail, localSupabase, mailsTo } from './local-supabase';

type Mail = Awaited<ReturnType<typeof latestMail>>;

/** Fordert wie die App einen Code an und liefert die neue Mail; wartet, falls gerade schon eine Mail rausging. */
async function requestCode(client: SupabaseClient, email: string): Promise<Mail> {
  const before = (await mailsTo(email)).length;
  await expect
    .poll(async () => (await client.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })).error, {
      timeout: 5000,
      interval: 500,
    })
    .toBeNull();
  return latestMail(email, before + 1);
}

/** Öffnet eine Mail und meldet sich damit an, mit dem Code oder über den Link, wie in der App. */
export async function signInWithMail(email: string, mail: Mail, way: 'Code' | 'Link') {
  const client = anonymousClient();
  const tokenHash = new URL(mail.link).searchParams.get('token_hash') ?? '';
  const { data, error } = await client.auth.verifyOtp(
    way === 'Code' ? { email, token: mail.code, type: 'email' } : { token_hash: tokenHash, type: 'email' },
  );
  expect(error).toBeNull();
  expect(data.session).not.toBeNull();
  return { client, userId: data.user?.id };
}

/** Fordert eine Anmelde-Mail an und meldet sich damit an; beim ersten Mal entsteht dabei das Konto. */
export async function signInByMail(email: string, way: 'Code' | 'Link' = 'Code') {
  return signInWithMail(email, await requestCode(anonymousClient(), email), way);
}

/** Führt SQL direkt in der lokalen Datenbank aus, auf Wunsch an den Triggern vorbei. */
export async function runSql(sql: string, values: unknown[] = [], { skipTriggers = false } = {}): Promise<void> {
  const db = new pg.Client({ connectionString: localSupabase().DB_URL });
  await db.connect();
  try {
    await db.query('begin');
    if (skipTriggers) await db.query('set local session_replication_role = replica');
    await db.query(sql, values);
    await db.query('commit');
  } finally {
    await db.end();
  }
}

/** Eine Aufräum-Anweisung aus einer Migration, damit der Test genau das ausführt, was veröffentlicht wird. */
export function cleanupFrom(migration: string, statement: RegExp): string {
  const sql = readFileSync(new URL(`../../supabase/migrations/${migration}`, import.meta.url), 'utf8');
  const found = statement.exec(sql)?.[0];
  if (!found) throw new Error(`Keine Aufräum-Anweisung in ${migration}`);
  return found;
}
