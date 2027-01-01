/**
 * Die ältesten Browser, für die die App gebaut wird (Issue #72). Fest eingetragen, weil eine neue Fassung von Vite die
 * Voreinstellung anheben kann. Wer hier etwas ändert, zieht die Erkennung in index.html und docs/betrieb.md, „Welche Geräte
 * und Browser“, nach; tests/unit/mindestfassung.test.ts meldet, wenn sie auseinanderlaufen.
 */
export const MINIMUM_BROWSERS = ['ios16.4', 'safari16.4', 'chrome111', 'edge111', 'firefox114'];
