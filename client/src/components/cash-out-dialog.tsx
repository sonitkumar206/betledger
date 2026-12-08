// ─────────────────────────────────────────────────────────────────────────────
// Cash-out dialog — enter a payout for each selected bet, then mark them all
// Cashed Out in one go (used by the bulk settle bar).
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useState } from "react"; // amounts state
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"; // modal
import { Button } from "@/components/ui/button"; // actions
import { Input } from "@/components/ui/input"; // amount fields
import type { Bet } from "@shared/schema"; // bet type
import { betTitle, formatCurrency } from "@/lib/bet-utils"; // display helpers

export function CashOutDialog({ bets, open, onOpenChange, onSave }: { bets: Bet[]; open: boolean; onOpenChange: (o: boolean) => void; onSave: (amounts: Record<number, number>) => Promise<void> }) {
  const [amounts, setAmounts] = useState<Record<number, string>>({}); // bet id -> payout text
  const [saving, setSaving] = useState(false); // save in progress
  useEffect(() => { if (open) setAmounts({}); }, [open]); // clear on open
  const ready = bets.length > 0 && bets.every((b) => parseFloat(amounts[b.id]) >= 0); // every bet has a payout

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto" data-testid="dialog-cash-out">
        <DialogHeader>
          <DialogTitle className="text-lg">Cash out {bets.length} bet{bets.length === 1 ? "" : "s"}</DialogTitle>
          <DialogDescription>Enter the payout you received for each bet.</DialogDescription>
        </DialogHeader>
        {bets.map((b) => (
          <div key={b.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate">{betTitle(b)} <span className="text-muted-foreground">(stake {formatCurrency(b.stake)})</span></span>
            <Input className="w-24" type="number" step="0.01" min="0" placeholder="Payout" value={amounts[b.id] ?? ""} onChange={(e) => setAmounts((a) => ({ ...a, [b.id]: e.target.value }))} data-testid={`input-cashout-${b.id}`} />
          </div>
        ))}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!ready || saving} data-testid="button-save-cashout"
            onClick={async () => { setSaving(true); try { await onSave(Object.fromEntries(bets.map((b) => [b.id, parseFloat(amounts[b.id])]))); onOpenChange(false); } finally { setSaving(false); } }}>
            {saving ? "Saving..." : "Mark cashed out"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
