// ─────────────────────────────────────────────────────────────────────────────
// Dashboard — the app's single page. Sections:
//   1. Header (logo, dark-mode toggle, baselines, slip import, add bet)
//   2. All-time KPI strip (net P&L, staked, ROI, win rate, pending, at stake)
//   3. P&L by period (week/month/year bar chart + table, baselines merged in)
//   4. P&L by bookmaker (chart + table)
//   5. Filter/sort row (bookmaker, status, sort, date range, download)
//   6. Bet table (edit/clone/delete per row) + dialogs (form, baselines,
//      import, download, delete confirm)
// ─────────────────────────────────────────────────────────────────────────────

import { useMemo, useState } from "react"; // memoised derivations + UI state
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"; // server state
import type { Bet, MonthlyBaseline } from "@shared/schema"; // domain types
import { DEFAULT_BOOKMAKERS } from "@shared/schema"; // import dialog bookmaker list
import { Button } from "@/components/ui/button"; // buttons everywhere
import { Badge } from "@/components/ui/badge"; // bookmaker/status chips
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; // section cards
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"; // week/month/year tabs
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"; // filter dropdowns
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"; // data tables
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"; // import + download dialogs
import { Label } from "@/components/ui/label"; // field labels
import { Logo } from "@/components/logo"; // header logo
import { KpiCard } from "@/components/kpi-card"; // KPI tiles
import { BetFormDialog } from "@/components/bet-form-dialog"; // add/edit/clone bet
import { BaselineManager } from "@/components/baseline-manager"; // historic monthly totals
import { BulkAddDialog } from "@/components/bulk-add-dialog"; // paste many bets at once
import { CsvImportDialog } from "@/components/csv-import-dialog"; // CSV history import
import { BonusTrackerDialog } from "@/components/bonus-tracker-dialog"; // bonus bet tracker
import { BackupDialog } from "@/components/backup-dialog"; // backup / restore
import { CashOutDialog } from "@/components/cash-out-dialog"; // bulk cash-out amounts
import { StartingSoon } from "@/components/starting-soon"; // kick-off reminders
import { InsightsPanel } from "@/components/insights-panel"; // exposure + breakdowns + CLV
import { restoreBet, updateBet } from "@/lib/api"; // used by settle + undo delete
import { restoreResults, toastWithUndo } from "@/lib/undo"; // Undo button on toasts
import { DeletedBetsDialog } from "@/components/deleted-bets-dialog"; // Recently deleted list
import { ProcessQueueDialog } from "@/components/process-queue-dialog"; // process queued slips in-app
import { Checkbox } from "@/components/ui/checkbox"; // "multiple bets" toggle
import { apiRequest } from "@/lib/queryClient"; // Supabase-routed request helper
import { uploadBetImport, getPendingImportCount } from "@/lib/api"; // slip import functions
import { useToast } from "@/hooks/use-toast"; // notifications
import {
  returnForDisplay, // expected/actual return for a bet
  profitFor, // realised P/L
  formatCurrency, // $ formatting with sign
  statusBadgeVariant, // badge colour by status
  betTitle, // display name of a bet
  formatKickoffTime, // "6:00 PM" style
  aggregateByPeriod, // week/month/year buckets
  aggregateByBookmaker, // per-bookmaker buckets
  allTimeTotals, // KPI figures
  sortBets, // applies the chosen sort
  SORT_OPTIONS, // dropdown choices
  type Granularity,
  type SortOption,
} from "@/lib/bet-utils";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  Cell,
} from "recharts"; // charts
import {
  Plus,
  Wallet,
  TrendingUp,
  TrendingDown,
  Percent,
  Pencil,
  Trash2,
  Copy,
  Ticket,
  Settings2,
  Moon,
  Sun,
  Camera,
  Download,
  FileSpreadsheet,
  FileText,
} from "lucide-react"; // icons
import { exportBets, type DownloadFormat } from "@/lib/export"; // Excel/PDF export
import { useTheme } from "@/components/theme-provider"; // dark mode
import { Skeleton } from "@/components/ui/skeleton"; // loading placeholders

export default function Dashboard() {
  const { theme, toggleTheme } = useTheme(); // dark/light mode
  const { data: bets, isLoading } = useQuery<Bet[]>({ queryKey: ["/api/bets"] }); // all bets from Supabase
  const { data: baselines } = useQuery<MonthlyBaseline[]>({ queryKey: ["/api/monthly-baselines"] }); // historic totals
  const queryClient = useQueryClient(); // cache invalidation
  const { toast } = useToast(); // notifications

  // Filter/sort/view state for the bet table.
  const [bookmakerFilter, setBookmakerFilter] = useState<string>("all"); // bookmaker filter
  const [statusFilter, setStatusFilter] = useState<string>("all"); // status filter
  const [sortOption, setSortOption] = useState<SortOption>("next-up"); // sort order
  const [granularity, setGranularity] = useState<Granularity>("month"); // chart bucket size
  const [formOpen, setFormOpen] = useState(false); // add/edit dialog open
  const [cloneBet, setCloneBet] = useState<Bet | null>(null); // bet being cloned, if any
  const [baselineOpen, setBaselineOpen] = useState(false); // baselines dialog open
  const [editingBet, setEditingBet] = useState<Bet | null>(null); // bet being edited, if any
  const [deleteId, setDeleteId] = useState<number | null>(null); // bet pending delete confirm
  const [importFileInput, setImportFileInput] = useState<HTMLInputElement | null>(null); // hidden file input ref
  const [importOpen, setImportOpen] = useState(false); // import dialog open
  const [importBookmaker, setImportBookmaker] = useState<string>(DEFAULT_BOOKMAKERS[1]); // slip's bookmaker
  const [importText, setImportText] = useState(""); // typed slip details
  const [importMultiple, setImportMultiple] = useState(false); // submission contains several bets
  const [bulkOpen, setBulkOpen] = useState(false); // bulk-add dialog open
  const [queueOpen, setQueueOpen] = useState(false); // process-queue dialog open
  const [csvOpen, setCsvOpen] = useState(false); // CSV import dialog open
  const [backupOpen, setBackupOpen] = useState(false); // backup dialog open
  const [deletedOpen, setDeletedOpen] = useState(false); // Recently deleted dialog open
  const [cashOutOpen, setCashOutOpen] = useState(false); // bulk cash-out dialog open
  const [bonusOpen, setBonusOpen] = useState(false); // bonus tracker dialog open
  const [selected, setSelected] = useState<Set<number>>(new Set()); // bet ids ticked for bulk settle
  const [dateFrom, setDateFrom] = useState(""); // date-range filter start
  const [dateTo, setDateTo] = useState(""); // date-range filter end
  const [downloadOpen, setDownloadOpen] = useState(false); // download dialog open
  const [downloadFormat, setDownloadFormat] = useState<DownloadFormat>("excel"); // excel vs pdf
  const [isExporting, setIsExporting] = useState(false); // export in progress

  // Range is capped at one year (366 days) — matches the export limit.
  const MAX_RANGE_DAYS = 366;
  // Validates a from/to pair, capping the span at one year with a toast.
  const clampRange = (from: string, to: string): [string, string] => {
    if (!from || !to) return [from, to]; // nothing to clamp yet
    const fromMs = new Date(from + "T00:00:00").getTime(); // start as ms
    const toMs = new Date(to + "T00:00:00").getTime(); // end as ms
    const spanDays = Math.round((toMs - fromMs) / 86400000); // span in whole days
    if (spanDays > MAX_RANGE_DAYS) {
      // Cap the end date at from + 366 days and tell the user.
      const capped = new Date(fromMs + MAX_RANGE_DAYS * 86400000).toISOString().slice(0, 10);
      toast({
        title: "Range capped at one year",
        description: `The export range can span at most a year — the end date was set to ${capped}.`,
      });
      return [from, capped];
    }
    return [from, to]; // within limits, keep as-is
  };

  // "From" change handler — clamps against the current end date.
  const onDateFromChange = (value: string) => {
    const [from, to] = clampRange(value, dateTo);
    setDateFrom(from);
    setDateTo(to);
  };

  // "To" change handler — clamps against the current start date.
  const onDateToChange = (value: string) => {
    const [from, to] = clampRange(dateFrom, value);
    setDateFrom(from);
    setDateTo(to);
  };

  // Toggles one bet in the bulk-settle selection.
  const toggleSelected = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev); // copy so React sees a change
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  // Sets the same status on every ticked bet, then refreshes the list.
  async function settleSelected(status: "Won" | "Lost" | "Void / Cancelled" | "Pending") {
    const before = allBets.filter((b) => selected.has(b.id)); // results before the change, for Undo
    try {
      await Promise.all(Array.from(selected).map((id) => updateBet(id, { status }))); // update all in parallel
      toastWithUndo(`${selected.size} bet${selected.size === 1 ? "" : "s"} marked ${status}`, () => restoreResults(before));
      setSelected(new Set()); // clear the selection
    } catch (err) {
      toast({ title: "Bulk update failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] }); // show whatever did save
    }
  }

  // Marks every selected bet Cashed Out with its own payout.
  async function cashOutSelected(amounts: Record<number, number>) {
    const before = allBets.filter((b) => b.id in amounts); // results before the change, for Undo
    try {
      await Promise.all(Object.entries(amounts).map(([id, amt]) => updateBet(Number(id), { status: "Cashed Out", cashOutAmount: amt })));
      toastWithUndo(`${before.length} bet${before.length === 1 ? "" : "s"} cashed out`, () => restoreResults(before));
      setSelected(new Set());
    } catch (err) {
      toast({ title: "Cash-out failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] });
    }
  }

  // One-tap settle for a single bet from its table row.
  async function quickSettle(id: number, status: "Won" | "Lost" | "Void / Cancelled") {
    const before = allBets.filter((b) => b.id === id); // result before the change, for Undo
    try {
      await updateBet(id, { status });
      toastWithUndo(`Bet marked ${status}`, () => restoreResults(before));
    } catch (err) {
      toast({ title: "Update failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] });
    }
  }

  // Pending import count — polled every 30s so the Import button badge stays fresh.
  const { data: pendingImports } = useQuery<number>({
    queryKey: ["/api/bet-imports/pending-count"],
    queryFn: getPendingImportCount,
    refetchInterval: 30_000,
  });

  // Uploads a slip image and/or typed text to the bet_imports queue.
  const importMutation = useMutation({
    mutationFn: async (opts: { file?: File; text?: string }) =>
      uploadBetImport({
        ...opts,
        bookmaker: importBookmaker,
        // Flag multi-bet submissions so every bet in the image/text gets processed.
        text: importMultiple ? `[MULTIPLE BETS] ${opts.text ?? ""}`.trim() : opts.text,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/bet-imports/pending-count"] }); // refresh badge
      setImportOpen(false); // close the dialog
      setImportText(""); // clear the text area
      setImportMultiple(false); // reset the checkbox
      toast({ title: `${importBookmaker} slip queued`, description: "Tap Process queue to review it and add the bets." });
    },
    onError: (err: Error) => {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    },
  });

  // Moves a bet to Recently deleted (after confirmation).
  const deleteMutation = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `/api/bets/${id}`),
    onSuccess: (_res, id) => {
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] }); // refresh the table
      queryClient.invalidateQueries({ queryKey: ["deleted-bets"] }); // show it in Recently deleted straight away
      toastWithUndo("Bet deleted", () => restoreBet(id)); // one-tap way back
      setSelected((prev) => new Set(Array.from(prev).filter((x) => x !== id))); // untick it so bulk settle skips it
      setDeleteId(null); // close the confirm dialog
    },
    onError: (err: Error) => {
      toast({ title: "Couldn't delete bet", description: err.message, variant: "destructive" }); // show why
    },
  });

  const allBets = bets ?? []; // non-null list while loading
  const allBaselines = baselines ?? []; // non-null list while loading

  // Bookmaker options built from whatever actually appears in the data.
  const bookmakerOptions = useMemo(() => {
    return Array.from(new Set(allBets.map((b) => b.bookmaker))).sort(); // unique + alphabetical
  }, [allBets]);

  // The visible bet list: filters first, then the chosen sort.
  const filtered = useMemo(() => {
    const matching = allBets.filter((b) => {
      if (bookmakerFilter !== "all" && b.bookmaker !== bookmakerFilter) return false; // bookmaker
      if (statusFilter !== "all" && b.status !== statusFilter) return false; // status
      if (dateFrom && b.eventDate < dateFrom) return false; // before range start
      if (dateTo && b.eventDate > dateTo) return false; // after range end
      return true; // keep the bet
    });
    return sortBets(matching, sortOption); // apply sort
  }, [allBets, bookmakerFilter, statusFilter, sortOption, dateFrom, dateTo]);

  const totals = useMemo(() => allTimeTotals(allBets, allBaselines), [allBets, allBaselines]); // KPI figures
  const periodBuckets = useMemo( // week/month/year aggregation for the chart
    () => aggregateByPeriod(allBets, allBaselines, granularity),
    [allBets, allBaselines, granularity]
  );
  const bookmakerBuckets = useMemo(() => aggregateByBookmaker(allBets), [allBets]); // per-bookmaker stats

  return (
    <div className="min-h-screen flex flex-col bg-background" /* natural page scroll, no clipped height */>
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <header className="md:sticky top-0 z-20 border-b bg-background/95 backdrop-blur-xs shrink-0" /* sticky only on wide screens; the toolbar can be tall when it wraps */>
        {/* Thin gradient accent line above the bar. */}
        <div className="h-0.5 w-full bg-linear-to-r from-primary via-[hsl(var(--chart-3))] to-primary/30" />
        <div className="flex flex-wrap items-center justify-between px-4 sm:px-6 py-3 gap-3">
          {/* Logo + app name. */}
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 shrink-0">
              <Logo className="h-5 w-5 text-primary" />
            </span>
            <span className="text-lg font-bold tracking-tight truncate">Bet Ledger</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* Dark/light mode toggle. */}
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={toggleTheme}
              data-testid="button-toggle-theme"
              aria-label="Toggle dark mode"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            {/* Historical monthly totals manager. */}
            <Button variant="outline" size="sm" onClick={() => setBaselineOpen(true)} data-testid="button-open-baselines">
              <Settings2 className="h-3.5 w-3.5 sm:mr-1.5" />
              <span className="hidden sm:inline">Historical totals</span>
            </Button>
            {/* Hidden file input — clicked by the Import dialog. */}
            <input
              ref={setImportFileInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]; // selected slip image
                if (file) importMutation.mutate({ file, text: importText }); // upload with any typed text
                e.target.value = ""; // allow re-picking the same file
              }}
              data-testid="input-import-slip"
              aria-label="Upload bet slip image"
            />
            {/* Open the import dialog; badge shows queued slip count. */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImportOpen(true)}
              data-testid="button-import-slip"
              title={pendingImports ? `${pendingImports} slip${pendingImports === 1 ? "" : "s"} waiting to be processed` : "Upload a bet slip screenshot"}
            >
              <Camera className="h-3.5 w-3.5 sm:mr-1.5" />
              <span className="hidden sm:inline">
                Import slip{pendingImports ? ` (${pendingImports})` : ""}
              </span>
            </Button>
            {/* Process queued slips in the browser (no Computer needed). */}
            {pendingImports ? (
              <Button variant="default" size="sm" onClick={() => setQueueOpen(true)} data-testid="button-process-queue">
                Process queue ({pendingImports})
              </Button>
            ) : null}
            {/* Backup / restore. */}
            <Button variant="outline" size="sm" onClick={() => setBackupOpen(true)} data-testid="button-backup">Backup</Button>
            {/* Bonus bet tracker and CSV import. */}
            <Button variant="outline" size="sm" onClick={() => setBonusOpen(true)} data-testid="button-bonus-tracker">Bonus bets</Button>
            <Button variant="outline" size="sm" onClick={() => setCsvOpen(true)} data-testid="button-csv-import">CSV</Button>
            {/* Bulk add from pasted text. */}
            <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)} data-testid="button-bulk-add">
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              {/* Label always shown so the two + buttons differ on phones. */}
              <span>Bulk add</span>
            </Button>
            {/* Open the add-bet form with nothing pre-filled. */}
            <Button
              size="sm"
              onClick={() => {
                setEditingBet(null); // not editing
                setCloneBet(null); // not cloning
                setFormOpen(true); // open the dialog
              }}
              data-testid="button-open-add-bet"
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              {/* Label always shown so the two + buttons differ on phones. */}
              <span>Add bet</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 min-w-0">
        <div className="px-4 sm:px-6 py-5 flex flex-col gap-5 max-w-6xl mx-auto w-full">
          {/* ── KPI row — all-time ───────────────────────────────────────── */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {/* Net P&L (baselines + logged settled bets), green/red by sign. */}
            <KpiCard
              label="Net P&L"
              value={formatCurrency(totals.netProfit)}
              icon={totals.netProfit >= 0 ? TrendingUp : TrendingDown}
              tone={totals.netProfit >= 0 ? "positive" : "negative"}
              sub="All-time"
              testId="kpi-net-profit"
            />
            {/* Total staked across logged bets. */}
            <KpiCard
              label="Staked"
              value={formatCurrency(totals.totalStaked)}
              icon={Wallet}
              sub={`${totals.settledCount} settled`}
              testId="kpi-total-staked"
            />
            {/* ROI on logged bets (settled profit / staked). */}
            <KpiCard
              label="ROI"
              value={`${totals.roi >= 0 ? "+" : ""}${totals.roi.toFixed(1)}%`}
              icon={Percent}
              tone={totals.roi >= 0 ? "positive" : "negative"}
              sub="Logged bets"
              testId="kpi-roi"
            />
            {/* Win rate over settled bets. */}
            <KpiCard
              label="Win rate"
              value={`${totals.winRate.toFixed(0)}%`}
              icon={TrendingUp}
              testId="kpi-win-rate"
            />
            {/* Count of bets still awaiting a result. */}
            <KpiCard
              label="Pending"
              value={String(totals.pendingCount)}
              icon={Ticket}
              sub={`${totals.pendingCount === 1 ? "bet" : "bets"} awaiting result`}
              testId="kpi-pending"
            />
            {/* Cash currently locked up in pending bets. */}
            <KpiCard
              label="Money at stake"
              value={formatCurrency(totals.pendingStake)}
              icon={Wallet}
              testId="kpi-money-at-stake"
            />
          </div>

          {/* ── Period breakdown ─────────────────────────────────────────── */}
          <Card className="border-card-border">
            <CardHeader className="pb-2 flex-row items-center justify-between gap-3 flex-wrap">
              <CardTitle className="text-sm font-medium text-muted-foreground">P&L by period</CardTitle>
              {/* Weekly / Monthly / Yearly granularity tabs. */}
              <Tabs value={granularity} onValueChange={(v) => setGranularity(v as Granularity)}>
                <TabsList data-testid="tabs-granularity">
                  <TabsTrigger value="week" data-testid="tab-week">Weekly</TabsTrigger>
                  <TabsTrigger value="month" data-testid="tab-month">Monthly</TabsTrigger>
                  <TabsTrigger value="year" data-testid="tab-year">Yearly</TabsTrigger>
                </TabsList>
              </Tabs>
            </CardHeader>
            <CardContent className="pt-0 flex flex-col gap-4">
              {/* Loading skeleton / empty state / chart + table. */}
              {isLoading ? (
                <Skeleton className="h-40 w-full" />
              ) : periodBuckets.length === 0 ? (
                <div className="text-center text-sm text-muted-foreground py-8" data-testid="text-no-period-data">
                  No data yet for this view.
                </div>
              ) : (
                <>
                  {/* Bar chart: one bar per period, green for profit, red for loss. */}
                  <ResponsiveContainer width="100%" height={160}>
                    <BarChart data={periodBuckets} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={48} />
                      <Tooltip
                        formatter={(value) => formatCurrency(Number(value))} // show dollars
                        contentStyle={{
                          background: "hsl(var(--popover))",
                          border: "1px solid hsl(var(--popover-border))",
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="total" radius={[4, 4, 0, 0]} maxBarSize={56}>
                        {periodBuckets.map((entry) => (
                          <Cell
                            key={entry.key}
                            fill={entry.total >= 0 ? "hsl(var(--chart-1))" : "hsl(var(--chart-2))"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                  {/* Period table — newest first (buckets are oldest-first). */}
                  <div className="overflow-x-auto">
                    <Table className="min-w-[420px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Period</TableHead>
                          <TableHead className="text-right">Staked</TableHead>
                          <TableHead className="text-right"># Bets</TableHead>
                          <TableHead className="text-right">Net P&L</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {periodBuckets
                          .slice()
                          .reverse() // most recent period on top
                          .map((bucket) => (
                            <TableRow key={bucket.key} data-testid={`row-period-${bucket.key}`}>
                              <TableCell className="font-medium">{bucket.label}</TableCell>
                              <TableCell className="text-right tabular-nums text-muted-foreground">
                                {formatCurrency(bucket.staked)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums text-muted-foreground">{bucket.betCount}</TableCell>
                              <TableCell
                                className={`text-right tabular-nums font-medium ${
                                  bucket.total >= 0 ? "text-[hsl(var(--chart-1))]" : "text-destructive"
                                }`}
                                data-testid={`text-period-total-${bucket.key}`}
                              >
                                {formatCurrency(bucket.total)}
                              </TableCell>
                            </TableRow>
                          ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* ── P&L by bookmaker ─────────────────────────────────────────── */}
          <Card className="border-card-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">P&L by bookmaker</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 flex flex-col gap-4">
              {isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : bookmakerBuckets.length === 0 ? (
                <div className="text-center text-sm text-muted-foreground py-8" data-testid="text-no-bookmaker-data">
                  No bets logged yet. Add a bet to see per-platform P&L.
                </div>
              ) : (
                <>
                  {/* Horizontal bar chart — one row per bookmaker. */}
                  <ResponsiveContainer width="100%" height={Math.max(120, bookmakerBuckets.length * 44)}>
                    <BarChart
                      data={bookmakerBuckets}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                      <XAxis type="number" tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                      <YAxis
                        type="category"
                        dataKey="bookmaker"
                        tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                        axisLine={false}
                        tickLine={false}
                        width={90}
                      />
                      <Tooltip
                        formatter={(value) => formatCurrency(Number(value))} // show dollars
                        contentStyle={{
                          background: "hsl(var(--popover))",
                          border: "1px solid hsl(var(--popover-border))",
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="profit" radius={[0, 4, 4, 0]} maxBarSize={28}>
                        {bookmakerBuckets.map((entry) => (
                          <Cell
                            key={entry.bookmaker}
                            fill={entry.profit >= 0 ? "hsl(var(--chart-1))" : "hsl(var(--chart-2))"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                  {/* Bookmaker stats table. */}
                  <div className="overflow-x-auto">
                    <Table className="min-w-[620px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Bookmaker</TableHead>
                          <TableHead className="text-right">Staked</TableHead>
                          <TableHead className="text-right"># Bets</TableHead>
                          <TableHead className="text-right">Win rate</TableHead>
                          <TableHead className="text-right">Pending</TableHead>
                          <TableHead className="text-right">Net P&L</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {bookmakerBuckets.map((b) => (
                          <TableRow key={b.bookmaker} data-testid={`row-bookmaker-${b.bookmaker}`}>
                            <TableCell className="font-medium">{b.bookmaker}</TableCell>
                            <TableCell className="text-right tabular-nums text-muted-foreground">
                              {formatCurrency(b.staked)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums text-muted-foreground">{b.betCount}</TableCell>
                            {/* Win rate only meaningful once something settled. */}
                            <TableCell className="text-right tabular-nums text-muted-foreground">
                              {b.settled > 0 ? `${Math.round((b.wins / b.settled) * 100)}%` : "—"}
                            </TableCell>
                            {/* Pending stake (count), or dash when none. */}
                            <TableCell className="text-right tabular-nums text-muted-foreground" data-testid={`text-bookmaker-pending-${b.bookmaker}`}>
                              {b.pendingCount > 0 ? `${formatCurrency(b.pendingStake)} (${b.pendingCount})` : "—"}
                            </TableCell>
                            <TableCell
                              className={`text-right tabular-nums font-medium ${
                                b.profit >= 0 ? "text-[hsl(var(--chart-1))]" : "text-destructive"
                              }`}
                              data-testid={`text-bookmaker-profit-${b.bookmaker}`}
                            >
                              {formatCurrency(b.profit)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {/* Footnote: baselines can't be split by bookmaker. */}
                  <p className="text-xs text-muted-foreground">
                    Reflects bets logged individually — historical monthly totals aren't attributed to a specific bookmaker.
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          {/* ── Filters ──────────────────────────────────────────────────── */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Bookmaker filter (options derived from the data). */}
            <Select value={bookmakerFilter} onValueChange={setBookmakerFilter}>
              <SelectTrigger className="w-40" data-testid="select-filter-bookmaker">
                <SelectValue placeholder="Bookmaker" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All bookmakers</SelectItem>
                {bookmakerOptions.map((b) => (
                  <SelectItem key={b} value={b}>{b}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Status filter. */}
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-36" data-testid="select-filter-status">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="Pending">Pending</SelectItem>
                <SelectItem value="Won">Won</SelectItem>
                <SelectItem value="Lost">Lost</SelectItem>
                <SelectItem value="Void / Cancelled">Void / Cancelled</SelectItem>
                <SelectItem value="Cashed Out">Cashed Out</SelectItem>
              </SelectContent>
            </Select>
            {/* Sort dropdown (next-up, date, stake, odds…). */}
            <Select value={sortOption} onValueChange={(v) => setSortOption(v as SortOption)}>
              <SelectTrigger className="w-40" data-testid="select-sort-by">
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Date range — From/To inputs, one year max. */}
            <div className="flex items-center gap-1.5">
              <div className="flex flex-col">
                <span className="text-[10px] leading-none text-muted-foreground mb-1 ml-0.5">From</span>
                <input
                  type="date"
                  className="h-9 rounded-md border border-input bg-background px-2.5 text-sm shadow-xs focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                  value={dateFrom}
                  max={dateTo || undefined} // can't start after the end
                  onChange={(e) => onDateFromChange(e.target.value)}
                  data-testid="input-date-from"
                  aria-label="From date"
                />
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] leading-none text-muted-foreground mb-1 ml-0.5">To</span>
                <input
                  type="date"
                  className="h-9 rounded-md border border-input bg-background px-2.5 text-sm shadow-xs focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                  value={dateTo}
                  min={dateFrom || undefined} // can't end before the start
                  onChange={(e) => onDateToChange(e.target.value)}
                  data-testid="input-date-to"
                  aria-label="To date"
                />
              </div>
            </div>
            {/* Clear-dates button appears once a range is set. */}
            {(dateFrom || dateTo) && (
              <Button
                variant="ghost"
                size="sm"
                className="h-9 text-muted-foreground"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
                data-testid="button-clear-dates"
              >
                Clear dates
              </Button>
            )}
            {/* Download button — exports the current filtered list. */}
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => setDownloadOpen(true)}
              disabled={filtered.length === 0} // nothing to export
              data-testid="button-download-bets"
              title="Download the filtered list as a document or Excel file"
            >
              <Download className="h-3.5 w-3.5 sm:mr-1.5" />
              <span className="hidden sm:inline">Download</span>
            </Button>
            {/* Opens the list of deleted bets that can be restored. */}
            <Button variant="outline" size="sm" className="h-9" onClick={() => setDeletedOpen(true)} data-testid="button-deleted-bets">
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Recently deleted
            </Button>
            {/* Live count of bets matching the filters. */}
            <span className="text-xs text-muted-foreground ml-1" data-testid="text-filtered-count">
              {filtered.length} bet{filtered.length === 1 ? "" : "s"}
            </span>
          </div>

          {/* Pending bets kicking off in the next 24 hours. */}
          <StartingSoon bets={bets ?? []} />

          {/* Exposure, category/funding breakdowns, CLV. */}
          <InsightsPanel bets={bets ?? []} />

          {/* Bulk settle bar — appears when bets are ticked. */}
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary bg-primary/5 p-2 text-sm" data-testid="bar-bulk-settle">
              <span>{selected.size} selected</span>
              <Button size="sm" onClick={() => settleSelected("Won")} data-testid="button-bulk-won">Won</Button>
              <Button size="sm" variant="outline" onClick={() => settleSelected("Lost")} data-testid="button-bulk-lost">Lost</Button>
              <Button size="sm" variant="outline" onClick={() => settleSelected("Void / Cancelled")}>Void</Button>
              <Button size="sm" variant="outline" onClick={() => setCashOutOpen(true)} data-testid="button-bulk-cashout">Cash out</Button>
              <Button size="sm" variant="ghost" onClick={() => settleSelected("Pending")}>Reset to pending</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
            </div>
          )}

          {/* ── Bets table ────────────────────────────────────────────────── */}
          <Card className="border-card-border">
            <div className="overflow-x-auto">
              <Table className="min-w-[840px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">
                      {/* Select-all for the currently filtered bets. */}
                      <input type="checkbox" aria-label="Select all" data-testid="checkbox-select-all"
                        checked={filtered.length > 0 && filtered.every((b) => selected.has(b.id))}
                        onChange={(e) => setSelected(e.target.checked ? new Set(filtered.map((b) => b.id)) : new Set())} />
                    </TableHead>
                    <TableHead>Event</TableHead>
                    <TableHead>Bookmaker</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Stake</TableHead>
                    <TableHead className="text-right">Return</TableHead>
                    <TableHead>Funding</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">P/L</TableHead>
                    <TableHead className="w-20"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {/* Loading skeleton rows. */}
                  {isLoading && (
                    <>
                      {[1, 2, 3].map((i) => (
                        <TableRow key={i}>
                          <TableCell colSpan={10}>
                            <Skeleton className="h-8 w-full" />
                          </TableCell>
                        </TableRow>
                      ))}
                    </>
                  )}
                  {/* Empty state once loaded. */}
                  {!isLoading && filtered.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center text-muted-foreground py-10" data-testid="text-empty-state">
                        No bets logged yet. Add one to get started.
                      </TableCell>
                    </TableRow>
                  )}
                  {/* One row per filtered bet. */}
                  {!isLoading &&
                    filtered.map((bet) => {
                      const profit = profitFor(bet); // realised P/L (0 while pending)
                      return (
                        <TableRow key={bet.id} data-testid={`row-bet-${bet.id}`}>
                          {/* Row checkbox for bulk settle. */}
                          <TableCell className="w-8">
                            <input type="checkbox" aria-label={`Select bet ${bet.id}`} data-testid={`checkbox-select-${bet.id}`} checked={selected.has(bet.id)} onChange={() => toggleSelected(bet.id)} />
                          </TableCell>
                          {/* Event column: date/time, title, leg breakdown. */}
                          <TableCell className="max-w-xs py-3">
                            <div className="flex flex-col gap-1.5">
                              {/* Date + kickoff time. */}
                              <span className="text-xs text-muted-foreground">
                                {bet.eventDate}{bet.kickoffTime ? ` · ${formatKickoffTime(bet.kickoffTime)}` : ""}
                              </span>
                              {/* Bet title (name or first leg). */}
                              <span className="font-medium leading-snug wrap-break-word" data-testid={`text-event-${bet.id}`}>
                                {betTitle(bet)}
                              </span>
                              {/* "11-leg Multi / Parlay" hint for multis. */}
                              {bet.legs.length > 1 && (
                                <span className="text-xs text-muted-foreground">
                                  {bet.legs.length}-leg {bet.betCategory}
                                </span>
                              )}
                              {/* Show the leg breakdown separately whenever there's a dedicated bet name
                                  (so the underlying selection isn't lost) or whenever there's more than one leg. */}
                              {(bet.betName?.trim() || bet.legs.length > 1) && (
                                <ul
                                  className="flex flex-col rounded-md border border-card-border bg-muted/40 divide-y divide-dashed divide-border/70 overflow-hidden"
                                  data-testid={`text-legs-${bet.id}`}
                                >
                                  {/* One line per leg: numbered condition + odds. */}
                                  {bet.legs.map((leg, i) => (
                                    <li
                                      key={i}
                                      className="flex flex-wrap items-baseline justify-between gap-x-2 px-2 py-1.5"
                                      data-testid={`text-leg-${bet.id}-${i}`}
                                    >
                                      <span className="text-sm leading-snug wrap-break-word min-w-0">
                                        {bet.legs.length > 1 && (
                                          <span className="text-muted-foreground tabular-nums">{i + 1}. </span>
                                        )}
                                        {leg.condition || "—"}
                                      </span>
                                      {leg.odds != null && (
                                        <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                                          @ {leg.odds.toFixed(2)}
                                        </span>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </TableCell>
                          {/* Bookmaker chip. */}
                          <TableCell>
                            <Badge variant="outline" data-testid={`badge-bookmaker-${bet.id}`}>
                              {bet.bookmaker}
                            </Badge>
                          </TableCell>
                          {/* Category (Single / Multi / …). */}
                          <TableCell className="text-sm text-muted-foreground">{bet.betCategory}</TableCell>
                          {/* Stake. */}
                          <TableCell className="text-right tabular-nums" data-testid={`text-stake-${bet.id}`}>
                            {formatCurrency(bet.stake)}
                          </TableCell>
                          {/* Return — expected value while Pending (never blank). */}
                          <TableCell className="text-right tabular-nums text-muted-foreground" data-testid={`text-return-${bet.id}`}>
                            {formatCurrency(returnForDisplay(bet))}
                            {bet.status === "Pending" && (
                              <span className="block text-[10px] leading-tight">expected</span>
                            )}
                          </TableCell>
                          {/* Funding type (Cash / Bonus Bet / …). */}
                          <TableCell className="text-sm text-muted-foreground">{bet.fundingType}</TableCell>
                          {/* Status badge. */}
                          <TableCell>
                            <Badge variant={statusBadgeVariant(bet.status)} data-testid={`badge-status-${bet.id}`}>
                              {bet.status}
                            </Badge>
                            {/* One-tap settle for pending bets. */}
                            {bet.status === "Pending" && (
                              <div className="mt-1 flex gap-1">
                                <Button size="sm" variant="outline" className="h-6 px-1.5 text-xs" onClick={() => quickSettle(bet.id, "Won")} data-testid={`button-quick-won-${bet.id}`}>W</Button>
                                <Button size="sm" variant="outline" className="h-6 px-1.5 text-xs" onClick={() => quickSettle(bet.id, "Lost")} data-testid={`button-quick-lost-${bet.id}`}>L</Button>
                                <Button size="sm" variant="outline" className="h-6 px-1.5 text-xs" onClick={() => quickSettle(bet.id, "Void / Cancelled")}>V</Button>
                              </div>
                            )}
                          </TableCell>
                          {/* Realised P/L — dash while pending, else green/red. */}
                          <TableCell
                            className={`text-right tabular-nums font-medium ${
                              bet.status === "Pending"
                                ? "text-muted-foreground"
                                : profit >= 0
                                ? "text-[hsl(var(--chart-1))]"
                                : "text-destructive"
                            }`}
                            data-testid={`text-profit-${bet.id}`}
                          >
                            {bet.status === "Pending" ? "—" : formatCurrency(profit)}
                          </TableCell>
                          {/* Row actions: edit, clone, delete. */}
                          <TableCell>
                            <div className="flex items-center gap-1 justify-end">
                              {/* Edit opens the form pre-filled with this bet. */}
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => {
                                  setEditingBet(bet);
                                  setCloneBet(null);
                                  setFormOpen(true);
                                }}
                                data-testid={`button-edit-${bet.id}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              {/* Clone opens the form as a new pending copy. */}
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => {
                                  setEditingBet(null);
                                  setCloneBet(bet);
                                  setFormOpen(true);
                                }}
                                aria-label="Clone bet"
                                data-testid={`button-clone-${bet.id}`}
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </Button>
                              {/* Delete opens the confirmation dialog. */}
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => setDeleteId(bet.id)}
                                data-testid={`button-delete-${bet.id}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                </TableBody>
              </Table>
            </div>
          </Card>
        </div>
      </main>

      {/* ── Add/edit/clone bet dialog ─────────────────────────────────────── */}
      <BetFormDialog
        open={formOpen}
        onOpenChange={(next) => {
          setFormOpen(next);
          if (!next) {
            setCloneBet(null); // forget the clone source when closing
          }
        }}
        bet={editingBet}
        cloneFrom={cloneBet}
      />
      <BulkAddDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      <ProcessQueueDialog open={queueOpen} onOpenChange={setQueueOpen} />
      <DeletedBetsDialog open={deletedOpen} onOpenChange={setDeletedOpen} />
      <BackupDialog open={backupOpen} onOpenChange={setBackupOpen} />
      <CashOutDialog bets={(bets ?? []).filter((b) => selected.has(b.id))} open={cashOutOpen} onOpenChange={setCashOutOpen} onSave={cashOutSelected} />
      <CsvImportDialog open={csvOpen} onOpenChange={setCsvOpen} />
      <BonusTrackerDialog open={bonusOpen} onOpenChange={setBonusOpen} />
      {/* Historical monthly totals dialog. */}
      <BaselineManager open={baselineOpen} onOpenChange={setBaselineOpen} baselines={allBaselines} />

      {/* ── Import slip dialog ─────────────────────────────────────────────── */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-sm" data-testid="dialog-import-slip">
          <DialogHeader>
            <DialogTitle className="text-lg">Import bet slip</DialogTitle>
            <DialogDescription>
              Pick the bookmaker, then upload a screenshot of your bet or just type the details —
              Perplexity will read either and add it to the ledger.
            </DialogDescription>
          </DialogHeader>
          {/* Which bookmaker the slip is from. */}
          <div className="space-y-1.5">
            <Label className="text-xs">Bookmaker</Label>
            <Select value={importBookmaker} onValueChange={setImportBookmaker}>
              <SelectTrigger data-testid="select-import-bookmaker" aria-label="Bookmaker">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DEFAULT_BOOKMAKERS.map((b) => (
                  <SelectItem key={b} value={b}>
                    {b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* Optional typed details (sent alongside the image, or alone). */}
          <div className="space-y-1.5">
            <Label htmlFor="importText" className="text-xs">Bet details (optional)</Label>
            <textarea
              id="importText"
              className="flex min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
              placeholder="e.g. $20 multi: Penrith to win @ 1.85, Cleary anytime tryscorer @ 2.10, Sat 7:35pm"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              data-testid="input-import-text"
            />
          </div>
          {/* Multiple-bets flag: tells the processor the image/text holds more than one bet. */}
          <label className="flex items-start gap-2 text-sm cursor-pointer select-none" data-testid="container-import-multiple">
            <Checkbox
              checked={importMultiple}
              onCheckedChange={(v) => setImportMultiple(v === true)}
              className="mt-0.5"
              data-testid="checkbox-import-multiple"
              aria-label="This submission contains multiple bets"
            />
            <span>This submission contains multiple bets</span>
          </label>
          <DialogFooter className="flex-col gap-2 sm:flex-col">
            {/* Image path — opens the OS file picker; typed text rides along. */}
            <Button
              className="w-full"
              onClick={() => importFileInput?.click()}
              disabled={importMutation.isPending}
              data-testid="button-choose-slip-image"
            >
              <Camera className="h-4 w-4 mr-2" />
              {importMutation.isPending ? "Uploading..." : "Upload image (with text, if any)"}
            </Button>
            {/* Text-only path — queued without an image. */}
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => importMutation.mutate({ text: importText })}
              disabled={importMutation.isPending || !importText.trim()} // needs some text
              data-testid="button-upload-text-only"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add from text only
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Download dialog (Excel / PDF) ───────────────────────────────────── */}
      <Dialog open={downloadOpen} onOpenChange={setDownloadOpen}>
        <DialogContent className="max-w-sm" data-testid="dialog-download">
          <DialogHeader>
            <DialogTitle className="text-lg">Download betslips</DialogTitle>
            <DialogDescription>
              Exports the {filtered.length} bet{filtered.length === 1 ? "" : "s"} currently shown
              (filters, sorting, and date range applied) with every leg, odd, and result.
            </DialogDescription>
          </DialogHeader>
          {/* Recap of the active export range. */}
          <div className="text-xs text-muted-foreground -mt-1" data-testid="text-download-summary">
            {dateFrom || dateTo
              ? `Range: ${dateFrom || "earliest"} to ${dateTo || "latest"} (max 1 year)`
              : "Range: all dates"}
          </div>
          {/* Format picker — two clickable cards. */}
          <div className="grid grid-cols-2 gap-2">
            {/* Excel option. */}
            <button
              type="button"
              className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors ${
                downloadFormat === "excel"
                  ? "border-primary bg-primary/5" // selected state
                  : "border-border hover:bg-muted/50"
              }`}
              onClick={() => setDownloadFormat("excel")}
              data-testid="button-format-excel"
            >
              <FileSpreadsheet className="h-4 w-4 text-primary" />
              <span className="text-sm font-medium">Excel</span>
              <span className="text-xs text-muted-foreground">.xlsx spreadsheet</span>
            </button>
            {/* PDF option. */}
            <button
              type="button"
              className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors ${
                downloadFormat === "pdf"
                  ? "border-primary bg-primary/5" // selected state
                  : "border-border hover:bg-muted/50"
              }`}
              onClick={() => setDownloadFormat("pdf")}
              data-testid="button-format-pdf"
            >
              <FileText className="h-4 w-4 text-primary" />
              <span className="text-sm font-medium">Document</span>
              <span className="text-xs text-muted-foreground">PDF, print-ready</span>
            </button>
          </div>
          <DialogFooter>
            {/* Confirm — runs the export with the current filter/range/format. */}
            <Button
              className="w-full"
              disabled={isExporting || filtered.length === 0}
              onClick={async () => {
                setIsExporting(true); // disable while working
                try {
                  // Export exactly what's on screen, with the date window.
                  await exportBets(filtered, { from: dateFrom || undefined, to: dateTo || undefined }, downloadFormat);
                  setDownloadOpen(false); // close on success
                  toast({
                    title: "Download started",
                    description: `${filtered.length} bet${filtered.length === 1 ? "" : "s"} exported as ${
                      downloadFormat === "excel" ? "an Excel file" : "a PDF document"
                    }.`,
                  });
                } catch (err) {
                  // Surface whatever went wrong (e.g. file save blocked).
                  toast({
                    title: "Download failed",
                    description: err instanceof Error ? err.message : String(err),
                    variant: "destructive",
                  });
                } finally {
                  setIsExporting(false); // re-enable the button
                }
              }}
              data-testid="button-confirm-download"
            >
              <Download className="h-4 w-4 mr-2" />
              {isExporting ? "Preparing..." : "Download"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete confirmation ─────────────────────────────────────────────── */}
      <AlertDialog open={deleteId !== null} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent data-testid="dialog-confirm-delete">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this bet?</AlertDialogTitle>
            <AlertDialogDescription>You can restore it later from Recently deleted.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteId !== null && deleteMutation.mutate(deleteId)}
              data-testid="button-confirm-delete"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
