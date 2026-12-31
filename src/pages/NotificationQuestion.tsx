import { useId, useState } from 'react';
import { NOTIFICATION_QUESTION } from '../lib/notificationRules';
import { enableNotifications, questionAnswered, rememberAnswer } from '../lib/notifications';

/**
 * Frage auf der Startseite, ob man Mitteilungen möchte (Issue 118, S81, G74): einmal je Person und Gerät. Ob sie dran ist,
 * sagt `keyForQuestion`; danach geht es über „Meine Mitteilungen“ im Spiel. Scheitert das Einschalten, bleibt sie mit der
 * Meldung stehen.
 */
export function NotificationQuestion({ userId, publicKey }: { userId: string; publicKey: string }) {
  const titleId = useId();
  // Ein auf dem Handy gespeicherter Stand kann noch von vor der Antwort sein.
  const [answered, setAnswered] = useState(() => questionAnswered(userId));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (answered) return null;

  const done = () => {
    rememberAnswer(userId);
    setAnswered(true);
  };

  async function turnOn() {
    setBusy(true);
    const error = await enableNotifications(userId, publicKey);
    setMessage(error);
    setBusy(false);
    if (!error) done();
  }

  return (
    <section className="card notification-question" aria-labelledby={titleId}>
      <p id={titleId}>{NOTIFICATION_QUESTION}</p>
      {message && (
        <p className="message" role="alert">
          {message}
        </p>
      )}
      <div className="request-actions">
        <button type="button" disabled={busy} onClick={() => void turnOn()}>
          Einschalten
        </button>
        <button type="button" className="outline" disabled={busy} onClick={done}>
          Später
        </button>
      </div>
    </section>
  );
}
