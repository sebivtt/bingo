import { useEffect, useRef, useState } from 'react';
import { MESSAGES } from '../lib/auth';
import { BrandScreen } from './Layout';

// Was beim Laden und nach einem Fehler dasteht (Issue #83), überall gleich: erst nichts, dann „Lädt …“, dann die Meldung mit
// „Nochmal versuchen“. Kommt eine Antwort spät, erscheint sie trotzdem; darum kümmert sich, wer lädt.

/** Erst danach steht „Lädt …“ da; was schneller geht, flackerte nur. */
const VISIBLE_AFTER_MS = 1000;
/** So lange wartet man, bis die Meldung mit „Nochmal versuchen“ kommt. */
const TOO_LATE_MS = 15_000;
/** So lange steht „Lädt …“ nach dem Antippen mindestens da; ohne Netz scheitert es sofort, und der Tipp wirkte wie verschluckt. */
const ANSWER_TAP_MS = 500;

type Situation = Omit<Props, 'onRetry'>;
type Phase = 'quiet' | 'tapped' | 'visible' | 'late';

type Props = {
  /** Ob gerade geladen wird, worauf man hier wartet. */
  loading: boolean;
  /** Woran das letzte Laden scheiterte. */
  message: string | null;
  /** Zählt jedes „Nochmal versuchen“. */
  attempt: number;
  onRetry: () => void;
  /** Es bleibt bei „Lädt …“, auch wenn es länger dauert, weil ein neuer Versuch den laufenden zunichtemachte. */
  patient?: boolean;
};

/** Wie lange der laufende Versuch schon dauert. Mit `first` beginnt es beim Öffnen; jeder weitere ist angetippt. */
function usePhase({ loading, attempt, patient }: Situation, first: number): Phase {
  const [reached, setReached] = useState<{ attempt: number; phase: Phase } | null>(null);
  const byTap = attempt !== first;
  useEffect(() => {
    if (!byTap) return;
    const timer = setTimeout(() => setReached({ attempt, phase: 'visible' }), ANSWER_TAP_MS);
    return () => clearTimeout(timer);
  }, [attempt, byTap]);
  useEffect(() => {
    if (!loading) return;
    const visible = setTimeout(() => setReached({ attempt, phase: 'visible' }), VISIBLE_AFTER_MS);
    const late = patient ? undefined : setTimeout(() => setReached({ attempt, phase: 'late' }), TOO_LATE_MS);
    return () => {
      clearTimeout(visible);
      clearTimeout(late);
    };
  }, [loading, attempt, patient]);
  if (reached?.attempt === attempt) return reached.phase;
  return byTap ? 'tapped' : 'quiet';
}

type Shown = {
  /** Ob „Lädt …“ dasteht. */
  text: boolean;
  problem: string | null;
  /** Ob der Knopf gesperrt stehen bleibt, weil man ihn gerade angetippt hat. */
  locked: boolean;
};

/** Was in dieser Lage zu sehen ist: „Lädt …“, eine Meldung oder nichts. */
function useShown(situation: Situation): Shown {
  const { loading, message, attempt } = situation;
  const [first] = useState(attempt);
  const phase = usePhase(situation, first);
  const failed = message ?? (loading && phase === 'late' ? MESSAGES.offline : null);
  const text = phase === 'tapped' ? loading || message !== null : loading && !failed && phase === 'visible';
  return { text, problem: phase === 'tapped' ? null : failed, locked: text && attempt !== first };
}

/**
 * Nach dem Antippen bleiben der Knopf, gesperrt, und der Platz der Meldung: So rückt nichts anderes unter den Finger, und ein
 * Doppeltipp lädt nicht zweimal (V116).
 */
function LoadView({ text, problem, locked, attempt, onRetry }: Shown & Pick<Props, 'attempt' | 'onRetry'>) {
  // Der zweite Tipp kommt an, bevor der Knopf gesperrt ist.
  const tapped = useRef<number | null>(null);
  const [tappedAway, setTappedAway] = useState<string | null>(null);
  const retry = () => {
    if (tapped.current === attempt) return;
    tapped.current = attempt;
    setTappedAway(problem);
    onRetry();
  };
  return (
    <>
      <div className="load-slot">
        {/* Immer da: Die Vorlesefunktion meldet nur, was sich in einem vorhandenen Bereich ändert. */}
        <div aria-live="polite">{text && <p>Lädt …</p>}</div>
        {/* Der Schlüssel macht daraus jedes Mal eine neue Meldung, die wieder vorgelesen wird. */}
        {problem && (
          <p key={attempt} className="message" role="alert">
            {problem}
          </p>
        )}
        {locked && (
          <p className="message tapped-away" aria-hidden="true">
            {tappedAway}
          </p>
        )}
      </div>
      {(problem || locked) && (
        <button type="button" disabled={locked} onClick={retry}>
          Nochmal versuchen
        </button>
      )}
    </>
  );
}

/** „Lädt …“ oder die Meldung mit „Nochmal versuchen“, auch unter einem Brett, das stehen bleibt (G214). */
export function LoadStatus(props: Props) {
  return <LoadView {...useShown(props)} attempt={props.attempt} onRetry={props.onRetry} />;
}

/** Karte an der Stelle dessen, was noch lädt. Der beschäftigte Teil liegt neben dem Text, sonst läse VoiceOver den nicht vor. */
export function LoadingCard({ message, attempt, onRetry }: Omit<Props, 'loading'>) {
  const shown = useShown({ loading: message === null, message, attempt });
  return (
    <div className="card loading-card">
      {!shown.problem && <div className="loading-space" aria-busy="true" />}
      <LoadView {...shown} attempt={attempt} onRetry={onRetry} />
    </div>
  );
}

/** Blauviolette Seite, solange beim Start noch etwas fehlt: erst leer, damit nichts aufblitzt, dann wie `LoadStatus`. */
export function StartLoading({ message, attempt, onRetry, patient }: Omit<Props, 'loading'>) {
  const shown = useShown({ loading: message === null, message, attempt, patient });
  return (
    <BrandScreen busy={!shown.text && !shown.problem}>
      <LoadView {...shown} attempt={attempt} onRetry={onRetry} />
    </BrandScreen>
  );
}
