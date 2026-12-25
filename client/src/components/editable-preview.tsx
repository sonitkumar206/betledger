// ─────────────────────────────────────────────────────────────────────────────
// Editable preview — shows parsed bets before saving. Stake, total odds,
// date and sport can be corrected inline, duplicates of existing bets are flagged (and skipped by
// default), and any bet can be skipped. Reports the final list via onBets.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useState } from "react"; // local edits + sync to parent
import { Input } from "@/components/ui/input"; // number inputs
import type { Bet, InsertBet } from "@shared/schema"; // bet types
import type { ParsedBet } from "@/lib/bulk-parse"; // parser output
import { findDuplicate } from "@/lib/bet-extras"; // duplicate detection

// Per-bet user edits layered on top of what the parser produced.
interface Edit { stake: string; odds: string; date: string; sport: string; skip: boolean }

export function EditablePreview({ parsed, existing, onBets }: { parsed: ParsedBet[]; existing: Bet[]; onBets: (bets: InsertBet[]) => void }) {
  const [edits, setEdits] = useState<Edit[]>([]); // one entry per parsed bet

  // Reset edits whenever the parsed list changes (new text typed / OCR run).
  useEffect(() => {
    setEdits(
      parsed.map((p) => ({
        stake: String(p.bet.stake || ""), // editable stake text
        odds: p.bet.totalOdds != null ? String(p.bet.totalOdds) : "", // editable total odds
        date: p.bet.eventDate, // editable event date (YYYY-MM-DD)
        sport: p.bet.sport ?? "", // detected sport, blank when unsure
        skip: findDuplicate(p.bet, existing) !== null, // duplicates start skipped
      })),
    );
  }, [parsed, existing]);

  // Applies edits to produce the final, non-skipped bets and tells the parent.
  useEffect(() => {
    const final: InsertBet[] = [];
    parsed.forEach((p, i) => {
      const e = edits[i];
      if (!e || e.skip) return; // skipped (or edits not ready yet)
      final.push({ ...p.bet, stake: parseFloat(e.stake) || 0, totalOdds: e.odds ? parseFloat(e.odds) : null, eventDate: e.date || p.bet.eventDate, sport: e.sport.trim() || null });
    });
    onBets(final);
  }, [edits, parsed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Updates one field of one bet's edit.
  const set = (i: number, patch: Partial<Edit>) => setEdits((es) => es.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  if (parsed.length === 0) return null; // nothing to show
  return (
    <div className="flex flex-col gap-2" data-testid="bulk-preview">
      <span className="text-xs text-muted-foreground">{parsed.length} bet{parsed.length === 1 ? "" : "s"} detected — edit any detail before adding</span>
      {parsed.map((p, i) => {
        const e = edits[i];
        if (!e) return null;
        const dup = findDuplicate(p.bet, existing); // matching existing bet, if any
        return (
          <div key={i} className={`rounded-md border border-card-border p-2.5 text-sm ${e.skip ? "opacity-60" : "bg-muted/30"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{p.bet.bookmaker} · {p.bet.betCategory} · {p.bet.fundingType}</span>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="flex items-center gap-1">Stake $<Input className="h-7 w-20" type="number" step="0.01" value={e.stake} onChange={(ev) => set(i, { stake: ev.target.value })} data-testid={`input-preview-stake-${i}`} /></label>
                <label className="flex items-center gap-1">Odds<Input className="h-7 w-20" type="number" step="0.01" value={e.odds} onChange={(ev) => set(i, { odds: ev.target.value })} data-testid={`input-preview-odds-${i}`} /></label>
                <label className="flex items-center gap-1">Date<Input className="h-7 w-36" type="date" value={e.date} onChange={(ev) => set(i, { date: ev.target.value })} data-testid={`input-preview-date-${i}`} /></label>
                <label className="flex items-center gap-1">Sport<Input className="h-7 w-20" value={e.sport} placeholder="none" onChange={(ev) => set(i, { sport: ev.target.value })} data-testid={`input-preview-sport-${i}`} /></label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={e.skip} onChange={(ev) => set(i, { skip: ev.target.checked })} />Skip</label>
              </div>
            </div>
            <ul className="mt-1 text-xs text-muted-foreground">
              {p.bet.legs.map((l, j) => <li key={j}>{l.condition || "—"}{l.odds ? ` @ ${l.odds.toFixed(2)}` : ""}</li>)}
            </ul>
            {dup && <p className="mt-1 text-xs text-destructive">Looks like a duplicate of bet #{dup.id} — skipped unless you untick Skip.</p>}
            {p.warnings.length > 0 && <p className="mt-1 text-xs text-destructive">{p.warnings.join(" · ")}</p>}
          </div>
        );
      })}
    </div>
  );
}
