// Wer den Hinweis „Leg Pisten-Bingo auf deinen Home-Bildschirm“ bzw. „Öffne diese Seite am besten in Safari“ bekommt
// (Issue #73, Szenarien S1, S3, S4, G1, G5). Die Kennungen sind die, mit denen sich die Browser bei Webseiten melden.
import { describe, expect, it } from 'vitest';
import { installHint, type Device } from '../../src/lib/installRules';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';

const device = (userAgent: string, more: Partial<Device> = {}): Device => ({
  userAgent,
  maxTouchPoints: 5,
  standalone: false,
  ...more,
});

describe('Karte „Leg Pisten-Bingo auf deinen Home-Bildschirm“', () => {
  it('S1 Safari auf dem iPhone', () => {
    expect(installHint(device(`${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`))).toBe('add-to-home-screen');
  });

  it('Chrome und Firefox auf dem iPhone', () => {
    expect(installHint(device(`${IPHONE} CriOS/138.0.7204.53 Mobile/15E148 Safari/604.1`))).toBe('add-to-home-screen');
    expect(installHint(device(`${IPHONE} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`))).toBe('add-to-home-screen');
  });

  it('iPad, das sich als iPad meldet', () => {
    const ipad = 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
    expect(installHint(device(ipad))).toBe('add-to-home-screen');
  });

  it('G5 iPad, das sich als Mac ausgibt', () => {
    expect(installHint(device(`${MAC} Version/18.5 Safari/605.1.15`))).toBe('add-to-home-screen');
  });
});

describe('Hinweis auf Safari im eingebauten Browser', () => {
  it('S4 ohne eigenen Zusatz: Es fehlt „Safari“ in der Kennung', () => {
    expect(installHint(device(`${IPHONE} Mobile/15E148`))).toBe('open-in-safari');
  });

  it('S4 mit dem Namen der App, auch wenn sie sich zusätzlich „Safari“ nennt', () => {
    for (const app of [
      'Mobile/15E148 [FBAN/FBIOS;FBAV/520.0.0.38.101;FBDV/iPhone14,5]',
      'Mobile/15E148 Safari/604.1 [FBAN/MessengerForiOS;FBAV/520.0.0.38.101]',
      'Mobile/15E148 Instagram 389.0.0.27.80 (iPhone14,5; iOS 18_5; de_DE)',
      'Mobile/15E148 Safari Line/15.9.0',
      'Mobile/15E148 MicroMessenger/8.0.60 NetType/WIFI Language/de',
      'Version/18.5 Mobile/15E148 Safari/604.1 WhatsApp/2.25.20',
    ]) {
      expect(installHint(device(`${IPHONE} ${app}`)), app).toBe('open-in-safari');
    }
  });

  it('auf einem iPad, das sich als Mac ausgibt', () => {
    expect(installHint(device(MAC))).toBe('open-in-safari');
  });
});

describe('kein Hinweis', () => {
  it('S3 vom Home-Bildschirm gestartet, obwohl auch dort „Safari“ in der Kennung fehlt', () => {
    expect(installHint(device(`${IPHONE} Mobile/15E148`, { standalone: true }))).toBeNull();
    expect(installHint(device(MAC, { standalone: true }))).toBeNull();
  });

  it('G1 Android, auch im eingebauten Browser', () => {
    const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko)';
    expect(installHint(device(`${android} Chrome/138.0.0.0 Mobile Safari/537.36`))).toBeNull();
    expect(installHint(device(`${android} Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36 Instagram 389.0.0.49.87`))).toBeNull();
  });

  it('G1 Computer', () => {
    expect(installHint(device(`${MAC} Version/18.5 Safari/605.1.15`, { maxTouchPoints: 0 }))).toBeNull();
    const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';
    // Auch mit Bildschirm zum Antippen.
    expect(installHint(device(windows, { maxTouchPoints: 10 }))).toBeNull();
  });

  it('eine leere oder unbekannte Kennung', () => {
    expect(installHint(device(''))).toBeNull();
    expect(installHint(device('Irgendwas/1.0'))).toBeNull();
  });
});
