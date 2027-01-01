import { useEffect, useRef } from 'react';

/**
 * Meldungen, die einen Neuaufbau der Seite überstehen sollen (Issue 185): Was beim Abbau noch ungelesen ist, bekommt `carry`,
 * was später kommt, sofort. Gemerkt wird beim Eintreffen und nicht beim Zeichnen, denn beides kann im selben Augenblick geschehen.
 */
export function useCarryOver(carry: ((message: string) => void) | undefined) {
  const unread = useRef(new Map<string, string>());
  const closed = useRef(false);
  useEffect(() => {
    const messages = unread.current;
    closed.current = false;
    return () => {
      closed.current = true;
      if (messages.size > 0) carry?.([...messages.values()].join(' '));
      messages.clear();
    };
  }, [carry]);
  return {
    add(key: string, message: string) {
      if (closed.current) carry?.(message);
      else unread.current.set(key, message);
    },
    /** Gelesen oder überholt; ohne `key` alle. */
    remove(key?: string) {
      if (key === undefined) unread.current.clear();
      else unread.current.delete(key);
    },
  };
}
