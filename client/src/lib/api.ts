// ─────────────────────────────────────────────────────────────────────────────
// Client data layer — talks to Supabase directly from the browser.
// Every function here mirrors a server route 1:1 (same paths, same payloads)
// so the app runs fully client-side with no backend needed.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "./supabase-client"; // the shared Supabase client
import { insertBetSchema, insertMonthlyBaselineSchema } from "@shared/schema"; // zod validation schemas
import { fromError } from "zod-validation-error"; // readable zod error messages
import type { Bet, InsertBet, MonthlyBaseline, InsertMonthlyBaseline, BetLeg } from "@shared/schema"; // domain types

// ── Case conversion (mirrors server/storage.ts exactly) ──

// Converts a raw `bets` row (snake_case, legs as a JSON string) into the
// app-facing Bet shape (camelCase, legs parsed into an array).
function rowToBet(row: any): Bet {
  let legs: BetLeg[] = []; // parsed legs, default empty
  try {
    legs = typeof row.legs === "string" ? JSON.parse(row.legs) : row.legs ?? []; // legs live as JSON text in the DB
  } catch {
    legs = []; // corrupt JSON — treat as no legs instead of crashing the page
  }
  return {
    id: row.id, // database id
    betName: row.bet_name, // optional bet title
    bookmaker: row.bookmaker, // e.g. "bet365"
    betCategory: row.bet_category, // Single / Multi / SGM / Future
    eventDate: row.event_date, // ISO date
    kickoffTime: row.kickoff_time, // "HH:MM" or legacy free text
    stake: row.stake, // wagered amount
    fundingType: row.funding_type, // Cash / Bonus Bet / Matched
    totalOdds: row.total_odds, // combined decimal odds
    sport: row.sport ?? null, // sport/league tag
    closingOdds: row.closing_odds ?? null, // odds at kick-off (CLV tracking)
    status: row.status, // Pending / Won / Lost / Void / Cashed Out
    cashOutAmount: row.cash_out_amount, // payout if cashed out
    notes: row.notes, // free-text notes
    legs, // parsed leg array
    createdAt: row.created_at, // creation timestamp
  };
}

// Converts a raw `monthly_baselines` row into the MonthlyBaseline shape.
function rowToBaseline(row: any): MonthlyBaseline {
  return {
    month: row.month, // "YYYY-MM" primary key
    netAmount: row.net_amount, // the month's net figure
    label: row.label, // optional note
    includesCurrentBets: row.includes_current_bets ?? false, // flag: amount already includes tracked bets
  };
}

// Converts an app-shaped (partial) bet payload into snake_case DB columns,
// only including fields that are present so partial updates blank nothing.
function betToRow(bet: Partial<InsertBet>): Record<string, unknown> {
  const row: Record<string, unknown> = {}; // only assigned fields are written
  if (bet.betName !== undefined) row.bet_name = bet.betName;
  if (bet.bookmaker !== undefined) row.bookmaker = bet.bookmaker;
  if (bet.betCategory !== undefined) row.bet_category = bet.betCategory;
  if (bet.eventDate !== undefined) row.event_date = bet.eventDate;
  if (bet.kickoffTime !== undefined) row.kickoff_time = bet.kickoffTime;
  if (bet.stake !== undefined) row.stake = bet.stake;
  if (bet.fundingType !== undefined) row.funding_type = bet.fundingType;
  if (bet.totalOdds !== undefined) row.total_odds = bet.totalOdds;
  if (bet.sport !== undefined) row.sport = bet.sport;
  if (bet.closingOdds !== undefined) row.closing_odds = bet.closingOdds;
  if (bet.status !== undefined) row.status = bet.status;
  if (bet.cashOutAmount !== undefined) row.cash_out_amount = bet.cashOutAmount;
  if (bet.notes !== undefined) row.notes = bet.notes;
  if (bet.legs !== undefined) row.legs = JSON.stringify(bet.legs ?? []); // array -> JSON string
  return row;
}

// ── API functions (mirror server routes exactly) ──

// Fetch every bet that hasn't been deleted, newest event date (then id) first.
export async function getBets(): Promise<Bet[]> {
  const { data, error } = await supabase
    .from("bets") // the bets table
    .select("*") // all columns
    .is("deleted_at", null) // leave out Recently deleted
    .order("event_date", { ascending: false }) // newest events first
    .order("id", { ascending: false }); // tie-break by id
  if (error) throw error; // let React Query surface the failure
  return (data ?? []).map(rowToBet); // convert rows to Bet objects
}

// Create a bet from a raw payload; validates with the shared zod schema first.
export async function createBet(data: unknown): Promise<Bet> {
  const parsed = insertBetSchema.safeParse(data); // validate + type the payload
  if (!parsed.success) {
    throw new Error(fromError(parsed.error).toString()); // readable validation error
  }
  const row = {
    ...betToRow(parsed.data), // app fields -> snake_case columns
    legs: JSON.stringify(parsed.data.legs ?? []), // legs array -> JSON string
    created_at: new Date().toISOString(), // client stamps creation time
  };
  const { data: result, error } = await supabase.from("bets").insert(row).select().single(); // insert + return the row
  if (error) throw error;
  return rowToBet(result);
}

// Apply a partial update to a bet by id.
export async function updateBet(id: number, data: unknown): Promise<Bet> {
  const parsed = insertBetSchema.partial().safeParse(data); // every field optional
  if (!parsed.success) {
    throw new Error(fromError(parsed.error).toString()); // readable validation error
  }
  // The schema fills a missing `legs` with [] by default, which would wipe the
  // saved selections on a status-only update — so keep only the fields sent.
  const sent = new Set(Object.keys(data as object)); // fields the caller actually passed
  const changes = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => sent.has(k))); // drop schema defaults
  const row = betToRow(changes as Partial<InsertBet>); // only the fields being changed
  const { data: result, error } = await supabase
    .from("bets")
    .update(row) // the partial patch
    .eq("id", id) // target row
    .select()
    .maybeSingle(); // null when the id doesn't exist
  if (error) throw error;
  if (!result) throw new Error("Bet not found");
  return rowToBet(result);
}

// Moves a bet to Recently deleted (it can be restored); throws when the id doesn't exist.
export async function deleteBet(id: number): Promise<void> {
  const { data, error } = await supabase.from("bets").update({ deleted_at: new Date().toISOString() }).eq("id", id).select();
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Bet not found"); // nothing matched
}

// Lists Recently deleted bets, latest deletion first.
export async function getDeletedBets(): Promise<Bet[]> {
  const { data, error } = await supabase
    .from("bets")
    .select("*")
    .not("deleted_at", "is", null) // deleted ones only
    .order("deleted_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map(rowToBet);
}

// Brings a deleted bet back into the ledger.
export async function restoreBet(id: number): Promise<void> {
  const { data, error } = await supabase.from("bets").update({ deleted_at: null }).eq("id", id).select();
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Bet not found"); // removed for good elsewhere
}

// Permanently removes a bet, but only if it is already in Recently deleted.
export async function purgeBet(id: number): Promise<void> {
  const { data, error } = await supabase.from("bets").delete().eq("id", id).not("deleted_at", "is", null).select();
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Bet not found in Recently deleted");
}

// Fetch all monthly baselines ordered by month.
export async function getMonthlyBaselines(): Promise<MonthlyBaseline[]> {
  const { data, error } = await supabase.from("monthly_baselines").select("*").order("month");
  if (error) throw error;
  return (data ?? []).map(rowToBaseline);
}

// Insert or update a month's baseline (month is the primary key).
export async function upsertMonthlyBaseline(data: unknown): Promise<MonthlyBaseline> {
  const parsed = insertMonthlyBaselineSchema.safeParse(data); // validate payload
  if (!parsed.success) {
    throw new Error(fromError(parsed.error).toString()); // readable validation error
  }
  const { data: result, error } = await supabase
    .from("monthly_baselines")
    .upsert({
      month: parsed.data.month, // "YYYY-MM" key
      net_amount: parsed.data.netAmount, // the net figure
      label: parsed.data.label ?? null, // optional note
      includes_current_bets: parsed.data.includesCurrentBets ?? false, // checkbox flag
    })
    .select()
    .single();
  if (error) throw error;
  return rowToBaseline(result);
}

// Delete one month's baseline; throws when nothing was deleted.
export async function deleteMonthlyBaseline(month: string): Promise<void> {
  const { data, error } = await supabase
    .from("monthly_baselines")
    .delete()
    .eq("month", month) // month is the primary key
    .select();
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Monthly total not found");
}

// ── Bet-slip image imports ──
// Uploads a bet-slip screenshot to the 'bet-imports' storage bucket and records
// a pending row in 'bet_imports'. The slip is later read and entered into the
// ledger (bookmaker, legs, odds, stake) when processed in the app (Process queue) or a Computer session.

// Shape of one import queue row.
export interface BetImport {
  id: number; // database id
  createdAt: string; // when queued
  imagePath: string; // storage path ("none" for text-only imports)
  status: string; // "pending" | "processed"
  note: string | null; // processing outcome note
  bookmaker: string | null; // bookmaker chosen in the dialog
  textContent: string | null; // typed bet details, if any
}

// Queue a bet slip for import: upload the image (if any) + insert a pending row.
export async function uploadBetImport(
  opts: { file?: File; bookmaker?: string; text?: string },
): Promise<BetImport> {
  let path = "none"; // default: text-only import, no image
  if (opts.file) {
    // Build a unique storage path like "slip-1731823200000-a1b2c3.png".
    const ext = opts.file.name.includes(".") ? opts.file.name.split(".").pop() : "png";
    path = `slip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    // Upload into the public 'bet-imports' bucket.
    const { error: uploadError } = await supabase.storage
      .from("bet-imports")
      .upload(path, opts.file, { contentType: opts.file.type || "image/png", upsert: false });
    if (uploadError) throw uploadError;
  }
  // Record the queue entry (pending) with the bookmaker and any typed text.
  const { data, error } = await supabase
    .from("bet_imports")
    .insert({
      image_path: path, // storage path or "none"
      status: "pending", // awaiting processing
      bookmaker: opts.bookmaker ?? null, // user's dropdown choice
      text_content: opts.text?.trim() ? opts.text.trim() : null, // typed details
    })
    .select()
    .single();
  if (error) throw error;
  // Map the row to the BetImport shape.
  return {
    id: data.id,
    createdAt: data.created_at,
    imagePath: data.image_path,
    status: data.status,
    note: data.note,
    bookmaker: data.bookmaker,
    textContent: data.text_content,
  };
}

// Count of slips still waiting to be processed (shown on the Import button).
export async function getPendingImportCount(): Promise<number> {
  const { count, error } = await supabase
    .from("bet_imports")
    .select("id", { count: "exact", head: true }) // count only, no rows
    .eq("status", "pending"); // only unprocessed slips
  if (error) throw error;
  return count ?? 0;
}

// ── Import queue processing (runs in the browser, no paid API) ──

// Fetches every slip still waiting to be processed, oldest first.
export async function listPendingImports(): Promise<BetImport[]> {
  const { data, error } = await supabase
    .from("bet_imports")
    .select("*") // all columns
    .eq("status", "pending") // only unprocessed slips
    .order("created_at", { ascending: true }); // oldest first
  if (error) throw error;
  // Map each row to the BetImport shape.
  return (data ?? []).map((d) => ({
    id: d.id,
    createdAt: d.created_at,
    imagePath: d.image_path,
    status: d.status,
    note: d.note,
    bookmaker: d.bookmaker,
    textContent: d.text_content,
  }));
}

// Public URL of a queued slip image (bucket is public).
export function importImageUrl(path: string): string {
  return supabase.storage.from("bet-imports").getPublicUrl(path).data.publicUrl;
}

// Marks a queued slip as processed with a short outcome note.
export async function markImportProcessed(id: number, note: string): Promise<void> {
  const { error } = await supabase
    .from("bet_imports")
    .update({ status: "processed", note }) // flip status + record outcome
    .eq("id", id);
  if (error) throw error;
}

// ── Bonus bet tracker ──

// One bonus bet / free bet credit you hold (or held) with a bookmaker.
export interface BonusBet {
  id: number; // database id
  bookmaker: string; // which bookmaker issued it
  amount: number; // face value in dollars
  expiresOn: string | null; // ISO date it expires, if known
  status: string; // "unused" | "used"
  note: string | null; // where it came from
}

// Lists all bonus bets, soonest expiry first.
export async function listBonusBets(): Promise<BonusBet[]> {
  const { data, error } = await supabase.from("bonus_bets").select("*").order("expires_on", { ascending: true, nullsFirst: false });
  if (error) throw error;
  // Map snake_case rows to the BonusBet shape.
  return (data ?? []).map((d) => ({ id: d.id, bookmaker: d.bookmaker, amount: d.amount, expiresOn: d.expires_on, status: d.status, note: d.note }));
}

// Adds a new unused bonus bet.
export async function addBonusBet(b: { bookmaker: string; amount: number; expiresOn: string | null; note: string | null }): Promise<void> {
  const { error } = await supabase.from("bonus_bets").insert({ bookmaker: b.bookmaker, amount: b.amount, expires_on: b.expiresOn, note: b.note });
  if (error) throw error;
}

// Marks a bonus bet used (or unused again).
export async function setBonusBetStatus(id: number, status: "used" | "unused"): Promise<void> {
  const { error } = await supabase.from("bonus_bets").update({ status }).eq("id", id);
  if (error) throw error;
}

// Removes a bonus bet entry the user added.
export async function deleteBonusBet(id: number): Promise<void> {
  const { error } = await supabase.from("bonus_bets").delete().eq("id", id);
  if (error) throw error;
}
