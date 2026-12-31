const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];

/** Ob die Datenbank unter `url` auf dem eigenen Rechner läuft. */
export function isLocal(url: string): boolean {
  return URL.canParse(url) && LOCAL_HOSTS.includes(new URL(url).hostname);
}

/** Kennung des Supabase-Projekts in einer Verbindungsadresse, direkt oder über den „Session pooler“; sonst `null`. */
export function projectOf(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const { hostname, username } = new URL(url);
  if (hostname.endsWith('.pooler.supabase.com')) return /^postgres\.([a-z0-9]+)$/.exec(username)?.[1] ?? null;
  return /^db\.([a-z0-9]+)\.supabase\.co$/.exec(hostname)?.[1] ?? null;
}

/**
 * Ob eine Sicherung aus `project` in die Datenbank unter `url` darf (Issue #23): eine echte nur in ihr eigenes Projekt, also
 * nie in die Testdatenbank oder auf den Mac; eine lokale mit erfundenen Konten nur in eine lokale Datenbank.
 */
export function isAllowedTarget(project: string, url: string): boolean {
  if (project === 'lokal') return isLocal(url);
  return project !== '' && project === projectOf(url);
}
