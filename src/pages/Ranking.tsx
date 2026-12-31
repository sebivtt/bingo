import { useRef, useState } from 'react';
import {
  finalLine,
  firstBingoLine,
  graceNotice,
  isProvisional,
  standingDetails,
  winnerLine,
  type Standing,
} from '../lib/bingoRules';
import { gameStatus, type Game } from '../lib/gameRules';
import { loadStandings } from '../lib/standings';

/**
 * Hält die Rangliste; `refresh` lädt sie neu (nach einem eigenen Haken, nach dem Entfernen und beim Zurückkehren in die
 * App). Scheitert das, bleibt der letzte Stand stehen; die Meldung zeigt das Brett, damit es nur eine gibt.
 */
export function useStandings(gameId: string, initial: Standing[]) {
  const [standings, setStandings] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  // Nur die Antwort auf die letzte Anfrage zählt; eine ältere, die später ankommt, zeigte einen alten Stand.
  const latest = useRef(0);

  async function refresh() {
    latest.current += 1;
    const request = latest.current;
    const result = await loadStandings(gameId);
    if (request !== latest.current) return;
    setError(result.error);
    if (!result.error) setStandings(result.standings);
  }

  return { standings, error, refresh };
}

/**
 * Oben im Spiel (S10, S16, S18): „Anna hat das erste Bingo! Das Spiel läuft weiter.“, sobald es ein Bingo gibt (Issue 136);
 * nach dem Ende „Anna hat gewonnen!“, bis 12:00 Uhr am Folgetag mit dem Hinweis zur Nachfrist, danach mit „Endstand“.
 * Vor dem ersten Bingo nichts.
 */
export function ResultCard({ game, standings }: { game: Game; standings: Standing[] }) {
  const now = new Date();
  const ended = gameStatus(game, now) === 'ended';
  const provisional = isProvisional(game, now);
  const final = ended && !provisional;
  const line = final ? finalLine(standings) : ended ? winnerLine(standings) : firstBingoLine(standings);
  if (!line && !provisional) return null;
  return (
    <section className="card result">
      {final && <h2>Endstand</h2>}
      {line && (
        <p className={ended ? 'result-line' : 'result-line first-bingo'}>
          {line}
          {!ended && <span className="result-note"> Das Spiel läuft weiter.</span>}
        </p>
      )}
      {provisional && <p>{graceNotice(game, now)}</p>}
    </section>
  );
}

type RankingProps = { standings: Standing[]; userId: string; onShowBoard: (player: Standing) => void };

/** Der Reiter „Rangliste“ (SPL-04) mit allen Mitspielern: eigene Zeile hervorgehoben; ein Tipp auf einen anderen Namen öffnet dessen Brett. */
export function RankingCard({ standings, userId, onShowBoard }: RankingProps) {
  return (
    <section className="card">
      {/* Die Plätze stehen im Text, weil bei Gleichstand zwei Personen denselben haben. */}
      <ul className="ranking" aria-label="Rangliste">
        {standings.map((standing) => (
          <li key={standing.userId} className={standing.userId === userId ? 'own' : undefined}>
            <span className="ranking-place">{standing.place}. </span>
            <span className="ranking-player">
              {standing.userId === userId ? (
                <span className="player-name">{standing.name}</span>
              ) : (
                <button type="button" className="player-name player-board-link" onClick={() => onShowBoard(standing)}>
                  {standing.name}
                </button>
              )}
              <span className="ranking-details"> · {standingDetails(standing)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
