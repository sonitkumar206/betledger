// ─────────────────────────────────────────────────────────────────────────────
// Process queue dialog — works through queued slips without Computer.
// Text slips are parsed locally; image slips are read with in-browser OCR
// (tesseract.js, free, runs on-device). Every slip is editable and previewed
// before anything is saved.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useMemo, useState } from "react"; // state + effects
import { useQuery, useQueryClient } from "@tanstack/react-query"; // queue fetch + cache refresh
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"; // modal shell
import { Button } from "@/components/ui/button"; // actions
import { DEFAULT_BOOKMAKERS } from "@shared/schema"; // fallback bookmaker
import { createBet, listPendingImports, importImageUrl, markImportProcessed, type BetImport } from "@/lib/api"; // data access
import { parseBulkBets } from "@/lib/bulk-parse"; // text -> bets
import { formatCurrency } from "@/lib/bet-utils"; // money formatting
import { useToast } from "@/hooks/use-toast"; // notifications

const MARKER = "[MULTIPLE BETS] "; // prefix added by the multiple-bets checkbox

// One queued slip: editable text, optional OCR, preview and save.
function ImportCard({ item, onDone }: { item: BetImport; onDone: () => void }) {
  const hasImage = item.imagePath !== "none"; // text-only imports have no image
  const [text, setText] = useState((item.textContent ?? "").replace(MARKER, "")); // editable slip text
  const [reading, setReading] = useState(false); // OCR running
  const [saving, setSaving] = useState(false); // save running
  const queryClient = useQueryClient(); // cache access
  const { toast } = useToast(); // notifications
  const bookmaker = item.bookmaker || DEFAULT_BOOKMAKERS[0]; // dropdown choice from import
  const parsed = useMemo(() => parseBulkBets(text, bookmaker), [text, bookmaker]); // live preview
  const blocking = parsed.some((p) => p.bet.stake <= 0 || p.bet.legs.every((l) => !l.condition)); // unusable bets

  // Reads the slip image with Tesseract (loaded on demand to keep the app small).
  async function readImage() {
    setReading(true);
    try {
      const { recognize } = await import("tesseract.js"); // lazy-load OCR engine
      const { data } = await recognize(importImageUrl(item.imagePath), "eng"); // run OCR
      setText((t) => (t ? t + "\n" : "") + data.text.trim()); // append recognised text for editing
    } catch (err) {
      toast({ title: "Could not read image", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setReading(false);
    }
  }

  // Saves all parsed bets, then marks the slip processed.
  async function save() {
    setSaving(true);
    try {
      for (const p of parsed) await createBet(p.bet); // insert each bet
      await markImportProcessed(item.id, `Processed in app: ${parsed.length} bet(s)`); // close the queue item
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] }); // refresh table + KPIs
      toast({ title: `${parsed.length} bet${parsed.length === 1 ? "" : "s"} added` });
      onDone();
    } catch (err) {
      toast({ title: "Save failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  // Dismisses a slip without adding bets.
  async function skip() {
    await markImportProcessed(item.id, "Dismissed in app"); // keep a record
    onDone();
  }

  return (
    <div className="rounded-md border border-card-border p-3 flex flex-col gap-2" data-testid={`import-${item.id}`}>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>#{item.id} · {item.bookmaker ?? "No bookmaker"} · {new Date(item.createdAt).toLocaleString()}</span>
        {item.textContent?.startsWith(MARKER) && <span>multiple bets</span>}
      </div>
      {hasImage && <img src={importImageUrl(item.imagePath)} alt="Queued slip" className="max-h-48 rounded border object-contain self-start" />}
      {hasImage && (
        <Button size="sm" variant="outline" className="self-start" onClick={readImage} disabled={reading} data-testid={`button-ocr-${item.id}`}>
          {reading ? "Reading image..." : "Read text from image"}
        </Button>
      )}
      <textarea
        className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
        placeholder="Selection @ odds, $stake, bookmaker..."
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {parsed.map((p, i) => (
        <div key={i} className="rounded bg-muted/30 p-2 text-xs">
          <div className="flex justify-between"><span>{p.bet.bookmaker} · {p.bet.betCategory} · {p.bet.eventDate}</span><span>{formatCurrency(p.bet.stake)} @ {p.bet.totalOdds ?? "—"}</span></div>
          {p.warnings.length > 0 && <p className="text-destructive">{p.warnings.join(" · ")}</p>}
        </div>
      ))}
      <div className="flex gap-2 justify-end">
        <Button size="sm" variant="ghost" onClick={skip}>Dismiss</Button>
        <Button size="sm" onClick={save} disabled={saving || parsed.length === 0 || blocking} data-testid={`button-save-import-${item.id}`}>
          {saving ? "Saving..." : `Add ${parsed.length || ""} bet${parsed.length === 1 ? "" : "s"}`}
        </Button>
      </div>
    </div>
  );
}

export function ProcessQueueDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const queryClient = useQueryClient(); // cache access
  const { data: items = [], refetch } = useQuery<BetImport[]>({ queryKey: ["/api/imports/pending"], queryFn: listPendingImports, enabled: open }); // load queue when opened
  useEffect(() => { if (open) refetch(); }, [open, refetch]); // refresh on each open

  // After a slip is handled, reload the queue and the pending badge.
  function handled() {
    refetch();
    queryClient.invalidateQueries({ queryKey: ["/api/bet-imports/pending-count"] });
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).includes("import") });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto" data-testid="dialog-process-queue">
        <DialogHeader>
          <DialogTitle className="text-lg">Process queued slips</DialogTitle>
          <DialogDescription>Text is parsed automatically. For screenshots, tap "Read text from image", fix anything wrong, then add the bets.</DialogDescription>
        </DialogHeader>
        {items.length === 0 && <p className="text-sm text-muted-foreground">Nothing waiting.</p>}
        {items.map((it) => <ImportCard key={it.id} item={it} onDone={handled} />)}
      </DialogContent>
    </Dialog>
  );
}
