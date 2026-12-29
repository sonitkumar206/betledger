// ─────────────────────────────────────────────────────────────────────────────
// Bulk add dialog — paste many bets as text, review the parsed preview, and
// save them all at once. Parsing is local (see lib/bulk-parse.ts).
// ─────────────────────────────────────────────────────────────────────────────

import { useMemo, useState } from "react"; // local state + memoised parsing
import { useQueryClient } from "@tanstack/react-query"; // refresh the bet list afterwards
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"; // modal shell
import { Button } from "@/components/ui/button"; // actions
import { Label } from "@/components/ui/label"; // field labels
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"; // default bookmaker
import { DEFAULT_BOOKMAKERS } from "@shared/schema"; // bookmaker list
import { createBet } from "@/lib/api"; // saves one bet to Supabase
import { parseBulkBets } from "@/lib/bulk-parse"; // text -> bets
import { EditablePreview } from "@/components/editable-preview"; // editable parsed list
import type { Bet, InsertBet } from "@shared/schema"; // bet types
import { useQuery } from "@tanstack/react-query"; // existing bets for duplicate checks
import { useToast } from "@/hooks/use-toast"; // notifications

const EXAMPLE = `Penrith to win @ 1.85
Cleary anytime tryscorer @ 2.10
$20 Sportsbet 6/12

Chelsea to win @ 1.70
$10 bonus bet

Fighter A to win @ 1.5
Fighter B to win @ 1.9
$5 bet365 +35% boost`; // placeholder showing the format

export function BulkAddDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [text, setText] = useState(""); // pasted text
  const [bookmaker, setBookmaker] = useState<string>(DEFAULT_BOOKMAKERS[0]); // used when a bet names none
  const [saving, setSaving] = useState(false); // save in progress
  const queryClient = useQueryClient(); // cache access
  const { toast } = useToast(); // notifications

  const parsed = useMemo(() => parseBulkBets(text, bookmaker), [text, bookmaker]); // live preview
  const { data: existing = [] } = useQuery<Bet[]>({ queryKey: ["/api/bets"] }); // for duplicate detection
  const [final, setFinal] = useState<InsertBet[]>([]); // edited, non-skipped bets to save
  const blocking = final.some((b) => b.stake <= 0 || b.legs.every((l) => !l.condition)); // can't save unusable bets

  // Saves every parsed bet one by one, then refreshes the list.
  async function saveAll() {
    setSaving(true);
    let saved = 0;
    try {
      for (const b of final) {
        await createBet(b); // insert into Supabase
        saved++;
      }
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] }); // refresh table + KPIs
      toast({ title: `${saved} bet${saved === 1 ? "" : "s"} added` });
      setText(""); // reset for next time
      onOpenChange(false);
    } catch (err) {
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] }); // show any that did save
      toast({ title: `Stopped after ${saved} of ${final.length}`, description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto" data-testid="dialog-bulk-add">
        <DialogHeader>
          <DialogTitle className="text-lg">Bulk add bets from text</DialogTitle>
          <DialogDescription>
            Paste several bets. Separate bets with a blank line; put one selection per line with its odds after @.
            Add $stake, bookmaker, date (d/m), "bonus bet" or "+35% boost" anywhere in a bet.
          </DialogDescription>
        </DialogHeader>
        {/* Default bookmaker for bets that don't name one. */}
        <div className="space-y-1.5 max-w-xs">
          <Label className="text-xs">Default bookmaker</Label>
          <Select value={bookmaker} onValueChange={setBookmaker}>
            <SelectTrigger data-testid="select-bulk-bookmaker"><SelectValue /></SelectTrigger>
            <SelectContent>
              {DEFAULT_BOOKMAKERS.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {/* Paste area. */}
        <textarea
          className="min-h-40 w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono shadow-xs placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          placeholder={EXAMPLE}
          value={text}
          onChange={(e) => setText(e.target.value)}
          data-testid="input-bulk-text"
        />
        {/* Editable preview with duplicate flags. */}
        <EditablePreview parsed={parsed} existing={existing} onBets={setFinal} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={saveAll} disabled={saving || final.length === 0 || blocking} data-testid="button-save-bulk">
            {saving ? "Saving..." : `Add ${final.length || ""} bet${final.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
