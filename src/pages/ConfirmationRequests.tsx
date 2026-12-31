import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { checkReason, requestCountLine, requestDetails, requestLine, type OpenRequest } from '../lib/confirmationRules';
import { confirmRequest, loadOpenRequests, rejectRequest, whyRequestIsGone, type ConfirmationResult } from '../lib/confirmations';
import { onReconnect } from '../lib/connection';
import { ActionMessage, useAction } from './CardActions';
import { Fold } from './Fold';
import { Eyebrow } from './Layout';

/**
 * Hält die offenen Anfragen eines Spiels; `refresh` lädt sie neu (beim Zurückkehren in die App und wenn jemand entfernt
 * wurde). Scheitert das, bleibt der letzte Stand; die Meldung zeigt das Brett, wie bei der Rangliste.
 */
export function useOpenRequests(gameId: string, initial: OpenRequest[]) {
  const [requests, setRequests] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  // Nur die Antwort auf die letzte Anfrage zählt, wie bei der Rangliste.
  const latest = useRef(0);

  async function refresh() {
    latest.current += 1;
    const current = latest.current;
    const result = await loadOpenRequests(gameId);
    if (current !== latest.current) return;
    setError(result.error);
    if (!result.error) setRequests(result.requests);
  }

  return { requests, error, refresh };
}

type Props = {
  requests: OpenRequest[];
  /** Im Spiel eine Zeile zum Aufklappen ohne den Titel des Spiels, auf der Startseite alles offen und mit Titel. */
  inGame: boolean;
  /** Eine Anfrage ist erledigt: beantwortet, oder jemand anderes war schneller. */
  onDone?: () => void;
  /** Die Anfrage aus der Mitteilung, auf die jemand getippt hat (Issue 118). */
  tapped?: string | null;
};

/**
 * Im Spiel stehen die offenen Anfragen zugeklappt in einer Zeile, damit das Brett zu sehen bleibt (Issue 135). Kommt man über
 * eine Mitteilung zu einer davon (`tappedIsOpen`), sind sie aufgeklappt, auch wenn sie erst nachträglich lädt; danach
 * entscheidet nur noch, wer tippt. Den Baustein gibt es nur, solange etwas offen ist; die nächste Anfrage beginnt also zu.
 */
function FoldedRequests({ count, tappedIsOpen, children }: { count: number; tappedIsOpen: boolean; children: ReactNode }) {
  const [expanded, setExpanded] = useState(tappedIsOpen);
  const [wasOpen, setWasOpen] = useState(tappedIsOpen);
  if (tappedIsOpen !== wasOpen) {
    setWasOpen(tappedIsOpen);
    if (tappedIsOpen) setExpanded(true);
  }
  return (
    <Fold label={requestCountLine(count)} open={expanded} onToggle={() => setExpanded(!expanded)}>
      {children}
    </Fold>
  );
}

/**
 * Abschnitt „Bitte bestätigen“ (Issue #8, OFF-02) auf der Startseite und, als Zeile zum Aufklappen, im Spiel. War jemand
 * schneller oder ist die Anfrage zurückgezogen, verschwindet sie, und die Meldung bleibt bis zur nächsten Antwort (G15, G16). Eine erledigte
 * kommt nie wieder; deshalb merkt sich der Baustein sie, falls eine ältere Liste erst danach eintrifft (Prüfung zu #8,
 * Befund 3). Nach dem Tipp auf eine Mitteilung holt er sich ins Bild; wartet die Anfrage nicht mehr, steht dort, was aus
 * ihr wurde (Issue 118, S82, G58, G69).
 */
export function ConfirmationRequests({ requests, inGame, onDone, tapped = null }: Props) {
  const [notice, setNotice] = useState<string | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const section = useRef<HTMLElement>(null);
  const waiting = requests.some((request) => request.id === tapped);
  const open = requests.filter((request) => !done.includes(request.id));
  useEffect(() => {
    if (tapped === null || waiting) return undefined;
    let active = true;
    const ask = () => void whyRequestIsGone(tapped).then((reason) => active && reason && setNotice(reason));
    ask();
    // Ohne Netz getippt: Die Antwort kommt erst, wenn es zurück ist (Prüfung zu Issue 118, Befund M1).
    const unsubscribe = onReconnect(ask);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [tapped, waiting]);
  useEffect(() => {
    if (tapped === null) return;
    // Bei vielen Anfragen passt der Abschnitt nicht auf den Bildschirm; dann zählt die angetippte.
    const target = section.current?.querySelector('[data-tapped]') ?? section.current;
    target?.scrollIntoView({ block: 'nearest' });
  }, [tapped, waiting]);
  useEffect(() => {
    // Die Meldung steht über der Liste; wer weiter unten geantwortet hat, sähe sie sonst nicht (Prüfung zu Issue 135, M1).
    if (notice) section.current?.querySelector(':scope > .message')?.scrollIntoView({ block: 'nearest' });
  }, [notice]);
  if (open.length === 0 && !notice) return null;
  const list = (
    <ul className="request-list">
      {open.map((request) => (
        <RequestEntry
          key={request.id}
          request={request}
          showGame={!inGame}
          tapped={request.id === tapped}
          onDone={(message) => {
            setNotice(message);
            setDone((current) => [...current, request.id]);
            onDone?.();
          }}
        />
      ))}
    </ul>
  );
  return (
    <section ref={section} className="requests" aria-label="Bitte bestätigen">
      {!inGame && <Eyebrow>Bitte bestätigen</Eyebrow>}
      <ActionMessage message={notice} />
      {!inGame && list}
      {inGame && open.length > 0 && (
        <FoldedRequests count={open.length} tappedIsOpen={open.some((request) => request.id === tapped)}>
          {list}
        </FoldedRequests>
      )}
    </section>
  );
}

type EntryProps = {
  request: OpenRequest;
  showGame: boolean;
  /** Ob jemand auf die Mitteilung zu genau dieser Anfrage getippt hat. */
  tapped: boolean;
  /** `message`, falls die eigene Antwort nicht mehr zählte. */
  onDone: (message: string | null) => void;
};

/** Eine Anfrage mit „Bestätigen“ und „Ablehnen“ (S22, S23); ohne Netz bleibt sie mit der Meldung stehen (G17). */
function RequestEntry({ request, showGame, tapped, onDone }: EntryProps) {
  const { message, busy, act } = useAction();
  const [rejecting, setRejecting] = useState(false);
  const details = requestDetails(request, showGame);

  /** Erledigt, wenn die Antwort zählt oder keine mehr gebraucht wird; sonst die Meldung für diese Anfrage. */
  const finish = ({ error, refused }: ConfirmationResult): string | null => {
    if (error && !refused) return error;
    onDone(error);
    return null;
  };
  const reject = async (input: string) => {
    const checked = checkReason(input);
    return checked.ok ? finish(await rejectRequest(request.id, checked.reason)) : checked.message;
  };

  return (
    <li className="card request" data-tapped={tapped || undefined}>
      <p>{requestLine(request)}</p>
      {details && <p className="request-details">{details}</p>}
      {rejecting ? (
        <RejectForm
          message={message}
          busy={busy}
          onReject={(reason) => void act(() => reject(reason))}
          onCancel={() => setRejecting(false)}
        />
      ) : (
        <>
          <ActionMessage message={message} />
          <div className="request-actions">
            <button type="button" className="confirm" disabled={busy} onClick={() => void act(async () => finish(await confirmRequest(request.id)))}>
              Bestätigen
            </button>
            <button type="button" className="neutral" disabled={busy} onClick={() => setRejecting(true)}>
              Ablehnen
            </button>
          </div>
        </>
      )}
    </li>
  );
}

type RejectProps = { message: string | null; busy: boolean; onReject: (reason: string) => void; onCancel: () => void };

/** „Grund (freiwillig)“ und „Ablehnen“ (S23, G18). */
function RejectForm({ message, busy, onReject, onCancel }: RejectProps) {
  const [reason, setReason] = useState('');
  const fieldId = useId();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onReject(reason);
      }}
    >
      <label htmlFor={fieldId}>Grund (freiwillig)</label>
      <textarea id={fieldId} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
      <ActionMessage message={message} />
      <div className="request-actions">
        <button type="submit" disabled={busy}>
          Ablehnen
        </button>
        <button type="button" className="cancel" disabled={busy} onClick={onCancel}>
          Abbrechen
        </button>
      </div>
    </form>
  );
}
