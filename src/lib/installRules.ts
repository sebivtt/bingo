/** Woran die App erkennt, wo sie läuft; `standalone`: vom Home-Bildschirm gestartet. */
export type Device = { userAgent: string; maxTouchPoints: number; standalone: boolean };

/** Welcher Hinweis auf diesem Gerät passt (Issue #73); noch ohne Inhalt. */
export function installHint(_device: Device): 'add-to-home-screen' | 'open-in-safari' | null {
  return null;
}
