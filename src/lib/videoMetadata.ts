// Ortsangaben und andere Zusatzangaben aus Videos entfernen (Issue #10, S42), ohne das Video neu zu berechnen.
//
// MP4 und MOV bestehen aus Blöcken: Länge (4 Byte), Art (4 Zeichen), Inhalt; manche enthalten weitere Blöcke. „moov“
// beschreibt die Spuren (Bild, Ton, beim iPhone auch eine mit Orten), „mdat“ enthält ihre Daten. „moov“ nennt für jedes
// Stück Bild und Ton die Stelle in der Datei. Deshalb wird nichts herausgeschnitten, sondern mit Nullen überschrieben:
// So bleibt jede Stelle, wo sie ist. Stehen bleibt nur, was bekannt und zum Abspielen nötig ist.

type Box = { type: string; start: number; body: number; end: number };

/** Der Aufbau passt nicht oder ist unbekannt; dann lässt sich nichts sicher entfernen. */
class UnknownStructure extends Error {}

/** Blöcke der Datei selbst; alles andere wird überschrieben. */
const KEPT_AT_TOP = ['ftyp', 'wide', 'moov', 'mdat'];

/**
 * Blöcke in „moov“, die zum Abspielen gehören: Aufbau, Größe, Drehung, Formate und wo welches Bild liegt. Alles andere
 * wird überschrieben, auch Unbekanntes: Darin könnten Orte stehen.
 */
const KEPT_IN_MOVIE = [
  ...['mvhd', 'trak', 'tkhd', 'tref', 'tapt', 'edts', 'mdia', 'mdhd', 'hdlr', 'minf', 'vmhd', 'smhd', 'dinf', 'stbl'],
  ...['stsd', 'stts', 'ctts', 'cslg', 'stss', 'stps', 'sdtp', 'stsc', 'stsz', 'stco', 'co64', 'sgpd', 'sbgp'],
];

/** Blöcke, die weitere enthalten, in denen Zusatzangaben stehen können. */
const CONTAINERS = ['trak', 'mdia', 'minf', 'stbl'];

/** Blöcke, die mit dem Zeitpunkt der Aufnahme beginnen. */
const WITH_TIMES = ['mvhd', 'tkhd', 'mdhd'];

/** Liest und ändert die Blöcke einer Kopie der Datei. */
class VideoFile {
  readonly bytes: Uint8Array<ArrayBuffer>;
  private readonly view: DataView;

  constructor(file: Uint8Array) {
    this.bytes = new Uint8Array(file);
    this.view = new DataView(this.bytes.buffer);
  }

  number(position: number): number {
    if (position < 0 || position + 4 > this.bytes.length) throw new UnknownStructure();
    return this.view.getUint32(position);
  }

  /** Eine Zahl aus 8 Byte, z. B. eine Stelle in einer großen Datei. */
  longNumber(position: number): number {
    return this.number(position) * 2 ** 32 + this.number(position + 4);
  }

  text(position: number): string {
    return String.fromCharCode(...this.bytes.subarray(position, position + 4));
  }

  boxes(from: number, to: number): Box[] {
    const found: Box[] = [];
    let start = from;
    // Ein Rest unter 8 Byte ist kein Block; QuickTime schließt manche Listen mit vier Nullen ab.
    while (start + 8 <= to) {
      const short = this.number(start);
      const long = short === 1;
      // Länge 0 heißt: bis zum Ende.
      const length = long ? this.longNumber(start + 8) : short === 0 ? to - start : short;
      const body = start + (long ? 16 : 8);
      const end = start + length;
      if (end < body || end > to) throw new UnknownStructure();
      found.push({ type: this.text(start + 4), start, body, end });
      start = end;
    }
    return found;
  }

  /** Der Block an diesem Weg, z. B. `mdia`, `hdlr`. */
  inside(box: Box, ...path: string[]): Box | undefined {
    return path.reduce<Box | undefined>(
      (outer, type) => outer && this.boxes(outer.body, outer.end).find((inner) => inner.type === type),
      box,
    );
  }

  /** Macht aus einem Block leeren Platz derselben Länge. */
  blank(box: Box): void {
    this.bytes.set([0x66, 0x72, 0x65, 0x65], box.start + 4); // „free“
    this.bytes.fill(0, box.body, box.end);
  }
}

type Range = { from: number; to: number };

/** Anfang jedes Stücks einer Spur; große Dateien schreiben die Stellen mit 8 statt 4 Byte („co64“). */
function chunkStarts(file: VideoFile, places: Box | undefined, longPlaces: Box | undefined): number[] {
  const table = places ?? longPlaces;
  if (!table) throw new UnknownStructure();
  const starts: number[] = [];
  for (let chunk = 0; chunk < file.number(table.body + 4); chunk += 1) {
    starts.push(places ? file.number(table.body + 8 + chunk * 4) : file.longNumber(table.body + 8 + chunk * 8));
  }
  return starts;
}

/** Wo in der Datei die Daten einer Spur liegen, Stück für Stück. */
function dataOf(file: VideoFile, track: Box): Range[] {
  const table = (type: string) => file.inside(track, 'mdia', 'minf', 'stbl', type);
  const [groups, sizes] = [table('stsc'), table('stsz')];
  if (!groups || !sizes) throw new UnknownStructure();
  // Hinter Version und Kennzeichen (4 Byte) stehen Anzahl und Einträge.
  const uniform = file.number(sizes.body + 4);
  // Unverpackter Ton in alten Dateien: Die Größe stimmt dort nicht mit den Daten überein.
  if (uniform === 1) throw new UnknownStructure();
  const samples = file.number(sizes.body + 8);
  const groupCount = file.number(groups.body + 4);
  let sample = 0;
  let group = 0;
  const ranges = chunkStarts(file, table('stco'), table('co64')).map((from, chunk) => {
    while (group + 1 < groupCount && file.number(groups.body + 8 + (group + 1) * 12) <= chunk + 1) group += 1;
    const last = Math.min(samples, sample + file.number(groups.body + 8 + group * 12 + 4));
    let to = from;
    for (; sample < last; sample += 1) to += uniform || file.number(sizes.body + 12 + sample * 4);
    return { from, to };
  });
  // Fehlt der Tabelle ein Stück, fehlte es auch dem Video.
  if (sample !== samples) throw new UnknownStructure();
  return ranges;
}

/** Überschreibt Zusatzangaben und Zeitpunkte in „moov“ oder einer Spur, auch in den Blöcken darin. */
function cleanBox(file: VideoFile, outer: Box): void {
  for (const box of file.boxes(outer.body, outer.end)) {
    if (!KEPT_IN_MOVIE.includes(box.type)) file.blank(box);
    // Version 1 schreibt Zeitpunkt und Änderung mit je 8 Byte, sonst mit je 4.
    if (WITH_TIMES.includes(box.type)) file.bytes.fill(0, box.body + 4, box.body + (file.bytes[box.body] === 1 ? 20 : 12));
    if (CONTAINERS.includes(box.type)) cleanBox(file, box);
  }
}

/** Behält nur Spuren mit Bild und Ton, ohne Zusatzangaben; liefert, wo ihre Daten liegen. */
function cleanTracks(file: VideoFile, movie: Box): Range[] {
  const ranges: Range[] = [];
  let pictures = 0;
  for (const track of file.boxes(movie.body, movie.end).filter((box) => box.type === 'trak')) {
    const handler = file.inside(track, 'mdia', 'hdlr');
    const kind = handler && file.text(handler.body + 8);
    if (kind === 'vide' || kind === 'soun') {
      ranges.push(...dataOf(file, track));
      if (kind === 'vide') pictures += 1;
    } else {
      file.blank(track);
    }
  }
  if (pictures === 0) throw new UnknownStructure();
  cleanBox(file, movie);
  return ranges;
}

/** Überschreibt alles in „mdat“, was weder Bild noch Ton ist, z. B. die Orte aus der eigenen Spur des iPhones. */
function cleanData(file: VideoFile, original: Uint8Array, data: Box[], ranges: Range[]): void {
  for (const box of data) file.bytes.fill(0, box.body, box.end);
  for (const { from, to } of ranges) {
    if (!data.some((box) => from >= box.body && to <= box.end)) throw new UnknownStructure();
    file.bytes.set(original.subarray(from, to), from);
  }
}

/**
 * Entfernt Ortsangaben, Gerät, Zeitpunkt der Aufnahme und andere Zusatzangaben aus einem MP4 oder MOV (S42). Bild und Ton
 * bleiben Byte für Byte gleich, die Datei gleich lang. Liefert `null`, wenn der Aufbau unbekannt oder kaputt ist: Dann
 * wäre nicht sicher, dass alles weg ist, und die App nimmt das Video nicht an.
 */
export function withoutVideoMetadata(original: Uint8Array): Uint8Array<ArrayBuffer> | null {
  try {
    const file = new VideoFile(original);
    const top = file.boxes(0, file.bytes.length);
    const movies = top.filter((box) => box.type === 'moov');
    // „moof“: in Häppchen gespeicherte Videos; dort stehen die Stellen der Daten anders. Kameras speichern nicht so.
    if (movies.length !== 1 || top.some((box) => box.type === 'moof')) return null;
    const ranges = cleanTracks(file, movies[0]!);
    cleanData(file, original, top.filter((box) => box.type === 'mdat'), ranges);
    for (const box of top) if (!KEPT_AT_TOP.includes(box.type)) file.blank(box);
    return file.bytes;
  } catch (error) {
    if (error instanceof UnknownStructure) return null;
    throw error;
  }
}
