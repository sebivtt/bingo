import { useEffect, useId, useState } from 'react';
import { NOTIFICATION_MESSAGES, type NotificationStep } from '../lib/notificationRules';
import { enableNotifications, loadNotificationStep, saveOnStart, type NotificationSettings } from '../lib/notifications';
import { Switch } from './GameSettingsFields';
import { Eyebrow } from './Layout';

/** Der Zustand dieses Geräts; sieht beim Zurückkehren neu nach, etwa aus den Einstellungen des iPhones (G57). */
function useNotificationStep(userId: string) {
  const [step, setStep] = useState<NotificationStep | null>(null);
  const [checks, setChecks] = useState(0);
  const check = () => setChecks((count) => count + 1);
  useEffect(() => {
    let active = true;
    // Lässt sich der Zustand nicht lesen, bleibt nur der Schalter stehen.
    void loadNotificationStep(userId).then((next) => active && setStep(next), () => undefined);
    return () => {
      active = false;
    };
  }, [userId, checks]);
  useEffect(() => {
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  return { step, check };
}

type Props = { gameId: string; userId: string; settings: NotificationSettings };

/**
 * „Meine Mitteilungen“ (Issue 117), für jeden Mitspieler: dieses Gerät einschalten und wählen, was man aus diesem Spiel
 * bekommt. Fehlt, solange der Versand nicht eingerichtet ist (G66).
 */
export function NotificationsSection({ gameId, userId, settings }: Props) {
  const titleId = useId();
  const { step, check } = useNotificationStep(userId);
  const [onStart, setOnStart] = useState(settings.onStart);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { publicKey } = settings;
  if (!publicKey) return null;

  async function turnOn(key: string) {
    setBusy(true);
    setMessage(await enableNotifications(userId, key));
    setBusy(false);
    check();
  }

  async function change(next: boolean) {
    setBusy(true);
    setOnStart(next);
    const error = await saveOnStart(gameId, userId, next);
    // Nichts soll gespeichert aussehen, was es nicht ist.
    if (error) setOnStart(!next);
    setMessage(error);
    setBusy(false);
  }

  return (
    <section aria-labelledby={titleId}>
      <Eyebrow>
        <span id={titleId}>Meine Mitteilungen</span>
      </Eyebrow>
      <div className="card">
        <p>Gilt nur für dich.</p>
        {step === 'off' && (
          <button type="button" disabled={busy} onClick={() => void turnOn(publicKey)}>
            Mitteilungen einschalten
          </button>
        )}
        {step && step !== 'off' && <p role="status">{NOTIFICATION_MESSAGES[step]}</p>}
        <Switch label="Spielstart" checked={onStart} disabled={busy} onChange={(next) => void change(next)} />
        {message && (
          <p className="message" role="alert">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
