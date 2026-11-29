// Custom hour/minute/AM-PM time picker built from three dropdowns.
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"; // accessible dropdown primitive
import { Button } from "@/components/ui/button"; // clear button
import { X } from "lucide-react"; // close/clear icon

interface TimePickerProps {
  /** Canonical 24-hour "HH:MM" value, or "" when unset. */
  value: string;
  onChange: (value: string) => void; // emits the canonical "HH:MM" (or "")
  id?: string; // optional wrapper element id
}

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1)); // "1".."12" (12-hour clock)
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")); // "00".."59"

// Splits a canonical "HH:MM" into 12-hour parts for the three dropdowns.
function parseValue(value: string): { hour: string; minute: string; meridiem: string } {
  if (!value) return { hour: "", minute: "", meridiem: "" }; // unset -> empty parts
  const [hStr, mStr] = value.split(":"); // "14:30" -> ["14", "30"]
  const h = parseInt(hStr, 10); // 24-hour hour
  const m = parseInt(mStr, 10); // minutes
  if (Number.isNaN(h) || Number.isNaN(m)) return { hour: "", minute: "", meridiem: "" }; // malformed -> empty
  const meridiem = h >= 12 ? "PM" : "AM"; // 12+ is afternoon
  let h12 = h % 12; // 14 -> 2
  if (h12 === 0) h12 = 12; // 0 -> 12 (midnight/noon read "12")
  return { hour: String(h12), minute: String(m).padStart(2, "0"), meridiem };
}

// Reassembles the three dropdown parts back into canonical "HH:MM" (or "").
function buildValue(hour: string, minute: string, meridiem: string): string {
  if (!hour || !minute || !meridiem) return ""; // any part missing -> unset
  let h = parseInt(hour, 10) % 12; // 12 -> 0 so PM math works
  if (meridiem === "PM") h += 12; // afternoon shift
  return `${String(h).padStart(2, "0")}:${minute}`; // zero-padded "HH:MM"
}

/**
 * A fully custom (non-native) hour/minute/AM-PM time picker. Native
 * `<input type="time">` renders inconsistently across mobile browsers/webviews
 * (some don't show a usable picker UI at all), so we render our own dropdowns
 * to guarantee the same interaction and the same canonical "HH:MM" output on
 * every device.
 */
export function TimePicker({ value, onChange, id }: TimePickerProps) {
  const { hour, minute, meridiem } = parseValue(value); // current dropdown state

  // Merge a partial change ({hour} / {minute} / {meridiem}) into a new value.
  const update = (next: Partial<{ hour: string; minute: string; meridiem: string }>) => {
    const newHour = next.hour ?? hour ?? ""; // keep old when not changing
    const newMinute = next.minute ?? minute ?? "";
    const newMeridiem = next.meridiem ?? meridiem ?? "";
    // Once the user picks any part of the time, default the others so a single
    // tap is enough to produce a usable value instead of requiring all three.
    onChange(buildValue(newHour || "12", newMinute || "00", newMeridiem || "AM"));
  };

  return (
    // Row of three dropdowns: hour : minute AM/PM (+ clear button when set).
    <div className="flex items-center gap-1.5" id={id}>
      {/* Hour dropdown (12-hour values). */}
      <Select value={hour} onValueChange={(v) => update({ hour: v })}>
        <SelectTrigger className="w-[64px]" data-testid="select-kickoff-hour">
          <SelectValue placeholder="--" />
        </SelectTrigger>
        <SelectContent className="max-h-60">
          {HOURS.map((h) => (
            <SelectItem key={h} value={h}>
              {h}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {/* Separator colon between the dropdowns. */}
      <span className="text-muted-foreground" aria-hidden>
        :
      </span>
      {/* Minute dropdown (00-59). */}
      <Select value={minute} onValueChange={(v) => update({ minute: v })}>
        <SelectTrigger className="w-[68px]" data-testid="select-kickoff-minute">
          <SelectValue placeholder="--" />
        </SelectTrigger>
        <SelectContent className="max-h-60">
          {MINUTES.map((m) => (
            <SelectItem key={m} value={m}>
              {m}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {/* AM/PM dropdown. */}
      <Select value={meridiem} onValueChange={(v) => update({ meridiem: v })}>
        <SelectTrigger className="w-[76px]" data-testid="select-kickoff-meridiem">
          <SelectValue placeholder="AM" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="AM">AM</SelectItem>
          <SelectItem value="PM">PM</SelectItem>
        </SelectContent>
      </Select>
      {/* Clear button — only rendered once a time is set. */}
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0"
          onClick={() => onChange("")} // reset to no time
          aria-label="Clear kickoff time"
          data-testid="button-clear-kickoff-time"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );
}
