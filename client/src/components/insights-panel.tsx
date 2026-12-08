// ─────────────────────────────────────────────────────────────────────────────
// Insights panel — exposure (with a configurable warning limit), performance by
// category and funding type, and closing-line value (CLV).
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from "react"; // limit input
import { Card } from "@/components/ui/card"; // container
import { Input } from "@/components/ui/input"; // limit input
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"; // tables
import type { Bet } from "@shared/schema"; // bet type
import { breakdownBy, clvSummary, cumulativeProfit, exposure, oddsBandBreakdown, streaksAndDrawdown } from "@/lib/bet-extras"; // analytics
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"; // profit line chart
import { formatCurrency } from "@/lib/bet-utils"; // money

const LIMIT_KEY = "betledger.exposureLimit"; // localStorage key for the warning limit

// One breakdown table (category or funding type).
function StatTable({ title, rows }: { title: string; rows: ReturnType<typeof breakdownBy> }) {
  return (
    <div className="overflow-x-auto">
      <h4 className="text-xs font-medium text-muted-foreground mb-1">{title}</h4>
      <Table className="min-w-[380px]">
        <TableHeader><TableRow><TableHead>Group</TableHead><TableHead className="text-right">Bets</TableHead><TableHead className="text-right">Strike</TableHead><TableHead className="text-right">ROI</TableHead><TableHead className="text-right">P/L</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell>{r.key}</TableCell>
              <TableCell className="text-right tabular-nums">{r.bets}</TableCell>
              <TableCell className="text-right tabular-nums">{r.strikeRate.toFixed(0)}%</TableCell>
              <TableCell className="text-right tabular-nums">{r.roi.toFixed(1)}%</TableCell>
              <TableCell className={`text-right tabular-nums font-medium ${r.profit >= 0 ? "text-[hsl(var(--chart-1))]" : "text-destructive"}`}>{formatCurrency(r.profit)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function InsightsPanel({ bets }: { bets: Bet[] }) {
  const [limit, setLimit] = useState<string>(() => localStorage.getItem(LIMIT_KEY) ?? ""); // saved warning limit
  const ex = exposure(bets); // pending exposure
  const over = parseFloat(limit) > 0 && ex.total > parseFloat(limit); // above the limit?
  const clv = clvSummary(bets); // CLV stats
  const series = cumulativeProfit(bets); // running profit points
  const sd = streaksAndDrawdown(bets); // streaks + drawdown
  if (bets.length === 0) return null; // nothing to analyse yet
  return (
    <Card className="border-card-border p-4 flex flex-col gap-4" data-testid="panel-insights">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Exposure and insights</h3>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Warn above $
          <Input className="h-7 w-20" type="number" value={limit} onChange={(e) => { setLimit(e.target.value); localStorage.setItem(LIMIT_KEY, e.target.value); }} data-testid="input-exposure-limit" />
        </label>
      </div>
      {/* Exposure. */}
      <div className={`rounded-md border p-3 text-sm ${over ? "border-destructive text-destructive" : "border-card-border"}`} data-testid="text-exposure">
        At risk in pending bets: <strong>{formatCurrency(ex.total)}</strong>
        {over && " — above your limit"}
        <span className="block text-xs text-muted-foreground">{ex.byBookmaker.map((b) => `${b.bookmaker} ${formatCurrency(b.amount)}`).join(" · ") || "nothing pending"}</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <StatTable title="By category" rows={breakdownBy(bets, (b) => b.betCategory)} />
        <StatTable title="By funding type" rows={breakdownBy(bets, (b) => b.fundingType)} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <StatTable title="By odds range" rows={oddsBandBreakdown(bets)} />
        <StatTable title="By sport" rows={breakdownBy(bets, (b) => b.sport || "Untagged")} />
      </div>
      {/* Cumulative profit line + streaks. */}
      {series.length > 1 && (
        <div data-testid="chart-cumulative">
          <h4 className="text-xs font-medium text-muted-foreground mb-1">Cumulative profit (logged bets)</h4>
          <ResponsiveContainer width="100%" height={160}>
            <LineChart data={series} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={48} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--popover-border))", borderRadius: 8, fontSize: 12 }} />
              <Line type="monotone" dataKey="total" stroke="hsl(var(--chart-1))" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className="text-xs text-muted-foreground" data-testid="text-streaks">
        Longest win streak {sd.bestWin}, longest losing streak {sd.bestLoss}, current {sd.current > 0 ? `${sd.current} wins` : sd.current < 0 ? `${-sd.current} losses` : "none"}. Biggest drop from a peak: {formatCurrency(sd.maxDrawdown)}.
      </p>
      {/* CLV. */}
      <p className="text-xs text-muted-foreground" data-testid="text-clv">
        {clv.count === 0 ? "Closing line value: add closing odds on a bet to see whether you beat the market." : `Closing line value: average ${clv.avg >= 0 ? "+" : ""}${clv.avg.toFixed(1)}%, beat the close on ${clv.beat} of ${clv.count} bets.`}
      </p>
    </Card>
  );
}
