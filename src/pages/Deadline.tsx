import { deadlineNotice } from '../lib/expiryRules';

/** Oben im beendeten Spiel: bis wann Fotos und Videos noch da sind (#43, S64); sonst nichts. */
export function DeadlineCard({ lastDay }: { lastDay: string | null }) {
  const notice = deadlineNotice(lastDay, new Date());
  if (!notice) return null;
  return (
    <section className="card deadline">
      <p>{notice}</p>
    </section>
  );
}
