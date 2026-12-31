// Verschickt die Mitteilungen aufs Handy (Issues #117 und #118, OFF-03). Läuft bei Supabase (Edge Function) in Frankfurt; die Datenbank
// startet es, sobald es etwas zu melden gibt (`start_notifications`), und entscheidet, wer es bekommt (`take_notifications`).
// Verschlüsselt wird hier, für jedes Gerät einzeln (Web Push, RFC 8291 und 8292): Apple stellt zu, kann aber nichts lesen.
//
// Eine einzelne Datei ohne Importe, weil Sebastian sie im Dashboard von Supabase einsetzt (docs/betrieb.md, Schritt G).
// Nach jeder Änderung hier muss er den Inhalt dort neu einfügen (docs/betrieb.md, „Ändert sich das Programm“). Protokoll und Antwort nennen nur Anzahlen und Arten von Fehlern,
// nie Namen, Titel, Zustelladressen oder Kennungen.

/** Was die Umgebung bei Supabase bereitstellt; nur das, was hier gebraucht wird. */
declare const Deno: {
  env: { get: (name: string) => string | undefined };
  serve: (handler: (request: Request) => Promise<Response>) => void;
};

/** Wer sich bei Apple meldet; verlangt ist eine Adresse, unter der man den Betreiber findet. */
const APP_URL = 'https://bingo.scpisteundprosecco.de';

/** So lange versucht Apple die Zustellung, wenn das Handy aus ist oder kein Netz hat: ein Tag. */
const KEEP_TRYING_SECONDS = 24 * 3600;

/** So lange gilt der Ausweis bei Apple; mehr als 24 Stunden lehnt Apple ab. */
const PASS_SECONDS = 12 * 3600;

/** Höchstens so viele Anfragen gleichzeitig; Apple erlaubt 100 offene je Verbindung. */
const AT_ONCE = 20;

/** Pause vor dem zweiten Versuch, wenn Apple nicht antwortet oder überlastet ist. */
const RETRY_PAUSE_MS = 2000;

type Bytes = Uint8Array<ArrayBuffer>;

const text = (value: string): Bytes => new TextEncoder().encode(value);

function join(...parts: Uint8Array[]): Bytes {
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let position = 0;
  for (const part of parts) {
    all.set(part, position);
    position += part.length;
  }
  return all;
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const fromBase64Url = (value: string): Bytes =>
  Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));

// --- Wortlaut.

type Row = {
  endpoint: string;
  p256dh: string;
  auth_secret: string;
  kind: keyof typeof SENTENCES;
  game_id: string;
  title: string;
  /** Wer gestartet oder gefragt hat oder um wessen Bingo es geht; `null` für jemanden ohne Anzeigenamen, das geht nur an der App vorbei. */
  actor: string | null;
  /** Nur bei einer Bestätigungsanfrage: ihre Kennung, die Aufgabe und ob der Empfänger als Zeuge genannt ist. */
  request_id: string | null;
  task: string | null;
  i_am_witness: boolean;
};

/** Der Satz je Art. Was hier fehlt, holt das Programm nicht ab; so verschickt eine ältere Fassung nie etwas Falsches. */
const SENTENCES = {
  start: (name: string, { title }: Row) => `${name} hat ‚${title}‘ gestartet. Los geht’s!`,
  request: (name: string, { task, i_am_witness }: Row) => `${name} bittet um Bestätigung: ${task}${i_am_witness ? ' · Du warst dabei' : ''}`,
  bingo: (name: string) => `${name} hat ein Bingo!`,
  // Nicht „hat gewonnen“: Das Spiel läuft weiter, und bis zum Ende der Nachfrist kann der Gewinner noch wechseln (Issue #139).
  win: (name: string) => `${name} hat das erste Bingo!`,
};

/** Was auf dem Handy steht und wohin ein Tipp führt; gelesen von public/sw.js und src/lib/gameLink.ts. */
function message(row: Row): string {
  const body = SENTENCES[row.kind](row.actor ?? 'Jemand', row);
  const path = `/spiel/${row.game_id}${row.request_id ? `/anfrage/${row.request_id}` : ''}`;
  return JSON.stringify({ title: row.title, body, path });
}

// --- Verschlüsselung für ein Gerät (RFC 8291, „aes128gcm“ nach RFC 8188).

async function derive(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** Verschlüsselt so, dass nur das Gerät mit diesen Schlüsseln es lesen kann; wirft, wenn sie unbrauchbar sind. */
async function encrypt(content: string, { p256dh, auth_secret }: Row): Promise<Bytes> {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const deviceKey = fromBase64Url(p256dh);
  const device = await crypto.subtle.importKey('raw', deviceKey, curve, false, []);
  // Für jede Mitteilung ein neues Schlüsselpaar und neuer Zufall; so verlangt es der Standard.
  const own = (await crypto.subtle.generateKey(curve, false, ['deriveBits'])) as CryptoKeyPair;
  const ownKey = new Uint8Array(await crypto.subtle.exportKey('raw', own.publicKey));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: device }, own.privateKey, 256));
  const input = await derive(shared, fromBase64Url(auth_secret), join(text('WebPush: info\0'), deviceKey, ownKey), 32);
  const key = await crypto.subtle.importKey('raw', await derive(input, salt, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await derive(input, salt, text('Content-Encoding: nonce\0'), 12);
  // Die 2 am Ende heißt: Mehr kommt nicht.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(text(content), new Uint8Array([2]))));
  // Kopf: Zufall, Blockgröße 4096 und der eigene öffentliche Schlüssel samt Länge.
  return join(salt, new Uint8Array([0, 0, 16, 0, ownKey.length]), ownKey, sealed);
}

// --- Ausweis gegenüber Apple (VAPID, RFC 8292).

type Pass = (audience: string) => Promise<string>;

/** Liest das Schlüsselpaar `öffentlich.geheim` (scripts/notification-keys.ts); je Ziel gilt im ganzen Lauf derselbe Ausweis. */
async function createPass(pair: string): Promise<Pass> {
  const [publicKey = '', d = ''] = pair.trim().split('.');
  const point = fromBase64Url(publicKey);
  const jwk = { kty: 'EC', crv: 'P-256', x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33)), d };
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['sign']).catch(() => {
    throw new Error('Die Angabe VAPID_KEY ist unbrauchbar.');
  });
  const passes = new Map<string, Promise<string>>();
  const sign = async (aud: string) => {
    const claims = { aud, sub: APP_URL, exp: Math.floor(Date.now() / 1000) + PASS_SECONDS };
    const content = [{ typ: 'JWT', alg: 'ES256' }, claims].map((part) => toBase64Url(text(JSON.stringify(part)))).join('.');
    const signature = new Uint8Array(await crypto.subtle.sign(algorithm, key, text(content)));
    return `vapid t=${content}.${toBase64Url(signature)}, k=${publicKey}`;
  };
  return (audience) => {
    const pass = passes.get(audience) ?? sign(audience);
    passes.set(audience, pass);
    return pass;
  };
}

// --- Datenbank.

function setting(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Die Angabe ${name} fehlt.`);
  return value;
}

/** Der Zugang zur Datenbank, den Supabase dem Programm selbst mitgibt; je nach Projekt unter dem neuen oder alten Namen. */
function databaseKey(): string {
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}') as { default?: string };
  return keys.default ?? setting('SUPABASE_SERVICE_ROLE_KEY');
}

/** Ruft eine Funktion der Datenbank auf. */
async function callDatabase(name: string, values: Record<string, unknown> = {}): Promise<Response> {
  const key = databaseKey();
  const request = fetch(`${setting('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(values),
    signal: AbortSignal.timeout(10_000),
  });
  const response = await request.catch(() => null);
  if (!response?.ok) throw new Error(`Die Datenbank hat ${name} nicht ausgeführt (${response?.status ?? 'keine Antwort'}).`);
  return response;
}

// --- Versand.

/** Schickt eine Anfrage an Apple; ohne Antwort `null`. */
async function post(row: Row, body: Bytes, pass: Pass): Promise<{ status: number; reason: string } | null> {
  const authorization = await pass(new URL(row.endpoint).origin);
  const request = fetch(row.endpoint, {
    method: 'POST',
    headers: { authorization, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(KEEP_TRYING_SECONDS), urgency: 'high' },
    body,
    // Die Datenbank lässt nur Adressen von Apple zu; einer Weiterleitung woandershin folgt das Programm nicht (V64).
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  const response = await request.catch(() => null);
  if (!response) return null;
  // Den Text immer lesen, sonst bleibt die Verbindung offen.
  const answer = (await response.json().catch(() => null)) as { reason?: unknown } | null;
  // Nur Apples feste Wörter ins Protokoll, nichts anderes.
  const reason = typeof answer?.reason === 'string' && /^\w{1,40}$/.test(answer.reason) ? answer.reason : '';
  return { status: response.status, reason };
}

/** Verschickt eine Mitteilung an ein Gerät; `null`, wenn es nichts zu beanstanden gibt, sonst der Grund. */
async function send(row: Row, pass: Pass): Promise<string | null> {
  const body = await encrypt(message(row), row).catch(() => null);
  if (!body) {
    await callDatabase('forget_device', { device_endpoint: row.endpoint });
    return null;
  }
  let answer = await post(row, body, pass);
  if (!answer || answer.status === 429 || answer.status >= 500) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_PAUSE_MS));
    answer = await post(row, body, pass);
  }
  if (!answer) return 'keine Antwort';
  if (answer.status === 404 || answer.status === 410) {
    // App gelöscht, Mitteilungen ausgeschaltet oder ohne Netz abgemeldet (G62, G65).
    await callDatabase('forget_device', { device_endpoint: row.endpoint });
    return null;
  }
  return answer.status === 201 ? null : `${answer.status} ${answer.reason}`.trim();
}

/** Verschickt alles Wartende; wirft, wenn etwas davon nicht hinausging. Liefert die Anzahl der Geräte. */
async function sendAll(): Promise<number> {
  // Vor dem Herausnehmen: Fehlt der Schlüssel, bleibt alles für den nächsten Lauf liegen.
  const pass = await createPass(setting('VAPID_KEY'));
  const rows = (await (await callDatabase('take_notifications', { kinds: Object.keys(SENTENCES) })).json()) as Row[];
  const problems: string[] = [];
  for (let first = 0; first < rows.length; first += AT_ONCE) {
    const results = await Promise.allSettled(rows.slice(first, first + AT_ONCE).map((row) => send(row, pass)));
    for (const result of results) {
      if (result.status === 'rejected') problems.push(result.reason instanceof Error ? result.reason.message : 'unbekannter Fehler');
      else if (result.value) problems.push(result.value);
    }
  }
  if (problems.length > 0) throw new Error(`${problems.length} von ${rows.length} Mitteilungen gescheitert: ${[...new Set(problems)].join(', ')}`);
  return rows.length;
}

/**
 * Ob die Anfrage das eigene Geheimnis mitbringt. Verglichen werden Prüfsummen, damit die Dauer des Vergleichs nichts
 * verrät. Ohne eingerichtetes Geheimnis kommt niemand hinein.
 */
async function mayStart(request: Request): Promise<boolean> {
  const expected = Deno.env.get('NOTIFICATION_SECRET');
  if (!expected) return false;
  const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', text(value)));
  const [given, wanted] = await Promise.all([digest(request.headers.get('x-start-secret') ?? ''), digest(expected)]);
  return given.every((byte, index) => byte === wanted[index]);
}

/** Ein Lauf; das Ergebnis steht nur im Protokoll bei Supabase. */
async function run(): Promise<Response> {
  let outcome: string;
  let ok = false;
  try {
    outcome = `${await sendAll()} Mitteilungen verschickt.`;
    ok = true;
  } catch (error) {
    outcome = `Nicht alles verschickt: ${error instanceof Error ? error.message : 'unbekannter Fehler'}`;
  }
  console.log(outcome);
  return Response.json({ message: outcome }, { status: ok ? 200 : 500 });
}

export {};
Deno.serve(async (request) => ((await mayStart(request)) ? run() : new Response(null, { status: 401 })));
