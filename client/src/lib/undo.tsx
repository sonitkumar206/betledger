// ─────────────────────────────────────────────────────────────────────────────
// Undo — shows a confirmation toast with an Undo button for ten seconds.
// The caller supplies what "undo" means; this handles the button, the refresh
// and the success/failure messages.
// ─────────────────────────────────────────────────────────────────────────────

import { ToastAction } from "@/components/ui/toast"; // button inside a toast
import { toast } from "@/hooks/use-toast"; // notifications
import { updateBet } from "@/lib/api"; // writes the old values back
import { queryClient } from "@/lib/queryClient"; // shared cache
import type { Bet } from "@shared/schema"; // bet type

const UNDO_MS = 10_000; // how long the Undo button stays up

// Shows `title` with an Undo button that runs `undo` and refreshes the bets.
export function toastWithUndo(title: string, undo: () => Promise<unknown>) {
  let used = false; // guards against a double tap
  toast({
    title,
    duration: UNDO_MS,
    action: (
      <ToastAction
        altText="Undo"
        data-testid="button-undo"
        onClick={async () => {
          if (used) return; // already undoing
          used = true;
          try {
            await undo(); // put things back
            toast({ title: "Undone" });
          } catch (err) {
            toast({ title: "Couldn't undo", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
          } finally {
            queryClient.invalidateQueries({ queryKey: ["/api/bets"] }); // refresh table + totals
            queryClient.invalidateQueries({ queryKey: ["deleted-bets"] }); // refresh Recently deleted
          }
        }}
      >
        Undo
      </ToastAction>
    ),
  });
}

// Puts back the result (status + cash-out amount) each bet had before settling.
export function restoreResults(before: Bet[]) {
  return Promise.all(before.map((b) => updateBet(b.id, { status: b.status, cashOutAmount: b.cashOutAmount })));
}

// Puts back every editable field of a bet after an edit.
export function restoreBetFields(before: Bet) {
  const { id, createdAt: _createdAt, ...fields } = before; // drop database-managed fields
  return updateBet(id, fields);
}
