// ─────────────────────────────────────────────────────────────────────────────
// Sport detection — tags imported bets from words in the slip. Runs locally.
// Only tags when exactly ONE sport matches; mixed-sport multis and unclear
// wording stay untagged so a wrong tag never skews the by-sport table.
// ─────────────────────────────────────────────────────────────────────────────

// Sport tag -> wording that identifies it (league names and unambiguous terms).
const RULES: [string, RegExp][] = [
  ["NRL", /\bNRL\b|rugby league|state of origin/i],
  ["AFL", /\bAFL\b|aussie rules/i],
  ["UFC", /\bUFC\b|\bMMA\b/i],
  ["EPL", /\bEPL\b|(?:english )?premier league/i],
  ["Champions League", /champions league|\bUCL\b/i],
  ["NBA", /\bNBA\b/i],
  ["NFL", /\bNFL\b/i],
  ["Tennis", /\btennis\b|\bATP\b|\bWTA\b|wimbledon/i],
  ["Cricket", /\bcricket\b|\bBBL\b|\bIPL\b|test match(?:es)?\b/i],
  ["Racing", /\bracing\b|\bgreyhounds?\b|\bharness\b/i],
];

// Returns the single sport mentioned in the text, or null when none or several match.
export function detectSport(text: string): string | null {
  const hits = RULES.filter(([, pattern]) => pattern.test(text)).map(([sport]) => sport);
  return hits.length === 1 ? hits[0] : null;
}
