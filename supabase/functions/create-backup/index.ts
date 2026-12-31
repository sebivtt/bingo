// Sichert die Spielstände (Issue #23, NFA-03): holt alles aus der Datenbank (`create_backup`), packt es in eine Datei, legt sie
// ab, liest sie wieder und vergleicht. Erst dann gilt sie. Läuft bei Supabase (Edge Function), damit Mail-Adressen nicht zu
// GitHub kommen. Bis #116 läuft es nur lokal und legt nur auf dem eigenen Rechner ab; dort kommen Cloudflare und der
// nächtliche Start dazu.
//
// Eine einzelne Datei ohne Importe, weil Sebastian sie im Dashboard von Supabase einsetzt (wie send-reminders). Protokoll und
// Antwort nennen nur Größe und Art des Fehlers, nie Namen, Adressen, Spielinhalte oder Kennungen.

/** Was die Umgebung bei Supabase bereitstellt; nur das, was hier gebraucht wird. */
declare const Deno: {
  env: { get: (name: string) => string | undefined };
  serve: (handler: (request: Request) => Promise<Response>) => void;
};

/** Rechner, auf denen eine Ablage erlaubt ist; der letzte Name steht in Docker für den eigenen Rechner. */
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', 'host.docker.internal'];

/** So lange darf eine Anfrage dauern; Supabase beendet das Programm nach 150 Sekunden. */
const TIMEOUT_MS = 40_000;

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
async function callDatabase(name: string, values: Record<string, unknown>): Promise<Response> {
  const key = databaseKey();
  const request = fetch(`${setting('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(values),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const response = await request.catch(() => null);
  if (!response?.ok) throw new Error(`Die Datenbank hat ${name} nicht ausgeführt (${response?.status ?? 'keine Antwort'}).`);
  return response;
}

/** Kennung des Projekts, aus dem die Sicherung stammt, sonst „lokal“; danach richtet sich, wohin sie zurück darf. */
function projectName(): string {
  return /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(setting('SUPABASE_URL'))?.[1] ?? 'lokal';
}

/** Die Ablage. Unverschlüsselt und ohne Anmeldung, deshalb nur auf dem eigenen Rechner; #116 ersetzt sie durch Cloudflare. */
function storeUrl(name: string): string {
  const url = new URL(name, setting('BACKUP_STORE_URL'));
  if (!LOCAL_HOSTS.includes(url.hostname)) throw new Error('Die Ablage geht bisher nur lokal.');
  return url.href;
}

/** Eine Anfrage an die Ablage; wirft, wenn sie nicht gelingt. Liefert den Inhalt der Antwort. */
async function askStore(step: string, url: string, init: RequestInit): Promise<Uint8Array> {
  const failed = (reason: string | number) => new Error(`Die Ablage ist beim ${step} gescheitert (${reason}).`);
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
  if (!response) throw failed('keine Antwort');
  const content = await response.arrayBuffer().catch(() => null);
  if (!response.ok) throw failed(response.status);
  if (!content) throw failed('Antwort abgebrochen');
  return new Uint8Array(content);
}

const through = (content: BodyInit, transform: CompressionStream | DecompressionStream) =>
  new Response(new Response(content).body!.pipeThrough(transform));

/** Ob `text` eine ganze Sicherung ist, die sich lesen lässt: Konten und je Tabelle eine Liste. */
function isReadable(text: string): boolean {
  const backup = JSON.parse(text) as { format?: unknown; accounts?: unknown; tables?: Record<string, unknown> };
  const lists = [backup.accounts, ...Object.values(backup.tables ?? {})];
  return backup.format === 1 && lists.length > 1 && lists.every(Array.isArray);
}

/** Sichert, legt ab und prüft; wirft, wenn etwas davon nicht gelingt. Liefert die Größe der Datei in Bytes. */
async function backUp(): Promise<number> {
  const url = storeUrl(`bingo-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}Z.json.gz`);
  const text = await (await callDatabase('create_backup', { project: projectName() })).text().catch(() => null);
  if (text === null) throw new Error('Die Antwort der Datenbank ist abgebrochen.');
  const file = await through(text, new CompressionStream('gzip')).arrayBuffer();
  await askStore('Ablegen', url, { method: 'PUT', body: file, headers: { 'content-type': 'application/gzip' } });
  const stored = await askStore('Lesen', url, {});
  // Ausgepackt verglichen: So ist zugleich geprüft, dass sich die Datei öffnen lässt.
  const again = await through(stored as BodyInit, new DecompressionStream('gzip')).text().catch(() => null);
  if (again !== text) throw new Error('Die abgelegte Sicherung ist nicht vollständig.');
  if (!isReadable(again)) throw new Error('Die Sicherung ist nicht lesbar.');
  return file.byteLength;
}

/**
 * Ob die Anfrage das eigene Geheimnis mitbringt. Verglichen werden Prüfsummen, damit die Dauer des Vergleichs nichts
 * verrät. Ohne eingerichtetes Geheimnis kommt niemand hinein.
 */
async function mayStart(request: Request): Promise<boolean> {
  const expected = Deno.env.get('BACKUP_SECRET');
  if (!expected) return false;
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const [given, wanted] = await Promise.all([digest(request.headers.get('x-start-secret') ?? ''), digest(expected)]);
  return given.every((byte, index) => byte === wanted[index]);
}

/** Ein Lauf; das Ergebnis (nur gelungen oder nicht) merkt sich die Datenbank. */
async function run(): Promise<Response> {
  let message: string;
  let ok = false;
  try {
    message = `Sicherung abgelegt und geprüft, ${Math.ceil((await backUp()) / 1024)} KB.`;
    ok = true;
  } catch (error) {
    message = `Keine gültige Sicherung: ${error instanceof Error ? error.message : 'unbekannter Fehler'}`;
  }
  console.log(message);
  try {
    await callDatabase('record_run', { job_name: 'backup', succeeded: ok });
  } catch {
    // Dann bleibt der Zeitpunkt des vorigen Laufs stehen und fällt durch sein Alter auf (#116).
    ok = false;
    console.log('Das Ergebnis ließ sich nicht festhalten.');
  }
  return Response.json({ message }, { status: ok ? 200 : 500 });
}

Deno.serve(async (request) => ((await mayStart(request)) ? run() : new Response(null, { status: 401 })));

// Macht die Datei für TypeScript zu einem eigenen Modul, damit sich ihre Namen nicht mit send-reminders beißen.
export {};
