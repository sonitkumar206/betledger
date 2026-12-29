// ─────────────────────────────────────────────────────────────────────────────
// Bet form dialog — the add/edit/clone modal for a single bet. Covers bet
// name, bookmaker (dropdown + custom entry), category, kickoff date/time, a
// repeatable leg builder for multis, stake/funding/odds financials with live
// potential-return preview, settlement status, and notes.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useState } from "react"; // form state + side effects
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"; // modal shell
import { Button } from "@/components/ui/button"; // action buttons
import { Input } from "@/components/ui/input"; // text/number fields
import { Label } from "@/components/ui/label"; // field labels
import { Textarea } from "@/components/ui/textarea"; // notes field
import { Separator } from "@/components/ui/separator"; // section dividers
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"; // dropdowns
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"; // date picker host
import { Calendar } from "@/components/ui/calendar"; // date picker calendar
import { format, parse } from "date-fns"; // date formatting/parsing
import {
  DEFAULT_BOOKMAKERS,
  FUNDING_TYPES,
  BET_STATUSES,
  BET_CATEGORIES,
  STAKE_NOT_RETURNED_FUNDING_TYPES,
} from "@shared/schema"; // constants + bonus-bet rules
import type { Bet, BetLeg, InsertBet } from "@shared/schema"; // domain types
import { useMutation, useQueryClient } from "@tanstack/react-query"; // server-state writes
import { apiRequest } from "@/lib/queryClient"; // Supabase-routed request helper
import { restoreBetFields, toastWithUndo } from "@/lib/undo"; // undo an edit
import { useToast } from "@/hooks/use-toast"; // notifications
import { Plus, X, CalendarIcon } from "lucide-react"; // icons
import { calcTotalOddsFromLegs, displayReturn, formatCurrency, toTimeInputValue } from "@/lib/bet-utils"; // calculations
import { TimePicker } from "@/components/time-picker"; // custom kickoff-time dropdowns

interface BetFormDialogProps {
  open: boolean; // dialog visibility
  onOpenChange: (open: boolean) => void; // visibility setter
  bet?: Bet | null; // existing bet when editing
  /** When provided (and `bet` is not), pre-fills the form with this bet's details as a starting point for a new bet. */
  cloneFrom?: Bet | null;
}

const emptyLeg: BetLeg = { condition: "", odds: null }; // blank leg row

// Defaults for a brand-new bet — today, $10 cash single at bet365.
const emptyForm: InsertBet = {
  betName: "",
  bookmaker: "bet365",
  betCategory: "Single",
  eventDate: new Date().toISOString().slice(0, 10), // "YYYY-MM-DD" of today
  kickoffTime: "",
  stake: 10,
  fundingType: "Cash",
  totalOdds: null, // derived from legs until edited
  closingOdds: null, // optional odds at kick-off (CLV)
  sport: null, // optional sport tag
  status: "Pending",
  cashOutAmount: null,
  notes: "",
  legs: [{ ...emptyLeg }],
};

const CUSTOM_BOOKMAKER = "__custom__"; // sentinel value meaning "type it in"

export function BetFormDialog({ open, onOpenChange, bet, cloneFrom }: BetFormDialogProps) {
  const [form, setForm] = useState<InsertBet>(emptyForm); // the whole form model
  const [bookmakerSelect, setBookmakerSelect] = useState<string>("bet365"); // dropdown choice
  const [customBookmaker, setCustomBookmaker] = useState(""); // free-text bookmaker
  const [oddsEditedManually, setOddsEditedManually] = useState(false); // stops auto-calc of total odds
  const [dateOpen, setDateOpen] = useState(false); // calendar popover open
  const [stakeInput, setStakeInput] = useState(String(emptyForm.stake)); // stake as raw text
  const queryClient = useQueryClient(); // to invalidate the bet list
  const { toast } = useToast(); // notifications

  // Multis (and SGMs) show the leg builder; Single/Future collapse to one leg.
  const isMulti = form.betCategory === "Multi / Parlay" || form.betCategory === "Same Game Multi (SGM)";

  // Cloning = no editing target, just a source to copy from.
  const isCloning = !bet && !!cloneFrom;

  // Load an existing bet (edit) or a source bet (clone) into the form;
  // otherwise reset to the blank defaults. Re-runs whenever the dialog opens
  // or its target changes.
  useEffect(() => {
    const source = bet ?? cloneFrom; // edit wins over clone
    if (source) {
      setForm({
        betName: source.betName ?? "",
        bookmaker: source.bookmaker,
        betCategory: source.betCategory as InsertBet["betCategory"],
        eventDate: source.eventDate,
        // Normalize legacy free-text kickoff times (e.g. "6:00pm") into the 24-hour
        // "HH:MM" value the native time picker requires.
        kickoffTime: toTimeInputValue(source.kickoffTime),
        stake: source.stake,
        fundingType: source.fundingType as InsertBet["fundingType"],
        totalOdds: source.totalOdds,
        sport: source.sport ?? null, // keep the sport tag on edit and clone
        closingOdds: bet ? source.closingOdds ?? null : null, // keep when editing, reset when cloning
        // Cloning always starts a fresh, unsettled bet regardless of the source's outcome.
        status: bet ? (source.status as InsertBet["status"]) : "Pending",
        cashOutAmount: bet ? source.cashOutAmount : null,
        notes: source.notes ?? "",
        legs: source.legs.length > 0 ? source.legs.map((l) => ({ ...l })) : [{ ...emptyLeg }],
      });
      setStakeInput(String(source.stake));
      // Known bookmaker -> select it; anything else -> custom entry mode.
      if (DEFAULT_BOOKMAKERS.includes(source.bookmaker as any)) {
        setBookmakerSelect(source.bookmaker);
        setCustomBookmaker("");
      } else {
        setBookmakerSelect(CUSTOM_BOOKMAKER);
        setCustomBookmaker(source.bookmaker);
      }
      setOddsEditedManually(true); // never clobber an existing bet's saved odds
    } else {
      // Blank form for a brand-new bet.
      setForm(emptyForm);
      setStakeInput(String(emptyForm.stake));
      setBookmakerSelect("bet365");
      setCustomBookmaker("");
      setOddsEditedManually(false);
    }
  }, [bet, cloneFrom, open]);

  // Auto-calculate total odds from legs (product of leg odds — for a Single/Future this is
  // just that one leg's odds), unless the user has manually overridden Total Odds.
  useEffect(() => {
    if (!oddsEditedManually) {
      const calculated = calcTotalOddsFromLegs(form.legs); // product (null if any missing)
      setForm((f) => ({ ...f, totalOdds: calculated }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(form.legs), oddsEditedManually]);

  useEffect(() => {
    // Single/Future bets: keep exactly one leg
    if (!isMulti && form.legs.length > 1) {
      setForm((f) => ({ ...f, legs: [f.legs[0]] })); // drop extras when switching category
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.betCategory]);

  // Saves the form — PATCH when editing, POST when adding/cloning.
  const saveMutation = useMutation({
    mutationFn: async () => {
      // Resolve the bookmaker: dropdown choice, or the trimmed custom entry.
      const bookmaker = bookmakerSelect === CUSTOM_BOOKMAKER ? customBookmaker.trim() : bookmakerSelect;
      const payload = { ...form, bookmaker };
      if (bet) {
        return apiRequest("PATCH", `/api/bets/${bet.id}`, payload); // update existing
      }
      return apiRequest("POST", "/api/bets", payload); // create new
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/bets"] }); // refresh the list
      if (bet) toastWithUndo("Bet updated", () => restoreBetFields(bet)); // edits can be undone
      else toast({ title: "Bet added" }); // confirm
      onOpenChange(false); // close the dialog
    },
    onError: (err: Error) => {
      toast({ title: "Couldn't save bet", description: err.message, variant: "destructive" }); // show why
    },
  });

  // Patch one field of one leg row.
  const updateLeg = (idx: number, patch: Partial<BetLeg>) => {
    setForm((f) => ({
      ...f,
      legs: f.legs.map((l, i) => (i === idx ? { ...l, ...patch } : l)), // merge into matching row
    }));
  };

  // Append a blank leg row.
  const addLeg = () => {
    setForm((f) => ({ ...f, legs: [...f.legs, { ...emptyLeg }] }));
  };

  // Remove a leg row by index.
  const removeLeg = (idx: number) => {
    setForm((f) => ({ ...f, legs: f.legs.filter((_, i) => i !== idx) }));
  };

  const finalBookmaker = bookmakerSelect === CUSTOM_BOOKMAKER ? customBookmaker : bookmakerSelect; // effective value
  const canSave = // basic validation before enabling Save
    finalBookmaker.trim().length > 0 && // bookmaker must be named
    form.legs.some((l) => l.condition.trim().length > 0) && // at least one selection described
    form.stake > 0; // and a positive stake

  const potReturn = displayReturn(form); // live potential-return preview
  const stakeNotReturned = STAKE_NOT_RETURNED_FUNDING_TYPES.includes(form.fundingType); // bonus-bet rule
  const isSettledCashout = form.status === "Cashed Out"; // reveals cash-out amount field

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto" data-testid="dialog-bet-form">
        <DialogHeader>
          {/* Title reflects the mode: edit, clone, or add. */}
          <DialogTitle className="text-lg">{bet ? "Edit bet" : isCloning ? "Clone bet" : "Add bet"}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-5 py-1">
          {/* Bet name */}
          <div className="space-y-1.5">
            <Label htmlFor="betName">Bet name (optional)</Label>
            <Input
              id="betName"
              placeholder="e.g. Saturday NRL multi, State of Origin decider"
              value={form.betName ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, betName: e.target.value }))}
              data-testid="input-bet-name"
            />
            <p className="text-xs text-muted-foreground">
              Give the bet a title first, then add the leg(s)/selection below.
            </p>
          </div>

          {/* Bookmaker + Category */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="bookmaker">Bookmaker</Label>
              <Select value={bookmakerSelect} onValueChange={setBookmakerSelect}>
                <SelectTrigger id="bookmaker" data-testid="select-bookmaker">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* Known bookmakers first, then the custom escape hatch. */}
                  {DEFAULT_BOOKMAKERS.map((b) => (
                    <SelectItem key={b} value={b}>{b}</SelectItem>
                  ))}
                  <SelectItem value={CUSTOM_BOOKMAKER}>Custom...</SelectItem>
                </SelectContent>
              </Select>
              {/* Free-text input appears only in custom mode. */}
              {bookmakerSelect === CUSTOM_BOOKMAKER && (
                <Input
                  placeholder="Enter bookmaker name"
                  value={customBookmaker}
                  onChange={(e) => setCustomBookmaker(e.target.value)}
                  className="mt-1.5"
                  data-testid="input-custom-bookmaker"
                />
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="betCategory">Bet category</Label>
              <Select
                value={form.betCategory}
                onValueChange={(v) => setForm((f) => ({ ...f, betCategory: v as InsertBet["betCategory"] }))}
              >
                <SelectTrigger id="betCategory" data-testid="select-bet-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BET_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Date/time */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" /* stacked on phones so the time picker fits */>
            <div className="space-y-1.5">
              <Label htmlFor="eventDate">Kickoff date</Label>
              {/* Calendar popover triggered by a styled button. */}
              <Popover open={dateOpen} onOpenChange={setDateOpen}>
                <PopoverTrigger asChild>
                  <Button
                    id="eventDate"
                    type="button"
                    variant="outline"
                    className="w-full justify-start text-left font-normal"
                    data-testid="input-event-date"
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {/* Human-friendly date, or placeholder when unset. */}
                    {form.eventDate ? format(parse(form.eventDate, "yyyy-MM-dd", new Date()), "EEE, d MMM yyyy") : "Pick a date"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={form.eventDate ? parse(form.eventDate, "yyyy-MM-dd", new Date()) : undefined}
                    onSelect={(date) => {
                      if (date) {
                        setForm((f) => ({ ...f, eventDate: format(date, "yyyy-MM-dd") })); // store canonical "YYYY-MM-DD"
                        setDateOpen(false); // close after picking
                      }
                    }}
                    autoFocus // focus the selected day when the calendar opens
                  />
                </PopoverContent>
              </Popover>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kickoffTime">Kickoff time</Label>
              {/* Custom dropdown picker — consistent across all browsers. */}
              <TimePicker
                id="kickoffTime"
                value={form.kickoffTime ?? ""}
                onChange={(v) => setForm((f) => ({ ...f, kickoffTime: v }))}
              />
            </div>
          </div>

          <Separator />

          {/* Leg builder */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              {/* Label changes: "Legs / selections" for multis, "Selection" otherwise. */}
              <Label className="text-sm">
                {isMulti ? "Legs / selections" : "Selection"}
              </Label>
              {/* Add-leg button only appears for multis. */}
              {isMulti && (
                <Button type="button" variant="secondary" size="sm" onClick={addLeg} data-testid="button-add-leg">
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Add leg
                </Button>
              )}
            </div>

            <div className="flex flex-col gap-3">
              {/* One bordered card per leg row. */}
              {form.legs.map((leg, idx) => (
                <div
                  key={idx}
                  className="border border-card-border rounded-md p-3 flex flex-col gap-2.5 bg-muted/30"
                  data-testid={`leg-block-${idx}`}
                >
                  {/* Multis get a leg number + remove button. */}
                  {isMulti && (
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">Leg {idx + 1}</span>
                      {form.legs.length > 1 && ( // keep at least one
                        <button
                          type="button"
                          onClick={() => removeLeg(idx)}
                          aria-label="Remove leg"
                          data-testid={`button-remove-leg-${idx}`}
                        >
                          <X className="h-3.5 w-3.5 text-muted-foreground" />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="flex flex-col gap-2.5">
                    {/* What the leg is betting on. */}
                    <div className="space-y-1">
                      <Label className="text-xs">Leg condition</Label>
                      <Input
                        className="h-8 text-sm"
                        placeholder="e.g. Chelsea - Top 4, Brisbane Lions to Win, Asplund by KO/DQ, Both Teams To Score"
                        value={leg.condition}
                        onChange={(e) => updateLeg(idx, { condition: e.target.value })}
                        data-testid={`input-leg-condition-${idx}`}
                      />
                    </div>
                    {/* The leg's decimal odds. */}
                    <div className="space-y-1 max-w-32">
                      <Label className="text-xs">Odds</Label>
                      <Input
                        className="h-8 text-sm"
                        type="number"
                        step="0.01"
                        min="1"
                        placeholder="1.85"
                        value={leg.odds ?? ""}
                        onChange={(e) => {
                          const v = e.target.value ? parseFloat(e.target.value) : null; // empty -> null
                          updateLeg(idx, { odds: v });
                          if (!isMulti) {
                            setOddsEditedManually(false); // singles keep auto-odds from the leg
                          }
                        }}
                        data-testid={`input-leg-odds-${idx}`}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <Separator />

          {/* Financials */}
          <div className="grid grid-cols-2 gap-3">
            {/* Stake — kept as text so the user can clear/retype freely. */}
            <div className="space-y-1.5">
              <Label htmlFor="stake">Stake ($)</Label>
              <Input
                id="stake"
                type="number"
                step="0.01"
                min="0"
                value={stakeInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setStakeInput(raw); // show what was typed
                  setForm((f) => ({ ...f, stake: raw === "" ? 0 : parseFloat(raw) || 0 })); // sync numeric copy
                }}
                onBlur={() => {
                  // Leaving the field with junk/empty text falls back to "0".
                  if (stakeInput === "" || Number.isNaN(parseFloat(stakeInput))) {
                    setStakeInput("0");
                  }
                }}
                data-testid="input-stake"
              />
            </div>
            {/* Funding type — drives the bonus-bet accounting rules. */}
            <div className="space-y-1.5">
              <Label htmlFor="fundingType">Funding type</Label>
              <Select
                value={form.fundingType}
                onValueChange={(v) => setForm((f) => ({ ...f, fundingType: v as InsertBet["fundingType"] }))}
              >
                <SelectTrigger id="fundingType" data-testid="select-funding-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FUNDING_TYPES.map((f) => (
                    <SelectItem key={f} value={f}>{f}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {/* Total odds — auto-calculated from legs until manually edited. */}
            <div className="space-y-1.5">
              <Label htmlFor="totalOdds">
                Total odds {isMulti ? "(auto-calculated, editable)" : ""}
              </Label>
              <Input
                id="totalOdds"
                type="number"
                step="0.01"
                min="1"
                placeholder="e.g. 3.50"
                value={form.totalOdds ?? ""}
                onChange={(e) => {
                  setOddsEditedManually(true); // take over from auto-calc
                  setForm((f) => ({ ...f, totalOdds: e.target.value ? parseFloat(e.target.value) : null }));
                }}
                data-testid="input-total-odds"
              />
            </div>
            {/* Sport / league tag (optional) — suggestions plus free text. */}
            <div className="space-y-1.5">
              <Label htmlFor="sport">Sport / league (optional)</Label>
              <Input id="sport" list="sport-options" placeholder="NRL, AFL, UFC, EPL..." value={form.sport ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, sport: e.target.value || null }))} data-testid="input-sport" />
              <datalist id="sport-options">{["NRL", "AFL", "UFC", "EPL", "NBA", "Tennis", "Cricket", "Racing", "Other"].map((x) => <option key={x} value={x} />)}</datalist>
            </div>
            {/* Closing odds (optional) — odds at kick-off, used for closing-line value. */}
            <div className="space-y-1.5">
              <Label htmlFor="closingOdds">Closing odds (optional)</Label>
              <Input
                id="closingOdds"
                type="number"
                step="0.01"
                min="1"
                placeholder="odds at kick-off"
                value={form.closingOdds ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, closingOdds: e.target.value ? parseFloat(e.target.value) : null }))}
                data-testid="input-closing-odds"
              />
            </div>
            {/* Read-only potential return preview. */}
            <div className="space-y-1.5">
              <Label>
                Potential return {stakeNotReturned ? "(winnings only, stake not returned)" : ""}
              </Label>
              <div
                className="h-9 flex items-center px-3 rounded-md border bg-muted text-sm tabular-nums font-medium"
                data-testid="text-potential-return"
              >
                {formatCurrency(potReturn)}
              </div>
            </div>
          </div>

          <Separator />

          {/* Outcome */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="status">Status</Label>
              <Select value={form.status} onValueChange={(v) => setForm((f) => ({ ...f, status: v as InsertBet["status"] }))}>
                <SelectTrigger id="status" data-testid="select-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BET_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {/* Cash-out amount field only appears for Cashed Out bets. */}
            {isSettledCashout && (
              <div className="space-y-1.5">
                <Label htmlFor="cashOutAmount">Cash out amount ($)</Label>
                <Input
                  id="cashOutAmount"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Actual payout received"
                  value={form.cashOutAmount ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, cashOutAmount: e.target.value ? parseFloat(e.target.value) : null }))}
                  data-testid="input-cash-out-amount"
                />
              </div>
            )}
          </div>

          {/* Free-text notes/tags. */}
          <div className="space-y-1.5">
            <Label htmlFor="notes">Notes / tags (optional)</Label>
            <Textarea
              id="notes"
              placeholder="Strategy notes, promos used, etc."
              value={form.notes ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              className="min-h-16"
              data-testid="input-notes"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} data-testid="button-cancel-bet">
            Cancel
          </Button>
          {/* Save disabled until the basic validation passes. */}
          <Button onClick={() => saveMutation.mutate()} disabled={!canSave || saveMutation.isPending} data-testid="button-save-bet">
            {saveMutation.isPending ? "Saving..." : bet ? "Save changes" : isCloning ? "Add cloned bet" : "Add bet"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
