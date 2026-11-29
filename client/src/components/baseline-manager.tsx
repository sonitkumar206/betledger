// ─────────────────────────────────────────────────────────────────────────────
// Baseline manager — dialog for entering historical monthly net-P&L figures
// (months before individual bets were logged). Baselines roll into monthly,
// yearly, and all-time totals, and the current month can optionally be flagged
// as "amount already includes logged bets" so nothing gets double-counted.
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from "react"; // local UI state
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"; // the main modal
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"; // delete confirmation
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"; // month/year dropdowns
import { Button } from "@/components/ui/button"; // save/delete/done buttons
import { Input } from "@/components/ui/input"; // amount field
import { Label } from "@/components/ui/label"; // field labels
import { Checkbox } from "@/components/ui/checkbox"; // includes-current-bets toggle
import type { MonthlyBaseline } from "@shared/schema"; // baseline type
import { useMutation, useQueryClient } from "@tanstack/react-query"; // server-state writes
import { apiRequest } from "@/lib/queryClient"; // Supabase-routed request helper
import { useToast } from "@/hooks/use-toast"; // notifications
import { formatCurrency, monthLabel } from "@/lib/bet-utils"; // display helpers
import { Plus, Trash2 } from "lucide-react"; // icons

interface BaselineManagerProps {
  open: boolean; // dialog visibility
  onOpenChange: (open: boolean) => void; // visibility setter
  baselines: MonthlyBaseline[]; // existing saved baselines
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function BaselineManager({ open, onOpenChange, baselines }: BaselineManagerProps) {
  const now = new Date(); // for defaulting the picker to the current month
  const currentMonth = now.toISOString().slice(0, 7); // "YYYY-MM" of today
  const [newMonth, setNewMonth] = useState(currentMonth); // month being entered
  const [newAmount, setNewAmount] = useState(""); // amount text input
  const [includesCurrentBets, setIncludesCurrentBets] = useState(false); // double-count flag
  const [deleteMonth, setDeleteMonth] = useState<string | null>(null); // month pending delete confirm
  const queryClient = useQueryClient(); // to invalidate cached baselines
  const { toast } = useToast(); // success/error notifications

  // The checkbox only makes sense for the current month — a past month's figure
  // can't include "current" bets, so it resets whenever a different month is picked.
  const isCurrentMonth = newMonth === currentMonth;

  // Saves (inserts or updates) the entered month's net amount.
  const saveMutation = useMutation({
    mutationFn: async (payload: {
      month: string; // "YYYY-MM"
      netAmount: number; // signed dollar figure
      label?: string | null; // optional note (unused by the UI)
      includesCurrentBets?: boolean; // double-count flag
    }) => apiRequest("POST", "/api/monthly-baselines", payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/monthly-baselines"] }); // refetch list
      toast({ title: "Monthly total saved" }); // confirm to the user
      setNewAmount(""); // clear for the next entry
      setIncludesCurrentBets(false); // reset the checkbox
    },
    onError: (err: Error) => {
      toast({ title: "Couldn't save", description: err.message, variant: "destructive" }); // show why
    },
  });

  // Deletes a saved baseline month.
  const deleteMutation = useMutation({
    mutationFn: async (month: string) =>
      apiRequest("DELETE", `/api/monthly-baselines/${month}`), // month is the key
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/monthly-baselines"] }); // refetch list
      toast({ title: "Monthly total deleted" }); // confirm to the user
      setDeleteMonth(null); // close the confirm dialog
    },
    onError: (err: Error) => {
      toast({ title: "Couldn't delete", description: err.message, variant: "destructive" }); // show why
    },
  });

  const sorted = [...baselines].sort((a, b) => (a.month < b.month ? -1 : 1)); // oldest first

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="dialog-baseline-manager">
        <DialogHeader>
          <DialogTitle className="text-lg">Historical monthly totals</DialogTitle>
          <DialogDescription>
            Net P&L for months before you started logging individual bets. These roll into your
            monthly, yearly, and all-time figures.
          </DialogDescription>
        </DialogHeader>

        {/* Saved baselines list, oldest first, with delete buttons. */}
        <div className="flex flex-col gap-1.5">
          {/* Empty state when no baselines exist yet. */}
          {sorted.length === 0 && (
            <span className="text-sm text-muted-foreground py-2" data-testid="text-no-baselines">
              No historical totals yet.
            </span>
          )}
          {/* One row per saved month. */}
          {sorted.map((b) => (
            <div
              key={b.month}
              className="flex items-center justify-between text-sm py-1.5 border-b border-border last:border-0"
              data-testid={`row-baseline-${b.month}`}
            >
              {/* Month name + "incl. logged bets" tag when flagged. */}
              <span className="flex items-center gap-2">
                {monthLabel(b.month)}
                {b.includesCurrentBets && (
                  <span
                    className="text-[10px] leading-none rounded-full border border-border bg-muted px-1.5 py-0.5 text-muted-foreground"
                    data-testid={`tag-baseline-includes-${b.month}`}
                    title="This amount already includes the bets logged for that month"
                  >
                    incl. logged bets
                  </span>
                )}
              </span>
              {/* Amount (green/red) + delete button. */}
              <div className="flex items-center gap-3">
                <span className={`tabular-nums font-medium ${b.netAmount >= 0 ? "text-[hsl(var(--chart-1))]" : "text-destructive"}`}>
                  {formatCurrency(b.netAmount)}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-muted-foreground hover:text-destructive"
                  onClick={() => setDeleteMonth(b.month)} // open confirm dialog
                  data-testid={`button-delete-baseline-${b.month}`}
                  aria-label={`Delete ${monthLabel(b.month)} total`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        {/* New-entry row: month + year dropdowns, amount field, save button. */}
        <div className="flex items-end gap-2 pt-2 border-t border-border">
          {/* Month dropdown (updates the MM part of newMonth). */}
          <div className="space-y-1.5 flex-1">
            <Label className="text-xs">Month</Label>
            <Select
              value={newMonth.slice(5, 7)} // current "MM"
              onValueChange={(m) => setNewMonth(`${newMonth.slice(0, 4)}-${m}`)} // swap month, keep year
            >
              <SelectTrigger data-testid="select-baseline-month" aria-label="Month">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MONTH_NAMES.map((name, i) => (
                  <SelectItem key={name} value={String(i + 1).padStart(2, "0")}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* Year dropdown — current year ±6 (updates the YYYY part). */}
          <div className="space-y-1.5 w-28">
            <Label className="text-xs">Year</Label>
            <Select
              value={newMonth.slice(0, 4)} // current "YYYY"
              onValueChange={(y) => setNewMonth(`${y}-${newMonth.slice(5, 7)}`)} // swap year, keep month
            >
              <SelectTrigger data-testid="select-baseline-year" aria-label="Year">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: 8 }, (_, i) => String(now.getFullYear() - 6 + i)).map((y) => (
                  <SelectItem key={y} value={y}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* Net amount input (negative for losses). */}
          <div className="space-y-1.5 flex-1">
            <Label htmlFor="newAmount" className="text-xs">Net amount ($)</Label>
            <Input
              id="newAmount"
              type="number"
              step="0.01" // cents allowed
              placeholder="-50 or 295"
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              data-testid="input-baseline-amount"
            />
          </div>
          {/* Save button — plus icon; only for the current month can the
              includes-current-bets flag be passed (it's forced off otherwise). */}
          <Button
            size="icon"
            onClick={() =>
              saveMutation.mutate({
                month: newMonth,
                netAmount: parseFloat(newAmount) || 0, // unparseable -> 0
                includesCurrentBets: isCurrentMonth ? includesCurrentBets : false,
              })
            }
            disabled={!newMonth || newAmount === "" || saveMutation.isPending} // need a month + amount
            data-testid="button-save-baseline"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>

        {/* Double-count warning checkbox — only shown for the current month. */}
        {isCurrentMonth && (
          <label
            className="flex items-start gap-2 pt-1 text-sm leading-snug cursor-pointer select-none"
            data-testid="container-includes-current-bets"
          >
            <Checkbox
              checked={includesCurrentBets}
              onCheckedChange={(v) => setIncludesCurrentBets(v === true)}
              className="mt-0.5"
              data-testid="checkbox-includes-current-bets"
              aria-label="Amount includes bets already logged this month"
            />
            <span className="space-y-0.5">
              <span className="block">
                Amount includes bets already logged this month
              </span>
              <span className="block text-xs text-muted-foreground">
                Tick this if the amount you entered already accounts for the bets tracked in
                the ledger — they won't be counted again in your totals.
              </span>
            </span>
          </label>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} data-testid="button-close-baseline-manager">
            Done
          </Button>
        </DialogFooter>
      </DialogContent>

      {/* Delete confirmation — prevents accidental loss of a saved month. */}
      <AlertDialog open={deleteMonth !== null} onOpenChange={(o) => !o && setDeleteMonth(null)}>
        <AlertDialogContent data-testid="dialog-confirm-delete-baseline">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {deleteMonth ? monthLabel(deleteMonth) : ""} total?
            </AlertDialogTitle>
            <AlertDialogDescription>This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-baseline">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMonth !== null && deleteMutation.mutate(deleteMonth)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-baseline"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
