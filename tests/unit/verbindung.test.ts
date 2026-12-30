// Welche Fehler „Keine Verbindung“ heißen (Issue #75, Fall 1 und Gegenprobe V1), ohne Browser und Datenbank.
import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { isConnectionLoss } from '../../src/lib/connectionRules';

describe('Verbindung reißt ab, das Gerät meldet „online“', () => {
  it.each([
    ['Safari', 'TypeError: Load failed'],
    ['Chrome', 'TypeError: Failed to fetch'],
    ['Firefox', 'TypeError: NetworkError when attempting to fetch resource.'],
    ['Abbruch', 'AbortError: The operation was aborted.'],
  ])('%s: Datenbank-Abfrage ohne Antwort heißt „keine Verbindung“', (_browser, message) => {
    expect(isConnectionLoss({ message, details: '', hint: '', code: '' })).toBe(true);
  });

  it('Anmeldung ohne Antwort heißt weiter „keine Verbindung“', () => {
    expect(isConnectionLoss(new AuthRetryableFetchError('Load failed', 0))).toBe(true);
    expect(isConnectionLoss(new TypeError('Load failed'))).toBe(true);
  });
});

describe('der Server hat geantwortet', () => {
  it('V1 eine Ablehnung ist kein Funkloch, auch wenn ihr Text nach Netz klingt', () => {
    expect(isConnectionLoss({ message: 'permission denied for table network', details: null, hint: null, code: '42501' })).toBe(false);
  });

  it('eine Antwort ohne Kennung (z. B. eine Fehlerseite) ist kein Funkloch', () => {
    expect(isConnectionLoss({ message: '<html>fetch failed</html>' })).toBe(false);
  });

  it('Unbekanntes ist kein Funkloch', () => {
    for (const error of [null, undefined, 'fetch', {}]) expect(isConnectionLoss(error)).toBe(false);
  });
});
