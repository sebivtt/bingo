// Regeln, wer welchen Hinweis zum Home-Bildschirm bekommt (Issue #73). Welche Kennungen als eingebauter Browser gelten
// und warum: docs/entscheidungen.md, 2026-12-30 „Hinweis zum Home-Bildschirm (#73)“.

/** Woran die App erkennt, wo sie läuft; `standalone`: vom Home-Bildschirm gestartet. */
export type Device = { userAgent: string; maxTouchPoints: number; standalone: boolean };

/** Namen, mit denen sich Messenger und soziale Netze in ihrer Kennung melden. */
const EMBEDDING_APP = /FBAN|FBAV|Instagram|WhatsApp|\bLine\/|MicroMessenger|Snapchat|Telegram/;

/** iPhone und iPad; ein iPad gibt sich meist als Mac aus, und nur der Bildschirm zum Antippen verrät es (G5). */
export function isAppleMobile({ userAgent, maxTouchPoints }: Device): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1);
}

/**
 * Welcher Hinweis auf diesem Gerät passt: die Anleitung für den Home-Bildschirm, im eingebauten Browser einer anderen
 * App der Hinweis auf Safari, sonst `null`. Auch vom Home-Bildschirm gestartet fehlt „Safari“ in der Kennung, deshalb
 * zählt `standalone` zuerst.
 */
export function installHint(device: Device): 'add-to-home-screen' | 'open-in-safari' | null {
  if (device.standalone || !isAppleMobile(device)) return null;
  const embedded = !device.userAgent.includes('Safari/') || EMBEDDING_APP.test(device.userAgent);
  return embedded ? 'open-in-safari' : 'add-to-home-screen';
}
