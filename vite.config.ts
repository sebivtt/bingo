import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { MINIMUM_BROWSERS } from './src/lib/minimumBrowsers';
import { checkSupabaseUrl } from './src/lib/supabaseUrl';

/**
 * Trägt nach dem Bau in den Service Worker ein, welche Dateien zu dieser Fassung gehören, damit die App ohne Netz startet
 * (Issue #40). Die Kennung hängt am Inhalt: Jede Änderung an der App ergibt einen anderen Service Worker.
 */
function filesForServiceWorker(): Plugin {
  let folder = '';
  return {
    name: 'files-for-service-worker',
    apply: 'build',
    configResolved(config) {
      folder = join(config.root, config.build.outDir);
    },
    closeBundle() {
      const worker = join(folder, 'sw.js');
      const files = readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        // `_headers` liest nur Cloudflare und liefert es nicht aus (Issue #63).
        .filter((file) => file !== worker && file !== join(folder, '_headers'))
        .sort();
      const version = createHash('sha256');
      for (const file of [...files, worker]) version.update(readFileSync(file));
      // „/“ statt „/index.html“: Dorthin leitet das Hosting um, und umgeleitete Antworten nimmt der Browser nicht als Seite an.
      const addresses = files.map((file) => `/${relative(folder, file).split(sep).join('/')}`.replace(/^\/index\.html$/, '/'));
      const values = `self.__FILES__ = ${JSON.stringify(addresses)};\nself.__VERSION__ = '${version.digest('hex').slice(0, 16)}';\n`;
      writeFileSync(worker, values + readFileSync(worker, 'utf8'));
    },
  };
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    // Eine falsche Adresse fällt sonst erst auf, wenn sich jemand anmelden will (Fund aus der Vorschau zu #3).
    const problem = checkSupabaseUrl(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL);
    if (problem) throw new Error(problem);
  }
  return {
    plugins: [react(), filesForServiceWorker()],
    build: { target: MINIMUM_BROWSERS },
    test: {
      include: ['tests/unit/**/*.test.ts', 'tests/db/**/*.test.ts'],
      // Die Datenbank-Tests teilen sich eine lokale Supabase; nacheinander laufen sie vorhersehbar.
      fileParallelism: false,
    },
  };
});
