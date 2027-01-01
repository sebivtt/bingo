import { useEffect, useRef } from 'react';
import { holdPage, type Hold } from '../lib/heldPage';

/** Solange `active` gilt, bleibt beim Nachladen stehen, was hier offen oder angefangen ist (Issue 185). */
export function useHeldPage(what: Hold, active = true) {
  useEffect(() => (active ? holdPage(what) : undefined), [what, active]);
}

/** Ob dieser Baustein inzwischen weg ist, wenn eine späte Antwort ankommt, auch wenn er neu aufgebaut wieder dasteht. */
export function useClosed() {
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  return closed;
}
