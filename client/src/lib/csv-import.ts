// ─────────────────────────────────────────────────────────────────────────────
// CSV import — turns a bookmaker/history CSV into bet payloads, locally.
// Recognised headers (case-insensitive, any order): date, bookmaker, stake,
// odds, selection (or event/bet/description), status/result, funding, sport (or league).
// ─────────────────────────────────────────────────────────────────────────────

import { BET_STATUSES, DEFAULT_BOOKMAKERS } from "@shared/schema"; // enums
import type { InsertBet } from "@shared/schema"; // payload type
import { detectSport } from "@/lib/sport-detect"; // sport tag fallback
import type { ParsedBet } from "@/lib/bulk-parse"; // shared preview shape

// Splits CSV text into rows of cells, honouring "quoted, cells" and "" escapes.
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true; // start of quoted cell
    else if (c === ",") { row.push(cell); cell = ""; } // next cell
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x.trim())) rows.push(row); // last row without trailing newline
  return rows;
}

// Maps a free-text result to one of the app's statuses.
function toStatus(v: string): InsertBet["status"] {
  const s = v.trim().toLowerCase();
  if (/^w|won|win/.test(s)) return "Won";
  if (/^l|lost|loss/.test(s)) return "Lost";
  if (/void|cancel|refund/.test(s)) return "Void / Cancelled";
  if (/cash/.test(s)) return "Cashed Out";
  return (BET_STATUSES as readonly string[]).includes(v) ? (v as InsertBet["status"]) : "Pending";
}

// Normalises d/m/y or ISO dates to YYYY-MM-DD; null when unreadable.
function toIso(v: string): string | null {
  const iso = v.match(/(\d{4})-(\d{2})-(\d{2})/); if (iso) return iso[0];
  const m = v.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/); // day first
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

// Parses the CSV into preview-ready bets plus per-row warnings.
export function parseCsvBets(text: string, defaultBookmaker: string): ParsedBet[] {
  const rows = parseCsv(text);
  if (rows.length < 2) return []; // need a header and at least one row
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.includes(n))); // first matching header
  const ix = { date: col("date"), book: col("bookmaker", "book", "platform"), stake: col("stake", "wager", "amount"), odds: col("odds", "price"), sel: col("selection", "event", "bet", "description", "market"), status: col("status", "result", "outcome"), fund: col("funding", "type"), sport: col("sport", "league") };
  return rows.slice(1).map((r) => {
    const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const warnings: string[] = [];
    const stake = parseFloat(get(ix.stake).replace(/[$,]/g, "")) || 0;
    if (!stake) warnings.push("No stake found");
    const odds = parseFloat(get(ix.odds)) || null;
    const date = toIso(get(ix.date)) ?? new Date().toLocaleDateString("en-CA");
    if (!toIso(get(ix.date))) warnings.push("No valid date — used today");
    const bkRaw = get(ix.book);
    const bookmaker = DEFAULT_BOOKMAKERS.find((b) => b.toLowerCase() === bkRaw.toLowerCase()) ?? (bkRaw || defaultBookmaker);
    const legs = (get(ix.sel) || "").split(/\s*\|\s*|\s*;\s*/).filter(Boolean).map((c) => ({ condition: c, odds: null as number | null }));
    if (legs.length === 0) warnings.push("No selection found");
    if (legs.length === 1) legs[0].odds = odds; // single: leg odds = total odds
    const bonus = /bonus|free/i.test(get(ix.fund));
    return {
      warnings,
      bet: {
        betName: null, bookmaker, betCategory: legs.length > 1 ? "Multi / Parlay" : "Single", eventDate: date, kickoffTime: null,
        stake, fundingType: bonus ? "Bonus Bet / Free Bet" : "Cash", totalOdds: odds, closingOdds: null,
        sport: get(ix.sport) || detectSport(get(ix.sel)), // CSV column wins, else read from the selection
        status: toStatus(get(ix.status)), cashOutAmount: null, notes: "Imported from CSV", legs,
      } as InsertBet,
    };
  });
}
