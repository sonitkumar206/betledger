// ─────────────────────────────────────────────────────────────────────────────
// Bet utilities — all payout, profit, and aggregation maths for the ledger.
// Every money figure the UI shows flows through one of these functions so the
// bonus-bet accounting rules stay consistent everywhere.
// ─────────────────────────────────────────────────────────────────────────────

import type { Bet, BetLeg, MonthlyBaseline } from "@shared/schema";
import { STAKE_NOT_RETURNED_FUNDING_TYPES } from "@shared/schema";

/**
 * Parses a kickoff time into minutes since midnight for sorting. Handles the
 * canonical 24-hour "HH:MM" (and "HH:MM:SS") format emitted by the native time
 * picker, as well as legacy free-text values stored before the time picker
 * existed (e.g. "2:00pm", "14:00", "9:30 AM", "2pm"). Returns null if
 * unparseable/blank so those bets sort to the end of their date group.
 */
export function parseTimeToMinutes(time?: string | null): number | null {
  if (!time) return null; // blank -> no time information
  const trimmed = time.trim().toLowerCase(); // normalise case/whitespace
  if (!trimmed) return null; // whitespace-only -> treat as blank
  // Native <input type="time"> emits "HH:MM" or "HH:MM:SS" (24-hour, always zero-padded);
  // the optional am/pm suffix covers legacy free-text values.
  const match = trimmed.match(/^(\d{1,2}):?(\d{2})?(?::\d{2})?\s*(am|pm)?$/);
  if (!match) return null; // doesn't look like a time at all
  let hour = parseInt(match[1], 10); // 12/24-hour clock hour
  const minute = match[2] ? parseInt(match[2], 10) : 0; // minutes (optional in "2pm"-style values)
  const meridiem = match[3]; // "am"/"pm" if present
  if (Number.isNaN(hour) || Number.isNaN(minute) || minute > 59) return null; // reject malformed numbers
  if (meridiem === "pm" && hour < 12) hour += 12; // 2pm -> 14
  if (meridiem === "am" && hour === 12) hour = 0; // 12am -> 0 (midnight)
  if (hour > 23) return null; // impossible hour
  return hour * 60 + minute; // minutes since midnight
}

/** Converts any stored kickoff time (legacy free-text or canonical HH:MM) into
 * the "HH:MM" 24-hour value the native time input requires. Returns "" if unparseable/blank. */
export function toTimeInputValue(time?: string | null): string {
  const minutes = parseTimeToMinutes(time); // try to parse into minutes-since-midnight
  if (minutes === null) return ""; // no parseable time -> empty input
  const h = Math.floor(minutes / 60); // hours component
  const m = minutes % 60; // minutes component
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`; // zero-padded "HH:MM"
}

/** Formats a stored kickoff time (legacy free-text or canonical HH:MM) for display,
 * e.g. "18:00" or "6:00pm" both render as "6:00 PM". Falls back to the raw string
 * if it can't be parsed (shouldn't happen for any value the app itself wrote). */
export function formatKickoffTime(time?: string | null): string {
  const minutes = parseTimeToMinutes(time); // try to parse into minutes-since-midnight
  if (minutes === null) return time?.trim() ?? ""; // unparseable -> show raw text (or nothing)
  const h24 = Math.floor(minutes / 60); // 24-hour hour
  const m = minutes % 60; // minute
  const period = h24 >= 12 ? "PM" : "AM"; // meridiem label
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12; // 0 -> 12, 13 -> 1, etc.
  return `${h12}:${String(m).padStart(2, "0")} ${period}`; // "6:00 PM" style
}

/** Kickoff date + parsed time as a single millisecond timestamp for sorting/comparison. */
function betDateTimeMs(bet: Bet): number {
  const minutes = parseTimeToMinutes(bet.kickoffTime) ?? 0; // time as minutes (0 if unknown)
  const base = new Date(`${bet.eventDate}T00:00:00`).getTime(); // midnight of the event date
  return base + minutes * 60000; // combine into one comparable timestamp
}

// The sort options offered in the "Sort by" dropdown.
export const SORT_OPTIONS = [
  { value: "next-up", label: "Next up first" }, // pending bets by kickoff, then settled recent-first
  { value: "stake-high", label: "Highest stake" }, // biggest stakes first
  { value: "stake-low", label: "Lowest stake" }, // smallest stakes first
  { value: "return-high", label: "Highest return" }, // biggest payout (actual or expected) first
  { value: "return-low", label: "Lowest return" }, // smallest payout first
  { value: "recently-added", label: "Recently added" }, // newest log entries first
] as const;

export type SortOption = (typeof SORT_OPTIONS)[number]["value"]; // union of the option values

/**
 * Sorts bets according to the chosen view:
 * - "next-up": bets still awaiting a result ("Pending") always come first as a
 *   group — regardless of whether their kickoff time has already passed —
 *   ordered by kickoff time ascending (most overdue/awaiting-settlement first,
 *   then soonest upcoming). Settled bets (Won/Lost/Void/Cashed Out) follow,
 *   most recently kicked off first.
 * - "stake-high" / "stake-low": by stake amount.
 * - "recently-added": by when the bet was logged, newest first.
 */
export function sortBets(bets: Bet[], sortOption: SortOption, now: Date = new Date()): Bet[] {
  const arr = [...bets]; // never mutate the source array — React Query data is shared
  switch (sortOption) {
    case "stake-high":
      return arr.sort((a, b) => b.stake - a.stake); // descending stake
    case "stake-low":
      return arr.sort((a, b) => a.stake - b.stake); // ascending stake
    case "return-high":
      return arr.sort((a, b) => returnForDisplay(b) - returnForDisplay(a)); // descending return
    case "return-low":
      return arr.sort((a, b) => returnForDisplay(a) - returnForDisplay(b)); // ascending return
    case "recently-added":
      // ISO timestamps sort correctly as plain strings (newest first).
      return arr.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    case "next-up":
    default: {
      return arr.sort((a, b) => {
        const aPending = a.status === "Pending"; // is bet A still awaiting a result?
        const bPending = b.status === "Pending"; // is bet B still awaiting a result?
        // Pending bets stay on top as a group, even once kickoff has passed…
        if (aPending !== bPending) return aPending ? -1 : 1;
        const at = betDateTimeMs(a); // A's kickoff as a timestamp
        const bt = betDateTimeMs(b); // B's kickoff as a timestamp
        // …pending: most overdue/soonest first; settled: most recent first.
        return aPending ? at - bt : bt - at;
      });
    }
  }
}

/** Multiplies the per-leg odds of a multi together. Returns null when no leg
 * has a usable odd, so callers can distinguish "no odds" from a real product. */
export function calcTotalOddsFromLegs(legs: BetLeg[]): number | null {
  const valid = legs.filter((l) => l.odds !== null && l.odds > 0); // only legs with a positive odd
  if (valid.length === 0) return null; // nothing to multiply
  return valid.reduce((acc, l) => acc * (l.odds as number), 1); // product of all leg odds
}

/** The full gross payout if the bet wins: stake × total odds. Ignores funding
 * type — see displayReturn() for the bonus-bet-aware version. */
export function potentialReturn(bet: { stake: number; totalOdds?: number | null }): number {
  if (!bet.totalOdds) return 0; // no odds recorded -> nothing calculable
  return bet.stake * bet.totalOdds; // classic payout formula
}

/**
 * The actual payout a bettor would receive if a bet wins, accounting for funding type.
 * Cash / matched bets: full payout including the original stake (stake x odds).
 * Bonus bets / bet credits: the stake itself is not paid out, only the winnings
 * (stake x odds - stake) — e.g. $5 credit at 4.00 odds returns $15, not $20.
 */
export function displayReturn(bet: { stake: number; totalOdds?: number | null; fundingType?: string }): number {
  if (!bet.totalOdds) return 0; // no odds -> nothing calculable
  const gross = bet.stake * bet.totalOdds; // full payout a cash bet would receive
  // For "stake not returned" funding, subtract the stake — only winnings are paid.
  if (bet.fundingType && STAKE_NOT_RETURNED_FUNDING_TYPES.includes(bet.fundingType)) {
    return gross - bet.stake;
  }
  return gross; // cash/matched bets receive stake + winnings
}

/** The realised profit/loss of a bet given its status. Pending bets always
 * return 0 (no money has moved yet), and bonus-funded losses cost nothing
 * because the stake was never real money. */
export function profitFor(bet: Bet): number {
  const isBonusFunded = !!bet.fundingType && STAKE_NOT_RETURNED_FUNDING_TYPES.includes(bet.fundingType); // stake-not-returned funding?
  switch (bet.status) {
    case "Lost":
      // Bonus bets / bet credits were never real money at risk, so losing one
      // forfeits a free stake, not actual cash — it should not count against P&L.
      return isBonusFunded ? 0 : -bet.stake; // cash loss = -stake; bonus loss = 0
    case "Void / Cancelled":
      return 0; // stake is refunded, so net effect is zero
    case "Pending":
      return 0; // result not yet known — excluded from P&L until settled
    case "Cashed Out":
      // A bonus stake was never real money, so a bonus cash-out is all profit.
      if (isBonusFunded) return bet.cashOutAmount ?? 0;
      return (bet.cashOutAmount ?? bet.stake) - bet.stake; // cash-out payout minus original stake
    case "Won": {
      const ret = potentialReturn(bet); // gross payout (stake × odds)
      return ret - bet.stake; // winnings = payout minus the staked amount
    }
    default:
      return 0; // unknown status -> conservatively zero
  }
}

/** The money actually returned to the bettor for a settled bet (0 while
 * pending, the cash-out amount if cashed out, the payout if won). */
export function returnedAmount(bet: Bet): number {
  switch (bet.status) {
    case "Lost":
      return 0; // nothing comes back from a loss
    case "Void / Cancelled":
      return bet.stake; // void bets refund the stake
    case "Pending":
      return 0; // nothing returned until the result lands
    case "Cashed Out":
      return bet.cashOutAmount ?? 0; // the cash-out payout received
    case "Won":
      return potentialReturn(bet); // full payout at the recorded odds
    default:
      return 0; // unknown status -> nothing
  }
}

/**
 * The Return column's display value: the actual settled payout for resolved
 * bets, or the expected/potential payout (stake x odds, bonus-bet-aware) for
 * bets still Pending. Used for both the table cell and "highest/lowest return"
 * sorting so the two stay consistent.
 */
export function returnForDisplay(bet: Bet): number {
  if (bet.status === "Pending") return displayReturn(bet); // expected payout while awaiting the result
  return returnedAmount(bet); // actual payout once settled
}

/** Formats a number as a dollar string, e.g. -12.5 -> "-$12.50", 3 -> "$3.00". */
export function formatCurrency(n: number): string {
  const sign = n < 0 ? "-" : ""; // leading minus only for negatives
  return `${sign}$${Math.abs(n).toFixed(2)}`; // always two decimal places
}

/** Maps a bet status to the badge colour used in the table. */
export function statusBadgeVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "Won":
      return "default"; // filled primary badge for wins
    case "Lost":
      return "destructive"; // red badge for losses
    case "Pending":
      return "secondary"; // muted badge while awaiting the result
    default:
      return "outline"; // Void / Cashed Out etc. get a neutral outline
  }
}

/** A short text label for a bet based purely on its legs (ignores betName). */
export function eventLabel(bet: Bet): string {
  if (bet.legs.length === 0) return "Untitled bet"; // no legs recorded
  if (bet.legs.length === 1) return bet.legs[0].condition || "Untitled bet"; // single leg = its condition
  // Multi: join the distinct leg conditions with " + ".
  const uniqueConditions = Array.from(new Set(bet.legs.map((l) => l.condition).filter(Boolean)));
  return uniqueConditions.join(" + ") || "Untitled bet";
}

/** The main title shown for a bet: the user-entered bet name if set, otherwise a label derived from its legs. */
export function betTitle(bet: Bet): string {
  return bet.betName?.trim() || eventLabel(bet); // prefer an explicit name, fall back to legs
}

// Time bucket sizes for the "P&L by period" chart.
export type Granularity = "week" | "month" | "year";

/** Groups an event date into the key of its period bucket at the given
 * granularity: "YYYY-WW-monday" (week), "YYYY-MM" (month) or "YYYY" (year). */
export function periodKey(dateIso: string, granularity: Granularity): string {
  const d = new Date(dateIso + "T00:00:00"); // parse the ISO date locally
  if (granularity === "year") return String(d.getFullYear()); // year bucket
  if (granularity === "month") return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; // month bucket
  const day = (d.getDay() + 6) % 7; // 0 = Monday (convert from Sunday-based getDay)
  const monday = new Date(d); // week bucket = the Monday it belongs to
  monday.setDate(d.getDate() - day); // roll back to that Monday
  return monday.toISOString().slice(0, 10); // "YYYY-MM-DD" of the Monday
}

/** "2026-05" -> "May 2026" (short month + year, AU locale). */
export function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-"); // split the "YYYY-MM" key
  const d = new Date(Number(y), Number(m) - 1, 1); // month is 0-indexed in JS
  return d.toLocaleDateString("en-AU", { month: "short", year: "numeric" }); // e.g. "May 2026"
}

/** Human label for a period bucket key at the given granularity. */
export function periodLabel(key: string, granularity: Granularity): string {
  if (granularity === "year") return key; // years are already a label
  if (granularity === "month") return monthLabel(key); // "May 2026"
  const d = new Date(key + "T00:00:00"); // week keys are the Monday's date
  const end = new Date(d); // week ends Sunday…
  end.setDate(d.getDate() + 6); // …6 days after Monday
  const fmt = (dt: Date) => dt.toLocaleDateString("en-AU", { day: "numeric", month: "short" }); // "17 Nov"
  return `${fmt(d)} - ${fmt(end)}`; // "17 Nov - 23 Nov"
}

// One row of the "P&L by period" table/chart: baseline + tracked bets combined.
export interface PeriodBucket {
  key: string; // bucket identifier (week/month/year key)
  label: string; // human-readable label
  baseline: number; // historical monthly total falling in this period
  betProfit: number; // tracked-bet profit inside this period
  total: number; // baseline + betProfit (the headline figure)
  staked: number; // total stakes of tracked bets in this period
  betCount: number; // number of tracked bets in this period
}

/**
 * Aggregates bets and monthly historical baselines into period buckets.
 * Baselines only apply at "month" granularity (and roll up into "year"/all-time
 * totals) since no weekly breakdown exists for historical months before
 * bet-level tracking began. If a month's baseline is flagged as already
 * including that month's tracked bets, those bets' profit is skipped so it
 * isn't counted twice.
 */
export function aggregateByPeriod(
  bets: Bet[],
  baselines: MonthlyBaseline[],
  granularity: Granularity
): PeriodBucket[] {
  const buckets = new Map<string, PeriodBucket>(); // bucket key -> running totals

  // Months whose baseline already includes the tracked bets' results — their
  // bet P&L is excluded from rollup totals so it isn't counted twice.
  const includedMonths = new Set(
    baselines.filter((b) => b.includesCurrentBets).map((b) => b.month) // flagged months only
  );
  const countsBetProfit = granularity !== "week"; // weekly buckets never merge with baselines

  // Find-or-create the bucket for a key.
  const ensureBucket = (key: string): PeriodBucket => {
    let b = buckets.get(key);
    if (!b) {
      b = { key, label: periodLabel(key, granularity), baseline: 0, betProfit: 0, total: 0, staked: 0, betCount: 0 };
      buckets.set(key, b);
    }
    return b;
  };

  // Add every tracked bet into its bucket.
  for (const bet of bets) {
    const key = periodKey(bet.eventDate, granularity); // which bucket this bet belongs to
    const bucket = ensureBucket(key);
    // Weekly buckets never include baselines, so bet profit there is never
    // double-counted; only month/year rollups need the exclusion.
    if (!countsBetProfit || !includedMonths.has(bet.eventDate.slice(0, 7))) {
      bucket.betProfit += profitFor(bet); // count this bet's profit
    }
    bucket.staked += bet.stake; // stakes always count (informational column)
    bucket.betCount += 1; // …as does the bet count
  }

  // Merge historical baselines into month buckets…
  if (granularity === "month") {
    for (const baseline of baselines) {
      const bucket = ensureBucket(baseline.month); // the bucket keyed by its month
      bucket.baseline += baseline.netAmount; // add the historical figure
    }
  } else if (granularity === "year") {
    // …or into year buckets by the month's year.
    for (const baseline of baselines) {
      const year = baseline.month.split("-")[0]; // "2026-05" -> "2026"
      const bucket = ensureBucket(year);
      bucket.baseline += baseline.netAmount;
    }
  }
  // week granularity: baselines are not attributable to a specific week, so they're excluded
  // (surfaced separately in the monthly baseline manager).

  // Finally compute each bucket's headline total = baseline + bet profit.
  const bucketList = Array.from(buckets.values());
  for (const bucket of bucketList) {
    bucket.total = bucket.baseline + bucket.betProfit;
  }

  return bucketList.sort((a, b) => (a.key < b.key ? -1 : 1)); // oldest period first
}

// One row of the "P&L by bookmaker" table/chart.
export interface BookmakerBucket {
  bookmaker: string; // bookmaker name
  staked: number; // total staked there
  profit: number; // net profit/loss there
  betCount: number; // number of bets
  wins: number; // number won
  settled: number; // number no longer pending
  pendingCount: number; // number still pending
  pendingStake: number; // money still at risk there
}

/**
 * Aggregates logged bets by bookmaker/platform. Historical monthly baselines predate
 * bet-level tracking and aren't attributable to a specific bookmaker, so this view
 * reflects only bets entered through the form.
 */
export function aggregateByBookmaker(bets: Bet[]): BookmakerBucket[] {
  const buckets = new Map<string, BookmakerBucket>(); // bookmaker -> running stats
  for (const bet of bets) {
    let b = buckets.get(bet.bookmaker); // find-or-create this bookmaker's bucket
    if (!b) {
      b = { bookmaker: bet.bookmaker, staked: 0, profit: 0, betCount: 0, wins: 0, settled: 0, pendingCount: 0, pendingStake: 0 };
      buckets.set(bet.bookmaker, b);
    }
    b.staked += bet.stake; // running stake total
    b.profit += profitFor(bet); // running profit total
    b.betCount += 1; // running bet count
    if (bet.status !== "Pending") {
      b.settled += 1; // resolved bets
    } else {
      b.pendingCount += 1; // still awaiting a result…
      b.pendingStake += bet.stake; // …with this much still at risk
    }
    if (bet.status === "Won") b.wins += 1; // wins feed the win-rate column
  }
  return Array.from(buckets.values()).sort((a, b) => b.profit - a.profit); // most profitable first
}

/** All-time KPI figures: historical baselines + every tracked bet combined.
 * Months whose baseline is flagged includesCurrentBets contribute their
 * baseline but not their bets' profit (already inside that figure). */
export function allTimeTotals(bets: Bet[], baselines: MonthlyBaseline[]) {
  const baselineSum = baselines.reduce((sum, b) => sum + b.netAmount, 0); // total of all historical monthly figures
  // Months whose baseline already includes the tracked bets' results — their
  // bet P&L is excluded from the combined net figure so it isn't counted twice.
  const includedMonths = new Set(
    baselines.filter((b) => b.includesCurrentBets).map((b) => b.month) // flagged months only
  );
  const countedProfit = bets.filter((b) => !includedMonths.has(b.eventDate.slice(0, 7))); // every bet outside flagged months (incl. months with no historic total)
  const betProfitSum = countedProfit.reduce((sum, b) => sum + profitFor(b), 0); // their combined profit
  const allBetProfit = bets.reduce((sum, b) => sum + profitFor(b), 0); // profit across ALL bets (for ROI)
  const totalStaked = bets.reduce((sum, b) => sum + b.stake, 0); // total staked across all bets
  const settled = bets.filter((b) => b.status !== "Pending"); // bets with a known result
  const wins = bets.filter((b) => b.status === "Won").length; // winning bets
  const winRate = settled.length > 0 ? (wins / settled.length) * 100 : 0; // win rate as a percentage
  const netProfit = baselineSum + betProfitSum; // headline all-time P&L (double-count-safe)
  const roi = totalStaked > 0 ? (allBetProfit / totalStaked) * 100 : 0; // return on turnover for logged bets
  const pendingCount = bets.filter((b) => b.status === "Pending").length; // bets awaiting a result
  const pendingStake = bets.filter((b) => b.status === "Pending").reduce((sum, b) => sum + b.stake, 0); // money still at risk
  return { baselineSum, betProfitSum, totalStaked, netProfit, roi, winRate, settledCount: settled.length, pendingCount, pendingStake };
}
