// Führt ein Programm für Supabase (Edge Function) im Test aus: Dort heißt die Umgebung `Deno`, hier ist sie nachgestellt.
// Jeder Aufruf lädt das Programm frisch, wie es auch Supabase tut.
import { vi } from 'vitest';

type Handler = (request: Request) => Promise<Response>;

/** Ruft das Programm `name` mit `request` auf; `output` ist alles, was es ins Protokoll schreibt. */
export async function callFunction(name: string, env: Record<string, string>, request: Request): Promise<{ response: Response; output: string }> {
  const { handler, close } = await loadFunction(name, env);
  let output = '';
  const spies = (['log', 'error', 'warn', 'info'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
      output += `${parts.map(String).join(' ')}\n`;
    }),
  );
  try {
    return { response: await handler(request), output };
  } finally {
    for (const spy of spies) spy.mockRestore();
    close();
  }
}

async function loadFunction(name: string, env: Record<string, string>): Promise<{ handler: Handler; close: () => void }> {
  let handler: Handler | undefined;
  vi.resetModules();
  vi.stubGlobal('Deno', { env: { get: (key: string) => env[key] }, serve: (given: Handler) => (handler = given) });
  await import(`../../supabase/functions/${name}/index.ts`);
  if (!handler) throw new Error(`Das Programm ${name} nimmt keine Anfragen an.`);
  return { handler, close: () => vi.unstubAllGlobals() };
}
