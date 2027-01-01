/** Gerüst: Welche von mehreren Antworten zählt, wenn sie sich überholen (Issue #83). */
export function loadOrder() {
  let begun = 0;
  return {
    begin: (byTap: boolean): number => (begun += byTap ? 1 : 1),
    counts: (from: number, succeeded: boolean): boolean => succeeded || from > 0,
    settles: (from: number): boolean => from > 0,
  };
}
