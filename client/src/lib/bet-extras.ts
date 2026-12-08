// ─────────────────────────────────────────────────────────────────────────────
// Extra analytics helpers: duplicate detection, exposure, category stats, CLV.
// All pure functions — no network, no external services.
// ─────────────────────────────────────────────────────────────────────────────

import type { Bet, InsertBet } from "@shared/schema"; // bet types
import { profitFor } from "@/lib/bet-utils"; // realised profit per bet

// Lower-cased, trimmed key of a bet's selections so wording differences don't matter.
function legKey(b: { legs: { condition: string }[] }): string {
  return b.legs.map((l) => l.condition.trim().toLowerCase()).filter(Boolean).sort().join("|");
}

// Returns the existing bet that looks identical to `candidate`, or null.
// "Identical" = same bookmaker, event date, stake and the same selections.
export function findDuplicate(candidate: InsertBet, existing: Bet[]): Bet | null {
  const key = legKey(candidate); // candidate's selection fingerprint
  if (!key) return null; // nothing to compare on
  return (
    existing.find(
      (e) =>
        e.bookmaker === candidate.bookmaker &&
        e.eventDate === candidate.eventDate &&
        Math.abs(e.stake - candidate.stake) < 0.005 &&
        legKey(e) === key,
    ) ?? null
  );
}

// Money currently at risk in pending bets, in total and per bookmaker.
export function exposure(bets: Bet[]): { total: number; byBookmaker: { bookmaker: string; amount: number }[] } {
  const map = new Map<string, number>(); // bookmaker -> pending stake
  for (const b of bets) if (b.status === "Pending") map.set(b.bookmaker, (map.get(b.bookmaker) ?? 0) + b.stake);
  const byBookmaker = Array.from(map, ([bookmaker, amount]) => ({ bookmaker, amount })).sort((a, b) => b.amount - a.amount);
  return { total: byBookmaker.reduce((s, x) => s + x.amount, 0), byBookmaker };
}

// One row of the breakdown tables.
export interface StatRow {
  key: string; // category or funding label
  bets: number; // total bets
  settled: number; // settled bets
  wins: number; // winning bets
  staked: number; // stake across settled bets
  profit: number; // realised profit
  strikeRate: number; // wins / settled, percent
  roi: number; // profit / staked, percent
}

// Groups settled performance by any string field of a bet.
export function breakdownBy(bets: Bet[], pick: (b: Bet) => string): StatRow[] {
  const map = new Map<string, StatRow>();
  for (const b of bets) {
    const key = pick(b);
    const r = map.get(key) ?? { key, bets: 0, settled: 0, wins: 0, staked: 0, profit: 0, strikeRate: 0, roi: 0 };
    r.bets += 1;
    if (b.status !== "Pending") {
      r.settled += 1;
      r.staked += b.stake;
      r.profit += profitFor(b);
      if (b.status === "Won") r.wins += 1;
    }
    map.set(key, r);
  }
  return Array.from(map.values())
    .map((r) => ({ ...r, strikeRate: r.settled ? (r.wins / r.settled) * 100 : 0, roi: r.staked ? (r.profit / r.staked) * 100 : 0 }))
    .sort((a, b) => b.profit - a.profit);
}

// Closing-line value for one bet: % by which the odds taken beat the closing odds.
export function clvPercent(b: Pick<Bet, "totalOdds" | "closingOdds">): number | null {
  if (!b.totalOdds || !b.closingOdds) return null; // needs both numbers
  return (b.totalOdds / b.closingOdds - 1) * 100; // positive = beat the closing price
}

// Average CLV and how many bets beat the close, across bets that have closing odds.
export function clvSummary(bets: Bet[]): { count: number; avg: number; beat: number } {
  const vals = bets.map(clvPercent).filter((v): v is number => v !== null);
  return { count: vals.length, avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0, beat: vals.filter((v) => v > 0).length };
}
