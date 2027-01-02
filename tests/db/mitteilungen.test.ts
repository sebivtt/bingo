// Mitteilungen aufs Handy beim Spielstart (Issue #117, Szenarien S74, S81, V57–V61, V64–V66, G60, G62–G66). Läuft gegen die
// lokale Supabase mit dem echten Programm (supabase/functions/send-notifications); Apple und die iPhones sind nachgestellt
// (tests/support/push.ts). Tom (Ersteller), Anna, Ben, Carla, Dana (nicht im Spiel) und alle Adressen sind erfunden.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addPlayer, addTasks, adminClient, anonymousClient, createAccount, createGameFor, fullBoard, localSupabase, signedInClient, uniqueEmail } from '../support/local-supabase';
import setUpNotificationKey, { PUBLIC_KEY } from '../support/notification-key';
import { fakePhone, readPass, sendNotifications } from '../support/push';
import { reason } from '../support/refusal';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const NAMES = ['Tom', 'Anna', 'Ben', 'Carla', 'Dana'] as const;
type Name = (typeof NAMES)[number];
type Person = { id: string; email: string; client: SupabaseClient; phone: ReturnType<typeof fakePhone> };

const db = new pg.Client({ connectionString: localSupabase().DB_URL });
let people: Record<Name, Person>;
let gameId: string;
const title = 'Skiurlaub 2027';
/** „Meine Mitteilungen“ in der Voreinstellung; seit #118 drei Schalter. */
const ALL_ON = { on_start: true, on_request: true, on_bingo: true };

async function person(name: string): Promise<Person> {
  const email = uniqueEmail(name.toLowerCase());
  return { id: await createAccount(email, name), email, client: await signedInClient(email), phone: fakePhone() };
}

const start = async () => expect((await people.Tom.client.rpc('start_game', { game: gameId })).error).toBeNull();
const devices = async (id: string) => (await db.query<{ endpoint: string }>('select endpoint from public.push_devices where user_id = $1', [id])).rows.map((row) => row.endpoint);
const setStart = (client: SupabaseClient, userId: string, on: boolean) => client.from('notification_settings').upsert({ game_id: gameId, user_id: userId, on_start: on });

beforeAll(async () => {
  await db.connect();
  await setUpNotificationKey();
});
afterAll(() => db.end());

beforeEach(async () => {
  people = Object.fromEntries(await Promise.all(NAMES.map(async (name) => [name, await person(name)]))) as Record<Name, Person>;
  gameId = await createGameFor(people.Tom.id, { size: 3, title });
  await addTasks(gameId, fullBoard(3));
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, people[name].id);
  for (const { phone, client } of Object.values(people)) expect(await phone.register(client)).toBeNull();
});

describe('wer beim Spielstart eine Mitteilung bekommt', () => {
  it('S74, V57 alle Mitspieler außer dem Ersteller, sonst niemand; genau einmal und mit genau diesem Inhalt', async () => {
    await start();
    // Ein zweiter Tipp auf „Spiel starten“ ändert nichts.
    await start();
    const { pushes, status } = await sendNotifications();
    expect(status).toBe(200);
    // V61: Auch keine weiteren Angaben; die Kennung im Pfad öffnet das Spiel nur für Mitspieler.
    const message = { title, body: 'Tom hat ‚Skiurlaub 2027‘ gestartet. Los geht’s!', path: `/spiel/${gameId}` };
    for (const name of ['Anna', 'Ben', 'Carla'] as const) expect(people[name].phone.read(pushes), name).toEqual([message]);
    for (const name of ['Tom', 'Dana'] as const) expect(people[name].phone.read(pushes), name).toEqual([]);
    const again = await sendNotifications();
    expect(people.Anna.phone.read(again.pushes)).toEqual([]);
  });

  it('G60 auf beiden iPhones derselben Person', async () => {
    const second = fakePhone();
    expect(await second.register(await signedInClient(people.Ben.email))).toBeNull();
    await start();
    const { pushes } = await sendNotifications();
    expect([people.Ben.phone.read(pushes).length, second.read(pushes).length]).toEqual([1, 1]);
  });

  it('Schalter „Spielstart“ aus: keine Mitteilung, die anderen bekommen sie weiter; wieder an: doch', async () => {
    expect((await setStart(people.Anna.client, people.Anna.id, false)).error).toBeNull();
    expect((await setStart(people.Ben.client, people.Ben.id, false)).error).toBeNull();
    expect((await setStart(people.Ben.client, people.Ben.id, true)).error).toBeNull();
    await start();
    const { pushes } = await sendNotifications();
    expect(people.Anna.phone.read(pushes)).toEqual([]);
    for (const name of ['Ben', 'Carla'] as const) expect(people[name].phone.read(pushes)).toHaveLength(1);
  });

  it('V58 wer entfernt ist, bekommt nichts, auch wenn die Mitteilung schon wartete', async () => {
    expect((await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Ben.id })).error).toBeNull();
    await start();
    expect((await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Carla.id })).error).toBeNull();
    const { pushes } = await sendNotifications();
    for (const name of ['Ben', 'Carla'] as const) expect(people[name].phone.read(pushes), name).toEqual([]);
    expect(people.Anna.phone.read(pushes)).toHaveLength(1);
  });

  it('zwei Läufe gleichzeitig verschicken nichts doppelt', async () => {
    await start();
    const runs = await Promise.all([1, 2, 3].map(() => adminClient().rpc('take_notifications')));
    const taken = runs.flatMap((run) => run.data as { endpoint: string }[]).map((row) => row.endpoint);
    expect(taken.filter((endpoint) => endpoint === people.Anna.phone.endpoint)).toHaveLength(1);
  });

  it('was länger als eine Stunde liegen blieb, geht nicht mehr hinaus und verschwindet', async () => {
    await start();
    await db.query("update public.notifications set created_at = now() - interval '61 minutes' where game_id = $1", [gameId]);
    expect(people.Anna.phone.read((await sendNotifications()).pushes)).toEqual([]);
    expect((await db.query('select 1 from public.notifications where game_id = $1', [gameId])).rows).toEqual([]);
  });
});

describe('Abmelden', () => {
  it('V59 nach dem Abmelden ist die Zustelladresse gelöscht; ein zweites Gerät bekommt weiter Mitteilungen', async () => {
    const second = fakePhone();
    expect(await second.register(await signedInClient(people.Anna.email))).toBeNull();
    expect((await people.Anna.client.auth.signOut({ scope: 'local' })).error).toBeNull();
    expect(await devices(people.Anna.id)).toEqual([second.endpoint]);
    await start();
    const { pushes } = await sendNotifications();
    expect(people.Anna.phone.read(pushes)).toEqual([]);
    expect(second.read(pushes)).toHaveLength(1);
  });

  it('V66 mit dem alten Ausweis lässt sich das Gerät nach dem Abmelden nicht wieder eintragen', async () => {
    const { API_URL, PUBLISHABLE_KEY } = localSupabase();
    const token = (await people.Anna.client.auth.getSession()).data.session!.access_token;
    await people.Anna.client.auth.signOut({ scope: 'local' });
    const old = createClient(API_URL, PUBLISHABLE_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    expect(reason(await people.Anna.phone.register(old))).toBe('push_devices_session_id_fkey');
    expect(await devices(people.Anna.id)).toEqual([]);
  });

  it('G63 trägt sich danach Ben auf demselben iPhone ein, kommen dort nur seine Mitteilungen an', async () => {
    // Anna meldete sich ohne Netz ab: Ihr Eintrag steht noch da.
    expect((await people.Ben.client.rpc('register_device', people.Anna.phone.keys)).error).toBeNull();
    expect(await devices(people.Anna.id)).toEqual([]);
    expect(await devices(people.Ben.id)).toEqual([people.Anna.phone.endpoint]);
  });

  it('mit dem Konto verschwindet auch die Zustelladresse', async () => {
    await adminClient().auth.admin.deleteUser(people.Dana.id);
    expect((await db.query('select 1 from public.push_devices where endpoint = $1', [people.Dana.phone.endpoint])).rows).toEqual([]);
  });
});

describe('was niemand darf', () => {
  it('V64 eine Zustelladresse außerhalb von Apples Dienst wird abgelehnt', async () => {
    const path = 'QGFiY2RlZmdoaWprbG1ub3BxcnN0dXY';
    const wrong = [
      `https://example.org/${path}`,
      `http://web.push.apple.com/${path}`,
      `https://web.push.apple.com.example.org/${path}`,
      `https://web.push.apple.com@example.org/${path}`,
      `https://example.org/https://web.push.apple.com/${path}`,
      `https://example.org#.push.apple.com/${path}`,
      `https://example.org\\.push.apple.com/${path}`,
      `https://evilpush.apple.com/${path}`,
      `https://web.push.apple.com:8443/${path}`,
      `https://web.push.apple.com/${path}\nhttps://example.org/`,
      `https://127.0.0.1/${path}`,
      `https://web.push.apple.com/${'a'.repeat(3000)}`,
    ];
    for (const device_endpoint of wrong) {
      const { error } = await people.Dana.client.rpc('register_device', { ...people.Dana.phone.keys, device_endpoint });
      expect(error?.code, device_endpoint.slice(0, 80)).toBe('23514');
    }
    expect(await devices(people.Dana.id)).toEqual([people.Dana.phone.endpoint]);
  });

  it('V64 das Programm folgt keiner Weiterleitung und schickt nur an die eingetragene Adresse', async () => {
    await start();
    const { pushes } = await sendNotifications();
    expect(pushes.length).toBeGreaterThanOrEqual(3);
    for (const push of pushes) {
      expect(new URL(push.url).host).toBe('web.push.apple.com');
      expect(push.redirect).toBe('manual');
    }
  });

  it('V57, V60 niemand trägt sich für fremde Spiele ein oder ändert und sieht die Schalter eines anderen', async () => {
    expect((await setStart(people.Anna.client, people.Anna.id, false)).error).toBeNull();
    expect((await setStart(people.Dana.client, people.Dana.id, true)).error?.code).toBe('42501');
    for (const other of [people.Ben, people.Tom, people.Dana]) {
      expect((await setStart(other.client, people.Anna.id, true)).error?.code).toBe('42501');
      const { data } = await other.client.from('notification_settings').update({ on_start: true }).eq('game_id', gameId).select();
      expect(data).toEqual([]);
      expect((await other.client.from('notification_settings').select('*').eq('user_id', people.Anna.id)).data).toEqual([]);
    }
    // Auch nicht, indem jemand seine eigene Zeile auf Anna umschreibt.
    expect((await setStart(people.Ben.client, people.Ben.id, true)).error).toBeNull();
    expect(reason((await people.Ben.client.from('notification_settings').update({ user_id: people.Anna.id }).eq('user_id', people.Ben.id)).error)).toBe('42501');
    expect((await anonymousClient().from('notification_settings').select('*')).error?.code).toBe('42501');
    expect((await people.Anna.client.rpc('my_notifications', { game: gameId })).data).toEqual([{ public_key: PUBLIC_KEY, ...ALL_ON, on_start: false }]);
  });

  it('V65 über die Schnittstelle kommt niemand an Zustelladressen, wartende Mitteilungen oder den Versand', async () => {
    await start();
    for (const client of [anonymousClient(), people.Anna.client, people.Tom.client]) {
      for (const table of ['push_devices', 'notifications']) {
        expect((await client.from(table).select('*')).error?.code, table).toBe('42501');
        expect((await client.from(table).delete().eq('user_id', people.Anna.id)).error?.code, table).toBe('42501');
      }
      expect((await client.rpc('take_notifications')).error?.code).toBe('42501');
      expect((await client.rpc('start_notifications')).error?.code).toBe('42501');
      expect((await client.rpc('forget_device', { device_endpoint: people.Anna.phone.endpoint })).error?.code).toBe('42501');
    }
    expect((await anonymousClient().rpc('register_device', people.Dana.phone.keys)).error?.code).toBe('42501');
    expect((await anonymousClient().rpc('my_notifications', { game: gameId })).error?.code).toBe('42501');
    for (const options of [{ secret: null }, { secret: 'falsch' }, { env: { NOTIFICATION_SECRET: '' }, secret: '' }]) {
      const run = await sendNotifications(options);
      expect([run.status, run.pushes.length]).toEqual([401, 0]);
    }
    expect(people.Anna.phone.read((await sendNotifications()).pushes)).toHaveLength(1);
  });
});

describe('Versand an Apple', () => {
  it('mit gültigem Ausweis ohne Personendaten und nur verschlüsseltem Inhalt', async () => {
    await start();
    const { pushes, output } = await sendNotifications();
    const push = pushes.find(({ url }) => url === people.Anna.phone.endpoint)!;
    const { aud, sub, exp } = readPass(push);
    expect([aud, sub]).toEqual(['https://web.push.apple.com', 'https://bingo.scpisteundprosecco.de']);
    // Apple lehnt mehr als einen Tag ab.
    expect(exp * 1000 - Date.now()).toBeGreaterThan(60_000);
    expect(exp * 1000 - Date.now()).toBeLessThan(24 * 3600_000);
    expect(push.headers.get('content-encoding')).toBe('aes128gcm');
    expect(Number(push.headers.get('ttl'))).toBeGreaterThan(0);
    const visible = JSON.stringify([...push.headers]) + push.body.toString('latin1') + output;
    for (const secret of ['Tom', 'Skiurlaub', gameId, people.Anna.id, people.Anna.email, people.Anna.phone.endpoint]) expect(visible).not.toContain(secret);
  });

  it('G62, G65 eine abgelaufene Zustelladresse wird gelöscht; die anderen bekommen ihre Mitteilung', async () => {
    await start();
    const { pushes, status } = await sendNotifications({ answer: (push) => (push.url === people.Anna.phone.endpoint ? { status: 410, reason: 'Unregistered' } : null) });
    expect(status).toBe(200);
    expect(people.Ben.phone.read(pushes)).toHaveLength(1);
    expect(await devices(people.Anna.id)).toEqual([]);
    expect(await devices(people.Ben.id)).toEqual([people.Ben.phone.endpoint]);
  });

  it('ein Gerät mit unbrauchbarem Schlüssel hält die anderen nicht auf und wird gelöscht', async () => {
    const device_key = `B${'A'.repeat(86)}`;
    expect((await people.Anna.client.rpc('register_device', { ...people.Anna.phone.keys, device_key })).error).toBeNull();
    await start();
    const { pushes } = await sendNotifications();
    expect(people.Ben.phone.read(pushes)).toHaveLength(1);
    expect(await devices(people.Anna.id)).toEqual([]);
  });

  it('antwortet Apple kurz nicht, folgt ein zweiter Versuch; lehnt es ab, steht der Grund ohne Adresse im Protokoll', async () => {
    await start();
    const run = await sendNotifications({
      answer: ({ url }, count) => {
        if (url === people.Anna.phone.endpoint && count === 1) return 'getrennt';
        if (url === people.Ben.phone.endpoint && count === 1) return { status: 503, reason: 'ServiceUnavailable' };
        return url === people.Carla.phone.endpoint ? { status: 403, reason: 'VapidPkHashMismatch' } : null;
      },
    });
    const attempts = (name: Name) => run.pushes.filter(({ url }) => url === people[name].phone.endpoint).length;
    expect([attempts('Anna'), attempts('Ben'), attempts('Carla')]).toEqual([2, 2, 1]);
    expect(run.status).toBe(500);
    expect(run.output).toContain('403 VapidPkHashMismatch');
    expect(run.output).not.toContain(people.Carla.phone.endpoint);
    // Am Gerät liegt es nicht; es bleibt eingetragen.
    expect(await devices(people.Carla.id)).toHaveLength(1);
  });

  it('fehlt der Schlüssel für Apple, bleibt die Mitteilung für den nächsten Lauf liegen', async () => {
    await start();
    expect((await sendNotifications({ env: { VAPID_KEY: '' } })).status).toBe(500);
    expect(people.Anna.phone.read((await sendNotifications()).pushes)).toHaveLength(1);
  });
});

describe('wie die Datenbank den Versand startet', () => {
  const TARGET = 'https://example.org/functions/v1/send-notifications';

  /** Startet das Spiel in einer Transaktion, die zurückgenommen wird; so geht keine Anfrage hinaus. */
  async function startWith(secrets: Record<string, string>, before = 'select 1') {
    await db.query('begin');
    try {
      await db.query("delete from vault.secrets where name in ('notifications_url', 'notifications_secret')");
      for (const [name, value] of Object.entries(secrets)) await db.query('select vault.create_secret($1, $2)', [value, name]);
      await db.query(before);
      await db.query('update public.games set started_at = now() where id = $1', [gameId]);
      const { rows } = await db.query("select url, headers, convert_from(body, 'UTF8') as body from net.http_request_queue where url like 'https://example.org/%'");
      const { rows: games } = await db.query<{ started: boolean }>('select started_at is not null as started from public.games where id = $1', [gameId]);
      return { requests: rows, started: games[0]!.started };
    } finally {
      await db.query('rollback');
    }
  }

  it('ein Spielstart löst genau einen Lauf in Frankfurt aus; die Anfrage enthält keine Personendaten', async () => {
    const { requests } = await startWith({ notifications_url: TARGET, notifications_secret: 'erfunden' });
    const headers = { 'x-start-secret': 'erfunden', 'x-region': 'eu-central-1', 'Content-Type': 'application/json' };
    expect(requests).toEqual([{ url: TARGET, headers, body: '{}' }]);
  });

  it('hat niemand Mitteilungen eingeschaltet, passiert nichts', async () => {
    const secrets = { notifications_url: TARGET, notifications_secret: 'erfunden' };
    expect((await startWith(secrets, 'delete from public.push_devices')).requests).toEqual([]);
  });

  it('G64 ohne Einrichtung oder bei einer Störung startet das Spiel trotzdem', async () => {
    expect(await startWith({})).toEqual({ requests: [], started: true });
    const broken = `create or replace function public.start_notifications() returns void language plpgsql as $$ begin raise exception 'gestört'; end $$`;
    expect(await startWith({}, broken)).toEqual({ requests: [], started: true });
  });

  it('G66 ohne hinterlegten Schlüssel meldet die Datenbank der App keinen; Fremde erfahren nichts', async () => {
    expect((await people.Anna.client.rpc('my_notifications', { game: gameId })).data).toEqual([{ public_key: PUBLIC_KEY, ...ALL_ON }]);
    expect((await people.Dana.client.rpc('my_notifications', { game: gameId })).data).toEqual([]);
    await db.query('begin');
    try {
      await db.query("delete from vault.secrets where name = 'notifications_public_key'");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: people.Anna.id })]);
      expect((await db.query('select * from public.my_notifications($1)', [gameId])).rows).toEqual([{ public_key: null, ...ALL_ON }]);
    } finally {
      await db.query('rollback');
    }
  });
});
