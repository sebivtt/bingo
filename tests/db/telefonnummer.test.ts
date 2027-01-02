// Telefonnummer bei einem Konto eintragen, an der App vorbei (Issue #96). Die App fragt nirgends danach; die Datenbank
// lehnt sie ab.
// Szenarien: Issue #96, Kommentar „Szenarien (31.12.2026)“.
import { randomInt, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { adminClient, anonymousClient, createAccount, signedInClient, uniqueEmail } from '../support/local-supabase';
import { runSql, signInByMail } from '../support/sign-in';
import { reason } from '../support/refusal';

/** So meldet der Anmeldedienst den Fehler aus der Datenbank; eigene Ablehnungen haben 4xx. */
const REJECTED_BY_DATABASE = 500;
const REJECTED_MESSAGE = /reject_phone/;

/** Erfundene, eindeutige Nummer; nach der Landesvorwahl 49 beginnt keine echte Nummer mit 00. */
function inventedPhone(): string {
  return `4900${randomInt(1e8, 1e9)}`;
}

/** Was beim Konto gespeichert ist; eine fehlende Nummer meldet der Dienst als leeren Text. */
async function accountOf(id: string) {
  const { data, error } = await adminClient().auth.admin.getUserById(id);
  if (error) throw error;
  const { email, phone, new_phone: pendingPhone } = data.user;
  return { email, phone, pendingPhone, signInWays: data.user.identities?.map(({ provider }) => provider) ?? [] };
}

/** Trägt eine Nummer ein, wie sie vor der Regel entstehen konnte. */
async function storeOldPhone(id: string, column: 'phone' | 'phone_change', phone: string) {
  await runSql(`update auth.users set ${column} = $2 where id = $1`, [id, phone], { skipTriggers: true });
}

describe('Konten ohne Telefonnummer gehen wie bisher', () => {
  it('S142, S143 Anna bekommt ein Konto, ändert ihren Namen, meldet sich ab und wieder an', async () => {
    const email = uniqueEmail('anna');
    const { client: anna, userId } = await signInByMail(email);
    expect((await anna.from('profiles').insert({ id: userId, display_name: 'Anna' })).error).toBeNull();
    const { data } = await anna.from('profiles').update({ display_name: 'Anna B.' }).eq('id', userId).select('display_name');
    expect(data).toEqual([{ display_name: 'Anna B.' }]);
    expect((await anna.auth.signOut()).error).toBeNull();
    expect((await signInByMail(email)).userId).toBe(userId);
  });

  it('ein Konto lässt sich löschen', async () => {
    const id = await createAccount(uniqueEmail('anna'), 'Anna');
    expect((await adminClient().auth.admin.deleteUser(id)).error).toBeNull();
    expect((await adminClient().auth.admin.getUserById(id)).error?.status).toBe(404);
  });
});

describe('Niemand trägt eine Telefonnummer ein', () => {
  it('V87 Anna trägt an der App vorbei eine Nummer ein: abgelehnt, nichts gespeichert', async () => {
    const email = uniqueEmail('anna');
    const id = await createAccount(email);
    const before = await accountOf(id);
    const anna = await signedInClient(email);
    expect((await anna.auth.updateUser({ phone: inventedPhone() })).error?.status).toBe(REJECTED_BY_DATABASE);
    expect(await accountOf(id)).toEqual(before);
    expect(before.phone).toBe('');
  });

  it('V87 auch eine noch unbestätigte Nummer wird abgelehnt', async () => {
    const id = await createAccount(uniqueEmail('anna'));
    await expect(runSql('update auth.users set phone_change = $2 where id = $1', [id, inventedPhone()])).rejects.toThrow(
      REJECTED_MESSAGE,
    );
  });

  it('V88 niemand legt ein Konto mit Nummer an, auch nicht die Verwaltung', async () => {
    const signUp = await anonymousClient().auth.signUp({ phone: inventedPhone(), password: 'erfundenes-passwort' });
    expect(reason(signUp.error)).toBe('phone_provider_disabled');
    expect(signUp.data.user).toBeNull();

    const byAdmin = await adminClient().auth.admin.createUser({ email: uniqueEmail('anna'), phone: inventedPhone() });
    expect(byAdmin.error?.status).toBe(REJECTED_BY_DATABASE);
  });

  it.each(['phone', 'phone_change'])('V88 die Datenbank nimmt kein neues Konto mit gefülltem Feld %s an', async (column) => {
    await expect(
      runSql(`insert into auth.users (id, email, ${column}) values ($1, $2, $3)`, [randomUUID(), uniqueEmail('anna'), inventedPhone()]),
    ).rejects.toThrow(REJECTED_MESSAGE);
  });
});

describe('G140 Bei einem Konto steht aus früherer Zeit schon eine Nummer', () => {
  it.each(['phone', 'phone_change'] as const)('Anmelden geht weiter, und das Feld %s lässt sich leeren, aber nicht ändern', async (column) => {
    const email = uniqueEmail('anna');
    const id = await createAccount(email);
    const oldPhone = inventedPhone();
    const field = column === 'phone' ? 'phone' : 'pendingPhone';
    await storeOldPhone(id, column, oldPhone);

    expect((await signInByMail(email)).userId).toBe(id);
    expect((await accountOf(id))[field]).toBe(oldPhone);

    const change = `update auth.users set ${column} = $2 where id = $1`;
    await expect(runSql(change, [id, inventedPhone()])).rejects.toThrow(REJECTED_MESSAGE);
    expect((await accountOf(id))[field]).toBe(oldPhone);

    // `phone` ist eindeutig, auch als leerer Text; `null` darf dagegen bei beliebig vielen Konten stehen.
    await runSql(change, [id, column === 'phone' ? null : '']);
    expect((await accountOf(id))[field] ?? '').toBe('');
    await expect(runSql(change, [id, oldPhone])).rejects.toThrow(REJECTED_MESSAGE);
  });

  it('eine vorgemerkte Nummer lässt sich nicht mehr bestätigen', async () => {
    const id = await createAccount(uniqueEmail('anna'));
    await storeOldPhone(id, 'phone_change', inventedPhone());
    await expect(runSql("update auth.users set phone = phone_change, phone_change = '' where id = $1", [id])).rejects.toThrow(
      REJECTED_MESSAGE,
    );
  });
});
