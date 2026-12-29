// ─────────────────────────────────────────────────────────────────────────────
// Recently deleted dialog — lists bets that were deleted, with Restore and a
// two-tap "Delete forever". Deleted bets stay here until removed for good.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useState } from "react"; // confirm + busy state
import { useQuery, useQueryClient } from "@tanstack/react-query"; // list + refresh
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"; // modal
import { Button } from "@/components/ui/button"; // actions
import { getDeletedBets, purgeBet, restoreBet } from "@/lib/api"; // data access
import { betTitle, formatCurrency } from "@/lib/bet-utils"; // display helpers
import { useToast } from "@/hooks/use-toast"; // notifications

export function DeletedBetsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const queryClient = useQueryClient(); // cache access
  const { toast } = useToast(); // notifications
  const [confirmId, setConfirmId] = useState<number | null>(null); // bet awaiting the second tap
  const [busy, setBusy] = useState(false); // a write is running
  const { data: deleted = [], isLoading, isError } = useQuery({ queryKey: ["deleted-bets"], queryFn: getDeletedBets, enabled: open, staleTime: 0 }); // reload on open
  useEffect(() => { if (open) setConfirmId(null); }, [open]); // reset the confirm step

  // Runs one action, reports the outcome, then refreshes both lists.
  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    try {
      await action();
      toast({ title: done });
    } catch (err) {
      toast({ title: "Action failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setBusy(false);
      setConfirmId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] }); // table + totals
      queryClient.invalidateQueries({ queryKey: ["deleted-bets"] }); // this list
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto" data-testid="dialog-deleted-bets">
        <DialogHeader>
          <DialogTitle className="text-lg">Recently deleted</DialogTitle>
          <DialogDescription>These bets don't count towards your totals. Restore one, or delete it forever.</DialogDescription>
        </DialogHeader>
        {isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
        {isError && <p className="text-sm text-destructive">Couldn't load deleted bets.</p>}
        {!isLoading && !isError && deleted.length === 0 && <p className="text-sm text-muted-foreground" data-testid="text-no-deleted">Nothing here.</p>}
        {deleted.map((b) => (
          <div key={b.id} className="flex flex-col gap-2 rounded-md border border-card-border p-3 text-sm" data-testid={`deleted-bet-${b.id}`}>
            <div className="min-w-0">
              <p className="font-medium wrap-break-word">{betTitle(b)}</p>
              <p className="text-xs text-muted-foreground">{b.bookmaker} · {b.eventDate} · {formatCurrency(b.stake)} · {b.status}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(() => restoreBet(b.id), "Bet restored")} data-testid={`button-restore-${b.id}`}>Restore</Button>
              {/* First tap asks, second tap removes permanently. */}
              {confirmId === b.id ? (
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => run(() => purgeBet(b.id), "Bet deleted forever")} data-testid={`button-purge-confirm-${b.id}`}>Tap again to confirm</Button>
              ) : (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmId(b.id)} data-testid={`button-purge-${b.id}`}>Delete forever</Button>
              )}
            </div>
          </div>
        ))}
      </DialogContent>
    </Dialog>
  );
}
