// ─────────────────────────────────────────────────────────────────────────────
// Backup and restore — export everything to one JSON file, and restore from it.
// Restore only ADDS: bets that already exist (same bookmaker/date/stake/legs)
// are skipped, baselines are upserted by month, bonus bets are added.
// Nothing is ever deleted.
// ─────────────────────────────────────────────────────────────────────────────

import { addBonusBet, createBet, getBets, getMonthlyBaselines, listBonusBets, upsertMonthlyBaseline } from "@/lib/api"; // data access
import { findDuplicate } from "@/lib/bet-extras"; // duplicate check
import type { Bet } from "@shared/schema"; // bet type

// Builds the backup object and downloads it as a dated .json file.
export async function downloadBackup(): Promise<{ bets: number }> {
  const [bets, baselines, bonus] = await Promise.all([getBets(), getMonthlyBaselines(), listBonusBets()]); // read everything
  const payload = { app: "bet-ledger", version: 1, exportedAt: new Date().toISOString(), bets, baselines, bonusBets: bonus };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })); // file in memory
  const a = document.createElement("a");
  a.href = url; a.download = `bet-ledger-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); // trigger download
  URL.revokeObjectURL(url);
  return { bets: bets.length };
}

// Restores from a backup file's text; returns counts of what was added.
export async function restoreBackup(text: string): Promise<{ bets: number; skipped: number; baselines: number; bonus: number }> {
  const data = JSON.parse(text); // throws on invalid JSON
  if (data?.app !== "bet-ledger") throw new Error("This is not a Bet Ledger backup file");
  const existing: Bet[] = await getBets(); // for duplicate checks
  let bets = 0, skipped = 0;
  for (const b of (data.bets ?? []) as Bet[]) {
    const { id, createdAt, ...payload } = b as Bet & { id: number; createdAt: string }; // drop server-managed fields
    if (findDuplicate(payload as never, existing)) { skipped++; continue; } // already there
    const saved = await createBet(payload); existing.push(saved); bets++;
  }
  let baselines = 0;
  for (const m of data.baselines ?? []) { await upsertMonthlyBaseline(m); baselines++; } // upsert by month
  const have = await listBonusBets(); let bonus = 0;
  for (const x of data.bonusBets ?? []) {
    if (have.some((h) => h.bookmaker === x.bookmaker && h.amount === x.amount && h.expiresOn === x.expiresOn)) continue; // already there
    await addBonusBet({ bookmaker: x.bookmaker, amount: x.amount, expiresOn: x.expiresOn, note: x.note }); bonus++;
  }
  return { bets, skipped, baselines, bonus };
}
