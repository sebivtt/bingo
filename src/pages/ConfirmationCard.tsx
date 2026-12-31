import { useId, useState, type ReactNode } from 'react';
import {
  CONFIRMATION_MESSAGES,
  confirmedLabel,
  rejectedLabel,
  waitingLabel,
  type CellConfirmation,
} from '../lib/confirmationRules';
import { ActionMessage, UncheckButton, useAction, type SaveAction } from './CardActions';

/** Ein Mitspieler, den man bei „Wer war dabei?“ nennen kann. */
export type Witness = { userId: string; name: string };

/** Was die Karte eines Felds tun kann, das eine Bestätigung erlaubt; jede Aktion liefert die Meldung oder `null`. */
export type ConfirmationActions = {
  witnesses: Witness[];
  onAsk: (witnessId: string | null) => Promise<string | null>;
  onWithdraw: SaveAction;
};

type Props = ConfirmationActions & {
  text: string;
  /** Womit das Feld erledigt ist: über eine Bestätigung, mit Foto oder Video (#50) oder noch gar nicht. */
  done: 'confirmed' | 'otherwise' | null;
  confirmation: CellConfirmation | null;
  /** Ob das Spiel läuft; danach lässt sich nur noch eine wartende Anfrage zurückziehen (V29). */
  playing: boolean;
  onUncheck: SaveAction;
  /** Foto und Video, wenn das Feld sie auch erlaubt (#50); stehen zwischen dem Stand und den Knöpfen zur Bestätigung. */
  children?: ReactNode;
};

/** Der Stand in Worten: bestätigt, wartet, abgelehnt oder verfallen; ohne Anfrage oder mit Foto oder Video erledigt nichts. */
function statusLine(done: Props['done'], confirmation: CellConfirmation | null): string | null {
  if (done === 'confirmed') return confirmedLabel(confirmation?.answeredBy ?? null);
  if (done === 'otherwise') return null;
  switch (confirmation?.status) {
    case 'open':
      return waitingLabel(confirmation.witness);
    case 'rejected':
      return rejectedLabel(confirmation.answeredBy, confirmation.reason);
    case 'expired':
      return CONFIRMATION_MESSAGES.expired;
    default:
      return null;
  }
}

/**
 * Teil der Karte eines Felds, das eine Bestätigung erlaubt (Issue #8): Stand der Anfrage und, was man tun kann. War
 * inzwischen jemand anderes schneller, bleibt die Meldung stehen, während die Karte den neuen Stand zeigt (G16);
 * deshalb gehört auch die Meldung zu „Doch nicht erledigt“ hierher und nicht an den Knopf, der dabei verschwindet.
 */
export function ConfirmationCard(props: Props) {
  const { text, done, confirmation, playing, witnesses, onAsk, onWithdraw, onUncheck, children } = props;
  const { message, busy, act } = useAction();
  const line = statusLine(done, confirmation);
  const waiting = !done && confirmation?.status === 'open';
  return (
    <>
      {line && <p className="card-done">{line}</p>}
      <ActionMessage message={message} />
      {children}
      {done === 'confirmed' && playing && <UncheckButton text={text} onUncheck={() => act(onUncheck).then(() => null)} />}
      {waiting && (
        <button type="button" className="neutral" disabled={busy} onClick={() => void act(onWithdraw)}>
          Anfrage zurückziehen
        </button>
      )}
      {!done && !waiting && playing && (
        <AskForm
          again={confirmation?.status === 'rejected'}
          witnesses={witnesses}
          busy={busy}
          onAsk={(witnessId) => void act(() => onAsk(witnessId))}
        />
      )}
    </>
  );
}

type AskProps = { again: boolean; witnesses: Witness[]; busy: boolean; onAsk: (witnessId: string | null) => void };

/** „Wer war dabei?“ und „Um Bestätigung bitten“ (S21); wer allein im Spiel ist, hat niemanden zur Auswahl. */
function AskForm({ again, witnesses, busy, onAsk }: AskProps) {
  const [chosen, setChosen] = useState('');
  // Ist die gewählte Person inzwischen nicht mehr dabei, gilt wieder „Keine Angabe“.
  const witnessId = witnesses.some((witness) => witness.userId === chosen) ? chosen : '';
  const fieldId = useId();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onAsk(witnessId || null);
      }}
    >
      {witnesses.length > 0 && (
        <>
          <label htmlFor={fieldId}>Wer war dabei? (freiwillig)</label>
          <select id={fieldId} value={witnessId} onChange={(event) => setChosen(event.target.value)}>
            <option value="">Keine Angabe</option>
            {witnesses.map((witness) => (
              <option key={witness.userId} value={witness.userId}>
                {witness.name}
              </option>
            ))}
          </select>
        </>
      )}
      <button type="submit" disabled={busy}>
        {again ? 'Erneut um Bestätigung bitten' : 'Um Bestätigung bitten'}
      </button>
    </form>
  );
}
