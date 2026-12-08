// ─────────────────────────────────────────────────────────────────────────────
// Bonus bet tracker — log bonus bets / free bets you hold, see what is unused
// and what expires soon. Stored in the Supabase `bonus_bets` table.
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from "react"; // form state
import { useQuery, useQueryClient } from "@tanstack/react-query"; // data + refresh
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"; // modal
import { Button } from "@/components/ui/button"; // actions
import { Input } from "@/components/ui/input"; // fields
import { DEFAULT_BOOKMAKERS } from "@shared/schema"; // bookmaker list
import { addBonusBet, deleteBonusBet, listBonusBets, setBonusBetStatus, type BonusBet } from "@/lib/api"; // data access
import { formatCurrency } from "@/lib/bet-utils"; // money
import { useToast } from "@/hooks/use-toast"; // notifications

// Whole days from today until an ISO date (negative = already expired).
export function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  return Math.ceil((new Date(iso + "T23:59:59").getTime() - Date.now()) / 86400000);
}

export function BonusTrackerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data: items = [] } = useQuery<BonusBet[]>({ queryKey: ["/api/bonus-bets"], queryFn: listBonusBets }); // all bonus bets
  const [bookmaker, setBookmaker] = useState<string>(DEFAULT_BOOKMAKERS[1]); // new entry bookmaker
  const [amount, setAmount] = useState(""); // new entry amount
  const [expires, setExpires] = useState(""); // new entry expiry
  const [note, setNote] = useState(""); // new entry note
  const queryClient = useQueryClient(); // refresh after changes
  const { toast } = useToast(); // notifications
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["/api/bonus-bets"] }); // reload the list

  // Runs a mutation and reports failures.
  async function run(fn: () => Promise<void>) {
    try { await fn(); refresh(); } catch (e) { toast({ title: "Failed", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); }
  }

  const unused = items.filter((i) => i.status === "unused"); // still available
  const unusedTotal = unused.reduce((s, i) => s + i.amount, 0); // dollars available

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[88vh] overflow-y-auto" data-testid="dialog-bonus-tracker">
        <DialogHeader>
          <DialogTitle className="text-lg">Bonus bets</DialogTitle>
          <DialogDescription>{unused.length} unused worth {formatCurrency(unusedTotal)}. Add credits you receive and mark them used.</DialogDescription>
        </DialogHeader>
        {/* Add form. */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 items-end">
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={bookmaker} onChange={(e) => setBookmaker(e.target.value)}>
            {DEFAULT_BOOKMAKERS.map((b) => <option key={b}>{b}</option>)}
          </select>
          <Input type="number" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="input-bonus-amount" />
          <Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} title="Expiry date" data-testid="input-bonus-expiry" />
          <Input placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button disabled={!(parseFloat(amount) > 0)} data-testid="button-add-bonus"
            onClick={() => run(async () => { await addBonusBet({ bookmaker, amount: parseFloat(amount), expiresOn: expires || null, note: note || null }); setAmount(""); setExpires(""); setNote(""); })}>Add</Button>
        </div>
        {/* List. */}
        <div className="flex flex-col gap-2">
          {items.length === 0 && <p className="text-sm text-muted-foreground">No bonus bets logged yet.</p>}
          {items.map((i) => {
            const d = daysUntil(i.expiresOn); // days left
            const soon = i.status === "unused" && d !== null && d <= 3; // expiring within 3 days (or expired)
            return (
              <div key={i.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm ${soon ? "border-destructive" : "border-card-border"} ${i.status === "used" ? "opacity-60" : ""}`}>
                <span>{i.bookmaker} · {formatCurrency(i.amount)}{i.note ? ` · ${i.note}` : ""}</span>
                <span className={soon ? "text-destructive text-xs" : "text-xs text-muted-foreground"}>
                  {i.status === "used" ? "used" : i.expiresOn ? (d! < 0 ? "expired" : `${d}d left (${i.expiresOn})`) : "no expiry"}
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => run(() => setBonusBetStatus(i.id, i.status === "used" ? "unused" : "used"))}>{i.status === "used" ? "Undo" : "Mark used"}</Button>
                  <Button size="sm" variant="ghost" onClick={() => run(() => deleteBonusBet(i.id))}>Remove</Button>
                </span>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
