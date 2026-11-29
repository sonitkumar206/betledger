// KPI stat card — one tile in the dashboard's summary strip (Net P&L, Staked,
// ROI, Win rate, Pending, Money at stake). Shows a label, big value, optional
// sub-caption, an icon, and a coloured accent bar driven by the tone.
import { Card, CardContent } from "@/components/ui/card"; // card shell
import { cn } from "@/lib/utils"; // conditional classnames
import type { LucideIcon } from "lucide-react"; // icon component type

interface KpiCardProps {
  label: string; // uppercase caption, e.g. "Net P&L"
  value: string; // the formatted figure, e.g. "+$450.00"
  icon: LucideIcon; // icon rendered top-right
  tone?: "default" | "positive" | "negative"; // colour mood of the accent + value
  sub?: string; // small grey caption under the value
  testId?: string; // data-testid for automated checks
}

export function KpiCard({ label, value, icon: Icon, tone = "default", sub, testId }: KpiCardProps) {
  return (
    // The card shell gets a test id so tests can target specific KPI tiles.
    <Card
      className="border-card-border relative overflow-hidden transition-shadow hover:shadow-sm"
      data-testid={testId}
    >
      {/* Thin accent bar across the top — green/red/primary by tone. */}
      <div
        className={cn(
          "absolute inset-x-0 top-0 h-0.5",
          tone === "positive" && "bg-[hsl(var(--chart-1))]", // win/green
          tone === "negative" && "bg-destructive", // loss/red
          tone === "default" && "bg-primary/40" // neutral
        )}
      />
      <CardContent className="p-4 flex flex-col gap-2">
        {/* Header row: caption on the left, small icon chip on the right. */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground font-medium tracking-wide uppercase whitespace-nowrap">
            {label}
          </span>
          {/* Icon chip — tinted background matching the tone. */}
          <span
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-md shrink-0",
              tone === "positive" && "bg-[hsl(var(--chart-1))]/10 text-[hsl(var(--chart-1))]", // green tint
              tone === "negative" && "bg-destructive/10 text-destructive", // red tint
              tone === "default" && "bg-primary/10 text-primary" // neutral tint
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
        </div>
        {/* The headline value, coloured by tone, monospaced for alignment. */}
        <span
          className={cn(
            "text-xl font-semibold tabular-nums font-mono tracking-tight",
            tone === "positive" && "text-[hsl(var(--chart-1))]", // green value
            tone === "negative" && "text-destructive" // red value
          )}
          data-testid={testId ? `text-${testId}` : undefined}
        >
          {value}
        </span>
        {/* Optional grey sub-caption, e.g. "47 bets awaiting result". */}
        {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
      </CardContent>
    </Card>
  );
}
