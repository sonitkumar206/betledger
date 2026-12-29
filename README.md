# Bet Ledger

Multi-bookmaker bet tracker: KPIs, P&L by period/bookmaker, historic monthly totals,
slip import queue, and Excel/PDF export. React 19 + Vite 8 + Tailwind 4 + shadcn/ui frontend
talking directly to Supabase (no custom server).

## Features
- Add bets manually, in bulk from pasted text, or from a CSV file (previews are editable; duplicates are flagged).
- Slip import queue with a "Process queue" button (text parsed locally, screenshots read with in-browser OCR).
- Bulk settle, bonus bet tracker, exposure warning, category/funding stats, closing-line value.
- Undo for settling, cash-outs, edits and deletes, plus a Recently deleted list (soft delete via `bets.deleted_at`).
- No paid models or external APIs; all data lives in Supabase.

## Run
    npm install
    npm run dev      # local dev server
    npm run build    # static site in dist/public
    npm run check    # type-check

## Deploy
- Static host: publish `dist/public`.
- Vercel: `vercel.json` serves `dist/public`; `api/auth.ts` is an optional password gate for
  *.vercel.app hosts — set the `SITE_PASSWORD` environment variable in Vercel.

## Data
Supabase tables: `bets`, `monthly_baselines`, `bet_imports`, `bonus_bets`. The Supabase URL and anon key are
in `client/src/lib/supabase-client.ts` (the anon key is public by design; access is governed by RLS).
