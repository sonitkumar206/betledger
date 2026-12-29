// ─────────────────────────────────────────────────────────────────────────────
// CSV import dialog — pick a CSV file, review/edit the parsed bets, save.
// ─────────────────────────────────────────────────────────────────────────────

import { useMemo, useState } from "react"; // state + memo
import { useQuery, useQueryClient } from "@tanstack/react-query"; // existing bets + refresh
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"; // modal
import { Button } from "@/components/ui/button"; // actions
import { EditablePreview } from "@/components/editable-preview"; // review list
import { DEFAULT_BOOKMAKERS } from "@shared/schema"; // fallback bookmaker
import type { Bet, InsertBet } from "@shared/schema"; // types
import { createBet } from "@/lib/api"; // save
import { parseCsvBets } from "@/lib/csv-import"; // CSV -> bets
import { useToast } from "@/hooks/use-toast"; // notifications

export function CsvImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [csv, setCsv] = useState(""); // raw file text
  const [final, setFinal] = useState<InsertBet[]>([]); // edited, non-skipped bets
  const [saving, setSaving] = useState(false); // save in progress
  const { data: existing = [] } = useQuery<Bet[]>({ queryKey: ["/api/bets"] }); // duplicate detection
  const queryClient = useQueryClient(); // refresh after save
  const { toast } = useToast(); // notifications
  const parsed = useMemo(() => parseCsvBets(csv, DEFAULT_BOOKMAKERS[0]), [csv]); // parse on load
  const blocking = final.some((b) => b.stake <= 0 || b.legs.length === 0); // unusable rows

  // Saves every kept bet.
  async function saveAll() {
    setSaving(true);
    let n = 0;
    try {
      for (const b of final) { await createBet(b); n++; }
      toast({ title: `${n} bets imported` });
      setCsv(""); onOpenChange(false);
    } catch (err) {
      toast({ title: `Stopped after ${n} of ${final.length}`, description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] }); setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto" data-testid="dialog-csv-import">
        <DialogHeader>
          <DialogTitle className="text-lg">Import bets from CSV</DialogTitle>
          <DialogDescription>Columns recognised: date, bookmaker, stake, odds, selection (use | between legs), status/result, funding, sport.</DialogDescription>
        </DialogHeader>
        <input className="w-full min-w-0 text-sm" /* stay inside the dialog on phones */ type="file" accept=".csv,text/csv" data-testid="input-csv-file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} />
        <EditablePreview parsed={parsed} existing={existing} onBets={setFinal} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={saveAll} disabled={saving || final.length === 0 || blocking} data-testid="button-save-csv">{saving ? "Saving..." : `Import ${final.length || ""} bets`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
