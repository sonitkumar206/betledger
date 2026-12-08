// ─────────────────────────────────────────────────────────────────────────────
// Starting soon strip — pending bets kicking off within the next 24 hours.
// ─────────────────────────────────────────────────────────────────────────────

import type { Bet } from "@shared/schema"; // bet type
import { betTitle, formatCurrency, parseTimeToMinutes } from "@/lib/bet-utils"; // helpers
import { startingSoon } from "@/lib/bet-extras"; // filter

export function StartingSoon({ bets }: { bets: Bet[] }) {
  const soon = startingSoon(bets, parseTimeToMinutes, 24); // pending, next 24h
  if (soon.length === 0) return null; // nothing imminent
  return (
    <div className="rounded-md border border-primary/40 bg-primary/5 p-3 text-sm flex flex-col gap-1" data-testid="strip-starting-soon">
      <span className="font-medium">Starting soon</span>
      {soon.map((b) => {
        const mins = Math.round((b.startsAt.getTime() - Date.now()) / 60000); // minutes until kick-off
        const when = mins < 0 ? "started" : mins < 60 ? `in ${mins} min` : `in ${Math.floor(mins / 60)}h ${mins % 60}m`;
        return <span key={b.id} className="text-xs text-muted-foreground">{when} · {b.bookmaker} · {betTitle(b)} · {formatCurrency(b.stake)}</span>;
      })}
    </div>
  );
}
