import { useState } from 'react';
import {
  BOARD_SIZES,
  PROOF_TYPE_LABELS,
  SETTING_LABELS,
  canHaveFreeCell,
  endDateText,
  settingFacts,
  tasksNeeded,
  toggleProofType,
  type GameSettings,
  type ProofType,
} from '../lib/gameRules';
import { Fold } from './Fold';

/**
 * Welches Feld eine Meldung betrifft; sie steht dann direkt darunter, damit man sie auf dem iPhone sieht. `unanswered` ist,
 * was ohne Antwort blieb: Zeigt sich später, dass es gespeichert ist, verschwindet die Meldung (Issue 82).
 */
export type FieldMessage = {
  field: 'title' | 'settings' | 'endsOn';
  text: string;
  unanswered?: Partial<GameSettings>;
} | null;

type Props = {
  settings: GameSettings;
  /**
   * Größe, Freifeld, Schalter und Voreinstellung; Titel und Enddatum getrennt, weil sie nach dem Start offen bleiben. Was
   * nicht mehr geht, steht als Text da (Issue 133).
   */
  editable: { settings: boolean; titleAndEndDate: boolean };
  message: FieldMessage;
  /** Jede Änderung außer am Titel, z. B. `{ size: 4, freeCell: false }`. */
  onChange: (change: Partial<GameSettings>) => void;
  onTitleInput: (title: string) => void;
  /** Der Titel ist fertig getippt: Feld verlassen oder Eingabetaste. */
  onTitleDone: () => void;
  /** Frühester erlaubter Tag für das Enddatum (morgen), als `JJJJ-MM-TT`. */
  minEndDate: string;
};

type BoardProps = Pick<Props, 'settings' | 'onChange'>;

function Alert({ id, text }: { id: string; text: string }) {
  return (
    <p id={id} className="message" role="alert">
      {text}
    </p>
  );
}

/** Kleine Vorschau des Bretts beim Anlegen: zeigt die Größe und „Frei“ in der Mitte (Szenario A3). */
export function BoardPreview({ size, freeCell }: { size: number; freeCell: boolean }) {
  const middle = Math.floor((size * size) / 2);
  return (
    <div className="board-preview">
      <div className="board-grid" data-testid="brett" style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }}>
        {Array.from({ length: size * size }, (_, index) => (
          <span key={index} data-cell className={freeCell && index === middle ? 'free' : undefined}>
            {freeCell && index === middle ? 'Frei' : ''}
          </span>
        ))}
      </div>
      <p>Nötig sind {tasksNeeded(size, freeCell)} Aufgaben.</p>
    </div>
  );
}

/** Ein Schalter mit Beschriftung daneben. */
export function Switch(props: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        role="switch"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.checked)}
      />
      <span>{props.label}</span>
    </label>
  );
}

/** Eine Einstellung als Text, z. B. „Größe: 5×5“. */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <p className="setting-fact">
      {label}: <strong>{value}</strong>
    </p>
  );
}

/** Titel und Enddatum; beide bleiben nach dem Start änderbar. */
function TitleField({ settings, editable, message, onTitleInput, onTitleDone }: Props) {
  const alert = message?.field === 'title' && <Alert id="title-message" text={message.text} />;
  if (!editable.titleAndEndDate) {
    return (
      <>
        <Fact label="Titel" value={settings.title} />
        {alert}
      </>
    );
  }
  return (
    <>
      <label htmlFor="game-title">Titel</label>
      <input
        id="game-title"
        value={settings.title}
        autoCapitalize="sentences"
        enterKeyHint="done"
        aria-describedby={message?.field === 'title' ? 'title-message' : undefined}
        onChange={(event) => onTitleInput(event.target.value)}
        onBlur={onTitleDone}
      />
      {alert}
    </>
  );
}

function EndDateField({ settings, editable, message, onChange, minEndDate }: Props) {
  const alert = message?.field === 'endsOn' && <Alert id="ends-on-message" text={message.text} />;
  if (!editable.titleAndEndDate) {
    return (
      <>
        <Fact label="Enddatum" value={endDateText(settings.endsOn)} />
        {alert}
      </>
    );
  }
  return (
    <>
      <label htmlFor="game-ends-on">Enddatum (freiwillig)</label>
      <input
        id="game-ends-on"
        type="date"
        min={minEndDate}
        value={settings.endsOn ?? ''}
        aria-describedby={message?.field === 'endsOn' ? 'ends-on-message' : undefined}
        onChange={(event) => onChange({ endsOn: event.target.value || null })}
      />
      {alert}
      {settings.endsOn !== null && (
        <button type="button" className="neutral" onClick={() => onChange({ endsOn: null })}>
          Enddatum entfernen
        </button>
      )}
    </>
  );
}

function SizeField({ settings, onChange }: BoardProps) {
  return (
    <>
      <label htmlFor="game-size">{SETTING_LABELS.size}</label>
      <select
        id="game-size"
        value={settings.size}
        onChange={(event) => {
          const size = Number(event.target.value);
          // Bei gerader Größe geht das Freifeld im selben Schritt aus (Szenario G1).
          onChange(canHaveFreeCell(size) ? { size } : { size, freeCell: false });
        }}
      >
        {BOARD_SIZES.map((size) => (
          <option key={size} value={size}>{`${size}×${size}`}</option>
        ))}
      </select>
    </>
  );
}

/** Freifeld, die beiden Schalter und die Voreinstellung für den Nachweis, darunter die Meldung dazu. */
function MoreFields({ settings, message, onChange }: BoardProps & Pick<Props, 'message'>) {
  return (
    <>
      <Switch
        label={SETTING_LABELS.freeCell}
        checked={settings.freeCell}
        disabled={!canHaveFreeCell(settings.size)}
        onChange={(freeCell) => onChange({ freeCell })}
      />
      <Switch
        label={SETTING_LABELS.shufflePerPlayer}
        checked={settings.shufflePerPlayer}
        onChange={(shufflePerPlayer) => onChange({ shufflePerPlayer })}
      />
      <Switch
        label={SETTING_LABELS.tasksVisibleBeforeStart}
        checked={settings.tasksVisibleBeforeStart}
        onChange={(tasksVisibleBeforeStart) => onChange({ tasksVisibleBeforeStart })}
      />
      <fieldset className="proof-types">
        <legend>{SETTING_LABELS.defaultProofTypes}</legend>
        {(Object.entries(PROOF_TYPE_LABELS) as [ProofType, string][]).map(([type, label]) => (
          <label key={type} className="switch">
            <input
              type="checkbox"
              checked={settings.defaultProofTypes.includes(type)}
              onChange={(event) =>
                onChange({ defaultProofTypes: toggleProofType(settings.defaultProofTypes, type, event.target.checked) })
              }
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {message?.field === 'settings' && <Alert id="settings-message" text={message.text} />}
    </>
  );
}

/** Alle Einstellungen eines bestehenden Spiels mit den Bezeichnungen aus dem Issue #32; nach dem Start teils als Text. */
export function GameSettingsFields(props: Props) {
  const { settings, editable } = props;
  return (
    <>
      <TitleField {...props} />
      {editable.settings ? (
        <>
          <SizeField {...props} />
          <MoreFields {...props} />
        </>
      ) : (
        settingFacts(settings).map(([label, value]) => <Fact key={label} label={label} value={value} />)
      )}
      <EndDateField {...props} />
    </>
  );
}

/**
 * Die Felder von „Neues Spiel“ (Issue 138): nur das Nötigste, mit kleiner Brettvorschau; der Rest steht zugeklappt unter
 * „Weitere Einstellungen“. Eine Meldung zu einer Einstellung dort klappt den Bereich auf (G226).
 */
export function NewGameFields(props: Omit<Props, 'editable'>) {
  const { settings, message } = props;
  const fields: Props = { ...props, editable: { settings: true, titleAndEndDate: true } };
  const [open, setOpen] = useState(false);
  const [lastMessage, setLastMessage] = useState<FieldMessage>(null);
  if (message !== lastMessage) {
    setLastMessage(message);
    if (message?.field === 'settings') setOpen(true);
  }
  return (
    <>
      <TitleField {...fields} />
      <SizeField {...fields} />
      <BoardPreview size={settings.size} freeCell={settings.freeCell} />
      <EndDateField {...fields} />
      <Fold label="Weitere Einstellungen" open={open} onToggle={() => setOpen(!open)}>
        <div className="more-settings">
          <MoreFields {...fields} />
        </div>
      </Fold>
    </>
  );
}
