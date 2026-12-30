// Was der Testbrowser mit Videos kann (Issue #10). Auf GitHub (Linux) kann WebKit weder MP4 aufnehmen noch H.264, das
// Format des iPhones, abspielen; Safari auf Mac und iPhone kann beides. Gefragt wird der Browser selbst, nie die App.
import { readFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';

/** Auf dem Mac nie überspringen: Dort wäre ein Nein ein Fehler. */
const maySkip = process.platform !== 'darwin';

/** Überspringt den Test, wenn der Browser kein MP4 aufnehmen kann. */
export async function needsRecording(page: Page): Promise<void> {
  if (!maySkip) return;
  const able = await page.evaluate(() => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/mp4'));
  test.skip(!able, 'Dieser Browser kann kein MP4 aufnehmen');
}

/** Überspringt den Test, wenn der Browser das Testvideo aus der Mediathek nicht wirklich laden kann. */
export async function needsLibraryVideo(page: Page): Promise<void> {
  if (!maySkip) return;
  const encoded = readFileSync(new URL('./videos/fahrt-25s.mov', import.meta.url)).toString('base64');
  const able = await page.evaluate(async (data) => {
    const video = document.createElement('video');
    Object.assign(video, { muted: true, playsInline: true, autoplay: true, preload: 'auto' });
    const loaded = new Promise<boolean>((resolve) => {
      video.addEventListener('loadeddata', () => resolve(true));
      video.addEventListener('error', () => resolve(false));
      setTimeout(() => resolve(false), 5000);
    });
    video.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (sign) => sign.charCodeAt(0))], { type: 'video/quicktime' }));
    return (await loaded) && video.videoWidth > 0;
  }, encoded);
  test.skip(!able, 'Dieser Browser kann das Videoformat des iPhones nicht abspielen');
}
