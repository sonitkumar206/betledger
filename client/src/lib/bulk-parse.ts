// ─────────────────────────────────────────────────────────────────────────────
// Bulk text parser — turns pasted text containing many bets into InsertBet
// payloads, entirely in the browser (no external/paid API).
//
// Accepted format (flexible):
//   • Separate bets with a blank line or a line of dashes ("---").
//   • Inside a bet, put one selection per line with its odds after "@":
//         Penrith to win @ 1.85
//         Cleary anytime tryscorer @ 2.10
//   • Optional details on any line: "$20" or "stake 20", a bookmaker name,
//     a date (2026-12-05, 5/12/2026 or 5/12), "bonus bet", "total odds 3.9",
//     and "+35% boost".
// ─────────────────────────────────────────────────────────────────────────────

import { DEFAULT_BOOKMAKERS } from "@shared/schema"; // known bookmaker names
import type { InsertBet, BetLeg } from "@shared/schema"; // payload types

// One parsed bet plus any problems the user should look at before saving.
export interface ParsedBet {
  bet: InsertBet; // ready-to-save payload
  warnings: string[]; // e.g. "No stake found"
}

// Splits the pasted text into one chunk per bet (blank line or --- separated).
function splitBlocks(text: string): string[] {
  return text
    .split(/\n\s*\n|\n\s*-{3,}\s*\n/) // blank line or dashed separator
    .map((b) => b.trim()) // drop surrounding whitespace
    .filter((b) => b.length > 0); // ignore empty chunks
}

// Normalises a date mention into ISO "YYYY-MM-DD"; null when none found.
function findDate(block: string): { iso: string; raw: string } | null {
  const iso = block.match(/\b(\d{4})-(\d{2})-(\d{2})\b/); // 2026-12-05
  if (iso) return { iso: iso[0], raw: iso[0] };
  const dmy = block.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/); // 5/12 or 5/12/2026 (day first)
  if (dmy) {
    const year = dmy[3] ? (dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3])) : new Date().getFullYear();
    const iso2 = `${year}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`; // build ISO from d/m/y
    return { iso: iso2, raw: dmy[0] };
  }
  return null;
}

// Pulls the odds off the end of a selection line ("@ 1.85", "(1.85)" or a trailing 1.85).
function splitOdds(line: string): { condition: string; odds: number | null } {
  const m =
    line.match(/@\s*(\d+(?:\.\d+)?)\s*$/) || // "... @ 1.85"
    line.match(/\((\d+(?:\.\d+)?)\)\s*$/) || // "... (1.85)"
    line.match(/\s(\d+\.\d{1,2})\s*$/); // "... 1.85"
  if (!m) return { condition: line.trim(), odds: null }; // no odds on this line
  const odds = parseFloat(m[1]);
  const condition = line.slice(0, m.index).trim(); // everything before the odds token
  return { condition, odds: odds > 1 ? odds : null }; // decimal odds are always > 1
}

// Parses all bets in the pasted text. `defaultBookmaker` is used when a block names none.
export function parseBulkBets(text: string, defaultBookmaker: string): ParsedBet[] {
  const today = new Date().toISOString().slice(0, 10); // fallback event date
  return splitBlocks(text).map((block) => {
    const warnings: string[] = []; // problems found in this block

    // ── Details found anywhere in the block ──
    const stakeMatch = block.match(/(?:stake\s*[:=]?\s*\$?\s*|\$\s*)(\d+(?:\.\d+)?)/i); // "$20" or "stake 20"
    const stake = stakeMatch ? parseFloat(stakeMatch[1]) : 0;
    const bookmaker =
      DEFAULT_BOOKMAKERS.find((b) => new RegExp(`\\b${b}\\b`, "i").test(block)) ?? defaultBookmaker; // named or default
    const date = findDate(block); // optional event date
    const isBonus = /\b(bonus|free)\s*bet\b/i.test(block); // funded by a bonus bet
    const totalMatch = block.match(/(?:total|combined)\s*odds?\s*[:=]?\s*(\d+(?:\.\d+)?)/i); // explicit total odds
    const boostMatch = block.match(/\+?\s*(\d+(?:\.\d+)?)\s*%\s*(?:multi\s*)?boost/i); // "+35% boost"

    // ── Selection lines: strip metadata lines, then read odds from each remaining line ──
    const legs: BetLeg[] = [];
    for (const rawLine of block.split("\n")) {
      for (const part of rawLine.split(/;|\s\+\s/)) { // allow "a @ 1.5; b @ 2.0" on one line
        let line = part.replace(/^\s*(?:\d+[.)]|[-•*])\s*/, "").trim(); // drop "1." / "-" bullets
        // Remove detail tokens (stake, bookmaker, date, bonus, total, boost) so what's left is the selection.
        line = line
          .replace(/(?:stake\s*[:=]?\s*)?\$\s*\d+(?:\.\d+)?/gi, " ") // "$20" / "stake $20"
          .replace(/stake\s*[:=]?\s*\d+(?:\.\d+)?/gi, " ") // "stake 20"
          .replace(new RegExp(`\\b(?:${DEFAULT_BOOKMAKERS.join("|")})\\b`, "gi"), " ") // bookmaker names
          .replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, " ") // dates
          .replace(/\b(?:bonus|free)\s*bet\b/gi, " ") // funding words
          .replace(/(?:total|combined)\s*odds?\s*[:=]?\s*\d+(?:\.\d+)?/gi, " ") // explicit total
          .replace(/\+?\s*\d+(?:\.\d+)?\s*%\s*(?:multi\s*)?boost/gi, " ") // boost
          .replace(/\s{2,}/g, " ")
          .trim();
        if (!line) continue; // the line was only details
        const isMeta = /^(?:stake|total|combined|bookmaker|date|bonus|free)\b/i.test(line) || // labelled detail
          /^\$?\s*\d+(?:\.\d+)?$/.test(line) || // a lone amount
          /boost/i.test(line); // boost line
        if (isMeta) continue;
        const { condition, odds } = splitOdds(line);
        if (!condition) continue;
        legs.push({ condition, odds });
      }
    }

    // ── Total odds: explicit > product (with boost) > none ──
    const product = legs.every((l) => l.odds) && legs.length > 0 ? legs.reduce((a, l) => a * (l.odds as number), 1) : null;
    let totalOdds: number | null = null;
    if (totalMatch) {
      totalOdds = parseFloat(totalMatch[1]); // user-stated total wins
    } else if (product !== null) {
      const boost = boostMatch ? parseFloat(boostMatch[1]) / 100 : 0; // boost as a fraction
      totalOdds = Math.round((product * (1 + boost) - boost) * 100) / 100; // profit boost: product*(1+b)-b
    }

    // ── Warnings the user should review ──
    if (!stake) warnings.push("No stake found");
    if (legs.length === 0) warnings.push("No selections found");
    if (totalOdds === null) warnings.push("No odds found");

    return {
      bet: {
        betName: "",
        bookmaker,
        betCategory: legs.length > 1 ? "Multi / Parlay" : "Single", // by number of legs
        eventDate: date?.iso ?? today,
        kickoffTime: "",
        stake,
        fundingType: isBonus ? "Bonus Bet / Free Bet" : "Cash",
        totalOdds,
        status: "Pending",
        cashOutAmount: null,
        notes: "Added via bulk text entry",
        legs: legs.length ? legs : [{ condition: "", odds: null }],
      } as InsertBet,
      warnings,
    };
  });
}
