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
//   • Labelled slips also work: "Slip 1: ..." followed by "- Stake: $5",
//     "- Odds: 8.11", "- Selection 1: Costa at 1.75 (Albazi v Costa)", etc.
// ─────────────────────────────────────────────────────────────────────────────

import { DEFAULT_BOOKMAKERS } from "@shared/schema"; // known bookmaker names
import { detectSport } from "@/lib/sport-detect"; // sport/league tag from the wording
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

// ── Labelled slips ("Slip 1: Multi", "- Stake: $5", "- Selection 1: X at 1.75 (A v B)") ──

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]; // month lookup

// Reads "Sunday 30 May 2027, 1:00 am" style dates. With no year, uses the year closest to today.
function findWordDate(value: string): { iso: string; time: string } | null {
  const m = value.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?(?:,?\s+(\d{4}))?/i);
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1; // 0-based month, -1 when not a month
  if (!m || month < 0) return null;
  const now = new Date();
  const candidates = m[3] ? [Number(m[3])] : [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]; // possible years
  const gap = (y: number) => Math.abs(new Date(y, month, Number(m[1])).getTime() - now.getTime()); // distance from today
  const year = candidates.sort((a, b) => gap(a) - gap(b))[0]; // nearest year wins
  const t = value.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i); // optional clock time
  let time = "";
  if (t) {
    let hour = Number(t[1]);
    if (/pm/i.test(t[3] ?? "") && hour < 12) hour += 12; // 8 pm -> 20
    if (/am/i.test(t[3] ?? "") && hour === 12) hour = 0; // 12 am -> 0
    time = `${String(hour).padStart(2, "0")}:${t[2]}`; // canonical HH:MM
  }
  return { iso: `${year}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`, time };
}

// Splits text into slips at "Slip N" headings; null when the text isn't in that format.
function splitLabelledSlips(text: string): string[] | null {
  if (!/^\W*selection(?:\s+\d+)?\s*:/im.test(text)) return null; // needs "Selection:" lines
  return text
    .split(/^(?=\W*slip\s+\d+\b)/im) // keep each heading with its slip
    .map((b) => b.trim())
    .filter((b) => /^\W*selection(?:\s+\d+)?\s*:/im.test(b)); // drop any intro text
}

// Parses one labelled slip.
function parseLabelledSlip(block: string, defaultBookmaker: string): ParsedBet {
  const warnings: string[] = []; // problems to show in the preview
  const fields = new Map<string, string>(); // label -> value
  const selections: string[] = []; // raw selection values
  for (const raw of block.split("\n")) {
    const m = raw.replace(/^[\s\-•*#]+/, "").replace(/\*\*/g, "").match(/^([^:]{2,30}):\s*(.+)$/); // "Label: value"
    if (!m) continue;
    const label = m[1].trim().toLowerCase();
    if (/^selection(\s+\d+)?$/.test(label)) selections.push(m[2].trim());
    else if (!fields.has(label)) fields.set(label, m[2].trim()); // first mention wins
  }
  const number = (v?: string) => parseFloat((v ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/)?.[0] ?? "") || null; // first number in a value

  const stakeText = fields.get("stake") ?? fields.get("total stake") ?? "";
  const stake = number(stakeText) ?? 0;
  const statedOdds = number(fields.get("odds") ?? fields.get("total odds"));
  const isBonus = /bonus|free\s*bet|bet\s*credit/i.test(stakeText); // "$5.00 Bonus Cash"

  // Legs: "Costa at 1.75 (Albazi vs Costa) - Won (date)" -> condition "Costa (Albazi vs Costa)", odds 1.75.
  const legNotes: string[] = []; // results already known for individual legs
  const legs: BetLeg[] = selections.map((value, i) => {
    const result = value.match(/\s-\s*(won|lost|pending|void)\b.*$/i); // trailing leg result
    const body = result ? value.slice(0, result.index) : value;
    if (result && !/pending/i.test(result[1])) legNotes.push(`leg ${i + 1} ${result[1].toLowerCase()}`);
    const priced = body.match(/^(.*?)\s+(?:at|@)\s*(\d+(?:\.\d+)?)\s*(\(.*\))?\s*$/i); // selection, odds, matchup
    if (priced) return { condition: [priced[1], priced[3]].filter(Boolean).join(" "), odds: parseFloat(priced[2]) };
    return { condition: body.trim(), odds: null };
  });
  if (legs.length === 1 && legs[0].odds === null) {
    // Singles keep the market and event on their own lines, so fold them into the selection.
    const market = fields.get("market");
    const extra = [market && !/^sports? offers?$/i.test(market) ? market : "", fields.get("event")].filter(Boolean).join(", ");
    legs[0] = { condition: extra ? `${legs[0].condition} – ${extra}` : legs[0].condition, odds: statedOdds };
  }

  // Total odds: boosted slips use leg odds with the boost; otherwise the slip's stated odds.
  const boost = block.match(/(\d+(?:\.\d+)?)\s*%[^\n]*boost|boost[^\n%]*?(\d+(?:\.\d+)?)\s*%/i);
  const product = legs.every((l) => l.odds) ? legs.reduce((a, l) => a * (l.odds as number), 1) : null; // null if any leg is unpriced
  let totalOdds = statedOdds;
  if (product !== null && (boost || totalOdds === null)) {
    const b = boost ? parseFloat(boost[1] ?? boost[2]) / 100 : 0; // boost as a fraction
    totalOdds = Math.round((product * (1 + b) - b) * 100) / 100; // boost applies to winnings only
  }

  // Event date: a pending leg's date, then "Event date"/"Date". The placed date is only a last resort.
  const pendingLeg = selections.find((v) => /-\s*pending\s*\(/i.test(v));
  const eventDate =
    (pendingLeg && findWordDate(pendingLeg.replace(/^.*-\s*pending/i, ""))) || findWordDate(fields.get("event date") ?? "") || findWordDate(fields.get("date") ?? "");
  const placed = findWordDate(fields.get("placed") ?? fields.get("bet placed on") ?? fields.get("bet date") ?? "");
  if (!eventDate) warnings.push(placed ? "No event date found, used the date the bet was placed" : "No event date found, used today");
  if (!stake) warnings.push("No stake found");
  if (totalOdds === null) warnings.push("No odds found");

  return {
    bet: {
      betName: "",
      bookmaker: DEFAULT_BOOKMAKERS.find((b) => new RegExp(`\\b${b}\\b`, "i").test(block)) ?? defaultBookmaker,
      betCategory: legs.length > 1 ? (/same\s*game|\bsgm\b/i.test(block) ? "Same Game Multi (SGM)" : "Multi / Parlay") : "Single",
      eventDate: eventDate?.iso ?? placed?.iso ?? new Date().toLocaleDateString("en-CA"), // local YYYY-MM-DD
      kickoffTime: eventDate?.time ?? "",
      stake,
      fundingType: isBonus ? "Bonus Bet / Free Bet" : "Cash",
      totalOdds,
      sport: detectSport(block), // NRL, UFC, ... or null
      status: "Pending",
      cashOutAmount: null,
      notes: ["Added via bulk text entry", ...legNotes].join("; "),
      legs,
    } as InsertBet,
    warnings,
  };
}

// Parses all bets in the pasted text. `defaultBookmaker` is used when a block names none.
export function parseBulkBets(text: string, defaultBookmaker: string): ParsedBet[] {
  const slips = splitLabelledSlips(text); // bookmaker-style slips with "Selection:" labels
  if (slips) return slips.map((s) => parseLabelledSlip(s, defaultBookmaker));
  const today = new Date().toLocaleDateString("en-CA"); // fallback event date, local YYYY-MM-DD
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
          /boost/i.test(line) || // boost line
          /^(?:NRL|AFL|UFC|MMA|EPL|NBA|NFL|UCL|premier league|champions league|tennis|cricket|racing)$/i.test(line); // sport tag alone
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
        sport: detectSport(block), // NRL, UFC, ... or null
        status: "Pending",
        cashOutAmount: null,
        notes: "Added via bulk text entry",
        legs: legs.length ? legs : [{ condition: "", odds: null }],
      } as InsertBet,
      warnings,
    };
  });
}
