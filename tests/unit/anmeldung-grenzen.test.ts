// Grenzen von Supabase beim Anmelden auseinanderhalten (Issue #67). Die Texte stammen aus einer echten Antwort der
// lokalen Supabase; dass sie noch stimmen, prüft tests/db/anmeldung-grenzen.test.ts.
import { AuthApiError } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { signInLimit } from '../../src/lib/signInLimits';

const mailLimit = (text: string) => new AuthApiError(text, 429, 'over_email_send_rate_limit');

describe('Grenzen beim Anmelden', () => {
  it('eine Mail je Minute und Adresse: nennt die restlichen Sekunden', () => {
    const error = mailLimit('For security purposes, you can only request this after 43 seconds.');
    expect(signInLimit(error)).toEqual({ kind: 'perAddress', secondsLeft: 43 });
  });

  it('die Stundengrenze ist etwas anderes, trotz gleichem Fehlercode', () => {
    expect(signInLimit(mailLimit('email rate limit exceeded'))).toEqual({ kind: 'crowded' });
  });

  it('die Grenze je IP-Adresse gilt ebenfalls als Andrang', () => {
    expect(signInLimit(new AuthApiError('Request rate limit reached', 429, 'over_request_rate_limit'))).toEqual({ kind: 'crowded' });
  });

  it('ein unbekannter Text verspricht keinen Code', () => {
    for (const text of ['Please slow down.', 'For security purposes, please wait.', '']) {
      expect(signInLimit(mailLimit(text)), text).toEqual({ kind: 'crowded' });
    }
  });

  it('andere Fehler sind keine Grenze', () => {
    expect(signInLimit(new AuthApiError('Token has expired or is invalid', 403, 'otp_expired'))).toBeNull();
    expect(signInLimit(new TypeError('Load failed'))).toBeNull();
    expect(signInLimit(null)).toBeNull();
  });
});
