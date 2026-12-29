// Anmelden mit Passwort an der App vorbei (Issue #56). Die App nutzt nur Code und Link; der Anmeldedienst nimmt über
// seine Schnittstelle auch Passwörter an. Die Datenbank speichert sie deshalb nie, und „Confirm email“
// (`enable_confirmations`) verlangt, dass die Mail-Adresse bestätigt wird.
// Szenarien: Issue #56, Kommentar „Szenarien (29.12.2026, gültige Fassung)“ mit Anna und Dana.
import { describe, expect, it } from 'vitest';
import { anonymousClient, createAccount, latestMail, signedInClient, uniqueEmail } from '../support/local-supabase';
import { cleanupFrom, runSql, signInByMail, signInWithMail } from '../support/sign-in';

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

const REJECTED = { session: null, code: 'invalid_credentials' };

describe('Anmelden mit der Mail geht wie bisher', () => {
  it('S1, S2 beim ersten Mal entsteht ein Konto, später ist es dasselbe', async () => {
    const email = uniqueEmail('anna');
    const first = await signInByMail(email);
    expect(first.userId).toBeTruthy();
    expect((await signInByMail(email, 'Code')).userId).toBe(first.userId);
    expect((await signInByMail(email, 'Link')).userId).toBe(first.userId);
  });

  it('S3 Anna kommt normal hinein, auch wenn Dana ihre Adresse vorher mit einem Passwort registriert hat', async () => {
    const email = uniqueEmail('anna');
    await danaRegisters(email);
    const { client } = await signInByMail(email);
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

  it.each([
    { nr: 1, ownRequest: false, way: 'Code' },
    { nr: 2, ownRequest: false, way: 'Link' },
    { nr: 3, ownRequest: true, way: 'Code' },
    { nr: 4, ownRequest: true, way: 'Link' },
  ] as const)('V3 das Passwort wird auch abgelehnt, nachdem Anna sich angemeldet hat (Fall $nr)', async ({ ownRequest, way }) => {
    const email = uniqueEmail('anna');
    await danaRegisters(email);
    if (ownRequest) await signInByMail(email, way);
    else await signInWithMail(email, await latestMail(email), way);
    expect(await danaSignsIn(email)).toEqual(REJECTED);
  });

  it('V4 auch mit einem selbst gesetzten Passwort kann sich niemand anmelden', async () => {
    const email = uniqueEmail('dana');
    const { client } = await signInByMail(email);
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
  it('S4, G2, G3 Passwörter und Anmeldungen damit gelten danach nicht mehr, und Anna bleibt angemeldet', async () => {
    const email = uniqueEmail('anna');
    const { client, userId } = await signInByMail(email);
    await runSql(
      "update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf')) where id = $1",
      [userId, DANAS_PASSWORD],
      { skipTriggers: true },
    );
    // Gegenprobe: Vorher gilt das Passwort, sonst prüfte der Test nichts.
    const dana = anonymousClient();
    expect((await dana.auth.signInWithPassword({ email, password: DANAS_PASSWORD })).error).toBeNull();

    await runSql(cleanupFrom('20261229120000_never_store_passwords.sql', /^update auth\.users[^;]*;/m));
    expect(await danaSignsIn(email)).toEqual(REJECTED);

    await runSql(cleanupFrom('20261229130000_end_password_sessions.sql', /^delete from auth\.sessions[^;]*;/m));
    expect((await dana.auth.refreshSession()).data.session).toBeNull();
    const { data, error } = await client.auth.refreshSession();
    expect(error).toBeNull();
    expect(data.user?.id).toBe(userId);
  });
});
