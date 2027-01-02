// Mindestfassung der Browser (NFA-01, Issue #72): beim Bauen fest eingetragen, in der Doku genannt und auf zu alten Geräten
// erklärt. Die Erkennung in index.html läuft auch dort; deshalb prüft ein Test ihre Schreibweise. Am Bildschirm:
// tests/e2e/zu-alter-browser.spec.ts.
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { Linter } from 'eslint';
import globals from 'globals';
import { describe, expect, it } from 'vitest';
import { MINIMUM_BROWSERS } from '../../src/lib/minimumBrowsers';
import config from '../../vite.config';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const NAMES: Record<string, string> = { ios: 'iOS', safari: 'Safari', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' };

/** „ios16.4“ als „iOS 16.4“. */
function readable(target: string): string {
  const [, browser, version] = /^([a-z]+)([\d.]+)$/.exec(target) ?? [];
  return `${NAMES[browser ?? '']} ${version}`;
}

/** Die Erkennung: das einzige Skript in index.html ohne eigene Datei. */
function detection(): string {
  const scripts = [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((found) => found[1]!);
  expect(scripts, 'Skripte ohne eigene Datei in index.html').toHaveLength(1);
  return scripts[0]!;
}

describe('Mindestfassung', () => {
  it('ist beim Bauen fest eingetragen', () => {
    expect(MINIMUM_BROWSERS).toContain('ios16.4');
    expect(config({ command: 'serve', mode: 'test' }).build?.target).toEqual(MINIMUM_BROWSERS);
  });

  it('steht genau so in docs/betrieb.md', () => {
    const line = /^\*\*Mindestfassung:\*\* (.+?)\.$/m.exec(read('docs/betrieb.md'))?.[1];
    expect(line?.split(', ').sort()).toEqual(MINIMUM_BROWSERS.map(readable).sort());
  });

  it('der Satz auf alten iPhones und der Satz für die Gruppe nennen dieselbe Fassung', () => {
    const ios = readable(MINIMUM_BROWSERS.find((target) => target.startsWith('ios')) ?? '');
    expect(detection()).toContain(`Pisten-Bingo braucht ${ios} oder neuer.`);
    expect(read('docs/betrieb.md')).toContain(`Pisten-Bingo braucht auf dem iPhone ${ios} oder neuer`);
  });

  it('die Angabe „apple-mobile-web-app-capable“ bleibt weg', () => {
    expect(read('index.html')).not.toContain('apple-mobile-web-app-capable');
  });
});

/** Was es in Browsern von 2009 (ES5) an Zeichenketten und Listen gab; alles Neuere fehlt im Test. */
const OLD_METHODS = {
  String: 'constructor toString valueOf charAt charCodeAt concat indexOf lastIndexOf localeCompare match replace search slice split substring toLowerCase toLocaleLowerCase toUpperCase toLocaleUpperCase trim length',
  Array: 'constructor toString toLocaleString concat join pop push reverse shift slice sort splice unshift indexOf lastIndexOf every some forEach map filter reduce reduceRight length',
};

type Browser = { userAgent: string; maxTouchPoints?: number; lookbehind: boolean; supports?: (name: string, value: string) => boolean };

/** Führt die Erkennung in einem nachgestellten Browser aus; liefert, was danach auf der Seite steht. */
function shownIn({ userAgent, maxTouchPoints, lookbehind, supports }: Browser): string {
  const page = { style: {} as Record<string, string>, innerHTML: 'App' };
  const window: Record<string, unknown> = { navigator: { userAgent, maxTouchPoints }, document: { body: page } };
  window.window = window;
  if (supports) window.CSS = { supports };
  const context = createContext(window);
  runInContext(
    `(function (old) {
      for (const type of ['String', 'Array']) {
        for (const name of Object.getOwnPropertyNames(globalThis[type].prototype)) {
          if (old[type].split(' ').indexOf(name) < 0) delete globalThis[type].prototype[name];
        }
      }
    })(${JSON.stringify(OLD_METHODS)});`,
    context,
  );
  if (!lookbehind) {
    runInContext(
      `(function (Original) {
        RegExp = function (source, flags) {
          if (source.indexOf('(?<') >= 0) throw new SyntaxError('invalid group specifier name');
          return new Original(source, flags);
        };
      })(RegExp);`,
      context,
    );
  }
  runInContext(detection(), context);
  return page.innerHTML;
}

const IOS = 'Pisten-Bingo braucht iOS 16.4 oder neuer. Sieh in den Einstellungen unter ‚Allgemein‘ → ‚Softwareupdate‘ nach.';
const OTHER = 'Dieser Browser ist zu alt für Pisten-Bingo. Aktualisiere ihn oder öffne den Link auf einem anderen Gerät.';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.1 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Safari/605.1.15';
const CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/105.0.0.0 Mobile Safari/537.36';
const yes = () => true;
const noNewColors = (_name: string, value: string) => !value.includes('color-mix');

describe('Erkennung in index.html', () => {
  it('ist in alter Schreibweise (ES5) und nutzt nichts, was es dort nicht gab', () => {
    const problems = new Linter().verify(detection(), {
      languageOptions: { ecmaVersion: 5, sourceType: 'script', globals: { ...globals.es5, ...globals.browser } },
      rules: { 'no-undef': 'error' },
    });
    expect(problems).toEqual([]);
    // Neueres, das der Linter als Teil des Browsers durchgehen ließe.
    expect(detection()).not.toMatch(/fetch|URLSearchParams|classList|querySelector|\.append\(|\.remove\(|replaceWith|matchMedia/);
  });

  it('S195 iPhone mit iOS 16.1: der Satz zu iOS', () => {
    expect(shownIn({ userAgent: IPHONE, lookbehind: false, supports: yes })).toContain(IOS);
  });

  it('G209 iPad, das sich als Mac ausgibt: der Satz zu iOS', () => {
    expect(shownIn({ userAgent: MAC, maxTouchPoints: 5, lookbehind: false, supports: yes })).toContain(IOS);
  });

  it('G210 Mac mit altem Safari und Android mit altem Chrome: der allgemeine Satz', () => {
    expect(shownIn({ userAgent: MAC, maxTouchPoints: 0, lookbehind: false, supports: yes })).toContain(OTHER);
    expect(shownIn({ userAgent: CHROME, maxTouchPoints: 5, lookbehind: true, supports: noNewColors })).toContain(OTHER);
  });

  it('ein uralter Browser, der nicht einmal nach Fähigkeiten fragen lässt: der allgemeine Satz', () => {
    expect(shownIn({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Trident/7.0; rv:11.0) like Gecko', lookbehind: false })).toContain(OTHER);
  });

  it('S196, V115 kann der Browser alles, bleibt die Seite unberührt, was auch immer er über sich behauptet', () => {
    for (const userAgent of [IPHONE, MAC, CHROME, '']) expect(shownIn({ userAgent, lookbehind: true, supports: yes })).toBe('App');
  });
});
