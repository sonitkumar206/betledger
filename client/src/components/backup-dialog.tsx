// ─────────────────────────────────────────────────────────────────────────────
// Backup dialog — download a full backup, or restore from one (add-only).
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from "react"; // busy flag
import { useQueryClient } from "@tanstack/react-query"; // refresh after restore
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"; // modal
import { Button } from "@/components/ui/button"; // actions
import { downloadBackup, restoreBackup } from "@/lib/backup"; // logic
import { useToast } from "@/hooks/use-toast"; // notifications

export function BackupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [busy, setBusy] = useState(false); // work in progress
  const queryClient = useQueryClient(); // cache access
  const { toast } = useToast(); // notifications

  // Runs a task with error reporting.
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try { await fn(); } catch (e) { toast({ title: "Failed", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); }
    finally { setBusy(false); queryClient.invalidateQueries(); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="dialog-backup">
        <DialogHeader>
          <DialogTitle className="text-lg">Backup and restore</DialogTitle>
          <DialogDescription>Download all bets, monthly totals and bonus bets as one file. Restoring only adds missing items; it never deletes anything.</DialogDescription>
        </DialogHeader>
        <Button disabled={busy} data-testid="button-backup-download" onClick={() => run(async () => { const r = await downloadBackup(); toast({ title: `Backup downloaded (${r.bets} bets)` }); })}>Download backup</Button>
        <label className="text-sm flex flex-col gap-1">Restore from a backup file
          <input type="file" accept="application/json,.json" disabled={busy} data-testid="input-backup-file"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) run(async () => { const r = await restoreBackup(await f.text()); toast({ title: "Restore complete", description: `${r.bets} bets added, ${r.skipped} already present, ${r.baselines} monthly totals, ${r.bonus} bonus bets.` }); }); }} />
        </label>
      </DialogContent>
    </Dialog>
  );
}
