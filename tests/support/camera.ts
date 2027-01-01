// Erfundene Kamera für die Rauchtests (Issue #10): Statt eines Kamerabilds eine blinkende Farbfläche mit Ton, hochkant
// in 720 × 1280. Aufnehmen und Abspielen macht der Browser wirklich.
import { expect, type Page } from '@playwright/test';

type FakeCamera = { denied: boolean; asked: string[]; tracks: MediaStreamTrack[]; interrupt: () => void };

/** Setzt die erfundene Kamera ein; vor dem Laden der Seite aufrufen. */
export async function fakeCamera(page: Page, { denied = false } = {}): Promise<void> {
  await page.addInitScript((refuse) => {
    const camera: FakeCamera = {
      denied: refuse,
      asked: [],
      tracks: [],
      // Wie ein Anruf: Das Gerät nimmt der App die Kamera weg.
      interrupt: () => camera.tracks.forEach((track) => { track.stop(); track.dispatchEvent(new Event('ended')); }),
    };
    (window as unknown as { camera: FakeCamera }).camera = camera;
    // An der Vorlage statt am Objekt: Safari erzeugt `navigator.mediaDevices` zwischendurch neu.
    MediaDevices.prototype.getUserMedia = async (constraints) => {
      if (camera.denied) throw new DOMException('verweigert', 'NotAllowedError');
      camera.asked.push(JSON.stringify(constraints));
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 1280;
      const context = canvas.getContext('2d')!;
      let frame = 0;
      const paint = () => {
        context.fillStyle = (frame += 1) % 20 < 10 ? 'seagreen' : 'darkorange';
        context.fillRect(0, 0, 720, 1280);
      };
      paint();
      setInterval(paint, 50);
      const stream = canvas.captureStream(20);
      const audio = new AudioContext();
      const target = audio.createMediaStreamDestination();
      const tone = audio.createOscillator();
      tone.connect(target);
      tone.start();
      void audio.resume();
      target.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
      camera.tracks = stream.getTracks();
      return stream;
    };
  }, denied);
}

/** Wonach die App die Kamera gefragt hat, z. B. Rück- oder Frontkamera. */
export const askedFor = (page: Page) => page.evaluate(() => (window as unknown as { camera: FakeCamera }).camera.asked);
/** Ob die Kamera noch läuft; am Handy leuchtet dann ihr Licht. */
export const cameraRuns = (page: Page) =>
  page.evaluate(() => (window as unknown as { camera: FakeCamera }).camera.tracks.some((track) => track.readyState === 'live'));
/**
 * Erwartet, dass die Kamera aus ist. Die App schaltet sie einen Augenblick nach dem Tipp aus, deshalb höchstens eine
 * Sekunde Geduld (Issue #140, F9).
 */
export const expectCameraOff = (page: Page) => expect.poll(() => cameraRuns(page), { timeout: 1000 }).toBe(false);
/** Ein Anruf unterbricht die Aufnahme. */
export const interruptCamera = (page: Page) => page.evaluate(() => (window as unknown as { camera: FakeCamera }).camera.interrupt());
