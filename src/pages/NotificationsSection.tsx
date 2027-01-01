import { useEffect, useId, useState } from 'react';
import { ALL_NOTIFICATIONS, NOTIFICATION_LABELS, NOTIFICATION_MESSAGES, type NotificationStep, type NotificationSwitches } from '../lib/notificationRules';
import { enableNotifications, loadNotificationStep, saveSwitch, type NotificationSettings } from '../lib/notifications';
import type { GameStore } from '../lib/gameStore';
import { Switch } from './GameSettingsFields';
import { Eyebrow } from './Layout';
import { useClosed } from './useHeldPage';

/** Der Zustand dieses Geräts; sieht beim Zurückkehren neu nach, etwa aus den Einstellungen des iPhones (G57). */
function useNotificationStep(userId: string, publicKey: string | null) {
  const [step, setStep] = useState<NotificationStep | null>(null);
  const [checks, setChecks] = useState(0);
  const check = () => setChecks((count) => count + 1);
  useEffect(() => {
    if (!publicKey) return undefined;
    let active = true;
    // Lässt sich der Zustand nicht lesen, bleibt nur der Schalter stehen.
    void loadNotificationStep(userId, publicKey).then((next) => active && setStep(next), () => undefined);
    return () => {
      active = false;
    };
  }, [userId, publicKey, checks]);
  useEffect(() => {
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  return { step, check };
}

type Props = {
  gameId: string;
  userId: string;
  /** Ein Stand auf dem Handy aus einer älteren Fassung kennt noch nicht jeden Schalter. */
  settings: Pick<NotificationSettings, 'publicKey'> & Partial<NotificationSwitches>;
  store: GameStore;
};

/**
 * „Meine Mitteilungen“ (Issues 117 und 118), für jeden Mitspieler: dieses Gerät einschalten und wählen, was man aus diesem Spiel
 * bekommt. Fehlt, solange der Versand nicht eingerichtet ist (G66).
 */
export function NotificationsSection({ gameId, userId, settings, store }: Props) {
  const titleId = useId();
  const { publicKey, ...stored } = settings;
  // Was gerade gespeichert wird, steht schon da; sonst gilt immer der gespeicherte Stand (Issue 185, S170).
  const [saving, setSaving] = useState<Partial<NotificationSwitches>>({});
  const switches: NotificationSwitches = { ...ALL_NOTIFICATIONS, ...stored, ...saving };
  const closed = useClosed();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { step, check } = useNotificationStep(userId, publicKey);
  if (!publicKey) return null;

  async function turnOn(key: string) {
    setBusy(true);
    setMessage(await enableNotifications(userId, key));
    setBusy(false);
    check();
  }

  async function change(name: keyof NotificationSwitches, on: boolean) {
    setBusy(true);
    setSaving({ [name]: on });
    const error = await saveSwitch(gameId, userId, name, on);
    if (!error) store.change((parts) => ({ ...parts, notifications: parts.notifications && { ...parts.notifications, [name]: on } }));
    // Nichts soll gespeichert aussehen, was es nicht ist.
    setSaving({});
    setMessage(error);
    if (error && closed.current) store.failedLate(error);
    setBusy(false);
  }

  return (
    <section aria-labelledby={titleId}>
      <Eyebrow>
        <span id={titleId}>Meine Mitteilungen</span>
      </Eyebrow>
      <div className="card my-notifications">
        <p>Gilt nur für dich.</p>
        {step === 'off' && (
          <button type="button" disabled={busy} onClick={() => void turnOn(publicKey)}>
            Mitteilungen einschalten
          </button>
        )}
        {step && step !== 'off' && <p role="status">{NOTIFICATION_MESSAGES[step]}</p>}
        {NOTIFICATION_LABELS.map(([name, label]) => (
          <Switch key={name} label={label} checked={switches[name]} disabled={busy} onChange={(on) => void change(name, on)} />
        ))}
        {message && (
          <p className="message" role="alert">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
