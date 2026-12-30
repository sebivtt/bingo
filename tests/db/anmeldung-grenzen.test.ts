// Die App erkennt „gerade schon ein Code verschickt“ nur am englischen Text von Supabase (Issue #67). Dieser Test fragt
// die echte lokale Supabase, damit eine Änderung dort bei einer neuen Fassung auffällt.
import { expect, it } from 'vitest';
import { signInLimit } from '../../src/lib/signInLimits';
import { anonymousClient, createAccount, uniqueEmail } from '../support/local-supabase';

/** Fordert zweimal direkt hintereinander einen Code an und liefert den Fehler des zweiten Versuchs. */
async function secondRequest(email: string) {
  const { auth } = anonymousClient();
  const request = () => auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  expect((await request()).error).toBeNull();
  return (await request()).error;
}

it('V3 zweiter Code sofort danach: dieselbe Antwort für unbekannte wie für bekannte Adressen, und die App erkennt sie', async () => {
  const known = uniqueEmail('anna');
  await createAccount(known, 'Anna');
  // Lokal gilt der Abstand nur eine Sekunde, deshalb bleiben höchstens 1 oder 0 Sekunden übrig.
  const expected = { kind: 'perAddress', secondsLeft: expect.toSatisfy((seconds: number) => seconds === 0 || seconds === 1) };
  expect(signInLimit(await secondRequest(known))).toEqual(expected);
  expect(signInLimit(await secondRequest(uniqueEmail('unbekannt')))).toEqual(expected);
});
