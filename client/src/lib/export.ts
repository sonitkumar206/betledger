// ─────────────────────────────────────────────────────────────────────────────
// Betslip export — turns the currently filtered/sorted bet list into a
// downloadable Excel workbook or PDF document. The heavy libraries
// (xlsx, jspdf) are dynamically imported on click so they stay out of the
// initial page bundle.
// ─────────────────────────────────────────────────────────────────────────────

import type { Bet } from "@shared/schema"; // domain type
import { betTitle, formatKickoffTime, profitFor, returnForDisplay } from "./bet-utils"; // display helpers

// The two supported download formats.
export type DownloadFormat = "excel" | "pdf";

// An optional event-date window applied before exporting.
export interface ExportRange {
  from?: string; // ISO date, inclusive lower bound
  to?: string; // ISO date, inclusive upper bound
}

// Renders a bet's legs as a readable multi-line list:
// "1. Navajo Stirling @ 1.66\n2. Kevin Vallejos @ 1.71…" (singles skip the numbers).
function legsText(bet: Bet): string {
  return bet.legs
    .map(
      (leg, i) =>
        `${bet.legs.length > 1 ? `${i + 1}. ` : ""}${leg.condition || "—"}${ // numbered only for multis
          leg.odds != null ? ` @ ${leg.odds.toFixed(2)}` : "" // append the odd when known
        }`
    )
    .join("\n"); // one leg per line
}

// Human label for the export range, e.g. "17 Nov 2026 – 22 Nov 2026" or "All dates".
function rangeLabel(range: ExportRange): string {
  const fmt = (iso?: string) =>
    iso
      ? new Date(iso + "T00:00:00").toLocaleDateString("en-AU", {
          day: "numeric", // 17
          month: "short", // Nov
          year: "numeric", // 2026
        })
      : "earliest"; // open-ended start
  if (!range.from && !range.to) return "All dates"; // no window set
  return `${fmt(range.from)} – ${fmt(range.to)}`; // "from – to"
}

// Filename stem carrying the range, e.g. "bet-ledger_2026-01-01_to_2026-11-22".
function fileStem(range: ExportRange): string {
  const from = range.from ?? "all"; // open-ended marker
  const to = range.to ?? "all"; // open-ended marker
  return `bet-ledger_${from}_to_${to}`;
}

// Column shape of one exported bet row (shared by both formats).
interface BetRow {
  Date: string;
  Kickoff: string;
  Bet: string;
  Bookmaker: string;
  Category: string;
  Stake: number;
  Funding: string;
  Odds: number | string;
  Status: string;
  Return: number | string;
  "P/L": number | string;
  Legs: string;
  Notes: string;
}

// Maps each bet into that flat row shape (numbers stay numeric for Excel).
function toRows(bets: Bet[]): BetRow[] {
  return bets.map((b) => ({
    Date: b.eventDate, // ISO event date
    Kickoff: b.kickoffTime ? formatKickoffTime(b.kickoffTime) : "", // "6:00 PM" style
    Bet: betTitle(b), // user name or legs-derived title
    Bookmaker: b.bookmaker, // e.g. "bet365"
    Category: b.betCategory, // Single / Multi / SGM / Future
    Stake: b.stake, // wagered amount
    Funding: b.fundingType, // Cash / Bonus Bet / Matched
    Odds: b.totalOdds ?? "", // combined decimal odds ("" when unknown)
    Status: b.status, // Pending / Won / Lost / Void / Cashed Out
    Return: Math.round(returnForDisplay(b) * 100) / 100, // actual or expected payout
    "P/L": b.status === "Pending" ? "" : Math.round(profitFor(b) * 100) / 100, // realised profit (blank while pending)
    Legs: legsText(b), // full leg breakdown
    Notes: b.notes ?? "", // free-text notes
  }));
}

// Builds and downloads an .xlsx workbook with one "Bets" sheet + a totals row.
export async function exportBetsToExcel(bets: Bet[], range: ExportRange): Promise<void> {
  const XLSX = await import("xlsx"); // loaded on demand, not in the page bundle
  const rows = toRows(bets); // flat, spreadsheet-friendly rows

  // Summary figures for the totals row.
  const staked = bets.reduce((sum, b) => sum + b.stake, 0); // total staked
  const pl = bets
    .filter((b) => b.status !== "Pending") // only realised results count
    .reduce((sum, b) => sum + profitFor(b), 0); // settled profit/loss
  rows.push({
    Date: `TOTAL (${bets.length} bet${bets.length === 1 ? "" : "s"})`, // e.g. "TOTAL (24 bets)"
    Kickoff: "",
    Bet: "",
    Bookmaker: "",
    Category: "",
    Stake: Math.round(staked * 100) / 100, // summed stakes
    Funding: "",
    Odds: "",
    Status: "",
    Return: "",
    "P/L": Math.round(pl * 100) / 100, // summed settled P/L
    Legs: "",
    Notes: `Exported ${new Date().toLocaleDateString("en-AU")} · ${rangeLabel(range)}`, // provenance stamp
  });

  const ws = XLSX.utils.json_to_sheet(rows); // objects -> worksheet
  ws["!cols"] = [ // sensible column widths per field
    { wch: 12 }, // Date
    { wch: 10 }, // Kickoff
    { wch: 34 }, // Bet
    { wch: 12 }, // Bookmaker
    { wch: 16 }, // Category
    { wch: 8 }, // Stake
    { wch: 18 }, // Funding
    { wch: 8 }, // Odds
    { wch: 12 }, // Status
    { wch: 10 }, // Return
    { wch: 10 }, // P/L
    { wch: 50 }, // Legs
    { wch: 40 }, // Notes
  ];
  const wb = XLSX.utils.book_new(); // new workbook
  XLSX.utils.book_append_sheet(wb, ws, "Bets"); // attach the sheet
  XLSX.writeFile(wb, `${fileStem(range)}.xlsx`); // triggers the browser download
}

// Builds and downloads a print-ready landscape A4 PDF table of the bets.
export async function exportBetsToPdf(bets: Bet[], range: ExportRange): Promise<void> {
  const { jsPDF } = await import("jspdf"); // loaded on demand
  const { default: autoTable } = await import("jspdf-autotable"); // table plugin

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" }); // wide table fits legs
  const pageWidth = doc.internal.pageSize.getWidth(); // for the footer alignment

  doc.setFontSize(15); // document title
  doc.text("Bet Ledger — Betslip Export", 14, 15);
  doc.setFontSize(9); // subtitle with count + range + date
  doc.setTextColor(110); // muted grey
  doc.text(
    `${bets.length} bet${bets.length === 1 ? "" : "s"} · ${rangeLabel(range)} · generated ${new Date().toLocaleDateString(
      "en-AU",
      { day: "numeric", month: "short", year: "numeric" }
    )}`,
    14,
    21
  );
  doc.setTextColor(0); // back to black for the table

  // Summary figures repeated in the page footer.
  const staked = bets.reduce((sum, b) => sum + b.stake, 0); // total staked
  const pl = bets
    .filter((b) => b.status !== "Pending") // realised results only
    .reduce((sum, b) => sum + profitFor(b), 0); // settled profit/loss

  autoTable(doc, {
    startY: 26, // leave room for the title block
    head: [["Date", "Bet", "Bookmaker", "Stake", "Odds", "Status", "Return", "P/L"]], // column headers
    body: bets.map((b) => [ // one row per bet
      b.eventDate, // ISO date
      `${betTitle(b)}${b.legs.length ? `\n${legsText(b)}` : ""}`, // title + leg list
      b.bookmaker, // bookmaker
      `$${b.stake.toFixed(2)}`, // formatted stake
      b.totalOdds != null ? b.totalOdds.toFixed(2) : "—", // odds or dash
      b.status, // status
      `$${returnForDisplay(b).toFixed(2)}${b.status === "Pending" ? " (exp.)" : ""}`, // actual or expected return
      b.status === "Pending" ? "—" : `$${profitFor(b).toFixed(2)}`, // realised P/L
    ]),
    styles: { fontSize: 7.5, cellPadding: 1.6, overflow: "linebreak", valign: "top" }, // wrap long leg lists
    headStyles: { fontSize: 8, fillColor: [37, 51, 74] }, // dark navy header
    columnStyles: { // fixed widths; the Bet column flexes
      0: { cellWidth: 20 }, // Date
      1: { cellWidth: "auto" }, // Bet (flexible)
      2: { cellWidth: 20 }, // Bookmaker
      3: { cellWidth: 16 }, // Stake
      4: { cellWidth: 14 }, // Odds
      5: { cellWidth: 20 }, // Status
      6: { cellWidth: 20 }, // Return
      7: { cellWidth: 16 }, // P/L
    },
    didDrawPage: () => { // runs after each page is drawn
      const page = doc.getNumberOfPages(); // current page number
      if (page === 1) { // totals line under the first page's table
        doc.setFontSize(9);
        doc.text(
          `Totals — staked $${staked.toFixed(2)} · settled P/L ${
            pl >= 0 ? "+" : "-" // explicit sign
          }$${Math.abs(pl).toFixed(2)}`,
          14,
          doc.internal.pageSize.getHeight() - 8
        );
      }
      doc.setFontSize(8); // page footer, right-aligned
      doc.setTextColor(150); // light grey
      doc.text(
        `Bet Ledger · ${rangeLabel(range)} · page ${page}`,
        pageWidth - 14,
        doc.internal.pageSize.getHeight() - 8,
        { align: "right" }
      );
      doc.setTextColor(0); // reset for the next page's content
    },
  });

  doc.save(`${fileStem(range)}.pdf`); // triggers the browser download
}

// Format-dispatching entry point used by the dashboard's download dialog.
export async function exportBets(
  bets: Bet[],
  range: ExportRange,
  format: DownloadFormat
): Promise<void> {
  if (format === "excel") return exportBetsToExcel(bets, range); // spreadsheet
  return exportBetsToPdf(bets, range); // PDF document
}
