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
 * Kopf der Karte eines Felds (Issue 136): die Aufgabe groß, „Feld 7“ klein darunter. Die Überschrift nimmt beim Öffnen den
 * Fokus, sonst spränge die Karte bei langen Aufgaben zum ersten Knopf, und der Anfang wäre nicht zu sehen (G111).
 */
export function CardTitle({ id, title, number }: Props) {
  return (
    <>
      <h2 id={id} className="card-task" tabIndex={-1}>
        {title}
      </h2>
      <p id={`${id}-number`} className="card-number">
        Feld {number}
      </p>
    </>
  );
}
