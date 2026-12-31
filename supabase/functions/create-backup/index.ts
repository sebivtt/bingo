// Sichert die Spielstände (Issue #23, NFA-03). Leeres Gerüst, bis die Tests stehen.
declare const Deno: {
  serve: (handler: (request: Request) => Promise<Response>) => void;
};

Deno.serve(() => Promise.resolve(new Response('Noch nicht gebaut.', { status: 501 })));

export {};
