/** Gerüst: Wie weit eine angefangene Anmeldung noch gilt (Issue #83, H3). */
export function signInStage(sentAt: number, now: number): 'code' | 'email' | 'gone' {
  return sentAt === now ? 'code' : 'code';
}
