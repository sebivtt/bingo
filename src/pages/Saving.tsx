import { useEffect, useState } from 'react';
import { MESSAGES } from '../lib/auth';
import { loadBoard } from '../lib/boards';
import type { BoardCell } from '../lib/playRules';
import { downloadToDevice, fileLoader, shareFiles, type Progress } from '../lib/saving';
import {
  countLine,
  fileName,
  fileType,
  loadingFile,
  loadingPack,
  nounOf,
  ownFiles,
  packFailed,
  packsOf,
  saveFailed,
  tapAgain,
} from '../lib/savingRules';
import { ActionMessage, useAction } from './CardActions';

// „Sichern“ am bildschirmfüllenden Foto oder Video und „Meine Fotos und Videos sichern“ im Verlauf (Issue #42).

type Wish = {
  /** Die Dateien im Speicher und, in derselben Reihenfolge, wie sie auf dem Gerät heißen. */
  paths: string[];
  names: string[];
  /** Beschriftung des Knopfs, für die Bitte um einen zweiten Tipp. */
  button: string;
  failed: string;
  loading: (progress: Progress) => string;
};

/** Lädt Dateien und gibt sie an das Teilen-Menü; `status` sagt, wie weit das Laden ist, oder bittet um einen zweiten Tipp. */
function useSaving() {
  const { message, busy, act } = useAction();
  const [loader] = useState(fileLoader);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => () => loader.stop(), [loader]);

  async function save({ paths, names, button, failed, loading: line }: Wish): Promise<string | null> {
    const direct = loader.isReady(paths);
    setStatus(direct ? null : line({ done: 0, percent: 0 }));
    const { files, error } = await loader.loadAll(paths, (progress) => setStatus(line(progress)));
    setStatus(null);
    if (error) return error === MESSAGES.offline ? error : failed;
    if (!files) return null;
    const named = files.map((file, index) => new File([file], names[index]!, { type: fileType(paths[index]!) }));
    const result = await shareFiles(named);
    // Das Teilen-Menü öffnet sich nur kurz nach einem Tipp; jetzt liegt alles bereit.
    if (result === 'blocked' && !direct) {
      setStatus(tapAgain(button));
      return null;
    }
    if (result === 'blocked' && named.length > 1) {
      // Trotz frischem Tipp: Chrome auf Android nimmt höchstens 10 Dateien auf einmal.
      await downloadToDevice(named);
      return null;
    }
    return result === 'blocked' || result === 'failed' ? failed : null;
  }

  return { message, busy, status, loader, act, save };
}

/**
 * „Sichern“ am bildschirmfüllenden Foto oder Video (S59–S61, S63). Ein Foto lädt schon beim Öffnen, damit das Teilen-Menü
 * direkt mit dem Tipp kommt; ein Video erst mit dem Tipp, weil es sonst bei jedem Ansehen doppelt Datenvolumen kostete.
 */
export function SaveButton({ path }: { path: string }) {
  const { message, busy, status, loader, act, save } = useSaving();
  const noun = nounOf(path);
  useEffect(() => {
    // Scheitert das, versucht es der Tipp noch einmal; erst dann gibt es eine Meldung.
    if (noun === 'Foto') void loader.loadAll([path], () => undefined);
  }, [loader, noun, path]);
  const wish = {
    paths: [path],
    names: [fileName(path)],
    button: 'Sichern',
    failed: saveFailed(noun),
    loading: ({ percent }: Progress) => loadingFile(noun, percent),
  };
  return (
    <>
      <ActionMessage message={message} />
      {status && <p role="status">{status}</p>}
      <button type="button" disabled={busy} onClick={() => void act(() => save(wish))}>
        Sichern
      </button>
    </>
  );
}

type OwnProps = {
  gameId: string;
  userId: string;
  /** Das eigene Brett, wie die Spielseite es zeigt. */
  cells: BoardCell[];
};

/** Die eigenen Fotos und Videos; `refresh` sieht nach, was inzwischen auf einem anderen Gerät dazukam oder wegfiel. */
function useOwnFiles({ gameId, userId, cells }: OwnProps) {
  const [newer, setNewer] = useState<{ than: BoardCell[]; cells: BoardCell[] } | null>(null);
  const refresh = async () => {
    const result = await loadBoard(gameId, userId);
    // Ohne Netz bleibt der gezeigte Stand; die Meldung kommt beim Sichern.
    if (!result.error) setNewer({ than: cells, cells: result.cells });
  };
  return { files: ownFiles(newer?.than === cells ? newer.cells : cells), refresh };
}

/** „Meine Fotos und Videos sichern“ in Paketen zu je 20 (S62, V50); ohne eigene fehlt der Knopf (G43). */
export function SaveOwn(props: OwnProps) {
  const { files, refresh } = useOwnFiles(props);
  const [open, setOpen] = useState(false);
  const { message, busy, status, act, save } = useSaving();
  if (files.length === 0) return null;

  const savePack = async (paths: string[], number: number) => {
    const names = paths.map((path) => fileName(path, files.indexOf(path) + 1));
    const failed = packFailed(number);
    const line = ({ done }: Progress) => loadingPack(number, done, paths.length);
    const error = await save({ paths, names, button: `Paket ${number} sichern`, failed, loading: line });
    // Vielleicht hat der Ersteller inzwischen etwas entfernt; dann klappt es beim nächsten Tipp ohne dieses.
    if (error === failed) await refresh();
    return error;
  };

  return (
    <div className="save-own">
      <button
        type="button"
        className="neutral"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open) void refresh();
        }}
      >
        Meine Fotos und Videos sichern
      </button>
      {open && (
        <>
          <p>{countLine(files)}</p>
          {packsOf(files).map((paths, index) => (
            <button key={index} type="button" disabled={busy} onClick={() => void act(() => savePack(paths, index + 1))}>
              {`Paket ${index + 1} sichern`}
            </button>
          ))}
          {status && <p role="status">{status}</p>}
          <ActionMessage message={message} />
        </>
      )}
    </div>
  );
}
