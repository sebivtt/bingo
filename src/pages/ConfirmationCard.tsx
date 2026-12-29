import { useId, useState } from 'react';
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

/** Was die Karte eines Felds mit Nachweis „Bestätigung“ tun kann; jede Aktion liefert die Meldung oder `null`. */
export type ConfirmationActions = {
  witnesses: Witness[];
  onAsk: (witnessId: string | null) => Promise<string | null>;
  onWithdraw: SaveAction;
};

type Props = ConfirmationActions & {
  text: string;
  checked: boolean;
  confirmation: CellConfirmation | null;
  /** Ob das Spiel läuft; danach lässt sich nur noch eine wartende Anfrage zurückziehen (V29). */
  playing: boolean;
  onUncheck: SaveAction;
};

/** Der Stand in Worten: bestätigt, wartet, abgelehnt oder verfallen; ohne Anfrage nichts. */
function statusLine(checked: boolean, confirmation: CellConfirmation | null): string | null {
  if (checked) return confirmedLabel(confirmation?.answeredBy ?? null);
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
 * Teil der Karte eines Felds mit Nachweis „Bestätigung“ (Issue #8): Stand der Anfrage und, was man tun kann. War
 * inzwischen jemand anderes schneller, bleibt die Meldung stehen, während die Karte den neuen Stand zeigt (G16).
 */
export function ConfirmationCard(props: Props) {
  const { text, checked, confirmation, playing, witnesses, onAsk, onWithdraw, onUncheck } = props;
  const { message, busy, act } = useAction();
  const line = statusLine(checked, confirmation);
  const waiting = !checked && confirmation?.status === 'open';
  return (
    <>
      {line && <p className="card-done">{line}</p>}
      <ActionMessage message={message} />
      {checked && playing && <UncheckButton text={text} onUncheck={onUncheck} />}
      {waiting && (
        <button type="button" className="outline" disabled={busy} onClick={() => void act(onWithdraw)}>
          Anfrage zurückziehen
        </button>
      )}
      {!checked && !waiting && playing && (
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
