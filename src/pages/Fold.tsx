import { useId, type ReactNode } from 'react';

type Props = {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
};

/**
 * Eine Zeile, die auf Tippen auf- und wieder zuklappt (Issue 135); die Vorlesefunktion sagt den Zustand dazu. Zugeklappt ist
 * der Inhalt nur ausgeblendet, damit halb Getipptes bleibt (G106).
 */
export function Fold({ label, open, onToggle, children }: Props) {
  const contentId = useId();
  return (
    <>
      <button type="button" className="neutral fold" aria-expanded={open} aria-controls={contentId} onClick={onToggle}>
        <span>{label}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 9l6 6l6-6" />
        </svg>
      </button>
      <div id={contentId} hidden={!open}>
        {children}
      </div>
    </>
  );
}
