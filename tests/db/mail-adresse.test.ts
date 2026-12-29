// Mail-Adresse eines Kontos ändern, an der App vorbei (Issue #92). Die App bietet das noch nicht an (#28); solange
// lehnt die Datenbank es ab.
// Szenarien: Issue #92, Kommentar „Szenarien (29.12.2026)“ mit Anna und Dana.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import {
  anonymousClient,
  createAccount,
  localSupabase,
  mailsTo,
  signedInClient,
  uniqueEmail,
} from '../support/local-supabase';
import { cleanupFrom, runSql, signInByMail } from '../support/sign-in';

/** Was der Anmeldedienst über das angemeldete Konto weiß: Adresse und eine begonnene Änderung. */
async function accountOf(client: SupabaseClient) {
  const { data, error } = await client.auth.getUser();
  if (error) throw error;
  return { id: data.user.id, email: data.user.email, pendingEmail: data.user.new_email };
}

/** Öffnet den Link aus der einzigen Mail an diese Adresse und liefert, was der Anmeldedienst dazu meldet. */
async function openOnlyMail(email: string) {
  await expect.poll(async () => (await mailsTo(email)).length, { timeout: 5000 }).toBe(1);
  const [mail] = await mailsTo(email);
  const response = await fetch(`${localSupabase().MAILPIT_URL}/api/v1/message/${mail?.ID}`);
  const { HTML } = (await response.json()) as { HTML: string };
  const link = /href="([^"]+)"/.exec(HTML)?.[1]?.replaceAll('&amp;', '&');
  if (!link) throw new Error('Mail ohne Link');
  const { headers } = await fetch(link, { redirect: 'manual' });
  return new URLSearchParams(new URL(headers.get('location') ?? '').hash.slice(1)).get('error_code');
}

describe('Anmelden und Anzeigename gehen wie bisher', () => {
  it('S1 mit Code und mit Link kommt Anna immer in dasselbe Konto', async () => {
    const email = uniqueEmail('anna');
    const first = await signInByMail(email);
    expect(first.userId).toBeTruthy();
    expect((await signInByMail(email, 'Code')).userId).toBe(first.userId);
    expect((await signInByMail(email, 'Link')).userId).toBe(first.userId);
  });

  it('S3 Anna kann ihren Anzeigenamen ändern', async () => {
    const email = uniqueEmail('anna');
    const id = await createAccount(email, 'Anna');
    const anna = await signedInClient(email);
    const { data } = await anna.from('profiles').update({ display_name: 'Anna B.' }).eq('id', id).select('display_name');
    expect(data).toEqual([{ display_name: 'Anna B.' }]);
  });
});

describe('Niemand ändert die Mail-Adresse eines Kontos', () => {
  it('V1 eine freie Adresse wird abgelehnt, die bisherige bleibt', async () => {
    const email = uniqueEmail('dana');
    const id = await createAccount(email);
    const dana = await signedInClient(email);
    expect((await dana.auth.updateUser({ email: uniqueEmail('dana-neu') })).error).not.toBeNull();
    expect(await accountOf(dana)).toEqual({ id, email, pendingEmail: undefined });
  });

  it('V2 die Adresse einer anderen Person wird abgelehnt, beide Konten bleiben getrennt', async () => {
    const annasEmail = uniqueEmail('anna');
    const danasEmail = uniqueEmail('dana');
    const { client: dana, userId: danasId } = await signInByMail(danasEmail);
    expect((await dana.auth.updateUser({ email: annasEmail })).error).not.toBeNull();
    expect(await accountOf(dana)).toEqual({ id: danasId, email: danasEmail, pendingEmail: undefined });

    const { client: anna, userId: annasId } = await signInByMail(annasEmail);
    expect(annasId).not.toBe(danasId);
    expect((await accountOf(anna)).email).toBe(annasEmail);
    expect((await signInByMail(danasEmail)).userId).toBe(danasId);
    // Hat Anna schon ein Konto, gilt dasselbe.
    expect((await dana.auth.updateUser({ email: annasEmail })).error).not.toBeNull();
    expect((await signInByMail(annasEmail)).userId).toBe(annasId);
  });

  it('G1 der Link aus der trotzdem verschickten Mail ist ungültig', async () => {
    const email = uniqueEmail('dana');
    const newEmail = uniqueEmail('dana-neu');
    const id = await createAccount(email);
    const dana = await signedInClient(email);
    await dana.auth.updateUser({ email: newEmail });
    expect(await openOnlyMail(email)).toBe('otp_expired');
    expect(await openOnlyMail(newEmail)).toBe('otp_expired');
    expect(await accountOf(dana)).toEqual({ id, email, pendingEmail: undefined });
  });
});

describe('Beim Veröffentlichen', () => {
  const MIGRATION = '20261229140000_reject_email_change.sql';

  /** Trägt eine begonnene Änderung ein, wie sie vor der Regel entstehen konnte, und liefert ihren Bestätigungscode. */
  async function beginChange(userId: string | undefined, newEmail: string) {
    const tokenHash = `erfunden-${randomUUID()}`;
    await runSql(
      `update auth.users set email_change = $2, email_change_token_new = $3, email_change_sent_at = now(),
         email_change_confirm_status = 1 where id = $1`,
      [userId, newEmail, tokenHash],
      { skipTriggers: true },
    );
    await runSql(
      `insert into auth.one_time_tokens (id, user_id, token_type, token_hash, relates_to)
       values (gen_random_uuid(), $1, 'email_change_token_new', $2, $3)`,
      [userId, tokenHash, newEmail],
    );
    return tokenHash;
  }

  it('S2, G2 begonnene Änderungen verfallen, und wer angemeldet ist, bleibt es', async () => {
    const email = uniqueEmail('dana');
    const { client: dana, userId: id } = await signInByMail(email);
    const newEmail = uniqueEmail('dana-neu');
    const tokenHash = await beginChange(id, newEmail);
    // Gegenprobe: Vorher ist die Änderung begonnen, sonst prüfte der Test nichts.
    expect((await accountOf(dana)).pendingEmail).toBe(newEmail);

    await runSql(cleanupFrom(MIGRATION, /^update auth\.users[^;]*;/m));
    await runSql(cleanupFrom(MIGRATION, /^delete from auth\.one_time_tokens[^;]*;/m));

    const confirmed = await anonymousClient().auth.verifyOtp({ token_hash: tokenHash, type: 'email_change' });
    expect(confirmed.error?.code).toBe('otp_expired');
    expect((await dana.auth.refreshSession()).error).toBeNull();
    expect(await accountOf(dana)).toEqual({ id, email, pendingEmail: undefined });
    expect((await signInByMail(email)).userId).toBe(id);
  });
});
