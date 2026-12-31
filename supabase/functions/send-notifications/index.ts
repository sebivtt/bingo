// Gerüst zu Issue #117; der Inhalt folgt nach den Tests.
declare const Deno: { serve: (handler: () => Promise<Response>) => void };

export {};
Deno.serve(async () => new Response(null, { status: 501 }));
