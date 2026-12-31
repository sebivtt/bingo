import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/** Die Reiter der Spielseite nach dem Start (Issue 132). */
export type GameTab = 'board' | 'ranking' | 'feed';

const TABS: { id: GameTab; label: string }[] = [
  { id: 'board', label: 'Brett' },
  { id: 'ranking', label: 'Rangliste' },
  { id: 'feed', label: 'Verlauf' },
];

/**
 * Der gewählte Reiter. Er gilt, solange die Spielseite offen ist, und beginnt mit „Brett“; ebenso, wenn das Spiel
 * inzwischen zu Ende ist, auch wenn nur das Enddatum verstrichen ist, damit man das Ergebnis sieht.
 */
export function useGameTab(ended: boolean) {
  const [chosen, setChosen] = useState<{ tab: GameTab; ended: boolean }>({ tab: 'board', ended });
  return {
    tab: chosen.ended === ended ? chosen.tab : 'board',
    selectTab: (tab: GameTab) => setChosen({ tab, ended }),
  };
}

/** Welcher Reiter bei einer Pfeiltaste folgt, am Rand wieder von vorn; bei anderen Tasten `undefined`. */
function neighbour(tab: GameTab, key: string): GameTab | undefined {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[key];
  if (step === undefined) return undefined;
  return TABS[(TABS.findIndex(({ id }) => id === tab) + step + TABS.length) % TABS.length]!.id;
}

type Props = { selected: GameTab; onSelect: (tab: GameTab) => void; panels: Record<GameTab, ReactNode> };

/**
 * „Brett“, „Rangliste“ und „Verlauf“ nebeneinander, darunter der gewählte. Die anderen sind nur ausgeblendet: So läuft
 * Hochladen weiter, und Eingetipptes und Meldungen bleiben (G86, G87).
 */
export function GameTabs({ selected, onSelect, panels }: Props) {
  const buttons = useRef<Partial<Record<GameTab, HTMLButtonElement | null>>>({});
  const onKeyDown = (event: KeyboardEvent) => {
    const next = neighbour(selected, event.key);
    if (!next) return;
    event.preventDefault();
    onSelect(next);
    buttons.current[next]?.focus();
  };
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Bereiche des Spiels" onKeyDown={onKeyDown}>
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            ref={(button) => {
              buttons.current[id] = button;
            }}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={id === selected}
            aria-controls={`panel-${id}`}
            tabIndex={id === selected ? 0 : -1}
            onClick={() => onSelect(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {TABS.map(({ id }) => (
        <div key={id} role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={id !== selected}>
          {panels[id]}
        </div>
      ))}
    </>
  );
}
