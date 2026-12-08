// ─────────────────────────────────────────────────────────────────────────────
// Shared domain schema — the single source of truth for what a "bet" is.
// Used by BOTH the browser client and the Node server, so every field name,
// enum list, and validation rule lives here once.
// ─────────────────────────────────────────────────────────────────────────────

import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core"; // table builders (client is Supabase/Postgres; drizzle types here are only used for typing + zod generation)
import { createInsertSchema } from "drizzle-zod"; // turns a drizzle table def into a zod validation schema
import { z } from "zod"; // runtime validation

// The bookmakers offered in the import/upload dropdown, in display order.
export const DEFAULT_BOOKMAKERS = ["bet365", "Sportsbet", "TAB", "Ladbrokes"] as const;

// How a bet was funded — changes the payout maths (see bet-utils.ts).
export const FUNDING_TYPES = ["Cash", "Bonus Bet / Free Bet", "Matched Bet / Promotion"] as const;

// Funding types where the stake itself is NOT paid out on a win (only the
// winnings are) — mirrors how bookmakers actually settle free bets / bet
// credits ("stake not returned"). Bet Credits and Bonus Bets are treated as
// the same thing.
export const STAKE_NOT_RETURNED_FUNDING_TYPES: readonly string[] = ["Bonus Bet / Free Bet"];

// The bet categories available in the Add/Edit bet form.
export const BET_CATEGORIES = ["Single", "Multi / Parlay", "Same Game Multi (SGM)", "Future / Outright"] as const;

// The lifecycle states a bet can be in.
export const BET_STATUSES = ["Pending", "Won", "Lost", "Void / Cancelled", "Cashed Out"] as const;

// A single leg within a Multi / SGM, or the sole implicit leg of a Single/Future bet.
// `condition` is free text the user types (e.g. "Chelsea - Top 4",
// "Brisbane Lions to Win") — no dropdowns, no fixed vocabulary.
export interface BetLeg {
  condition: string; // what has to happen for this leg to win
  odds: number | null; // decimal odds for this leg, e.g. 1.85 (null = unknown/not entered)
}

// Zod schema for a single leg — used inside the bet insert schema below.
export const legSchema = z.object({
  condition: z.string(), // free text
  odds: z.number().nullable(), // decimal odds or null
});

// The `bets` table — one row per bet slip (Single, Multi/Parlay, SGM, or Future).
export const bets = sqliteTable("bets", {
  id: integer("id").primaryKey({ autoIncrement: true }), // database-assigned id
  betName: text("bet_name"), // optional user-entered name/title, shown above the legs
  bookmaker: text("bookmaker").notNull(), // free text — dropdown + custom on the frontend
  betCategory: text("bet_category").notNull(), // one of BET_CATEGORIES
  eventDate: text("event_date").notNull(), // ISO date, e.g. 2026-08-07 — used for period rollups
  kickoffTime: text("kickoff_time"), // free text, e.g. "2:00pm" or canonical "HH:MM"
  stake: real("stake").notNull(), // how much was wagered
  fundingType: text("funding_type").notNull(), // one of FUNDING_TYPES
  totalOdds: real("total_odds"), // combined decimal odds — product of legs for multis, editable
  sport: text("sport"), // optional sport/league tag, e.g. NRL, AFL, UFC, EPL
  closingOdds: real("closing_odds"), // optional odds at kick-off, used for closing-line value (CLV)
  status: text("status").notNull().default("Pending"), // one of BET_STATUSES
  cashOutAmount: real("cash_out_amount"), // payout received, set when status = Cashed Out
  notes: text("notes"), // free-text notes (import provenance, leg status, etc.)
  legs: text("legs").notNull().default("[]"), // JSON-encoded array of BetLeg
  createdAt: text("created_at").notNull(), // when the row was created (ISO timestamp)
});

// Validation schema for creating/updating a bet. Omits server-managed fields
// (id, createdAt) and tightens the free-text enums to the fixed lists above.
export const insertBetSchema = createInsertSchema(bets)
  .omit({ id: true, createdAt: true }) // assigned by the database, never by the client
  .extend({
    betCategory: z.enum(BET_CATEGORIES), // must be a known category
    fundingType: z.enum(FUNDING_TYPES), // must be a known funding type
    status: z.enum(BET_STATUSES), // must be a known status
    legs: z.array(legSchema).default([]), // parse legs as an array of BetLeg (default: none)
  });

export type InsertBet = z.infer<typeof insertBetSchema>; // payload shape for create/update
export type BetRow = typeof bets.$inferSelect; // raw database row shape (legs still a JSON string)
export type Bet = Omit<BetRow, "legs"> & { legs: BetLeg[] }; // app-facing Bet — legs parsed into objects

// Historical monthly net P&L for months before individual bet-level tracking
// began — a flat figure per month (e.g. "2026-05" -> -50) that rolls into the
// monthly/yearly/all-time totals alongside tracked bets.
export const monthlyBaselines = sqliteTable("monthly_baselines", {
  month: text("month").primaryKey(), // "YYYY-MM" — one row per month
  netAmount: real("net_amount").notNull(), // the month's net profit/loss figure
  label: text("label"), // optional note/label for the entry
  // True when the entered amount already accounts for the bets logged in the
  // app for that month (e.g. a current-month figure taken from the bookmaker
  // account that already reflects those bets) — those bets' P&L is then
  // excluded from rollups so nothing is counted twice.
  includesCurrentBets: integer("includes_current_bets", { mode: "boolean" })
    .notNull()
    .default(false),
});

// Validation schema for saving/upserting a monthly baseline.
export const insertMonthlyBaselineSchema = createInsertSchema(monthlyBaselines);
export type InsertMonthlyBaseline = z.infer<typeof insertMonthlyBaselineSchema>; // upsert payload shape
export type MonthlyBaseline = typeof monthlyBaselines.$inferSelect; // full row incl. includesCurrentBets
