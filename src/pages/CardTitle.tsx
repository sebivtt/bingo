type Props = {
  /** Kennung für `aria-labelledby` des Fensters; die Feldnummer bekommt dieselbe mit `-number`. */
  id: string;
  /** Die Aufgabe, beim Freifeld „Freifeld“. */
  title: string;
  number: number;
};

/** `aria-labelledby` für ein Fenster mit `CardTitle`: erst die Aufgabe, dann die Feldnummer (Issue 136, G114). */
export const cardTitleIds = (id: string) => `${id} ${id}-number`;

/**
 * Öffnet eine Karte mit `CardTitle`, immer von oben (Issue 136, G111). `showModal` gibt den Fokus dem ersten Knopf und rollt
 * dorthin, Safari erst einen Augenblick später. Deshalb bekommt ihn gleich danach die Karte selbst; zu ihr muss nichts rollen.
 */
export function openCard(dialog: HTMLDialogElement) {
  dialog.tabIndex = -1;
  dialog.showModal();
  dialog.focus({ preventScroll: true });
  dialog.scrollTop = 0;
}

/** Kopf der Karte eines Felds (Issue 136): die Aufgabe groß, „Feld 7“ klein darunter. */
export function CardTitle({ id, title, number }: Props) {
  return (
    <>
      <h2 id={id} className="card-task">
        {title}
      </h2>
      <p id={`${id}-number`} className="card-number">
        Feld {number}
      </p>
    </>
  );
}
