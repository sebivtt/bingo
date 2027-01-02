/** Gerüst: noch ohne Zeitgrenzen. */
export const limits = (env: NodeJS.ProcessEnv) => ({ askEvery: Infinity, answerWithin: Infinity, silentAfter: 0, connectWithin: env ? Infinity : 0 });
