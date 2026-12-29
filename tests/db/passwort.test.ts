// Anmelden mit Passwort an der App vorbei (Issue #56). Die App nutzt nur Code und Link; der Anmeldedienst nimmt über
// seine Schnittstelle auch Passwörter an. Die Datenbank speichert sie deshalb nie, und „Confirm email“
// (`enable_confirmations`) verlangt, dass die Mail-Adresse bestätigt wird.
// Szenarien: Issue #56, Kommentar „Szenarien (29.12.2026, gültige Fassung)“ mit Anna und Dana.
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import {
  anonymousClient,
  createAccount,
  latestMail,
  localSupabase,
  mailsTo,
  signedInClient,
  uniqueEmail,
} from '../support/local-supabase';

const DANAS_PASSWORD = 'erfundenes-passwort-von-dana';

/** Dana registriert eine fremde Adresse mit ihrem Passwort, direkt beim Anmeldedienst. */
async function danaRegisters(email: string) {
  const client = anonymousClient();
  const { data, error } = await client.auth.signUp({ email, password: DANAS_PASSWORD });
  return { client, session: data.session, error };
}

/** Dana versucht, sich mit ihrem Passwort anzumelden. */
async function danaSignsIn(email: string) {
  const { data, error } = await anonymousClient().auth.signInWithPassword({ email, password: DANAS_PASSWORD });
  return { session: data.session, code: error?.code };
}

/** Fordert wie die App einen Code an und liefert die neue Mail; wartet, falls gerade schon eine Mail rausging. */
async function requestCode(client: SupabaseClient, email: string) {
  const before = (await mailsTo(email)).length;
  await expect
    .poll(async () => (await client.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })).error, {
      timeout: 5000,
      interval: 500,
    })
    .toBeNull();
  return latestMail(email, before + 1);
}

type Mail = Awaited<ReturnType<typeof latestMail>>;

/** Öffnet eine Mail und meldet sich damit an, mit dem Code oder über den Link, wie in der App. */
async function signInWithMail(email: string, mail: Mail, way: 'Code' | 'Link') {
  const client = anonymousClient();
  const tokenHash = new URL(mail.link).searchParams.get('token_hash') ?? '';
  const { data, error } = await client.auth.verifyOtp(
    way === 'Code' ? { email, token: mail.code, type: 'email' } : { token_hash: tokenHash, type: 'email' },
  );
  expect(error).toBeNull();
  expect(data.session).not.toBeNull();
  return { client, userId: data.user?.id };
}

/** Anna fordert eine Mail an und meldet sich damit an. */
async function annaSignsIn(email: string, way: 'Code' | 'Link' = 'Code') {
  return signInWithMail(email, await requestCode(anonymousClient(), email), way);
}

/** Führt SQL direkt in der lokalen Datenbank aus, auf Wunsch an den Triggern vorbei. */
async function runSql(sql: string, values: unknown[] = [], { skipTriggers = false } = {}) {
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

const REJECTED = { session: null, code: 'invalid_credentials' };

describe('Anmelden mit der Mail geht wie bisher', () => {
  it('S1, S2 beim ersten Mal entsteht ein Konto, später ist es dasselbe', async () => {
    const email = uniqueEmail('anna');
    const first = await annaSignsIn(email);
    expect(first.userId).toBeTruthy();
    expect((await annaSignsIn(email, 'Code')).userId).toBe(first.userId);
    expect((await annaSignsIn(email, 'Link')).userId).toBe(first.userId);
  });

  it('S3 Anna kommt normal hinein, auch wenn Dana ihre Adresse vorher mit einem Passwort registriert hat', async () => {
    const email = uniqueEmail('anna');
    await danaRegisters(email);
    const { client } = await annaSignsIn(email);
    const { data } = await client.auth.getUser();
    expect(data.user?.email).toBe(email);
  });
});

describe('Mit einem Passwort kommt niemand in ein fremdes Konto', () => {
  it('V1 eine Registrierung mit Passwort meldet nicht an', async () => {
    const { client, session } = await danaRegisters(uniqueEmail('anna'));
    expect(session).toBeNull();
    expect((await client.auth.getSession()).data.session).toBeNull();
  });

  it('V2 das Passwort wird abgelehnt, bevor Anna sich angemeldet hat', async () => {
    const email = uniqueEmail('anna');
    await danaRegisters(email);
    expect(await danaSignsIn(email)).toEqual(REJECTED);
  });

  // Welche der Mails Anna öffnet, darf keinen Unterschied machen.
  it.each([
    { mail: 'erste', way: 'Code' },
    { mail: 'erste', way: 'Link' },
    { mail: 'selbst angeforderte', way: 'Code' },
    { mail: 'selbst angeforderte', way: 'Link' },
  ] as const)('V3 das Passwort wird auch abgelehnt, nachdem Anna sich angemeldet hat ($mail Mail, $way)', async ({ mail, way }) => {
    const email = uniqueEmail('anna');
    await danaRegisters(email);
    if (mail === 'erste') await signInWithMail(email, await latestMail(email), way);
    else await annaSignsIn(email, way);
    expect(await danaSignsIn(email)).toEqual(REJECTED);
  });

  it('V4 auch mit einem selbst gesetzten Passwort kann sich niemand anmelden', async () => {
    const email = uniqueEmail('dana');
    const { client } = await annaSignsIn(email);
    await client.auth.updateUser({ password: DANAS_PASSWORD });
    expect(await danaSignsIn(email)).toEqual(REJECTED);
  });

  it('G1 hat Anna schon ein Konto, ändert eine Registrierung mit Passwort daran nichts', async () => {
    const email = uniqueEmail('anna');
    const userId = await createAccount(email, 'Anna');
    const { client, session } = await danaRegisters(email);
    expect(session).toBeNull();
    expect((await client.auth.getSession()).data.session).toBeNull();
    expect(await danaSignsIn(email)).toEqual(REJECTED);

    const anna = await signedInClient(email);
    const { data } = await anna.from('profiles').select('id, display_name');
    expect(data).toEqual([{ id: userId, display_name: 'Anna' }]);
  });
});

describe('Beim Veröffentlichen', () => {
  it('S4, G2 ein schon gespeichertes Passwort gilt danach nicht mehr, und Anna bleibt angemeldet', async () => {
    const migration = readFileSync(
      new URL('../../supabase/migrations/20261229120000_never_store_passwords.sql', import.meta.url),
      'utf8',
    );
    const cleanup = /^update auth\.users[^;]*;/m.exec(migration)?.[0] ?? '';
    expect(cleanup).not.toBe('');

    const email = uniqueEmail('anna');
    const { client, userId } = await annaSignsIn(email);
    await runSql(
      "update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf')) where id = $1",
      [userId, DANAS_PASSWORD],
      { skipTriggers: true },
    );
    // Gegenprobe: Vor der Migration gilt das Passwort, sonst prüfte der Test nichts.
    expect((await danaSignsIn(email)).session).not.toBeNull();

    await runSql(cleanup);
    expect(await danaSignsIn(email)).toEqual(REJECTED);
    const { data, error } = await client.auth.refreshSession();
    expect(error).toBeNull();
    expect(data.user?.id).toBe(userId);
  });
});
