// Hinterlegt in der lokalen Datenbank einen erfundenen öffentlichen Schlüssel für Mitteilungen (Issue #117), wie Sebastian es
// in der echten tut. Ohne ihn fehlt der Abschnitt „Meine Mitteilungen“. Läuft vor allen Rauchtests, damit die Spielseite in
// jedem gleich aussieht; Adresse und Geheimnis des Programms fehlen weiterhin, es geht also nichts hinaus.
import pg from 'pg';
import { localSupabase } from './local-supabase';

/** Öffentlicher Teil des Beispiels aus RFC 8291; kein echter Schlüssel. */
export const PUBLIC_KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';

export default async function setUpNotificationKey(): Promise<void> {
  const db = new pg.Client({ connectionString: localSupabase().DB_URL });
  await db.connect();
  try {
    await db.query("delete from vault.secrets where name = 'notifications_public_key'");
    await db.query("select vault.create_secret($1, 'notifications_public_key')", [PUBLIC_KEY]);
  } finally {
    await db.end();
  }
}
